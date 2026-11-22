import mongoose from "mongoose";
import { SessionServiceError } from "../lib/sessionErrors.js";
import { validateMessageInput } from "../services/sessionMessageService.js";
import { validateInvitationInput } from "../services/sessionService.js";

const invalid = (res, message) =>
    res.status(400).json({ success: false, message });

const hasOnlyKeys = (body, allowedKeys) =>
    body !== null
    && typeof body === "object"
    && !Array.isArray(body)
    && Object.keys(body).every((key) => allowedKeys.includes(key));

const validSessionId = (req, res, next) => {
    const { sessionId } = req.params;
    if (
        typeof sessionId !== "string"
        || !/^[a-f\d]{24}$/i.test(sessionId)
        || !mongoose.isValidObjectId(sessionId)
    ) {
        return invalid(res, "Invalid sessionId");
    }
    return next();
};

const validUserId = (req, res, next) => {
    const { userId } = req.params;
    if (
        typeof userId !== "string"
        || !/^[a-f\d]{24}$/i.test(userId)
        || !mongoose.isValidObjectId(userId)
    ) {
        return invalid(res, "Invalid userId");
    }
    return next();
};

export const validateSessionId = validSessionId;
export const validateSessionAndUserIds = [validSessionId, validUserId];

export const validateCreateSession = (req, res, next) => {
    const body = req.body;
    if (!hasOnlyKeys(body, ["name", "description", "joinPolicy"])) {
        return invalid(res, "Invalid session details");
    }
    if (
        typeof body.name !== "string"
        || body.name.trim().length === 0
        || body.name.trim().length > 120
        || (
            body.description !== undefined
            && (typeof body.description !== "string" || body.description.length > 2000)
        )
        || (
            body.joinPolicy !== undefined
            && !["INVITE_ONLY", "REQUEST_TO_JOIN"].includes(body.joinPolicy)
        )
    ) {
        return invalid(res, "Invalid session details");
    }
    return next();
};

export const validateSessionUpdate = (req, res, next) => {
    const body = req.body;
    if (
        !hasOnlyKeys(body, ["name", "description", "joinPolicy"])
        || Object.keys(body).length === 0
        || (
            body.name !== undefined
            && (
                typeof body.name !== "string"
                || body.name.trim().length === 0
                || body.name.trim().length > 120
            )
        )
        || (
            body.description !== undefined
            && (typeof body.description !== "string" || body.description.length > 2000)
        )
        || (
            body.joinPolicy !== undefined
            && !["INVITE_ONLY", "REQUEST_TO_JOIN"].includes(body.joinPolicy)
        )
    ) {
        return invalid(res, "Invalid session update");
    }
    return next();
};

export const validateInvitation = (req, res, next) => {
    try {
        if (!hasOnlyKeys(req.body, ["userId", "email"])) {
            return invalid(res, "Invalid invitation details");
        }
        validateInvitationInput(req.body);
        return next();
    } catch (error) {
        if (error instanceof SessionServiceError) {
            return invalid(res, error.message);
        }
        throw error;
    }
};

export const validateRoleChange = (req, res, next) => {
    if (
        !hasOnlyKeys(req.body, ["role"])
        || !["ADMIN", "MEMBER"].includes(req.body.role)
    ) {
        return invalid(res, "Invalid membership role");
    }
    return next();
};

export const validateEmptyBody = (req, res, next) => {
    const body = req.body ?? {};
    if (!hasOnlyKeys(body, []) || Object.keys(body).length > 0) {
        return invalid(res, "Request body must be empty");
    }
    return next();
};

export const validateSessionInvitationId = (req, res, next) => {
    const { invitationId } = req.params;
    if (
        typeof invitationId !== "string"
        || !/^[a-f\d]{24}$/i.test(invitationId)
        || !mongoose.isValidObjectId(invitationId)
    ) {
        return invalid(res, "Invalid invitationId");
    }
    return next();
};

export const validateSessionMessage = (req, res, next) => {
    try {
        validateMessageInput(req.body);
        return next();
    } catch (error) {
        if (error instanceof SessionServiceError) {
            return invalid(res, error.message);
        }
        throw error;
    }
};

export const validateMessagePagination = (req, res, next) => {
    const { cursor, after, limit } = req.query;
    if (
        (cursor !== undefined && (typeof cursor !== "string" || cursor.length > 512))
        || (after !== undefined && (typeof after !== "string" || after.length > 512))
        || (cursor !== undefined && after !== undefined)
        || (
            limit !== undefined
            && (
                typeof limit !== "string"
                || !/^\d+$/.test(limit)
                || Number(limit) < 1
                || Number(limit) > 50
            )
        )
    ) {
        return invalid(res, "Invalid message pagination parameters");
    }
    return next();
};
