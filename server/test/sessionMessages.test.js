import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import express from "express";
import http from "node:http";
import jwt from "jsonwebtoken";
import { AUTH_COOKIE_NAME, CSRF_COOKIE_NAME, createCsrfToken } from "../lib/authCookies.js";
import { SessionServiceError } from "../lib/sessionErrors.js";

process.env.JWT_SECRET = "phase-three-session-message-test-secret";
process.env.NODE_ENV = "test";

const ids = {
    owner: "aaaaaaaaaaaaaaaaaaaaaaaa",
    member: "bbbbbbbbbbbbbbbbbbbbbbbb",
    removed: "cccccccccccccccccccccccc",
    outsider: "dddddddddddddddddddddddd",
    session: "111111111111111111111111",
    otherSession: "222222222222222222222222",
};
const state = {
    sessions: [],
    memberships: [],
    messages: [],
    nextId: 1,
    beforeActivityWrite: null,
};

const idString = (id) => id?.toString();
const matches = (document, filter) => Object.entries(filter).every(([key, value]) => {
    if (key === "$or") {
        return value.some((clause) => matches(document, clause));
    }
    if (value && typeof value === "object" && !(value instanceof Date)) {
        if ("$lt" in value) return document[key] < value.$lt;
        if ("$gt" in value) return document[key] > value.$gt;
        if ("$in" in value) return value.$in.some((item) => idString(item) === idString(document[key]));
    }
    return idString(document[key]) === idString(value);
});

const Session = {
    findById: mock.fn(async (sessionId) =>
        state.sessions.find((session) => idString(session._id) === idString(sessionId)) ?? null),
    findOneAndUpdate: mock.fn(async (filter, update) => {
        if (state.beforeActivityWrite) {
            const beforeWrite = state.beforeActivityWrite;
            state.beforeActivityWrite = null;
            beforeWrite();
        }
        const session = state.sessions.find((item) => matches(item, filter));
        if (!session) return null;
        for (const [key, increment] of Object.entries(update.$inc ?? {})) {
            session[key] = (session[key] ?? 0) + increment;
        }
        return session;
    }),
};
const Membership = {
    findOne: mock.fn(async (filter) =>
        state.memberships.find((membership) => matches(membership, filter)) ?? null),
    find: mock.fn((filter) => {
        const memberships = state.memberships.filter((membership) => matches(membership, filter));
        const query = {
            select: () => query,
            lean: async () => memberships,
        };
        return query;
    }),
};
const SessionMessage = {
    findOne: mock.fn(async (filter) =>
        state.messages.find((message) => matches(message, filter)) ?? null),
    create: mock.fn(async (records) => {
        const record = records[0];
        const duplicate = state.messages.find((message) => matches(message, {
            sessionId: record.sessionId,
            senderId: record.senderId,
            clientMessageId: record.clientMessageId,
        }));
        if (duplicate) {
            const error = new Error("duplicate key");
            error.code = 11000;
            throw error;
        }
        const created = {
            _id: `3333333333333333333333${String(state.nextId++).padStart(2, "0")}`,
            createdAt: new Date(),
            updatedAt: new Date(),
            ...record,
        };
        state.messages.push(created);
        return [created];
    }),
    find: mock.fn((filter) => {
        let records = state.messages.filter((message) => matches(message, filter));
        const query = {
            sort(sortOrder) {
                records = records.sort((left, right) => {
                    const dateDelta = left.createdAt - right.createdAt;
                    const idDelta = idString(left._id).localeCompare(idString(right._id));
                    return sortOrder.createdAt < 0 ? -(dateDelta || idDelta) : dateDelta || idDelta;
                });
                return query;
            },
            limit(limit) {
                records = records.slice(0, limit);
                return query;
            },
            select() {
                return query;
            },
            lean: async () => records,
        };
        return query;
    }),
};
const User = {
    findById: mock.fn((userId) => {
        const user = { _id: userId, email: `${userId}@example.com` };
        const query = Promise.resolve(user);
        query.select = async () => user;
        return query;
    }),
};

for (const [file, model] of [
    ["../models/Session.js", Session],
    ["../models/Membership.js", Membership],
    ["../models/SessionMessage.js", SessionMessage],
    ["../models/SessionInvitation.js", { findOne: mock.fn(async () => null) }],
    ["../models/AuditEvent.js", { create: mock.fn(async () => null) }],
    ["../models/User.js", User],
]) {
    mock.module(new URL(file, import.meta.url), { exports: { default: model } });
}
mock.module(new URL("../lib/sessionTransaction.js", import.meta.url), {
    exports: { withSessionTransaction: async (operation) => operation({}) },
});

const [
    { default: sessionsRoutes },
    { registerSessionSocketHandlers },
    realtime,
] = await Promise.all([
    import("../routes/sessionsRoutes.js"),
    import("../socket/sessionHandlers.js"),
    import("../lib/sessionRealtime.js"),
]);

const app = express();
app.use(express.json());
app.use("/api/sessions", sessionsRoutes);

let server;
let baseUrl;
let emitted;
let fakeIo;

const tokenFor = (userId) => jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" });
const request = (path, options = {}) => fetch(`${baseUrl}${path}`, options);
const authenticated = (userId, options = {}) => {
    const csrfToken = createCsrfToken();
    return {
        ...options,
        headers: {
            "content-type": "application/json",
            cookie: `${AUTH_COOKIE_NAME}=${tokenFor(userId)}; ${CSRF_COOKIE_NAME}=${csrfToken}`,
            "x-csrf-token": csrfToken,
            ...options.headers,
        },
    };
};
const roomName = (sessionId) => `session:${sessionId}`;

const seedSession = (sessionId, status = "ACTIVE") => {
    state.sessions.push({
        _id: sessionId,
        ownerId: ids.owner,
        status,
        activityVersion: 0,
    });
    state.memberships.push(
        { _id: `${sessionId}-owner`, sessionId, userId: ids.owner, role: "OWNER", status: "ACTIVE" },
        { _id: `${sessionId}-member`, sessionId, userId: ids.member, role: "MEMBER", status: "ACTIVE" },
    );
};

const seedMessage = (sessionId, userId, body, createdAt) => {
    const message = {
        _id: `4444444444444444444444${String(state.nextId++).padStart(2, "0")}`,
        sessionId,
        senderId: userId,
        body,
        clientMessageId: `seed-message-${state.nextId}`,
        createdAt,
        updatedAt: createdAt,
    };
    state.messages.push(message);
    return message;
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
    state.sessions.length = 0;
    state.memberships.length = 0;
    state.messages.length = 0;
    state.nextId = 1;
    state.beforeActivityWrite = null;
    for (const model of [Session, Membership, SessionMessage, User]) {
        for (const method of Object.values(model)) method.mock?.resetCalls();
    }
    emitted = [];
    fakeIo = {
        to: (rooms) => ({
            emit: (event, data) => emitted.push({ room: rooms, event, data }),
        }),
        in: (room) => ({
            fetchSockets: async () => fakeIo.sockets.filter((socket) => socket.rooms.has(room)),
            socketsLeave: async (roomToLeave) => {
                for (const socket of fakeIo.sockets) {
                    if (socket.rooms.has(room)) socket.rooms.delete(roomToLeave);
                }
            },
        }),
        sockets: [],
    };
    realtime.configureSessionRealtime(fakeIo);
});

test("authorized members can persist messages and only the verified sender is stored", async () => {
    seedSession(ids.session);
    const response = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member, {
        method: "POST",
        body: JSON.stringify({
            body: "  hello session  ",
            clientMessageId: "client-message-001",
        }),
    }));
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.message.body, "hello session");
    assert.equal(body.message.senderId, ids.member);
    assert.equal(body.message.sessionId, ids.session);
    assert.equal(state.messages.length, 1);
    assert.equal(state.messages[0].senderId, ids.member);
    assert.equal(emitted.length, 1);
    assert.equal(emitted[0].event, "session:message-created");
    assert.equal(emitted[0].data._id, body.message._id);
});

test("same client message retry returns canonical persisted data without duplicate broadcast", async () => {
    seedSession(ids.session);
    const payload = JSON.stringify({ body: "retry me", clientMessageId: "client-message-retry" });
    const first = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member, {
        method: "POST",
        body: payload,
    }));
    const retry = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member, {
        method: "POST",
        body: payload,
    }));
    const firstBody = await first.json();
    const retryBody = await retry.json();

    assert.equal(first.status, 201);
    assert.equal(retry.status, 200);
    assert.equal(retryBody.duplicate, true);
    assert.equal(retryBody.message._id, firstBody.message._id);
    assert.equal(state.messages.length, 1);
    assert.equal(emitted.length, 1);
});

test("reusing a client message ID with different body returns conflict", async () => {
    seedSession(ids.session);
    const options = (body) => authenticated(ids.member, {
        method: "POST",
        body: JSON.stringify({ body, clientMessageId: "client-message-conflict" }),
    });
    const first = await request(`/api/sessions/${ids.session}/messages`, options("original"));
    const conflict = await request(`/api/sessions/${ids.session}/messages`, options("changed"));

    assert.equal(first.status, 201);
    assert.equal(conflict.status, 409);
    assert.equal(state.messages.length, 1);
    assert.equal(emitted.length, 1);
});

test("nonmembers and removed members cannot read or send session messages", async () => {
    seedSession(ids.session);
    state.memberships.find((membership) => membership.userId === ids.member).status = "REMOVED";
    const removedRead = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member));
    const outsiderRead = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.outsider));
    const removedSend = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member, {
        method: "POST",
        body: JSON.stringify({ body: "forbidden", clientMessageId: "client-message-forbid" }),
    }));

    assert.equal(removedRead.status, 403);
    assert.equal(outsiderRead.status, 403);
    assert.equal(removedSend.status, 403);
    assert.equal(state.messages.length, 0);
});

test("ended sessions retain authorized history but reject new messages", async () => {
    seedSession(ids.session, "ENDED");
    seedMessage(ids.session, ids.owner, "historical", new Date("2026-01-01T00:00:00.000Z"));
    const history = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member));
    const send = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member, {
        method: "POST",
        body: JSON.stringify({ body: "after end", clientMessageId: "client-message-ended" }),
    }));

    assert.equal(history.status, 200);
    assert.equal((await history.json()).messages[0].body, "historical");
    assert.equal(send.status, 409);
    assert.equal(state.messages.length, 1);
});

test("message insertion rechecks active session state at its serialized write point", async () => {
    seedSession(ids.session);
    state.beforeActivityWrite = () => {
        state.sessions[0].status = "ENDED";
    };

    const response = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member, {
        method: "POST",
        body: JSON.stringify({ body: "race message", clientMessageId: "client-message-race" }),
    }));

    assert.equal(response.status, 409);
    assert.equal(state.messages.length, 0);
    assert.equal(emitted.length, 0);
});

test("session message broadcasts target only users with active membership, not stale session-room sockets", async () => {
    seedSession(ids.session);
    state.memberships.find((membership) => membership.userId === ids.member).status = "REMOVED";

    await realtime.emitPersistedSessionMessage(ids.session, { _id: "persisted-message" });

    assert.equal(emitted.length, 1);
    assert.deepEqual(emitted[0].room, [`user:${ids.owner}`]);
    assert.equal(emitted[0].room.includes(`user:${ids.member}`), false);
    assert.equal(emitted[0].event, "session:message-created");
});

test("cursor pagination is stable, bounded, and returns messages chronologically", async () => {
    seedSession(ids.session);
    for (let index = 1; index <= 5; index += 1) {
        seedMessage(ids.session, ids.owner, `message-${index}`, new Date(`2026-01-0${index}T00:00:00.000Z`));
    }
    const first = await request(
        `/api/sessions/${ids.session}/messages?limit=2`,
        authenticated(ids.member),
    );
    const firstBody = await first.json();
    const second = await request(
        `/api/sessions/${ids.session}/messages?limit=2&cursor=${encodeURIComponent(firstBody.page.nextCursor)}`,
        authenticated(ids.member),
    );
    const secondBody = await second.json();
    const invalidLimit = await request(
        `/api/sessions/${ids.session}/messages?limit=1000`,
        authenticated(ids.member),
    );
    const invalidCursor = await request(
        `/api/sessions/${ids.session}/messages?cursor=not-a-cursor`,
        authenticated(ids.member),
    );

    assert.equal(first.status, 200);
    assert.deepEqual(firstBody.messages.map((message) => message.body), ["message-4", "message-5"]);
    assert.equal(firstBody.page.hasMore, true);
    assert.deepEqual(secondBody.messages.map((message) => message.body), ["message-2", "message-3"]);
    assert.equal(invalidLimit.status, 400);
    assert.equal(invalidCursor.status, 400);
});

test("after cursor retrieves every missed message in stable chronological batches", async () => {
    seedSession(ids.session);
    seedMessage(ids.session, ids.owner, "first", new Date("2026-01-01T00:00:00.000Z"));
    seedMessage(ids.session, ids.owner, "second", new Date("2026-01-02T00:00:00.000Z"));
    const initial = await request(`/api/sessions/${ids.session}/messages?limit=1`, authenticated(ids.member));
    const initialBody = await initial.json();
    seedMessage(ids.session, ids.owner, "third", new Date("2026-01-03T00:00:00.000Z"));
    seedMessage(ids.session, ids.owner, "fourth", new Date("2026-01-04T00:00:00.000Z"));
    const missed = await request(
        `/api/sessions/${ids.session}/messages?limit=1&after=${encodeURIComponent(initialBody.latestCursor)}`,
        authenticated(ids.member),
    );
    const missedBody = await missed.json();
    const remaining = await request(
        `/api/sessions/${ids.session}/messages?limit=1&after=${encodeURIComponent(missedBody.page.nextCursor)}`,
        authenticated(ids.member),
    );
    const remainingBody = await remaining.json();

    assert.equal(initialBody.messages[0].body, "second");
    assert.equal(missed.status, 200);
    assert.equal(missedBody.messages[0].body, "third");
    assert.equal(missedBody.page.hasMore, true);
    assert.equal(remainingBody.messages[0].body, "fourth");
    assert.equal(remainingBody.page.hasMore, false);
});

test("session IDs isolate history, and payloads cannot spoof identity or timestamps", async () => {
    seedSession(ids.session);
    seedSession(ids.otherSession);
    seedMessage(ids.session, ids.owner, "session a", new Date());
    seedMessage(ids.otherSession, ids.owner, "session b", new Date());
    const readA = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member));
    const spoofed = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member, {
        method: "POST",
        body: JSON.stringify({
            body: "spoof",
            clientMessageId: "client-message-spoof",
            senderId: ids.owner,
            createdAt: "2000-01-01T00:00:00.000Z",
        }),
    }));

    assert.deepEqual((await readA.json()).messages.map((message) => message.body), ["session a"]);
    assert.equal(spoofed.status, 400);
    assert.equal(state.messages.length, 2);
});

test("message writes require CSRF and reject blank, oversized, or malformed messages", async () => {
    seedSession(ids.session);
    const noCsrf = await request(`/api/sessions/${ids.session}/messages`, {
        method: "POST",
        headers: {
            cookie: `${AUTH_COOKIE_NAME}=${tokenFor(ids.member)}`,
            "content-type": "application/json",
        },
        body: JSON.stringify({ body: "no csrf", clientMessageId: "client-message-no-csrf" }),
    });
    const blank = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member, {
        method: "POST",
        body: JSON.stringify({ body: "   ", clientMessageId: "client-message-blank" }),
    }));
    const long = await request(`/api/sessions/${ids.session}/messages`, authenticated(ids.member, {
        method: "POST",
        body: JSON.stringify({ body: "x".repeat(4001), clientMessageId: "client-message-long" }),
    }));

    assert.equal(noCsrf.status, 403);
    assert.equal(blank.status, 400);
    assert.equal(long.status, 400);
});

test("socket subscription validates IDs and active membership before joining a session room", async () => {
    seedSession(ids.session);
    const makeSocket = (userId) => {
        const handlers = new Map();
        const socket = {
            data: { userId },
            rooms: new Set([`user:${userId}`]),
            emitted: [],
            on: (event, handler) => handlers.set(event, handler),
            emit: (event, data) => socket.emitted.push({ event, data }),
            join: async (room) => socket.rooms.add(room),
            leave: async (room) => socket.rooms.delete(room),
            handlers,
        };
        fakeIo.sockets.push(socket);
        return socket;
    };
    const memberSocket = makeSocket(ids.member);
    memberSocket.rooms.add(roomName(ids.otherSession));
    registerSessionSocketHandlers(fakeIo, memberSocket);
    const subscribe = memberSocket.handlers.get("session:subscribe");
    const accepted = await new Promise((resolve) => {
        subscribe({ sessionId: ids.session, room: "user:arbitrary" }, resolve);
    });

    assert.deepEqual(accepted, { success: true, sessionId: ids.session });
    assert.equal(memberSocket.rooms.has(roomName(ids.session)), true);
    assert.ok(emitted.some((event) => event.event === "session:presence"));

    state.memberships.find((membership) => membership.userId === ids.member).status = "REMOVED";
    const denied = await new Promise((resolve) => {
        subscribe({ sessionId: ids.session }, resolve);
    });
    assert.equal(denied.success, false);
    assert.equal(memberSocket.rooms.has(roomName(ids.session)), false);
    await realtime.removeSessionMemberSockets(ids.session, ids.member);
    assert.equal(memberSocket.rooms.has(roomName(ids.session)), false);
    assert.equal(memberSocket.rooms.has(roomName(ids.otherSession)), true);
});

test("revoked socket subscription is revalidated and cleaned up after its room join", async () => {
    seedSession(ids.session);
    const handlers = new Map();
    const socket = {
        data: { userId: ids.member, sessionRooms: new Set() },
        rooms: new Set([`user:${ids.member}`]),
        emitted: [],
        on: (event, handler) => handlers.set(event, handler),
        emit: (event, data) => socket.emitted.push({ event, data }),
        join: async (room) => {
            socket.rooms.add(room);
            state.memberships.find((membership) => membership.userId === ids.member).status = "REMOVED";
            await realtime.removeSessionMemberSockets(ids.session, ids.member);
        },
        leave: async (room) => socket.rooms.delete(room),
    };
    fakeIo.sockets.push(socket);
    registerSessionSocketHandlers(fakeIo, socket);

    const result = await new Promise((resolve) => {
        handlers.get("session:subscribe")({ sessionId: ids.session }, resolve);
    });

    assert.equal(result.success, false);
    assert.equal(socket.rooms.has(roomName(ids.session)), false);
    assert.equal(socket.data.sessionRooms.has(ids.session), false);
});

test("socket room subscription rejects invalid IDs and ended sessions", async () => {
    seedSession(ids.session, "ENDED");
    const handlers = new Map();
    const socket = {
        data: { userId: ids.member },
        rooms: new Set(),
        emitted: [],
        on: (event, handler) => handlers.set(event, handler),
        emit: (event, data) => socket.emitted.push({ event, data }),
        join: async (room) => socket.rooms.add(room),
        leave: async (room) => socket.rooms.delete(room),
    };
    registerSessionSocketHandlers(fakeIo, socket);
    const subscribe = handlers.get("session:subscribe");
    const invalid = await new Promise((resolve) => {
        subscribe({ sessionId: "invalid" }, resolve);
    });
    const ended = await new Promise((resolve) => {
        subscribe({ sessionId: ids.session }, resolve);
    });

    assert.equal(invalid.success, false);
    assert.equal(ended.success, false);
    assert.equal(socket.rooms.size, 0);
    assert.ok(socket.emitted.some((event) => event.event === "session:error"));
});

test("socket sender has no client event for direct session message creation", async () => {
    seedSession(ids.session);
    const handlers = new Map();
    const socket = {
        data: { userId: ids.member },
        on: (event, handler) => handlers.set(event, handler),
        emit: mock.fn(),
        join: async () => {},
        leave: async () => {},
    };
    registerSessionSocketHandlers(fakeIo, socket);
    assert.equal(handlers.has("session:message"), false);
    assert.equal(handlers.has("session:subscribe"), true);
    assert.equal(handlers.has("session:unsubscribe"), true);
});
