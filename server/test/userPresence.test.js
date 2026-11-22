import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
    getOnlineUserIds,
    registerUserSocket,
    unregisterUserSocket,
    userSocketMap,
} from "../lib/userPresence.js";

beforeEach(() => userSocketMap.clear());

test("presence transitions online only for the first socket and offline after the last", () => {
    assert.equal(registerUserSocket("user-1", "tab-1"), true);
    assert.deepEqual(getOnlineUserIds(), ["user-1"]);
    assert.equal(registerUserSocket("user-1", "device-2"), false);
    assert.deepEqual([...userSocketMap.get("user-1")], ["tab-1", "device-2"]);

    assert.equal(unregisterUserSocket("user-1", "tab-1"), false);
    assert.deepEqual(getOnlineUserIds(), ["user-1"]);
    assert.equal(unregisterUserSocket("user-1", "device-2"), true);
    assert.deepEqual(getOnlineUserIds(), []);
});

test("disconnecting an unknown socket does not change presence", () => {
    registerUserSocket("user-1", "tab-1");

    assert.equal(unregisterUserSocket("user-1", "unknown-tab"), false);
    assert.deepEqual(getOnlineUserIds(), ["user-1"]);
});
