import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import InvitationCode from "../models/InvitationCode.js";
import Membership from "../models/Membership.js";
import Session from "../models/Session.js";
import { SessionServiceError } from "../lib/sessionErrors.js";
import { withSessionTransaction } from "../lib/sessionTransaction.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 16;
const DEFAULT_EXPIRY_HOURS = 72;
const MAX_EXPIRY_HOURS = 720;
const hashCode = (code) => createHash("sha256").update(code).digest("hex");
const normalizeCode = (code) => typeof code === "string"
    ? code.replaceAll("-", "").replace(/\s/g, "").toUpperCase()
    : "";
const codeFromBytes = (bytes) => [...bytes]
    .map((byte) => CODE_ALPHABET[byte & 31])
    .join("")
    .match(/.{1,4}/g)
    .join("-");
const serializeCode = (code) => ({
    _id: code._id,
    sessionId: code.sessionId,
    status: code.status === "ACTIVE" && code.expiresAt.getTime() <= Date.now()
        ? "EXPIRED"
        : code.status,
    expiresAt: code.expiresAt,
    redeemedAt: code.redeemedAt,
    redeemedBy: code.redeemedBy,
    revokedAt: code.revokedAt,
    createdAt: code.createdAt,
});

const requireSession = async (sessionId, transaction) => {
    const session = await Session.findById(
        sessionId,
        null,
        transaction ? { session: transaction } : undefined,
    );
    if (!session) throw new SessionServiceError(404, "Session not found");
    return session;
};

const requireAdmin = async (session, userId, transaction) => {
    const sessionId = session._id;
    const ownerMembership = await Membership.findOne({
        sessionId,
        userId: session.ownerId,
        role: "OWNER",
        status: "ACTIVE",
    }, null, transaction ? { session: transaction } : undefined);
    if (!ownerMembership) {
        throw new SessionServiceError(409, "Session ownership records are inconsistent");
    }
    const membership = await Membership.findOne({
        sessionId,
        userId,
        status: "ACTIVE",
    }, null, transaction ? { session: transaction } : undefined);
    if (!membership || !["OWNER", "ADMIN"].includes(membership.role)) {
        throw new SessionServiceError(403, "Session administrator permission required");
    }
    if (
        (membership.role === "OWNER" && String(userId) !== String(session.ownerId))
        || (String(userId) === String(session.ownerId) && membership.role !== "OWNER")
    ) {
        throw new SessionServiceError(409, "Session ownership records are inconsistent");
    }
    return membership;
};

const requireActive = (session) => {
    if (session.status !== "ACTIVE") throw new SessionServiceError(409, "Session has ended");
};

export const validateInvitationCodeExpiry = (body) => {
    if (body === undefined) body = {};
    if (
        body === null
        || typeof body !== "object"
        || Array.isArray(body)
        || Object.keys(body).some((key) => key !== "expiresInHours")
        || (
            body.expiresInHours !== undefined
            && (
                !Number.isInteger(body.expiresInHours)
                || body.expiresInHours < 1
                || body.expiresInHours > MAX_EXPIRY_HOURS
            )
        )
    ) {
        throw new SessionServiceError(400, "Invalid invitation code expiry");
    }
};

export const createInvitationCode = async (sessionId, userId, body) => {
    if (body === undefined) body = {};
    validateInvitationCodeExpiry(body);
    const rawCode = codeFromBytes(randomBytes(CODE_LENGTH));
    const expiresInHours = body.expiresInHours ?? DEFAULT_EXPIRY_HOURS;
    const record = await withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        requireActive(session);
        await requireAdmin(session, userId, transaction);
        const [created] = await InvitationCode.create([{
            sessionId,
            createdBy: userId,
            codeHash: hashCode(normalizeCode(rawCode)),
            status: "ACTIVE",
            expiresAt: new Date(Date.now() + expiresInHours * 60 * 60 * 1000),
        }], { session: transaction });
        return created;
    });
    return { invitationCode: { ...serializeCode(record), code: rawCode } };
};

export const listInvitationCodes = async (sessionId, userId) => {
    const session = await requireSession(sessionId);
    await requireAdmin(session, userId);
    const codes = await InvitationCode.find({ sessionId }).sort({ createdAt: -1, _id: -1 }).lean();
    return codes.map(serializeCode);
};

export const revokeInvitationCode = async (sessionId, codeId, userId) =>
    withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        requireActive(session);
        await requireAdmin(session, userId, transaction);
        const code = await InvitationCode.findOneAndUpdate({
            _id: codeId,
            sessionId,
            status: "ACTIVE",
            expiresAt: { $gt: new Date() },
        }, {
            $set: { status: "REVOKED", revokedAt: new Date() },
        }, { new: true, runValidators: true, session: transaction });
        if (!code) throw new SessionServiceError(404, "Active invitation code not found");
        return serializeCode(code);
    });

export const redeemInvitationCode = async (userId, rawCode) => {
    const code = normalizeCode(rawCode);
    if (
        code.length !== CODE_LENGTH
        || [...code].some((character) => !CODE_ALPHABET.includes(character))
    ) {
        throw new SessionServiceError(404, "Invitation code not found or unavailable");
    }
    return withSessionTransaction(async (transaction) => {
        const now = new Date();
        const invitationCode = await InvitationCode.findOne(
            { codeHash: hashCode(code) },
            null,
            { session: transaction },
        );
        if (!invitationCode) {
            throw new SessionServiceError(404, "Invitation code not found or unavailable");
        }
        if (invitationCode.status === "REVOKED") {
            throw new SessionServiceError(410, "Invitation code is no longer available");
        }
        if (invitationCode.status === "REDEEMED") {
            throw new SessionServiceError(409, "Invitation code has already been used");
        }
        if (invitationCode.expiresAt <= now || invitationCode.status === "EXPIRED") {
            throw new SessionServiceError(410, "Invitation code has expired");
        }

        const session = await requireSession(invitationCode.sessionId, transaction);
        requireActive(session);
        const membership = await Membership.findOne({
            sessionId: invitationCode.sessionId,
            userId,
        }, null, { session: transaction });
        if (membership?.status === "ACTIVE") {
            throw new SessionServiceError(409, "User is already an active session member");
        }
        const claimed = await InvitationCode.findOneAndUpdate({
            _id: invitationCode._id,
            status: "ACTIVE",
            expiresAt: { $gt: now },
            redeemedAt: null,
        }, {
            $set: { status: "REDEEMED", redeemedAt: now, redeemedBy: userId },
        }, { new: true, runValidators: true, session: transaction });
        if (!claimed) throw new SessionServiceError(409, "Invitation code has already been used");

        const updatedMembership = membership
            ? await Membership.findByIdAndUpdate(membership._id, {
                $set: { role: "MEMBER", status: "ACTIVE", joinedAt: now },
            }, { new: true, runValidators: true, session: transaction })
            : (await Membership.create([{
                sessionId: invitationCode.sessionId,
                userId,
                role: "MEMBER",
                status: "ACTIVE",
                joinedAt: now,
            }], { session: transaction }))[0];
        return {
            invitation: {
                _id: invitationCode._id,
                sessionId: invitationCode.sessionId,
                status: claimed.status,
            },
            membership: updatedMembership,
        };
    });
};

export const validateInvitationCodeId = (codeId) =>
    typeof codeId === "string"
    && /^[a-f\d]{24}$/i.test(codeId)
    && mongoose.isValidObjectId(codeId);
