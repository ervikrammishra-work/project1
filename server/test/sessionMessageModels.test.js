import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";
import SessionMessage from "../models/SessionMessage.js";

test("session messages validate body and immutable sender/session references", () => {
    const invalid = new SessionMessage({
        sessionId: new mongoose.Types.ObjectId(),
        senderId: new mongoose.Types.ObjectId(),
        body: "   ",
        clientMessageId: "client-message-1",
    });
    const error = invalid.validateSync();

    assert.ok(error.errors.body);
    assert.equal(SessionMessage.schema.path("sessionId").options.immutable, true);
    assert.equal(SessionMessage.schema.path("senderId").options.immutable, true);
    assert.equal(SessionMessage.schema.path("body").options.maxlength, 4000);
});

test("session message indexes support retry deduplication and chronological cursors", () => {
    const indexes = SessionMessage.schema.indexes();
    assert.ok(indexes.some(([keys, options]) =>
        keys.sessionId === 1
        && keys.senderId === 1
        && keys.clientMessageId === 1
        && options.unique));
    assert.ok(indexes.some(([keys]) =>
        keys.sessionId === 1 && keys.createdAt === -1 && keys._id === -1));
});
