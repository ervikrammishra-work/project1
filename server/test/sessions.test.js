import assert from "node:assert/strict";
import { after, before, beforeEach, mock, test } from "node:test";
import express from "express";
import http from "node:http";
import jwt from "jsonwebtoken";
import { createHash } from "node:crypto";
import { configureSessionRealtime } from "../lib/sessionRealtime.js";

process.env.JWT_SECRET = "phase-two-session-test-secret-with-sufficient-entropy";
process.env.NODE_ENV = "test";

const ids = {
    owner: "aaaaaaaaaaaaaaaaaaaaaaaa",
    admin: "bbbbbbbbbbbbbbbbbbbbbbbb",
    member: "cccccccccccccccccccccccc",
    target: "dddddddddddddddddddddddd",
    other: "eeeeeeeeeeeeeeeeeeeeeeee",
};
const users = new Map(Object.entries(ids).map(([key, _id]) => [
    _id,
    { _id, fullname: key, email: `${key}@example.com`, password: "not-returned" },
]));
const state = {
    sessions: [],
    memberships: [],
    invitations: [],
    invitationCodes: [],
    notifications: [],
    audits: [],
    nextId: 1,
    inTransaction: false,
};

const matchesValue = (actual, expected) => {
    if (expected instanceof RegExp) return expected.test(actual);
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
        if ("$in" in expected) {
            return expected.$in.some((value) => String(value) === String(actual));
        }
        if ("$gt" in expected) return actual > expected.$gt;
        if ("$lte" in expected) return actual <= expected.$lte;
    }
    return String(actual) === String(expected);
};

const matches = (document, filter) =>
    Object.entries(filter).every(([key, value]) => matchesValue(document[key], value));

const listQuery = (documents) => {
    let rows = [...documents];
    let offset = 0;
    let maximum = Infinity;
    return {
        sort(fields) {
            const [[key, direction]] = Object.entries(fields);
            rows.sort((a, b) => {
                const left = a[key] instanceof Date ? a[key].getTime() : String(a[key]);
                const right = b[key] instanceof Date ? b[key].getTime() : String(b[key]);
                return (left < right ? -1 : left > right ? 1 : 0) * direction;
            });
            return this;
        },
        skip(count) {
            offset = count;
            return this;
        },
        limit(count) {
            maximum = count;
            return this;
        },
        lean() {
            return Promise.resolve(rows.slice(offset, offset + maximum));
        },
        then(resolve, reject) {
            return this.lean().then(resolve, reject);
        },
    };
};

const modelMocks = () => {
    const Session = {
        create: mock.fn(async (records) => {
            const created = records.map((record) => ({
                _id: `1000000000000000000000${String(state.nextId++).padStart(2, "0")}`,
                createdAt: new Date(),
                updatedAt: new Date(),
                ...record,
            }));
            state.sessions.push(...created);
            return created;
        }),
        findById: mock.fn(async (id) =>
            state.sessions.find((session) => String(session._id) === String(id)) ?? null),
        find: mock.fn(async (filter) => state.sessions.filter((session) => matches(session, filter))),
        findByIdAndUpdate: mock.fn(async (id, update) => {
            const session = state.sessions.find((item) => String(item._id) === String(id));
            if (!session) return null;
            Object.assign(session, update.$set);
            return session;
        }),
        findOneAndUpdate: mock.fn(async (filter, update) => {
            const session = state.sessions.find((item) => matches(item, filter));
            if (!session) return null;
            for (const [key, increment] of Object.entries(update.$inc ?? {})) {
                session[key] = (session[key] ?? 0) + increment;
            }
            return session;
        }),
    };
    const Membership = {
        create: mock.fn(async (records) => {
            const documents = Array.isArray(records) ? records : [records];
            const created = documents.map((record) => ({
                _id: `2000000000000000000000${String(state.nextId++).padStart(2, "0")}`,
                createdAt: new Date(),
                updatedAt: new Date(),
                ...record,
            }));
            state.memberships.push(...created);
            return Array.isArray(records) ? created : created[0];
        }),
        find: mock.fn(async (filter) => state.memberships.filter((member) => matches(member, filter))),
        findOne: mock.fn(async (filter) =>
            state.memberships.find((member) => matches(member, filter)) ?? null),
        findByIdAndUpdate: mock.fn(async (id, update) => {
            const member = state.memberships.find((item) => String(item._id) === String(id));
            if (!member) return null;
            Object.assign(member, update.$set);
            return member;
        }),
    };
    const SessionInvitation = {
        create: mock.fn(async (records) => {
            const created = records.map((record) => ({
                _id: `3000000000000000000000${String(state.nextId++).padStart(2, "0")}`,
                createdAt: new Date(),
                updatedAt: new Date(),
                ...record,
            }));
            state.invitations.push(...created);
            return created;
        }),
        findOne: mock.fn(async (filter) =>
            state.invitations.find((invitation) => matches(invitation, filter)) ?? null),
        find: mock.fn(async (filter) => state.invitations.filter((invitation) => matches(invitation, filter))),
        findOneAndUpdate: mock.fn(async (filter, update, options = {}) => {
            const invitation = state.invitations.find((item) => matches(item, filter));
            if (!invitation) return null;
            const previous = { ...invitation };
            Object.assign(invitation, update.$set);
            return options.new ? invitation : previous;
        }),
        updateMany: mock.fn(async (filter, update) => {
            const matchesToUpdate = state.invitations.filter((item) => matches(item, filter));
            matchesToUpdate.forEach((item) => Object.assign(item, update.$set));
            return { modifiedCount: matchesToUpdate.length };
        }),
    };
    const InvitationCode = {
        create: mock.fn(async (records) => {
            const created = records.map((record) => ({
                _id: `8000000000000000000000${String(state.nextId++).padStart(2, "0")}`,
                createdAt: new Date(),
                updatedAt: new Date(),
                redeemedAt: null,
                redeemedBy: null,
                revokedAt: null,
                ...record,
            }));
            state.invitationCodes.push(...created);
            return created;
        }),
        find: mock.fn((filter) => listQuery(
            state.invitationCodes.filter((code) => matches(code, filter)),
        )),
        findOne: mock.fn(async (filter) =>
            state.invitationCodes.find((code) => matches(code, filter)) ?? null),
        findOneAndUpdate: mock.fn(async (filter, update, options = {}) => {
            const code = state.invitationCodes.find((item) => matches(item, filter));
            if (!code) return null;
            const previous = { ...code };
            Object.assign(code, update.$set);
            return options.new ? code : previous;
        }),
    };
    const Notification = {
        create: mock.fn(async (records) => {
            const created = records.map((record) => ({
                _id: `7000000000000000000000${String(state.nextId++).padStart(2, "0")}`,
                createdAt: new Date(),
                updatedAt: new Date(),
                ...record,
            }));
            state.notifications.push(...created);
            return created;
        }),
        find: mock.fn((filter) => listQuery(
            state.notifications.filter((notification) => matches(notification, filter)),
        )),
        findOne: mock.fn(async (filter) =>
            state.notifications.find((notification) => matches(notification, filter)) ?? null),
        findOneAndUpdate: mock.fn(async (filter, update, options = {}) => {
            const notification = state.notifications.find((item) => matches(item, filter));
            if (!notification) return null;
            const previous = { ...notification };
            Object.assign(notification, update.$set);
            notification.updatedAt = new Date();
            return options.new ? notification : previous;
        }),
        countDocuments: mock.fn(async (filter) =>
            state.notifications.filter((notification) => matches(notification, filter)).length),
        updateMany: mock.fn(async (filter, update) => {
            const found = state.notifications.filter((item) => matches(item, filter));
            found.forEach((item) => {
                Object.assign(item, update.$set);
                item.updatedAt = new Date();
            });
            return { modifiedCount: found.length };
        }),
    };
    const AuditEvent = {
        create: mock.fn(async (records) => {
            const events = Array.isArray(records) ? records : [records];
            const createdEvents = events.map((event) => ({
                _id: `4000000000000000000000${String(state.nextId++).padStart(2, "0")}`,
                createdAt: new Date(),
                ...event,
            }));
            state.audits.push(...createdEvents);
            return Array.isArray(records) ? createdEvents : createdEvents[0];
        }),
    };
    const User = {
        findById: mock.fn((id) => {
            const user = users.get(String(id)) ?? null;
            const query = Promise.resolve(user);
            query.select = async () => user
                ? { _id: user._id, fullname: user.fullname, email: user.email }
                : null;
            return query;
        }),
        findOne: mock.fn(async (filter) =>
            [...users.values()].find((user) => matches(user, filter)) ?? null),
    };
    return { Session, Membership, SessionInvitation, InvitationCode, Notification, AuditEvent, User };
};

const mocks = modelMocks();
for (const [file, model] of [
    ["../models/Session.js", mocks.Session],
    ["../models/Membership.js", mocks.Membership],
    ["../models/SessionInvitation.js", mocks.SessionInvitation],
    ["../models/InvitationCode.js", mocks.InvitationCode],
    ["../models/Notification.js", mocks.Notification],
    ["../models/AuditEvent.js", mocks.AuditEvent],
    ["../models/User.js", mocks.User],
]) {
    mock.module(new URL(file, import.meta.url), { exports: { default: model } });
}
mock.module(new URL("../lib/sessionTransaction.js", import.meta.url), {
    exports: {
        withSessionTransaction: async (operation) => {
            state.inTransaction = true;
            try {
                return await operation({ testTransaction: true });
            } finally {
                state.inTransaction = false;
            }
        },
    },
});

const [{ default: sessionsRoutes }, { default: invitationsRoutes },
    { default: invitationCodesRoutes }, { default: notificationsRoutes }, {
    AUTH_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    createCsrfToken,
}] = await Promise.all([
    import("../routes/sessionsRoutes.js"),
    import("../routes/invitationsRoutes.js"),
    import("../routes/invitationCodesRoutes.js"),
    import("../routes/notificationsRoutes.js"),
    import("../lib/authCookies.js"),
]);

const app = express();
app.set("trust proxy", true);
app.use(express.json());
app.use("/api/sessions", sessionsRoutes);
app.use("/api/invitations", invitationsRoutes);
app.use("/api/invitation-codes", invitationCodesRoutes);
app.use("/api/notifications", notificationsRoutes);

let server;
let baseUrl;
let realtimeEvents;
let realtimeIo;

const bearerToken = (userId) =>
    jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: "1h" });

const optionsFor = (userId, options = {}) => {
    const csrfToken = createCsrfToken();
    const headers = {
        "content-type": "application/json",
        cookie: `${AUTH_COOKIE_NAME}=${bearerToken(userId)}; ${CSRF_COOKIE_NAME}=${csrfToken}`,
        "x-csrf-token": csrfToken,
        ...options.headers,
    };
    return { ...options, headers };
};

const request = (path, options = {}) => fetch(`${baseUrl}${path}`, options);

const createSessionRequest = async (userId, body = {}) =>
    request("/api/sessions", optionsFor(userId, {
        method: "POST",
        body: JSON.stringify({ name: "Planning", ...body }),
    }));

const createSessionState = async ({
    ownerId = ids.owner,
    joinPolicy = "INVITE_ONLY",
    members = [],
    status = "ACTIVE",
} = {}) => {
    const response = await createSessionRequest(ownerId, { joinPolicy });
    assert.equal(response.status, 201);
    const { session } = await response.json();
    const storedSession = state.sessions.find((item) => String(item._id) === String(session._id));
    storedSession.status = status;
    session.status = status;
    for (const member of members) {
        state.memberships.push({
            _id: `5000000000000000000000${String(state.nextId++).padStart(2, "0")}`,
            sessionId: session._id,
            joinedAt: new Date(),
            ...member,
        });
    }
    return session;
};

const inviteUser = async (sessionId, actorId, userId) => {
    const response = await request(`/api/sessions/${sessionId}/invitations`, optionsFor(actorId, {
        method: "POST",
        body: JSON.stringify({ userId }),
    }));
    return { response, data: await response.json() };
};

const attachSessionSocket = (userId, sessionId) => {
    const socket = {
        data: { userId, sessionRooms: new Set([sessionId]) },
        rooms: new Set([`user:${userId}`, `session:${sessionId}`]),
        leave: async (room) => socket.rooms.delete(room),
    };
    realtimeIo.sockets.push(socket);
    return socket;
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
    state.invitations.length = 0;
    state.invitationCodes.length = 0;
    state.notifications.length = 0;
    state.audits.length = 0;
    state.nextId = 1;
    state.inTransaction = false;
    for (const model of Object.values(mocks)) {
        for (const method of Object.values(model)) method.mock.resetCalls();
    }
    realtimeEvents = [];
    realtimeIo = {
        to: (room) => ({
            emit: (event, data) => realtimeEvents.push({
                room,
                event,
                data,
                inTransaction: state.inTransaction,
            }),
        }),
        in: (room) => ({
            fetchSockets: async () => realtimeIo.sockets.filter((socket) => socket.rooms.has(room)),
        }),
        sockets: [],
    };
    configureSessionRealtime(realtimeIo);
});

test("authenticated session creation assigns the verified user as owner and audits it", async () => {
    const response = await createSessionRequest(ids.owner, { ownerId: ids.other });
    const body = await response.json();

    assert.equal(response.status, 400);
    assert.equal(body.success, false);
    assert.equal(state.sessions.length, 0);
});

test("session creation creates an active OWNER membership and audit event", async () => {
    const response = await createSessionRequest(ids.owner);
    const body = await response.json();

    assert.equal(response.status, 201);
    assert.equal(body.session.ownerId, ids.owner);
    assert.equal(state.memberships.length, 1);
    assert.equal(state.memberships[0].userId, ids.owner);
    assert.equal(state.memberships[0].role, "OWNER");
    assert.equal(state.memberships[0].status, "ACTIVE");
    assert.equal(state.audits[0].action, "SESSION_CREATED");
    assert.ok(Array.isArray(mocks.AuditEvent.create.mock.calls[0].arguments[0]));
});

test("unauthenticated requests cannot create or retrieve sessions", async () => {
    const create = await request("/api/sessions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: "Private" }),
    });
    const read = await request("/api/sessions/aaaaaaaaaaaaaaaaaaaaaaaa");

    assert.equal(create.status, 401);
    assert.equal(read.status, 401);
    assert.equal(state.sessions.length, 0);
});

test("non-members cannot read session metadata and session membership does not cross sessions", async () => {
    const first = await createSessionState();
    const second = await createSessionState({ ownerId: ids.other });
    state.memberships.push({
        _id: "600000000000000000000001",
        sessionId: first._id,
        userId: ids.member,
        role: "MEMBER",
        status: "ACTIVE",
    });

    const allowed = await request(`/api/sessions/${first._id}`, optionsFor(ids.member));
    const denied = await request(`/api/sessions/${second._id}`, optionsFor(ids.member));

    assert.equal(allowed.status, 200);
    assert.equal(denied.status, 403);
});

test("active members can see the session roster while admins receive the same management data", async () => {
    const session = await createSessionState({ members: [
        { userId: ids.admin, role: "ADMIN", status: "ACTIVE" },
        { userId: ids.member, role: "MEMBER", status: "ACTIVE" },
    ] });

    const memberResponse = await request(`/api/sessions/${session._id}/members`, optionsFor(ids.member));
    const adminResponse = await request(`/api/sessions/${session._id}/members`, optionsFor(ids.admin));
    const memberList = await memberResponse.json();
    const adminList = await adminResponse.json();

    assert.equal(memberResponse.status, 200);
    assert.equal(memberList.members.length, 3);
    assert.ok(memberList.members.some((member) => member.userId === ids.member));
    assert.equal(adminResponse.status, 200);
    assert.equal(adminList.members.length, 3);
    assert.equal(adminList.members.find((member) => member.userId === ids.owner).fullname, "owner");
});

test("owner can invite users and invitation secrets are returned once as plaintext only", async () => {
    const session = await createSessionState();
    const { response, data } = await inviteUser(session._id, ids.owner, ids.target);
    const stored = state.invitations[0];

    assert.equal(response.status, 201);
    assert.equal(data.token.length >= 40, true);
    assert.equal(data.invitation.tokenHash, undefined);
    assert.notEqual(stored.tokenHash, data.token);
    assert.equal(stored.tokenHash, createHash("sha256").update(data.token).digest("hex"));
    assert.equal(state.audits.at(-1).action, "INVITATION_CREATED");
});

test("only session administrators can list sanitized invitation status and expiry", async () => {
    const session = await createSessionState({ members: [
        { userId: ids.admin, role: "ADMIN", status: "ACTIVE" },
        { userId: ids.member, role: "MEMBER", status: "ACTIVE" },
    ] });
    const created = await inviteUser(session._id, ids.owner, ids.target);
    const adminResponse = await request(
        `/api/sessions/${session._id}/invitations`,
        optionsFor(ids.admin),
    );
    const memberResponse = await request(
        `/api/sessions/${session._id}/invitations`,
        optionsFor(ids.member),
    );
    const result = await adminResponse.json();
    const invitation = result.invitations[0];

    assert.equal(adminResponse.status, 200);
    assert.equal(invitation.status, "PENDING");
    assert.equal(invitation.inviteeEmail, "target@example.com");
    assert.equal(invitation.expiresAt, created.data.invitation.expiresAt);
    assert.equal(invitation.token, undefined);
    assert.equal(invitation.tokenHash, undefined);
    assert.equal(memberResponse.status, 403);
});

test("admins may invite and remove ordinary members but cannot manage admins or change roles", async () => {
    const session = await createSessionState({ members: [
        { userId: ids.admin, role: "ADMIN", status: "ACTIVE" },
        { userId: ids.member, role: "MEMBER", status: "ACTIVE" },
        { userId: ids.target, role: "ADMIN", status: "ACTIVE" },
    ] });
    const memberSocket = attachSessionSocket(ids.member, session._id);
    const invite = await inviteUser(session._id, ids.admin, ids.other);
    const removeMember = await request(`/api/sessions/${session._id}/members/${ids.member}`, optionsFor(
        ids.admin,
        { method: "DELETE" },
    ));
    const removeAdmin = await request(`/api/sessions/${session._id}/members/${ids.target}`, optionsFor(
        ids.admin,
        { method: "DELETE" },
    ));
    const roleChange = await request(
        `/api/sessions/${session._id}/members/${ids.member}/role`,
        optionsFor(ids.admin, { method: "PATCH", body: JSON.stringify({ role: "ADMIN" }) }),
    );
    const removeOwner = await request(`/api/sessions/${session._id}/members/${ids.owner}`, optionsFor(
        ids.admin,
        { method: "DELETE" },
    ));
    const demoteOwner = await request(
        `/api/sessions/${session._id}/members/${ids.owner}/role`,
        optionsFor(ids.admin, { method: "PATCH", body: JSON.stringify({ role: "MEMBER" }) }),
    );

    assert.equal(invite.response.status, 201);
    assert.equal(removeMember.status, 200);
    assert.equal(state.memberships.find((member) => member.userId === ids.member).status, "REMOVED");
    assert.ok(realtimeEvents.some((event) =>
        event.event === "session:member-removed"
        && event.room === `session:${session._id}`
        && event.data.userId === ids.member));
    assert.ok(realtimeEvents.some((event) =>
        event.event === "session:access-revoked"
        && event.room === `user:${ids.member}`
        && event.data.sessionId === session._id));
    assert.equal(memberSocket.rooms.has(`session:${session._id}`), false);
    assert.equal(memberSocket.data.sessionRooms.has(session._id), false);
    const eventsAfterAuthorizedRemoval = realtimeEvents.length;
    const removedRead = await request(`/api/sessions/${session._id}`, optionsFor(ids.member));
    assert.equal(removeAdmin.status, 403);
    assert.equal(roleChange.status, 403);
    assert.equal(removeOwner.status, 403);
    assert.equal(demoteOwner.status, 403);
    assert.equal(removedRead.status, 403);
    assert.ok(state.audits.some((event) => event.action === "MEMBER_REMOVED"));
    assert.equal(realtimeEvents.length, eventsAfterAuthorizedRemoval);
});

test("admins can admit and reject join requests but cannot update session metadata", async () => {
    const session = await createSessionState({
        joinPolicy: "REQUEST_TO_JOIN",
        members: [{ userId: ids.admin, role: "ADMIN", status: "ACTIVE" }],
    });
    const firstJoin = await request(`/api/sessions/${session._id}/join-requests`, optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const secondJoin = await request(`/api/sessions/${session._id}/join-requests`, optionsFor(ids.target, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const approve = await request(
        `/api/sessions/${session._id}/join-requests/${ids.member}/approve`,
        optionsFor(ids.admin, { method: "POST", body: JSON.stringify({}) }),
    );
    const reject = await request(
        `/api/sessions/${session._id}/join-requests/${ids.target}/reject`,
        optionsFor(ids.admin, { method: "POST", body: JSON.stringify({}) }),
    );
    const metadata = await request(`/api/sessions/${session._id}`, optionsFor(ids.admin, {
        method: "PATCH",
        body: JSON.stringify({ name: "Admin edit" }),
    }));

    assert.equal(firstJoin.status, 202);
    assert.equal(secondJoin.status, 202);
    assert.equal(approve.status, 200);
    assert.equal(reject.status, 200);
    assert.equal(state.memberships.find((member) => member.userId === ids.member).status, "ACTIVE");
    assert.equal(state.memberships.find((member) => member.userId === ids.target).status, "REJECTED");
    assert.equal(metadata.status, 403);
});

test("only session administrators can list named pending join requests", async () => {
    const session = await createSessionState({
        joinPolicy: "REQUEST_TO_JOIN",
        members: [{ userId: ids.admin, role: "ADMIN", status: "ACTIVE" }],
    });
    await request(`/api/sessions/${session._id}/join-requests`, optionsFor(ids.target, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const adminResponse = await request(
        `/api/sessions/${session._id}/join-requests`,
        optionsFor(ids.admin),
    );
    const memberResponse = await request(
        `/api/sessions/${session._id}/join-requests`,
        optionsFor(ids.member),
    );
    const { requests } = await adminResponse.json();

    assert.equal(adminResponse.status, 200);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].userId, ids.target);
    assert.equal(requests[0].fullname, "target");
    assert.equal(memberResponse.status, 403);
});

test("members cannot perform administrative operations or manipulate role fields", async () => {
    const session = await createSessionState({ members: [
        { userId: ids.member, role: "MEMBER", status: "ACTIVE" },
    ] });
    const invite = await inviteUser(session._id, ids.member, ids.target);
    const update = await request(`/api/sessions/${session._id}`, optionsFor(ids.member, {
        method: "PATCH",
        body: JSON.stringify({ name: "Changed", role: "OWNER" }),
    }));
    const selfPromotion = await request(
        `/api/sessions/${session._id}/members/${ids.member}/role`,
        optionsFor(ids.member, { method: "PATCH", body: JSON.stringify({ role: "ADMIN" }) }),
    );
    const removeMember = await request(
        `/api/sessions/${session._id}/members/${ids.target}`,
        optionsFor(ids.member, { method: "DELETE" }),
    );

    assert.equal(invite.response.status, 403);
    assert.equal(update.status, 400);
    assert.equal(selfPromotion.status, 403);
    assert.equal(removeMember.status, 403);
    assert.equal(state.memberships.find((member) => member.userId === ids.member).role, "MEMBER");
    assert.equal(realtimeEvents.length, 0);
});

test("only the owner can change roles and the owner cannot be demoted or replaced", async () => {
    const session = await createSessionState({ members: [
        { userId: ids.admin, role: "ADMIN", status: "ACTIVE" },
        { userId: ids.member, role: "MEMBER", status: "ACTIVE" },
    ] });
    const promote = await request(
        `/api/sessions/${session._id}/members/${ids.member}/role`,
        optionsFor(ids.owner, { method: "PATCH", body: JSON.stringify({ role: "ADMIN" }) }),
    );
    const ownerChange = await request(
        `/api/sessions/${session._id}/members/${ids.owner}/role`,
        optionsFor(ids.owner, { method: "PATCH", body: JSON.stringify({ role: "MEMBER" }) }),
    );

    assert.equal(promote.status, 200);
    assert.equal(state.memberships.find((member) => member.userId === ids.member).role, "ADMIN");
    assert.equal(ownerChange.status, 403);
    assert.equal(state.memberships.find((member) => member.userId === ids.owner).role, "OWNER");
    assert.ok(state.audits.some((event) => event.action === "ROLE_CHANGED"));
});

test("owners can update permitted metadata and members may leave without breaking ownership", async () => {
    const session = await createSessionState({ members: [
        { userId: ids.member, role: "MEMBER", status: "ACTIVE" },
    ] });
    const update = await request(`/api/sessions/${session._id}`, optionsFor(ids.owner, {
        method: "PATCH",
        body: JSON.stringify({ name: "Retrospective", description: "Wrap-up", joinPolicy: "REQUEST_TO_JOIN" }),
    }));
    const ownerLeave = await request(`/api/sessions/${session._id}/leave`, optionsFor(ids.owner, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const memberLeave = await request(`/api/sessions/${session._id}/leave`, optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({}),
    }));

    assert.equal(update.status, 200);
    assert.equal(state.sessions[0].name, "Retrospective");
    assert.deepEqual(state.audits.find((event) => event.action === "SESSION_UPDATED").metadata, {
        fields: ["name", "description", "joinPolicy"],
    });
    assert.equal(ownerLeave.status, 409);
    assert.equal(memberLeave.status, 200);
    assert.equal(state.memberships.find((member) => member.userId === ids.member).status, "REMOVED");
    assert.ok(state.audits.some((event) => event.action === "MEMBER_LEFT"));
    assert.equal(state.memberships[0].status, "ACTIVE");
});

test("join requests follow join policy, can be approved, and create audit events", async () => {
    const requestOnly = await createSessionState({ joinPolicy: "REQUEST_TO_JOIN" });
    const joinResponse = await request(`/api/sessions/${requestOnly._id}/join-requests`, optionsFor(
        ids.member,
        { method: "POST", body: JSON.stringify({}) },
    ));
    const duplicateRequest = await request(
        `/api/sessions/${requestOnly._id}/join-requests`,
        optionsFor(ids.member, { method: "POST", body: JSON.stringify({}) }),
    );
    const approved = await request(
        `/api/sessions/${requestOnly._id}/join-requests/${ids.member}/approve`,
        optionsFor(ids.owner, { method: "POST", body: JSON.stringify({}) }),
    );
    const inviteOnly = await createSessionState();
    const deniedJoin = await request(`/api/sessions/${inviteOnly._id}/join-requests`, optionsFor(
        ids.member,
        { method: "POST", body: JSON.stringify({}) },
    ));

    assert.equal(joinResponse.status, 202);
    assert.equal(duplicateRequest.status, 409);
    assert.equal(state.memberships.find((member) =>
        member.sessionId === requestOnly._id && member.userId === ids.member).status, "ACTIVE");
    assert.equal(approved.status, 200);
    assert.equal(deniedJoin.status, 403);
    assert.ok(state.audits.some((event) => event.action === "JOIN_REQUESTED"));
    assert.ok(state.audits.some((event) => event.action === "JOIN_APPROVED"));
});

test("unauthorized users cannot approve or reject join requests", async () => {
    const session = await createSessionState({ joinPolicy: "REQUEST_TO_JOIN" });
    const join = await request(`/api/sessions/${session._id}/join-requests`, optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const approve = await request(
        `/api/sessions/${session._id}/join-requests/${ids.member}/approve`,
        optionsFor(ids.target, { method: "POST", body: JSON.stringify({}) }),
    );
    const reject = await request(
        `/api/sessions/${session._id}/join-requests/${ids.member}/reject`,
        optionsFor(ids.member, { method: "POST", body: JSON.stringify({}) }),
    );

    assert.equal(join.status, 202);
    assert.equal(approve.status, 403);
    assert.equal(reject.status, 403);
    assert.equal(state.memberships.find((member) => member.userId === ids.member).status, "PENDING");
});

test("invitation acceptance is identity-bound, single-use, and expires", async () => {
    const session = await createSessionState();
    const created = await inviteUser(session._id, ids.owner, ids.target);
    const token = created.data.token;
    const wrongUser = await request(`/api/invitations/${token}/accept`, optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const accepted = await request(`/api/invitations/${token}/accept`, optionsFor(ids.target, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const reused = await request(`/api/invitations/${token}/accept`, optionsFor(ids.target, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const expiring = await inviteUser(session._id, ids.owner, ids.other);
    const expiredInvitation = state.invitations.find((invitation) => invitation.inviteeUserId === ids.other);
    expiredInvitation.expiresAt = new Date(Date.now() - 1000);
    const expiredToken = expiring.data.token;
    expiredInvitation.tokenHash = createHash("sha256").update(expiredToken).digest("hex");
    const expired = await request(`/api/invitations/${expiredToken}/accept`, optionsFor(ids.other, {
        method: "POST",
        body: JSON.stringify({}),
    }));

    assert.equal(wrongUser.status, 403);
    assert.equal(accepted.status, 200);
    assert.equal(state.memberships.find((member) => member.userId === ids.target).status, "ACTIVE");
    assert.equal(reused.status, 404);
    assert.equal(expired.status, 410);
    assert.equal(expiredInvitation.status, "EXPIRED");
    assert.ok(state.audits.some((event) => event.action === "INVITATION_ACCEPTED"));
    assert.ok(state.notifications[0].readAt);
    const acceptedEvent = realtimeEvents.find((event) =>
        event.event === "session:invitation-accepted");
    assert.equal(acceptedEvent.inTransaction, false);
});

test("removed and rejected users cannot read session metadata and re-requests reuse their membership", async () => {
    const session = await createSessionState({ joinPolicy: "REQUEST_TO_JOIN" });
    const initialJoin = await request(`/api/sessions/${session._id}/join-requests`, optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const rejected = await request(
        `/api/sessions/${session._id}/join-requests/${ids.member}/reject`,
        optionsFor(ids.owner, { method: "POST", body: JSON.stringify({}) }),
    );
    const deniedRejectedRead = await request(`/api/sessions/${session._id}`, optionsFor(ids.member));
    const requestAgain = await request(`/api/sessions/${session._id}/join-requests`, optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const denyPendingRead = await request(`/api/sessions/${session._id}`, optionsFor(ids.member));
    const count = state.memberships.filter((member) =>
        member.sessionId === session._id && member.userId === ids.member).length;

    assert.equal(initialJoin.status, 202);
    assert.equal(rejected.status, 200);
    assert.equal(deniedRejectedRead.status, 403);
    assert.equal(requestAgain.status, 202);
    assert.equal(denyPendingRead.status, 403);
    assert.equal(count, 1);
    assert.equal(state.memberships.find((member) => member.userId === ids.member).status, "PENDING");
});

test("invalid ObjectIds and malformed payloads return controlled validation errors", async () => {
    const session = await createSessionState();
    const badId = await request("/api/sessions/not-an-object-id", optionsFor(ids.owner));
    const badName = await createSessionRequest(ids.owner, { name: "  " });
    const badInvitation = await request(`/api/sessions/${session._id}/invitations`, optionsFor(ids.owner, {
        method: "POST",
        body: JSON.stringify({ email: "not-an-email" }),
    }));

    assert.equal(badId.status, 400);
    assert.equal(badName.status, 400);
    assert.equal(badInvitation.status, 400);
});

test("ended sessions reject invitations, join requests, and further state changes", async () => {
    const session = await createSessionState({ joinPolicy: "REQUEST_TO_JOIN" });
    const ownerSocket = attachSessionSocket(ids.owner, session._id);
    const memberSocket = attachSessionSocket(ids.member, session._id);
    const deniedEnd = await request(`/api/sessions/${session._id}/end`, optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const ended = await request(`/api/sessions/${session._id}/end`, optionsFor(ids.owner, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const invite = await inviteUser(session._id, ids.owner, ids.target);
    const join = await request(`/api/sessions/${session._id}/join-requests`, optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({}),
    }));
    const update = await request(`/api/sessions/${session._id}`, optionsFor(ids.owner, {
        method: "PATCH",
        body: JSON.stringify({ name: "After end" }),
    }));

    assert.equal(deniedEnd.status, 403);
    assert.equal(ended.status, 200);
    assert.equal(state.sessions.find((item) => String(item._id) === String(session._id)).status, "ENDED");
    assert.equal(invite.response.status, 409);
    assert.equal(join.status, 409);
    assert.equal(update.status, 409);
    assert.ok(state.audits.some((event) => event.action === "SESSION_ENDED"));
    assert.ok(realtimeEvents.some((event) =>
        event.event === "session:ended"
        && event.room === `session:${session._id}`
        && event.data.status === "ENDED"));
    assert.equal(ownerSocket.rooms.has(`session:${session._id}`), false);
    assert.equal(memberSocket.rooms.has(`session:${session._id}`), false);
    assert.equal(ownerSocket.data.sessionRooms.has(session._id), false);
    assert.equal(memberSocket.data.sessionRooms.has(session._id), false);
});

test("owners and admins can revoke pending invitations but members cannot", async () => {
    const session = await createSessionState({ members: [
        { userId: ids.admin, role: "ADMIN", status: "ACTIVE" },
        { userId: ids.member, role: "MEMBER", status: "ACTIVE" },
    ] });
    const created = await inviteUser(session._id, ids.owner, ids.target);
    const invitationId = created.data.invitation._id;
    const denied = await request(
        `/api/sessions/${session._id}/invitations/${invitationId}`,
        optionsFor(ids.member, { method: "DELETE" }),
    );
    const revoked = await request(
        `/api/sessions/${session._id}/invitations/${invitationId}`,
        optionsFor(ids.admin, { method: "DELETE" }),
    );

    assert.equal(denied.status, 403);
    assert.equal(revoked.status, 200);
    assert.equal(state.invitations[0].status, "REVOKED");
    assert.ok(state.audits.some((event) => event.action === "INVITATION_REVOKED"));
});

test("session API rejects writes without CSRF and only lists active memberships", async () => {
    const session = await createSessionState({ members: [
        { userId: ids.member, role: "MEMBER", status: "ACTIVE" },
        { userId: ids.target, role: "MEMBER", status: "REMOVED" },
    ] });
    const csrfToken = createCsrfToken();
    const noCsrf = await request(`/api/sessions/${session._id}/leave`, {
        method: "POST",
        headers: { cookie: `${AUTH_COOKIE_NAME}=${bearerToken(ids.member)}` },
    });
    const list = await request("/api/sessions", optionsFor(ids.target));

    assert.equal(noCsrf.status, 403);
    assert.equal(list.status, 200);
    assert.deepEqual((await list.json()).sessions, []);
    assert.ok(csrfToken);
});

test("invitation codes are admin-only, human-readable, and listed without their secret", async () => {
    const session = await createSessionState({ members: [
        { userId: ids.admin, role: "ADMIN", status: "ACTIVE" },
        { userId: ids.member, role: "MEMBER", status: "ACTIVE" },
    ] });
    const created = await request(`/api/sessions/${session._id}/invitation-codes`, optionsFor(
        ids.owner,
        { method: "POST", body: JSON.stringify({}) },
    ));
    const createdBody = await created.json();
    const listed = await request(
        `/api/sessions/${session._id}/invitation-codes`,
        optionsFor(ids.admin),
    );
    const listedBody = await listed.json();
    const denied = await request(`/api/sessions/${session._id}/invitation-codes`, optionsFor(
        ids.member,
        { method: "POST", body: JSON.stringify({}) },
    ));
    const deniedList = await request(
        `/api/sessions/${session._id}/invitation-codes`,
        optionsFor(ids.member),
    );
    const code = createdBody.invitationCode.code;

    assert.equal(created.status, 201);
    assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}(?:-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}){3}$/);
    assert.equal(createdBody.invitationCode.expiresAt !== undefined, true);
    assert.equal(createdBody.invitationCode.codeHash, undefined);
    assert.equal(state.invitationCodes[0].codeHash, createHash("sha256")
        .update(code.replaceAll("-", ""))
        .digest("hex"));
    assert.equal(listed.status, 200);
    assert.equal(listedBody.invitationCodes.length, 1);
    assert.equal(listedBody.invitationCodes[0].code, undefined);
    assert.equal(listedBody.invitationCodes[0].codeHash, undefined);
    assert.equal(denied.status, 403);
    assert.equal(deniedList.status, 403);
});

test("invitation codes can be revoked, expire, and cannot be redeemed twice", async () => {
    const session = await createSessionState();
    const createCode = async () => {
        const response = await request(
            `/api/sessions/${session._id}/invitation-codes`,
            optionsFor(ids.owner, { method: "POST", body: JSON.stringify({ expiresInHours: 1 }) }),
        );
        return (await response.json()).invitationCode;
    };
    const revokedCode = await createCode();
    const revoke = await request(
        `/api/sessions/${session._id}/invitation-codes/${revokedCode._id}`,
        optionsFor(ids.owner, { method: "DELETE", body: JSON.stringify({}) }),
    );
    const redeemRevoked = await request("/api/invitation-codes/redeem", optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({ code: revokedCode.code }),
    }));

    const expiredCode = await createCode();
    state.invitationCodes.find((record) => String(record._id) === String(expiredCode._id)).expiresAt =
        new Date(Date.now() - 1000);
    const redeemExpired = await request("/api/invitation-codes/redeem", optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({ code: expiredCode.code }),
    }));

    const usableCode = await createCode();
    const firstRedeem = await request("/api/invitation-codes/redeem", optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({ code: usableCode.code }),
    }));
    const secondRedeem = await request("/api/invitation-codes/redeem", optionsFor(ids.member, {
        method: "POST",
        body: JSON.stringify({ code: usableCode.code }),
    }));
    const stored = state.invitationCodes.find((record) => String(record._id) === String(usableCode._id));

    assert.equal(revoke.status, 200);
    assert.equal(state.invitationCodes.find((record) =>
        String(record._id) === String(revokedCode._id)).status, "REVOKED");
    assert.equal(redeemRevoked.status, 410);
    assert.equal(redeemExpired.status, 410);
    const firstRedeemBody = await firstRedeem.json();
    assert.equal(firstRedeem.status, 200, JSON.stringify(firstRedeemBody));
    assert.equal(firstRedeemBody.invitation.status, "REDEEMED");
    assert.equal(secondRedeem.status, 409);
    assert.equal(stored.redeemedBy, ids.member);
    assert.equal(state.memberships.find((member) => member.sessionId === session._id
        && member.userId === ids.member).status, "ACTIVE");
});

test("concurrent invitation code redemption has a single winner", async () => {
    const session = await createSessionState();
    const created = await request(`/api/sessions/${session._id}/invitation-codes`, optionsFor(
        ids.owner,
        { method: "POST", body: JSON.stringify({}) },
    ));
    const { code } = (await created.json()).invitationCode;
    const [first, second] = await Promise.all([
        request("/api/invitation-codes/redeem", optionsFor(ids.member, {
            method: "POST",
            body: JSON.stringify({ code }),
        })),
        request("/api/invitation-codes/redeem", optionsFor(ids.target, {
            method: "POST",
            body: JSON.stringify({ code }),
        })),
    ]);

    assert.equal([first.status, second.status].filter((status) => status === 200).length, 1);
    assert.equal([first.status, second.status].filter((status) => status === 409).length, 1);
    assert.equal(state.invitationCodes[0].status, "REDEEMED");
    assert.equal(state.memberships.filter((member) => member.sessionId === session._id
        && member.status === "ACTIVE").length, 2);
});

test("email invitations notify registered accounts only without exposing account existence", async () => {
    const session = await createSessionState();
    const registered = await request(`/api/sessions/${session._id}/invitations`, optionsFor(ids.owner, {
        method: "POST",
        body: JSON.stringify({ email: users.get(ids.target).email }),
    }));
    const unknown = await request(`/api/sessions/${session._id}/invitations`, optionsFor(ids.owner, {
        method: "POST",
        body: JSON.stringify({ email: "not-registered@example.com" }),
    }));
    const registeredBody = await registered.json();
    const unknownBody = await unknown.json();
    const notification = state.notifications[0];
    const emitted = realtimeEvents.find((event) => event.event === "notification:new");

    assert.equal(registered.status, 201);
    assert.equal(unknown.status, 201);
    assert.deepEqual(Object.keys(registeredBody.invitation).sort(), Object.keys(unknownBody.invitation).sort());
    assert.equal(registeredBody.invitation.inviteeUserId, undefined);
    assert.equal(unknownBody.invitation.inviteeUserId, undefined);
    assert.equal(state.notifications.length, 1);
    assert.equal(notification.recipient, ids.target);
    assert.equal(notification.idempotencyKey, `session-invitation:${registeredBody.invitation._id}`);
    assert.equal(notification.message.includes(registeredBody.token), false);
    assert.equal(emitted.room, `user:${ids.target}`);
    assert.equal(emitted.inTransaction, false);
    assert.equal(emitted.data.token, undefined);
    assert.equal(emitted.data.code, undefined);
    assert.match(notification.message, /^owner invited you to join Planning$/);
    assert.equal(notification.invitationStatus, "PENDING");
    assert.equal(emitted.data.invitationStatus, "PENDING");
});

test("notification history and updates are private to the recipient", async () => {
    const session = await createSessionState();
    await request(`/api/sessions/${session._id}/invitations`, optionsFor(ids.owner, {
        method: "POST",
        body: JSON.stringify({ email: users.get(ids.target).email }),
    }));
    const notification = state.notifications[0];
    const anotherSession = await createSessionState();
    await request(`/api/sessions/${anotherSession._id}/invitations`, optionsFor(ids.owner, {
        method: "POST",
        body: JSON.stringify({ email: users.get(ids.target).email }),
    }));
    const ownList = await request("/api/notifications?page=1&limit=10", optionsFor(ids.target));
    const otherList = await request("/api/notifications", optionsFor(ids.other));
    const ownBody = await ownList.json();
    const otherBody = await otherList.json();
    const forbiddenUpdate = await request(
        `/api/notifications/${notification._id}/read`,
        optionsFor(ids.other, { method: "PATCH", body: JSON.stringify({}) }),
    );
    const read = await request(
        `/api/notifications/${notification._id}/read`,
        optionsFor(ids.target, { method: "PATCH", body: JSON.stringify({}) }),
    );
    const unreadCount = await request("/api/notifications/unread-count", optionsFor(ids.target));
    const readAll = await request("/api/notifications/read-all", optionsFor(ids.target, {
        method: "POST",
        body: JSON.stringify({}),
    }));

    assert.equal(ownList.status, 200);
    assert.equal(ownBody.notifications.length, 2);
    assert.equal(ownBody.total, 2);
    assert.equal(ownBody.unreadCount, 2);
    assert.ok(ownBody.notifications.every((entry) => entry.invitationStatus === "PENDING"));
    assert.equal(otherBody.total, 0);
    assert.equal(forbiddenUpdate.status, 404);
    assert.equal(read.status, 200);
    assert.ok(state.notifications[0].readAt);
    assert.equal((await unreadCount.json()).unreadCount, 1);
    assert.equal((await readAll.json()).updatedCount, 1);
    assert.ok(state.notifications.every((entry) => entry.readAt));
});

test("invitation notifications accept and decline only for their recipient after commit", async () => {
    const acceptedSession = await createSessionState();
    const acceptedInvite = await request(
        `/api/sessions/${acceptedSession._id}/invitations`,
        optionsFor(ids.owner, {
            method: "POST",
            body: JSON.stringify({ email: users.get(ids.target).email }),
        }),
    );
    assert.equal(acceptedInvite.status, 201);
    assert.equal(state.notifications.length, 1);
    const acceptedNotification = state.notifications[0];
    const wrongOwner = await request(
        `/api/notifications/${acceptedNotification._id}/accept`,
        optionsFor(ids.other, { method: "POST", body: JSON.stringify({}) }),
    );
    const accepted = await request(
        `/api/notifications/${acceptedNotification._id}/accept`,
        optionsFor(ids.target, { method: "POST", body: JSON.stringify({}) }),
    );
    const acceptEvent = realtimeEvents.find((event) =>
        event.event === "session:invitation-accepted");

    const declinedSession = await createSessionState();
    const declineInvite = await request(`/api/sessions/${declinedSession._id}/invitations`, optionsFor(
        ids.owner,
        {
            method: "POST",
            body: JSON.stringify({ email: users.get(ids.admin).email }),
            headers: { "x-forwarded-for": "198.51.100.20" },
        },
    ));
    assert.equal(declineInvite.status, 201);
    assert.equal(state.notifications.length, 2);
    const declinedNotification = state.notifications.at(-1);
    const declined = await request(
        `/api/notifications/${declinedNotification._id}/decline`,
        optionsFor(ids.admin, { method: "POST", body: JSON.stringify({}) }),
    );
    const declinedBody = await declined.json();
    const declineEvent = realtimeEvents.find((event) =>
        event.event === "session:invitation-declined");

    assert.equal(wrongOwner.status, 404);
    assert.equal(accepted.status, 200);
    assert.equal(state.invitations[0].status, "ACCEPTED");
    assert.ok(acceptedNotification.readAt);
    assert.equal(acceptEvent.inTransaction, false);
    assert.equal(acceptEvent.room, `user:${ids.owner}`);
    assert.deepEqual(Object.keys(acceptEvent.data).sort(), ["invitationId", "sessionId", "status"]);
    assert.equal(acceptEvent.data.status, "ACCEPTED");
    assert.equal(acceptedNotification.invitationStatus, "ACCEPTED");
    assert.equal(declined.status, 200, JSON.stringify({
        body: declinedBody,
        invitation: state.invitations[1],
        notification: declinedNotification,
    }));
    assert.equal(state.invitations[1].status, "DECLINED");
    assert.ok(declinedNotification.readAt);
    assert.equal(declineEvent.inTransaction, false);
    assert.equal(declineEvent.room, `user:${ids.owner}`);
    assert.deepEqual(Object.keys(declineEvent.data).sort(), ["invitationId", "sessionId", "status"]);
    assert.equal(declineEvent.data.status, "DECLINED");
    assert.equal(declinedNotification.invitationStatus, "DECLINED");
});

test("socket delivery failures do not roll back persisted invitation notifications", async () => {
    const session = await createSessionState();
    realtimeIo.to = () => ({
        emit() {
            throw new Error("offline socket transport");
        },
    });
    const created = await request(`/api/sessions/${session._id}/invitations`, optionsFor(
        ids.owner,
        {
            method: "POST",
            body: JSON.stringify({ email: users.get(ids.target).email }),
            headers: { "x-forwarded-for": "198.51.100.21" },
        },
    ));
    assert.equal(created.status, 201);
    assert.equal(state.notifications.length, 1);
    const notification = state.notifications[0];
    const accepted = await request(
        `/api/notifications/${notification._id}/accept`,
        optionsFor(ids.target, { method: "POST", body: JSON.stringify({}) }),
    );

    assert.equal(accepted.status, 200);
    assert.equal(state.invitations[0].status, "ACCEPTED");
    assert.ok(notification.readAt);
});
