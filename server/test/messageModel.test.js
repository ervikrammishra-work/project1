import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";
import Message from "../models/Message.js";

test("direct messages require idempotency metadata and index sender/recipient history", () => {
    const schema = Message.schema;
    const idempotencyIndex = schema.indexes().find(([fields, options]) =>
        fields.senderId === 1
        && fields.receiverId === 1
        && fields.clientMessageId === 1
        && options.unique
        && options.partialFilterExpression?.clientMessageId?.$type === "string");
    const invalidMessage = new Message({
        senderId: new mongoose.Types.ObjectId(),
        receiverId: new mongoose.Types.ObjectId(),
        text: "hello",
    });

    assert.ok(idempotencyIndex);
    assert.ok(schema.indexes().some(([fields]) =>
        fields.senderId === 1 && fields.receiverId === 1 && fields.createdAt === -1));
    assert.ok(schema.indexes().some(([fields]) =>
        fields.receiverId === 1 && fields.senderId === 1 && fields.createdAt === -1));
    assert.ok(invalidMessage.validateSync().errors.clientMessageId);
    assert.ok(invalidMessage.validateSync().errors.payloadHash);
});
