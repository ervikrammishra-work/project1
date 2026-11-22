import assert from "node:assert/strict";
import { test } from "node:test";
import SessionAiArtifact from "../models/SessionAiArtifact.js";

test("AI artifact schema persists session-scoped immutable results without credentials or prompts", () => {
    const schema = SessionAiArtifact.schema;

    for (const field of [
        "sessionId",
        "requestedBy",
        "type",
        "content",
        "idempotencyKey",
        "inputHash",
        "model",
        "promptVersion",
        "sourceMessageCount",
        "contextTruncated",
    ]) {
        assert.equal(schema.path(field).options.required, true, `${field} is required`);
        assert.equal(schema.path(field).options.immutable, true, `${field} is immutable`);
    }
    assert.equal(schema.path("apiKey"), undefined);
    assert.equal(schema.path("prompt"), undefined);
    assert.equal(schema.options.timestamps.createdAt, true);
    assert.equal(schema.options.timestamps.updatedAt, false);

    const uniqueIdempotencyIndex = schema.indexes().find(([fields, options]) =>
        fields.sessionId === 1
        && fields.requestedBy === 1
        && fields.idempotencyKey === 1
        && options.unique);
    assert.ok(uniqueIdempotencyIndex);
});
