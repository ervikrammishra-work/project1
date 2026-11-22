import mongoose from "mongoose";
import { AI_ARTIFACT_TYPES } from "../services/sessionAiService.js";

const invalid = (res, message) =>
    res.status(400).json({ success: false, message });

const hasOnlyKeys = (body, allowedKeys) =>
    body !== null
    && typeof body === "object"
    && !Array.isArray(body)
    && Object.keys(body).every((key) => allowedKeys.includes(key));

const validObjectId = (value) =>
    typeof value === "string"
    && /^[a-f\d]{24}$/i.test(value)
    && mongoose.isValidObjectId(value);

export const validateAiRequest = (req, res, next) => {
    const body = req.body;
    if (
        !hasOnlyKeys(body, ["type", "idempotencyKey"])
        || !AI_ARTIFACT_TYPES.slice(0, 4).includes(body.type)
        || typeof body.idempotencyKey !== "string"
        || body.idempotencyKey.length < 8
        || body.idempotencyKey.length > 128
    ) {
        return invalid(res, "Invalid AI generation request");
    }
    return next();
};

export const validateAiQuestion = (req, res, next) => {
    const body = req.body;
    if (
        !hasOnlyKeys(body, ["question", "idempotencyKey"])
        || typeof body.question !== "string"
        || body.question.trim().length === 0
        || body.question.trim().length > 2000
        || typeof body.idempotencyKey !== "string"
        || body.idempotencyKey.length < 8
        || body.idempotencyKey.length > 128
    ) {
        return invalid(res, "Invalid AI question");
    }
    req.body.question = body.question.trim();
    return next();
};

export const validateAiArtifactQuery = (req, res, next) => {
    const { type, limit } = req.query;
    if (
        Object.keys(req.query).some((key) => !["type", "limit"].includes(key))
        || (type !== undefined && !AI_ARTIFACT_TYPES.includes(type))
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
        return invalid(res, "Invalid AI artifact query");
    }
    return next();
};

export const validateAiArtifactId = (req, res, next) => {
    if (!validObjectId(req.params.artifactId)) {
        return invalid(res, "Invalid AI artifact ID");
    }
    return next();
};

export const validateAiSessionId = (req, res, next) => {
    if (!validObjectId(req.params.sessionId)) {
        return invalid(res, "Invalid sessionId");
    }
    return next();
};
