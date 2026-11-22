import mongoose from "mongoose";
import SessionMessage from "../models/SessionMessage.js";
import { SessionServiceError } from "../lib/sessionErrors.js";
import { withSessionTransaction } from "../lib/sessionTransaction.js";
import {
    authorizeSessionMember,
    serializeActiveSessionActivity,
} from "./sessionService.js";

export const SESSION_MESSAGE_MAX_LENGTH = 4000;
export const SESSION_MESSAGE_PAGE_SIZE = 30;
export const SESSION_MESSAGE_MAX_PAGE_SIZE = 50;

const cursorFor = (message) => Buffer.from(JSON.stringify({
    createdAt: message.createdAt.toISOString(),
    id: message._id.toString(),
})).toString("base64url");

const parseCursor = (cursor) => {
    if (cursor === undefined) return null;
    if (typeof cursor !== "string" || cursor.length > 512) {
        throw new SessionServiceError(400, "Invalid message cursor");
    }
    try {
        const decoded = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
        if (
            !decoded
            || typeof decoded.createdAt !== "string"
            || !Number.isFinite(Date.parse(decoded.createdAt))
            || typeof decoded.id !== "string"
            || !/^[a-f\d]{24}$/i.test(decoded.id)
            || !mongoose.isValidObjectId(decoded.id)
        ) {
            throw new Error("Invalid cursor data");
        }
        return {
            createdAt: new Date(decoded.createdAt),
            id: new mongoose.Types.ObjectId(decoded.id),
        };
    } catch {
        throw new SessionServiceError(400, "Invalid message cursor");
    }
};

const toPublicMessage = (message) => ({
    _id: message._id.toString(),
    sessionId: message.sessionId.toString(),
    senderId: message.senderId.toString(),
    body: message.body,
    clientMessageId: message.clientMessageId,
    createdAt: message.createdAt,
});

export const getSessionMessages = async (sessionId, userId, { cursor, after, limit } = {}) => {
    const { session } = await authorizeSessionMember(sessionId, userId);
    const pageSize = limit ?? SESSION_MESSAGE_PAGE_SIZE;
    if (
        !Number.isInteger(pageSize)
        || pageSize < 1
        || pageSize > SESSION_MESSAGE_MAX_PAGE_SIZE
    ) {
        throw new SessionServiceError(400, "Message page size must be between 1 and 50");
    }
    if (cursor !== undefined && after !== undefined) {
        throw new SessionServiceError(400, "Use either cursor or after, not both");
    }
    const olderThan = parseCursor(cursor);
    const newerThan = parseCursor(after);
    const filter = { sessionId };
    let sortOrder = { createdAt: -1, _id: -1 };
    if (olderThan) {
        filter.$or = [
            { createdAt: { $lt: olderThan.createdAt } },
            {
                createdAt: olderThan.createdAt,
                _id: { $lt: olderThan.id },
            },
        ];
    } else if (newerThan) {
        filter.$or = [
            { createdAt: { $gt: newerThan.createdAt } },
            {
                createdAt: newerThan.createdAt,
                _id: { $gt: newerThan.id },
            },
        ];
        sortOrder = { createdAt: 1, _id: 1 };
    }

    const records = await SessionMessage.find(filter)
        .sort(sortOrder)
        .limit(pageSize + 1)
        .select("_id sessionId senderId body clientMessageId createdAt")
        .lean();
    const hasMore = records.length > pageSize;
    const page = records.slice(0, pageSize);
    const nextCursor = hasMore ? cursorFor(page.at(-1)) : null;
    const latestCursor = page.length > 0
        ? cursorFor(newerThan ? page.at(-1) : page[0])
        : null;
    return {
        sessionId: session._id.toString(),
        messages: (newerThan ? page : page.reverse()).map(toPublicMessage),
        latestCursor,
        page: { limit: pageSize, hasMore, nextCursor },
    };
};

export const createSessionMessage = async (sessionId, userId, input) => {
    const body = input.body.trim();
    if (body.length === 0 || body.length > SESSION_MESSAGE_MAX_LENGTH) {
        throw new SessionServiceError(400, "Message body must be between 1 and 4000 characters");
    }

    const filter = {
        sessionId,
        senderId: userId,
        clientMessageId: input.clientMessageId,
    };
    try {
        return await withSessionTransaction(async (transaction) => {
            const { session } = await authorizeSessionMember(sessionId, userId, transaction);
            if (session.status !== "ACTIVE") {
                throw new SessionServiceError(409, "Session has ended");
            }
            await serializeActiveSessionActivity(sessionId, transaction);

            const existing = await SessionMessage.findOne(filter, null, { session: transaction });
            if (existing) {
                if (existing.body !== body) {
                    throw new SessionServiceError(409, "clientMessageId was already used for different content");
                }
                return { message: toPublicMessage(existing), created: false };
            }

            const [message] = await SessionMessage.create([{
                ...filter,
                body,
            }], { session: transaction });
            return { message: toPublicMessage(message), created: true };
        });
    } catch (error) {
        if (error?.code !== 11000) throw error;
        const existing = await SessionMessage.findOne(filter);
        if (!existing) throw error;
        if (existing.body !== body) {
            throw new SessionServiceError(409, "clientMessageId was already used for different content");
        }
        return { message: toPublicMessage(existing), created: false };
    }
};

export const validateMessageInput = (body) => {
    if (
        !body
        || typeof body !== "object"
        || Array.isArray(body)
        || Object.keys(body).some((key) => !["body", "clientMessageId"].includes(key))
        || typeof body.body !== "string"
        || body.body.trim().length === 0
        || body.body.trim().length > SESSION_MESSAGE_MAX_LENGTH
        || typeof body.clientMessageId !== "string"
        || body.clientMessageId.length < 8
        || body.clientMessageId.length > 128
    ) {
        throw new SessionServiceError(400, "Invalid session message");
    }
};
