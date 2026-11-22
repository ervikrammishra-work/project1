import assert from "node:assert/strict";
import { test } from "node:test";
import mongoose from "mongoose";
import AuditEvent from "../models/AuditEvent.js";
import InvitationCode from "../models/InvitationCode.js";
import Membership from "../models/Membership.js";
import Notification from "../models/Notification.js";
import Session from "../models/Session.js";
import SessionInvitation from "../models/SessionInvitation.js";

test("session schemas enforce required fields and enumerated state", () => {
    const ownerId = new mongoose.Types.ObjectId();
    const invalidSession = new Session({
        name: " ",
        ownerId,
        status: "PAUSED",
        joinPolicy: "PUBLIC",
    });
    const error = invalidSession.validateSync();

    assert.ok(error);
    assert.ok(error.errors.name);
    assert.ok(error.errors.status);
    assert.ok(error.errors.joinPolicy);
    assert.equal(Session.schema.path("ownerId").options.immutable, true);
});

test("membership schema has one membership per user/session and at most one owner per session", () => {
    const uniqueMembership = Membership.schema.indexes().find(([keys, options]) =>
        keys.sessionId === 1 && keys.userId === 1 && options.unique);
    const uniqueOwner = Membership.schema.indexes().find(([keys, options]) =>
        keys.sessionId === 1
        && keys.role === 1
        && options.unique
        && options.partialFilterExpression?.role === "OWNER");
    const invalidMembership = new Membership({
        sessionId: new mongoose.Types.ObjectId(),
        userId: new mongoose.Types.ObjectId(),
        role: "SUPERUSER",
        status: "WAITING",
    });
    const error = invalidMembership.validateSync();

    assert.ok(uniqueMembership);
    assert.ok(uniqueOwner);
    assert.ok(error.errors.role);
    assert.ok(error.errors.status);
});

test("invitations keep token hashes private and enforce unique tokens and active recipients", () => {
    const tokenPath = SessionInvitation.schema.path("tokenHash");
    const indexes = SessionInvitation.schema.indexes();
    const uniqueRecipientIndex = indexes.some(([keys, options]) =>
        keys.sessionId === 1
        && keys.inviteeUserId === 1
        && options.unique
        && options.partialFilterExpression?.status === "PENDING");
    const tokenIndex = indexes.some(([keys, options]) =>
        keys.tokenHash === 1 && options.unique);

    assert.equal(tokenPath.options.select, false);
    assert.ok(tokenIndex);
    assert.ok(uniqueRecipientIndex);
    assert.equal(SessionInvitation.schema.path("expiresAt").options.required, true);
    assert.deepEqual(
        SessionInvitation.schema.path("status").enumValues,
        ["PENDING", "ACCEPTED", "DECLINED", "REVOKED", "EXPIRED"],
    );
});

test("invitation codes store private hashes and notifications enforce recipient idempotency", () => {
    const codeHash = InvitationCode.schema.path("codeHash");
    const codeTokenIndex = InvitationCode.schema.indexes().some(([keys, options]) =>
        keys.codeHash === 1 && options.unique);
    const notificationIdempotencyIndex = Notification.schema.indexes().some(([keys, options]) =>
        keys.recipient === 1
        && keys.idempotencyKey === 1
        && options.unique);

    assert.equal(codeHash.options.select, false);
    assert.equal(codeHash.options.immutable, true);
    assert.ok(codeTokenIndex);
    assert.ok(notificationIdempotencyIndex);
    assert.equal(
        Notification.schema.path("type").enumValues.includes("SESSION_INVITATION"),
        true,
    );
    assert.ok(Notification.schema.path("readAt"));
});

test("audit events restrict actions and carry append-only timestamps", () => {
    const actionPath = AuditEvent.schema.path("action");
    const event = new AuditEvent({
        sessionId: new mongoose.Types.ObjectId(),
        actorId: new mongoose.Types.ObjectId(),
        action: "UNKNOWN_ACTION",
    });
    const error = event.validateSync();

    assert.ok(error.errors.action);
    assert.equal(AuditEvent.schema.path("actorId").options.immutable, true);
    assert.ok(AuditEvent.schema.path("createdAt"));
    assert.equal(AuditEvent.schema.path("updatedAt"), undefined);
    assert.ok(actionPath.enumValues.includes("SESSION_ENDED"));
});
