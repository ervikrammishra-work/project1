import assert from "node:assert/strict";
import { mock, test } from "node:test";

const directMessages = [];
const memberships = [];

const Message = {
    find: mock.fn(() => ({
        select: () => ({
            lean: async () => directMessages,
        }),
    })),
};
const Membership = {
    find: mock.fn((filter) => ({
        select: () => ({
            lean: async () => {
                if (filter.userId) {
                    return memberships
                        .filter((item) => item.sessionId)
                        .map((item) => ({ sessionId: item.sessionId }));
                }
                if (filter.sessionId) {
                    return memberships
                        .filter((item) => item.userId)
                        .map((item) => ({ userId: item.userId }));
                }
                return [];
            },
        }),
    })),
};

mock.module(new URL("../models/Message.js", import.meta.url), {
    exports: { default: Message },
});
mock.module(new URL("../models/Membership.js", import.meta.url), {
    exports: { default: Membership },
});

const {
    authorizePresenceLookup,
    getAuthorizedPresenceUserIds,
} = await import("../services/presenceAuthorizationService.js");

test("presence lookup allows self", async () => {
    directMessages.length = 0;
    memberships.length = 0;
    const authorized = await authorizePresenceLookup(
        "user-1",
        ["user-1", "arbitrary-user"],
    );
    assert.deepEqual(authorized, ["user-1"]);
});

test("presence lookup allows direct conversation counterparts", async () => {
    directMessages.length = 0;
    directMessages.push({
        senderId: { toString: () => "user-1" },
        receiverId: { toString: () => "user-2" },
    });
    memberships.length = 0;
    const authorized = await authorizePresenceLookup(
        "user-1",
        ["user-2", "arbitrary-user"],
    );
    assert.deepEqual(authorized, ["user-2"]);
});

test("presence lookup allows active session peers", async () => {
    directMessages.length = 0;
    memberships.length = 0;
    memberships.push(
        { sessionId: { toString: () => "session-1" } },
        { userId: { toString: () => "user-3" } },
    );
    const authorized = await authorizePresenceLookup(
        "user-1",
        ["user-3", "arbitrary-user"],
    );
    assert.deepEqual(authorized, ["user-3"]);
});

test("batch lookup returns only the authorized visible user set", async () => {
    directMessages.length = 0;
    memberships.length = 0;
    const ids = await getAuthorizedPresenceUserIds("user-1");
    assert.deepEqual(ids, ["user-1"]);
});
