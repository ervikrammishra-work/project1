import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import express from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import http from "node:http";
import { userSocketMap, registerUserSocket } from "../lib/userPresence.js";

process.env.JWT_SECRET = "phase-one-test-secret-with-sufficient-entropy";
process.env.NODE_ENV = "test";

const User = {
    findOne: mock.fn(),
    find: mock.fn(),
    findById: mock.fn(),
    findByIdAndUpdate: mock.fn(),
    create: mock.fn(),
};
const Message = {
    find: mock.fn(),
    findOne: mock.fn(),
    findOneAndUpdate: mock.fn(),
    updateMany: mock.fn(),
    findByIdAndUpdate: mock.fn(),
    create: mock.fn(),
};
const redisClient = {
    get: mock.fn(),
    set: mock.fn(),
    del: mock.fn(),
};
const notificationQueue = { add: mock.fn() };
const cloudinary = { uploader: { upload: mock.fn() } };
const io = { to: mock.fn() };

mock.module(new URL("../models/User.js", import.meta.url), {
    exports: { default: User },
});
mock.module(new URL("../models/Message.js", import.meta.url), {
    exports: { default: Message },
});
mock.module(new URL("../lib/redis.js", import.meta.url), {
    exports: { default: redisClient },
});
mock.module(new URL("../queues/notificationqueues.js", import.meta.url), {
    exports: { default: notificationQueue },
});
mock.module(new URL("../lib/cloudinary.js", import.meta.url), {
    exports: { default: cloudinary },
});
mock.module(new URL("../server.js", import.meta.url), {
    exports: { io, userSocketMap },
});

const [
    { default: userRoutes },
    { default: messageRoutes },
    { AUTH_COOKIE_NAME, CSRF_COOKIE_NAME, createCsrfToken },
    { authenticateSocket },
    { assertServerConfig },
] = await Promise.all([
    import("../routes/userRoutes.js"),
    import("../routes/messagesRoutes.js"),
    import("../lib/authCookies.js"),
    import("../middleware/socketAuth.js"),
    import("../lib/serverConfig.js"),
]);

const app = express();
app.use(express.json());
app.use("/api/auth", userRoutes);
app.use("/api/messages", messageRoutes);

let server;
let baseUrl;

const makeUser = (fields = {}) => ({
    _id: "user-1",
    fullname: "Test User",
    email: "user@example.com",
    bio: "Hello",
    profilePic: "",
    password: "hashed-password",
    ...fields,
    toObject() {
        const { toObject, ...userData } = this;
        return userData;
    },
});

const bearerToken = (userId = "user-1", options = {}) =>
    jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h", ...options });

const request = (path, options = {}) => fetch(`${baseUrl}${path}`, options);

const csrfRequestOptions = (options = {}) => {
    const csrfToken = createCsrfToken();
    return {
        ...options,
        headers: {
            "content-type": "application/json",
            cookie: `${CSRF_COOKIE_NAME}=${csrfToken}`,
            "x-csrf-token": csrfToken,
            ...options.headers,
        },
    };
};

const authenticatedOptions = (token = bearerToken(), options = {}) => {
    const csrfOptions = csrfRequestOptions(options);
    return {
        ...csrfOptions,
        headers: {
            ...csrfOptions.headers,
            cookie: `${csrfOptions.headers.cookie}; ${AUTH_COOKIE_NAME}=${token}`,
        },
    };
};

const tokenFromCookie = (response, cookieName) => {
    const setCookie = response.headers.getSetCookie()
        .find((cookie) => cookie.startsWith(`${cookieName}=`));
    assert.ok(setCookie, `${cookieName} cookie was set`);
    return decodeURIComponent(setCookie.split(";")[0].slice(cookieName.length + 1));
};

before(async () => {
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
    });
});

beforeEach(() => {
    for (const modelMethod of [
        ...Object.values(User),
        ...Object.values(Message),
        ...Object.values(redisClient),
        notificationQueue.add,
        cloudinary.uploader.upload,
        io.to,
    ]) {
        modelMethod.mock.resetCalls();
        modelMethod.mock.mockImplementation(async () => null);
    }
    userSocketMap.clear();
});

test("CSRF endpoint issues a signed, readable, non-cacheable token cookie", async () => {
    const response = await request("/api/auth/csrf");
    const data = await response.json();
    const cookie = response.headers.getSetCookie()
        .find((value) => value.startsWith(`${CSRF_COOKIE_NAME}=`));

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(data.csrfToken, tokenFromCookie(response, CSRF_COOKIE_NAME));
    assert.match(cookie, /SameSite=Lax/i);
    assert.doesNotMatch(cookie, /HttpOnly/i);
});

test("signup hashes the password and sets an HttpOnly authentication cookie", async () => {
    const createdUser = makeUser();
    User.findOne.mock.mockImplementation(async () => null);
    User.create.mock.mockImplementation(async (userData) => {
        Object.assign(createdUser, userData);
        return createdUser;
    });

    const response = await request("/api/auth/signup", csrfRequestOptions({
        method: "POST",
        body: JSON.stringify({
            fullname: "Test User",
            email: "user@example.com",
            password: "password123",
            bio: "Hello",
        }),
    }));
    const data = await response.json();
    const token = tokenFromCookie(response, AUTH_COOKIE_NAME);
    const authCookie = response.headers.getSetCookie()
        .find((cookie) => cookie.startsWith(`${AUTH_COOKIE_NAME}=`));

    assert.equal(response.status, 201);
    assert.equal(data.success, true);
    assert.equal(data.user.password, undefined);
    assert.equal(data.token, undefined);
    assert.equal(await bcrypt.compare("password123", createdUser.password), true);
    assert.equal(jwt.verify(token, process.env.JWT_SECRET).userId, createdUser._id);
    assert.match(authCookie, /HttpOnly/i);
    assert.match(authCookie, /SameSite=Lax/i);
});

test("signup preserves the missing-details response and validates malformed inputs", async () => {
    const missingResponse = await request("/api/auth/signup", csrfRequestOptions({
        method: "POST",
        body: JSON.stringify({ email: "user@example.com" }),
    }));
    const malformedResponse = await request("/api/auth/signup", csrfRequestOptions({
        method: "POST",
        body: JSON.stringify({
            fullname: { invalid: true },
            email: "not-an-email",
            password: "short",
            bio: "Hello",
        }),
    }));

    assert.equal(missingResponse.status, 400);
    assert.deepEqual(await missingResponse.json(), { success: false, message: "Missing details" });
    assert.equal(malformedResponse.status, 400);
    assert.equal(User.create.mock.calls.length, 0);
});

test("login sets an HttpOnly cookie and preserves the success response without token JSON", async () => {
    const passwordHash = await bcrypt.hash("password123", 4);
    const user = makeUser({ password: passwordHash });
    User.findOne.mock.mockImplementation(async () => user);

    const response = await request("/api/auth/login", csrfRequestOptions({
        method: "POST",
        body: JSON.stringify({ email: user.email, password: "password123" }),
    }));
    const data = await response.json();
    const token = tokenFromCookie(response, AUTH_COOKIE_NAME);

    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.message, "Login successful");
    assert.equal(data.user.password, undefined);
    assert.equal(data.token, undefined);
    assert.equal(jwt.verify(token, process.env.JWT_SECRET).userId, user._id);
});

test("login rejects invalid credentials consistently", async () => {
    User.findOne.mock.mockImplementation(async () => null);

    const response = await request("/api/auth/login", csrfRequestOptions({
        method: "POST",
        body: JSON.stringify({ email: "missing@example.com", password: "wrong" }),
    }));

    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { success: false, message: "Invalid credentials" });
});

test("unsafe requests require a valid CSRF token", async () => {
    const response = await request("/api/auth/signup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
            fullname: "Test User",
            email: "user@example.com",
            password: "password123",
            bio: "Hello",
        }),
    });

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { success: false, message: "Invalid CSRF token" });
});

test("unsafe requests reject tampered CSRF tokens and untrusted origins", async () => {
    const csrfToken = createCsrfToken();
    const badTokenResponse = await request("/api/auth/logout", {
        method: "POST",
        headers: {
            cookie: `${CSRF_COOKIE_NAME}=${csrfToken}`,
            "x-csrf-token": `${csrfToken}x`,
        },
    });
    const badOriginResponse = await request("/api/auth/logout", {
        method: "POST",
        headers: {
            origin: "https://attacker.example",
            cookie: `${CSRF_COOKIE_NAME}=${csrfToken}`,
            "x-csrf-token": csrfToken,
        },
    });

    assert.equal(badTokenResponse.status, 403);
    assert.equal(badOriginResponse.status, 403);
});

test("production configuration fails closed for missing or weak auth settings", () => {
    const previousEnvironment = {
        nodeEnv: process.env.NODE_ENV,
        jwtSecret: process.env.JWT_SECRET,
        clientOrigin: process.env.CLIENT_ORIGIN,
        clientOrigins: process.env.CLIENT_ORIGINS,
    };

    try {
        process.env.NODE_ENV = "production";
        delete process.env.JWT_SECRET;
        process.env.CLIENT_ORIGIN = "https://chat.example";
        delete process.env.CLIENT_ORIGINS;
        assert.throws(() => assertServerConfig(), /JWT_SECRET/);

        process.env.JWT_SECRET = "too-short";
        assert.throws(() => assertServerConfig(), /at least 32 characters/);

        process.env.JWT_SECRET = "a".repeat(40);
        delete process.env.CLIENT_ORIGIN;
        assert.throws(() => assertServerConfig(), /CLIENT_ORIGIN/);

        process.env.CLIENT_ORIGIN = "https://chat.example/path";
        assert.throws(() => assertServerConfig(), /valid origins/);
    } finally {
        process.env.NODE_ENV = previousEnvironment.nodeEnv;
        process.env.JWT_SECRET = previousEnvironment.jwtSecret;
        if (previousEnvironment.clientOrigin === undefined) {
            delete process.env.CLIENT_ORIGIN;
        } else {
            process.env.CLIENT_ORIGIN = previousEnvironment.clientOrigin;
        }
        if (previousEnvironment.clientOrigins === undefined) {
            delete process.env.CLIENT_ORIGINS;
        } else {
            process.env.CLIENT_ORIGINS = previousEnvironment.clientOrigins;
        }
    }
});

test("protected auth and message routes reject missing, malformed, and expired credentials", async () => {
    const missingResponse = await request("/api/auth/check");
    const malformedResponse = await request("/api/auth/check", {
        headers: { cookie: `${AUTH_COOKIE_NAME}=not-a-jwt` },
    });
    const expiredToken = bearerToken("user-1", { expiresIn: -1 });
    const expiredResponse = await request("/api/auth/check", {
        headers: { cookie: `${AUTH_COOKIE_NAME}=${expiredToken}` },
    });
    const protectedMessageResponse = await request(
        "/api/messages/send/222222222222222222222222",
        csrfRequestOptions({
            method: "POST",
            body: JSON.stringify({ text: "hello" }),
        }),
    );

    assert.equal(missingResponse.status, 401);
    assert.deepEqual(await missingResponse.json(), { success: false, message: "Not authorized" });
    assert.equal(malformedResponse.status, 401);
    assert.deepEqual(await malformedResponse.json(), { success: false, message: "Not authorized" });
    assert.equal(expiredResponse.status, 401);
    assert.deepEqual(await expiredResponse.json(), { success: false, message: "Not authorized" });
    assert.equal(protectedMessageResponse.status, 401);
    assert.equal(Message.create.mock.calls.length, 0);
});

test("protected auth route derives identity from the verified cookie", async () => {
    const user = makeUser();
    User.findById.mock.mockImplementation(() => ({
        select: async () => {
            const { password, ...publicUser } = user;
            return publicUser;
        },
    }));

    const response = await request("/api/auth/check", {
        headers: {
            cookie: `${AUTH_COOKIE_NAME}=${bearerToken("user-1")}`,
            "x-user-id": "attacker-controlled-id",
        },
    });
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.user._id, user._id);
    assert.equal(data.user.password, undefined);
    assert.equal(User.findById.mock.calls[0].arguments[0], user._id);
});

test("legacy bearer credentials remain accepted during cookie rollout", async () => {
    const user = makeUser();
    User.findById.mock.mockImplementation(() => ({
        select: async () => {
            const { password, ...publicUser } = user;
            return publicUser;
        },
    }));

    const response = await request("/api/auth/check", {
        headers: { authorization: `Bearer ${bearerToken()}` },
    });
    assert.equal(response.status, 200);
});

test("legacy bearer token exchanges for a cookie without extending its original expiry", async () => {
    const user = makeUser();
    User.findById.mock.mockImplementation(() => ({
        select: async () => {
            const { password, ...publicUser } = user;
            return publicUser;
        },
    }));
    const token = bearerToken(user._id, { expiresIn: "1h" });

    const response = await request("/api/auth/migrate", authenticatedOptions(
        token,
        { method: "POST" },
    ));
    const data = await response.json();
    const authCookie = response.headers.getSetCookie()
        .find((cookie) => cookie.startsWith(`${AUTH_COOKIE_NAME}=`));

    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.user.password, undefined);
    assert.equal(data.token, undefined);
    assert.match(authCookie, /HttpOnly/i);
    assert.match(authCookie, /Max-Age=3[0-6]\d\d/i);
    assert.equal(tokenFromCookie(response, AUTH_COOKIE_NAME), token);
});

test("legacy bearer-authenticated writes remain compatible without cookie CSRF state", async () => {
    const sender = makeUser();
    const message = { _id: "legacy-message", senderId: sender._id };
    User.findById.mock.mockImplementation(() => ({
        select: async () => sender,
    }));
    Message.create.mock.mockImplementation(async () => message);
    redisClient.del.mock.mockImplementation(async () => 1);
    notificationQueue.add.mock.mockImplementation(async () => null);

    const response = await request("/api/messages/send/222222222222222222222222", {
        method: "POST",
        headers: {
            "content-type": "application/json",
            authorization: `Bearer ${bearerToken(sender._id)}`,
        },
        body: JSON.stringify({
            text: "legacy message",
            clientMessageId: "legacy-message-001",
        }),
    });

    assert.equal(response.status, 200);
    assert.equal(Message.create.mock.calls[0].arguments[0].senderId, sender._id);
});

test("logout clears the authentication cookie", async () => {
    const response = await request("/api/auth/logout", csrfRequestOptions({ method: "POST" }));
    const cookie = response.headers.getSetCookie()
        .find((value) => value.startsWith(`${AUTH_COOKIE_NAME}=`));

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true, message: "Logged out successfully" });
    assert.match(cookie, /Expires=Thu, 01 Jan 1970/i);
    assert.match(cookie, /HttpOnly/i);
});

test("socket identity is derived from its verified cookie or handshake token, not query data", async () => {
    const socket = {
        handshake: {
            auth: {},
            query: { userId: "attacker-controlled-id" },
        },
        request: {
            headers: { cookie: `${AUTH_COOKIE_NAME}=${bearerToken("user-1")}` },
        },
        data: {},
    };
    User.findById.mock.mockImplementation(() => ({
        select: async () => ({ _id: "user-1", toString: () => "user-1" }),
    }));
    await new Promise((resolve, reject) => {
        authenticateSocket(socket, (error) => (error ? reject(error) : resolve()));
    });

    assert.equal(socket.data.userId, "user-1");
    assert.equal(User.findById.mock.calls[0].arguments[0], "user-1");
});

test("socket rejects a missing or invalid credential regardless of supplied query identity", async () => {
    for (const token of [undefined, "invalid-token"]) {
        const socket = {
            handshake: {
                auth: token ? { token } : {},
                query: { userId: "user-1" },
            },
            request: { headers: {} },
            data: {},
        };
        const error = await new Promise((resolve) => {
            authenticateSocket(socket, resolve);
        });
        assert.equal(error.message, "Unauthorized");
    }
});

test("sidebar response counts unread direct messages using the message schema fields", async () => {
    const currentUser = makeUser();
    const otherUser = makeUser({ _id: "other-user", email: "other@example.com" });
    delete otherUser.password;
    User.find.mock.mockImplementation(() => ({
        select: async () => [otherUser],
    }));
    User.findById.mock.mockImplementation(() => ({
        select: async () => {
            const { password, ...publicUser } = currentUser;
            return publicUser;
        },
    }));
    Message.find.mock.mockImplementation(async (query) => {
        assert.deepEqual(query, {
            senderId: otherUser._id,
            receiverId: currentUser._id,
            seen: false,
        });
        return [{ _id: "unread-1" }, { _id: "unread-2" }];
    });

    const response = await request("/api/messages/users", {
        headers: authenticatedOptions(bearerToken(currentUser._id)).headers,
    });
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(data.unseenMessages, { [otherUser._id]: 2 });
    assert.equal(data.users[0].password, undefined);
});

test("profile update without an image returns the updated user", async () => {
    const updatedUser = makeUser({ fullname: "Updated User", bio: "Updated bio" });
    User.findById.mock.mockImplementation(() => ({
        select: async () => makeUser(),
    }));
    User.findByIdAndUpdate.mock.mockImplementation(async () => updatedUser);

    const response = await request("/api/auth/update-profile", authenticatedOptions(
        bearerToken(),
        {
            method: "PUT",
            body: JSON.stringify({ fullname: "Updated User", bio: "Updated bio" }),
        },
    ));
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.user.fullname, "Updated User");
    assert.equal(data.user.password, undefined);
});

test("profile update with an image preserves the Cloudinary response behavior", async () => {
    const updatedUser = makeUser({ profilePic: "https://images.example/avatar.png" });
    User.findById.mock.mockImplementation(() => ({
        select: async () => makeUser(),
    }));
    cloudinary.uploader.upload.mock.mockImplementation(async () => ({
        secure_url: updatedUser.profilePic,
    }));
    User.findByIdAndUpdate.mock.mockImplementation(async () => updatedUser);

    const response = await request("/api/auth/update-profile", authenticatedOptions(
        bearerToken(),
        {
            method: "PUT",
            body: JSON.stringify({
                fullname: "Test User",
                bio: "Hello",
                profilePic: "data:image/png;base64,aGVsbG8=",
            }),
        },
    ));
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.user.profilePic, updatedUser.profilePic);
});

test("sending a direct message persists it and returns the existing response shape", async () => {
    const sender = makeUser();
    const message = {
        _id: "message-1",
        senderId: sender._id,
        receiverId: "222222222222222222222222",
        text: "hello",
        image: null,
        clientMessageId: "message-key-001",
        payloadHash: "payload-hash",
    };
    User.findById.mock.mockImplementation(() => ({
        select: async () => sender,
    }));
    Message.create.mock.mockImplementation(async () => message);
    io.to.mock.mockImplementation(() => ({ emit: mock.fn() }));
    registerUserSocket(message.receiverId, "receiver-socket");

    const response = await request(`/api/messages/send/${message.receiverId}`, authenticatedOptions(
        bearerToken(sender._id),
        {
            method: "POST",
            body: JSON.stringify({
                text: "hello",
                clientMessageId: message.clientMessageId,
            }),
        },
    ));
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.equal(data.success, true);
    assert.equal(data.message, "Message sent successfully");
    assert.deepEqual(data.newMessage, message);
    const persistedFields = { ...Message.create.mock.calls[0].arguments[0] };
    const payloadHash = persistedFields.payloadHash;
    delete persistedFields.payloadHash;
    assert.match(payloadHash, /^[a-f\d]{64}$/);
    assert.deepEqual(persistedFields, {
        senderId: sender._id,
        receiverId: message.receiverId,
        clientMessageId: message.clientMessageId,
        text: "hello",
        image: null,
    });
    assert.equal(redisClient.del.mock.calls.length, 2);
    assert.equal(io.to.mock.calls[0].arguments[0], `user:${message.receiverId}`);
});

test("direct-message history returns persisted messages and marks them seen", async () => {
    const sender = makeUser();
    const messages = [{ _id: "message-1", text: "hello" }];
    User.findById.mock.mockImplementation(() => ({
        select: async () => sender,
    }));
    redisClient.get.mock.mockImplementation(async () => null);
    Message.find.mock.mockImplementation(async () => messages);

    const response = await request("/api/messages/222222222222222222222222", {
        headers: authenticatedOptions(bearerToken(sender._id)).headers,
    });
    const data = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(data, { success: true, messages });
    assert.equal(Message.updateMany.mock.calls.length, 1);
    assert.deepEqual(Message.updateMany.mock.calls[0].arguments[0], {
        senderId: "222222222222222222222222",
        receiverId: sender._id,
        seen: false,
    });
});

test("recipient can mark a valid message as seen and invalidate both conversation caches", async () => {
    const sender = makeUser();
    const message = {
        _id: "111111111111111111111111",
        senderId: "222222222222222222222222",
        receiverId: sender._id,
    };
    User.findById.mock.mockImplementation(() => ({
        select: async () => {
            const { password, ...publicUser } = sender;
            return publicUser;
        },
    }));
    Message.findOneAndUpdate.mock.mockImplementation(async () => message);

    const response = await request(`/api/messages/mark/${message._id}`, authenticatedOptions(
        bearerToken(sender._id),
        { method: "PUT" },
    ));

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        success: true,
        message: "Message marked as seen",
    });
    assert.deepEqual(Message.findOneAndUpdate.mock.calls[0].arguments, [
        { _id: message._id, receiverId: sender._id },
        { $set: { seen: true } },
        { new: true },
    ]);
    assert.equal(redisClient.del.mock.calls.length, 2);
});

test("sender cannot update another user's read receipt", async () => {
    const sender = makeUser();
    User.findById.mock.mockImplementation(() => ({
        select: async () => {
            const { password, ...publicUser } = sender;
            return publicUser;
        },
    }));
    Message.findOneAndUpdate.mock.mockImplementation(async () => null);

    const response = await request(
        "/api/messages/mark/111111111111111111111111",
        authenticatedOptions(bearerToken(sender._id), { method: "PUT" }),
    );

    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { success: false, message: "Message not found" });
    assert.deepEqual(Message.findOneAndUpdate.mock.calls[0].arguments[0], {
        _id: "111111111111111111111111",
        receiverId: sender._id,
    });
    assert.equal(redisClient.del.mock.calls.length, 0);
});

test("direct-message routes reject malformed IDs and unexpected message fields", async () => {
    const user = makeUser();
    User.findById.mock.mockImplementation(() => ({
        select: async () => {
            const { password, ...publicUser } = user;
            return publicUser;
        },
    }));
    const invalidMessageId = await request("/api/messages/mark/not-an-id", authenticatedOptions(
        bearerToken(user._id),
        { method: "PUT" },
    ));
    const invalidRecipientId = await request("/api/messages/send/not-an-id", authenticatedOptions(
        bearerToken(user._id),
        {
            method: "POST",
            body: JSON.stringify({ text: "hello", clientMessageId: "message-key-001" }),
        },
    ));
    const unexpectedField = await request(
        "/api/messages/send/222222222222222222222222",
        authenticatedOptions(bearerToken(user._id), {
            method: "POST",
            body: JSON.stringify({
                text: "hello",
                clientMessageId: "message-key-002",
                senderId: "attacker-controlled-id",
            }),
        }),
    );
    const blankMessage = await request(
        "/api/messages/send/222222222222222222222222",
        authenticatedOptions(bearerToken(user._id), {
            method: "POST",
            body: JSON.stringify({ text: "  ", clientMessageId: "message-key-003" }),
        }),
    );
    const oversizedMessage = await request(
        "/api/messages/send/222222222222222222222222",
        authenticatedOptions(bearerToken(user._id), {
            method: "POST",
            body: JSON.stringify({ text: "x".repeat(4001), clientMessageId: "message-key-004" }),
        }),
    );

    assert.equal(invalidMessageId.status, 400);
    assert.equal(invalidRecipientId.status, 400);
    assert.equal(unexpectedField.status, 400);
    assert.equal(blankMessage.status, 400);
    assert.equal(oversizedMessage.status, 400);
    assert.equal(Message.create.mock.calls.length, 0);
});

test("Redis cache read failures fall back to MongoDB without exposing the error", async () => {
    const user = makeUser();
    const messages = [{ _id: "message-1", text: "from database" }];
    User.findById.mock.mockImplementation(() => ({
        select: async () => user,
    }));
    redisClient.get.mock.mockImplementation(async () => {
        throw new Error("private redis connection detail");
    });
    redisClient.set.mock.mockImplementation(async () => {
        throw new Error("private redis write failure");
    });
    Message.find.mock.mockImplementation(async () => messages);

    const response = await request("/api/messages/222222222222222222222222", {
        headers: authenticatedOptions(bearerToken(user._id)).headers,
    });
    const payload = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(payload, { success: true, messages });
    assert.equal(redisClient.set.mock.calls.length, 1);
});

test("Redis invalidation failures do not make a persisted message appear unsent", async () => {
    const sender = makeUser();
    const message = { _id: "message-2", senderId: sender._id };
    User.findById.mock.mockImplementation(() => ({
        select: async () => sender,
    }));
    Message.findOne.mock.mockImplementation(async () => null);
    Message.create.mock.mockImplementation(async () => message);
    redisClient.del.mock.mockImplementation(async () => {
        throw new Error("private redis connection detail");
    });

    const response = await request(
        "/api/messages/send/222222222222222222222222",
        authenticatedOptions(bearerToken(sender._id), {
            method: "POST",
            body: JSON.stringify({ text: "persisted", clientMessageId: "message-key-003" }),
        }),
    );
    const payload = await response.json();

    assert.equal(response.status, 200);
    assert.equal(payload.success, true);
    assert.deepEqual(payload.newMessage, message);
    assert.equal(Message.create.mock.calls.length, 1);
    assert.equal(redisClient.del.mock.calls.length, 2);
});

test("read receipts remain successful when Redis cache invalidation fails", async () => {
    const user = makeUser();
    const message = {
        _id: "111111111111111111111111",
        senderId: "222222222222222222222222",
        receiverId: user._id,
    };
    User.findById.mock.mockImplementation(() => ({
        select: async () => {
            const { password, ...publicUser } = user;
            return publicUser;
        },
    }));
    Message.findOneAndUpdate.mock.mockImplementation(async () => message);
    redisClient.del.mock.mockImplementation(async () => {
        throw new Error("private redis connection detail");
    });

    const response = await request(
        `/api/messages/mark/${message._id}`,
        authenticatedOptions(bearerToken(user._id), { method: "PUT" }),
    );

    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
        success: true,
        message: "Message marked as seen",
    });
    assert.equal(redisClient.del.mock.calls.length, 2);
});

test("direct-message database failures return a generic response", async () => {
    const user = makeUser();
    User.findById.mock.mockImplementation(() => ({
        select: async () => user,
    }));
    Message.findOne.mock.mockImplementation(async () => {
        throw new Error("private database connection detail");
    });

    const response = await request(
        "/api/messages/send/222222222222222222222222",
        authenticatedOptions(bearerToken(user._id), {
            method: "POST",
            body: JSON.stringify({ text: "hello", clientMessageId: "message-key-005" }),
        }),
    );
    const payload = await response.json();

    assert.equal(response.status, 500);
    assert.deepEqual(payload, { success: false, message: "Error sending message" });
    assert.equal(JSON.stringify(payload).includes("private database connection detail"), false);
});

test("retries with the same direct-message ID return the stored message without duplicating it", async () => {
    const sender = makeUser();
    let storedMessage = null;
    User.findById.mock.mockImplementation(() => ({
        select: async () => sender,
    }));
    Message.findOne.mock.mockImplementation(async () => storedMessage);
    Message.create.mock.mockImplementation(async (record) => {
        storedMessage = { _id: "message-3", ...record };
        return storedMessage;
    });
    const options = authenticatedOptions(bearerToken(sender._id), {
        method: "POST",
        body: JSON.stringify({ text: "retry-safe", clientMessageId: "message-key-004" }),
    });

    const first = await request(
        "/api/messages/send/222222222222222222222222",
        options,
    );
    const retry = await request(
        "/api/messages/send/222222222222222222222222",
        options,
    );
    const conflictingRetry = await request(
        "/api/messages/send/222222222222222222222222",
        authenticatedOptions(bearerToken(sender._id), {
            method: "POST",
            body: JSON.stringify({ text: "different content", clientMessageId: "message-key-004" }),
        }),
    );
    const firstPayload = await first.json();
    const retryPayload = await retry.json();

    assert.equal(first.status, 200);
    assert.equal(retry.status, 200);
    assert.equal(firstPayload.newMessage._id, retryPayload.newMessage._id);
    assert.equal(retryPayload.duplicate, true);
    assert.equal(conflictingRetry.status, 409);
    assert.equal(Message.create.mock.calls.length, 1);
});

test("login rate limit returns 429 after repeated attempts", async () => {
    User.findOne.mock.mockImplementation(async () => null);
    const responses = [];
    for (let attempt = 0; attempt < 12; attempt += 1) {
        const response = await request("/api/auth/login", csrfRequestOptions({
            method: "POST",
            body: JSON.stringify({ email: "missing@example.com", password: "wrong" }),
        }));
        responses.push(response.status);
    }

    assert.ok(responses.includes(429));
});

test("signup rate limit returns 429 after repeated attempts", async () => {
    const responses = [];
    for (let attempt = 0; attempt < 8; attempt += 1) {
        const response = await request("/api/auth/signup", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
        });
        responses.push(response.status);
    }

    assert.ok(responses.includes(429));
});
