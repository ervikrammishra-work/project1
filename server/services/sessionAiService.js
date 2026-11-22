import { createHash } from "node:crypto";
import SessionAiArtifact from "../models/SessionAiArtifact.js";
import SessionMessage from "../models/SessionMessage.js";
import { getAiConfig } from "../lib/aiConfig.js";
import { SessionServiceError } from "../lib/sessionErrors.js";
import { authorizeSessionMember } from "./sessionService.js";
import { AI_PROMPT_VERSION, generateStructuredResponse } from "./aiProvider.js";

export const AI_CONTEXT_MAX_MESSAGES = 200;
export const AI_CONTEXT_MAX_BYTES = 48 * 1024;
export const AI_ARTIFACT_LIST_MAX = 50;
export const AI_ARTIFACT_TYPES = Object.freeze([
    "SUMMARY",
    "MEETING_NOTES",
    "ACTION_ITEMS",
    "DECISIONS",
    "ANSWER",
]);

const digest = (value) => createHash("sha256").update(value).digest("hex");

const toContextMessages = (records) => {
    const speakerIds = new Map();
    return records.map((record, index) => {
        const senderId = record.senderId.toString();
        if (!speakerIds.has(senderId)) {
            speakerIds.set(senderId, `Participant ${speakerIds.size + 1}`);
        }
        return {
            id: `message-${index + 1}`,
            senderId: speakerIds.get(senderId),
            createdAt: record.createdAt.toISOString(),
            body: record.body,
        };
    });
};

const selectBoundedContext = (records) => {
    const selectedRecords = [];
    for (const record of records) {
        const candidate = toContextMessages([...selectedRecords, record].reverse());
        if (
            selectedRecords.length > 0
            && Buffer.byteLength(JSON.stringify(candidate), "utf8") > AI_CONTEXT_MAX_BYTES
        ) {
            break;
        }
        selectedRecords.push(record);
        if (selectedRecords.length >= AI_CONTEXT_MAX_MESSAGES) break;
    }
    return toContextMessages(selectedRecords.reverse());
};

const toPublicArtifact = (artifact) => ({
    id: artifact._id.toString(),
    sessionId: artifact.sessionId.toString(),
    type: artifact.type,
    question: artifact.question ?? null,
    content: artifact.content,
    model: artifact.model,
    promptVersion: artifact.promptVersion,
    sourceMessageCount: artifact.sourceMessageCount,
    contextTruncated: artifact.contextTruncated,
    contextWindow: artifact.contextWindow,
    createdAt: artifact.createdAt,
});

const loadAuthorizedContext = async (sessionId, userId) => {
    const { session } = await authorizeSessionMember(sessionId, userId);
    if (session.status !== "ACTIVE") {
        throw new SessionServiceError(409, "AI generation is unavailable after the session has ended");
    }
    const [records, totalMessageCount] = await Promise.all([
        SessionMessage.find({ sessionId })
            .sort({ createdAt: -1, _id: -1 })
            .limit(AI_CONTEXT_MAX_MESSAGES)
            .select("_id senderId body createdAt")
            .lean(),
        SessionMessage.countDocuments({ sessionId }),
    ]);
    if (totalMessageCount === 0) {
        throw new SessionServiceError(409, "Add session messages before requesting AI analysis");
    }
    const messages = selectBoundedContext(records);
    if (messages.length === 0) {
        throw new SessionServiceError(409, "No session messages fit the AI context limit");
    }
    const oldest = messages[0];
    const newest = messages.at(-1);
    return {
        session,
        messages,
        sourceMessageCount: totalMessageCount,
        contextTruncated: messages.length < totalMessageCount,
        contextWindow: {
            includedMessageCount: messages.length,
            firstMessageAt: oldest.createdAt,
            lastMessageAt: newest.createdAt,
        },
    };
};

const contextFingerprint = (messages) => digest(JSON.stringify(messages));

const findIdempotentArtifact = async ({
    sessionId,
    requestedBy,
    idempotencyKey,
    inputHash,
    type,
}) => {
    const existing = await SessionAiArtifact.findOne({
        sessionId,
        requestedBy,
        idempotencyKey,
    });
    if (!existing) return null;
    if (existing.type !== type || existing.inputHash !== inputHash) {
        throw new SessionServiceError(409, "Idempotency key was already used for a different AI request");
    }
    return toPublicArtifact(existing);
};

export const createAiArtifact = async ({
    sessionId,
    userId,
    type,
    idempotencyKey,
    question = null,
}) => {
    const { messages, sourceMessageCount, contextTruncated, contextWindow } =
        await loadAuthorizedContext(sessionId, userId);
    const { model } = getAiConfig();
    const inputHash = digest(JSON.stringify({
        type,
        question,
        context: contextFingerprint(messages),
    }));
    const prior = await findIdempotentArtifact({
        sessionId,
        requestedBy: userId,
        idempotencyKey,
        inputHash,
        type,
    });
    if (prior) return { artifact: prior, duplicate: true };

    const { content, model: usedModel } = await generateStructuredResponse({
        type,
        messages,
        question,
    });
    const artifactData = {
        sessionId,
        requestedBy: userId,
        type,
        question,
        content,
        idempotencyKey,
        inputHash,
        model: usedModel || model,
        promptVersion: AI_PROMPT_VERSION,
        sourceMessageCount,
        contextTruncated,
        contextWindow,
    };

    try {
        const artifact = await SessionAiArtifact.create(artifactData);
        return { artifact: toPublicArtifact(artifact), duplicate: false };
    } catch (error) {
        if (error?.code !== 11000) throw error;
        const raced = await findIdempotentArtifact({
            sessionId,
            requestedBy: userId,
            idempotencyKey,
            inputHash,
            type,
        });
        if (!raced) throw error;
        return { artifact: raced, duplicate: true };
    }
};

export const listAiArtifacts = async ({ sessionId, userId, type, limit }) => {
    await authorizeSessionMember(sessionId, userId);
    if (type !== undefined && !AI_ARTIFACT_TYPES.includes(type)) {
        throw new SessionServiceError(400, "Unsupported AI artifact type");
    }
    const pageSize = limit ?? 20;
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > AI_ARTIFACT_LIST_MAX) {
        throw new SessionServiceError(400, "Artifact limit must be between 1 and 50");
    }
    const filter = { sessionId };
    if (type) filter.type = type;
    const artifacts = await SessionAiArtifact.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .limit(pageSize)
        .lean();
    return artifacts.map(toPublicArtifact);
};

export const getAiArtifact = async ({ sessionId, userId, artifactId }) => {
    await authorizeSessionMember(sessionId, userId);
    const artifact = await SessionAiArtifact.findOne({
        _id: artifactId,
        sessionId,
    }).lean();
    if (!artifact) throw new SessionServiceError(404, "AI artifact not found");
    return toPublicArtifact(artifact);
};
