import { SessionServiceError } from "../lib/sessionErrors.js";
import {
    createAiArtifact,
    getAiArtifact,
    listAiArtifacts,
} from "../services/sessionAiService.js";

const handleError = (res, error) => {
    if (error instanceof SessionServiceError) {
        if (error.status >= 500) {
            console.error("Session AI request failed", {
                category: error.aiDiagnostic?.category ?? "session_ai_service_error",
                upstreamStatus: error.aiDiagnostic?.upstreamStatus ?? null,
            });
        }
        return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error?.code === 11000) {
        return res.status(409).json({ success: false, message: "Conflicting AI request" });
    }
    console.error("Session AI request failed", {
        category: "internal_error",
        upstreamStatus: null,
    });
    return res.status(500).json({ success: false, message: "Session AI request failed" });
};

export const generateSessionAiArtifact = async (req, res) => {
    try {
        const result = await createAiArtifact({
            sessionId: req.params.sessionId,
            userId: req.user._id,
            type: req.body.type,
            idempotencyKey: req.body.idempotencyKey,
        });
        return res.status(result.duplicate ? 200 : 201).json({
            success: true,
            ...result,
        });
    } catch (error) {
        return handleError(res, error);
    }
};

export const askSessionAi = async (req, res) => {
    try {
        const result = await createAiArtifact({
            sessionId: req.params.sessionId,
            userId: req.user._id,
            type: "ANSWER",
            idempotencyKey: req.body.idempotencyKey,
            question: req.body.question,
        });
        return res.status(result.duplicate ? 200 : 201).json({
            success: true,
            ...result,
        });
    } catch (error) {
        return handleError(res, error);
    }
};

export const listSessionAiArtifacts = async (req, res) => {
    try {
        const artifacts = await listAiArtifacts({
            sessionId: req.params.sessionId,
            userId: req.user._id,
            type: req.query.type,
            limit: req.query.limit === undefined ? undefined : Number(req.query.limit),
        });
        return res.json({ success: true, artifacts });
    } catch (error) {
        return handleError(res, error);
    }
};

export const getSessionAiArtifact = async (req, res) => {
    try {
        const artifact = await getAiArtifact({
            sessionId: req.params.sessionId,
            userId: req.user._id,
            artifactId: req.params.artifactId,
        });
        return res.json({ success: true, artifact });
    } catch (error) {
        return handleError(res, error);
    }
};
