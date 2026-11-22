import { SessionServiceError } from "../lib/sessionErrors.js";
import { emitPersistedSessionMessage } from "../lib/sessionRealtime.js";
import {
    createSessionMessage,
    getSessionMessages,
} from "../services/sessionMessageService.js";

const handleError = (res, error) => {
    if (error instanceof SessionServiceError) {
        return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error?.code === 11000) {
        return res.status(409).json({ success: false, message: "Conflicting message state" });
    }
    console.error("Session message request failed");
    return res.status(500).json({ success: false, message: "Session message request failed" });
};

export const getSessionMessagesHandler = async (req, res) => {
    try {
        const result = await getSessionMessages(req.params.sessionId, req.user._id, {
            cursor: req.query.cursor,
            after: req.query.after,
            limit: req.query.limit === undefined ? undefined : Number(req.query.limit),
        });
        return res.json({ success: true, ...result });
    } catch (error) {
        return handleError(res, error);
    }
};

export const createSessionMessageHandler = async (req, res) => {
    try {
        const result = await createSessionMessage(
            req.params.sessionId,
            req.user._id,
            req.body,
        );
        if (result.created) {
            await emitPersistedSessionMessage(req.params.sessionId, result.message);
        }
        return res.status(result.created ? 201 : 200).json({
            success: true,
            message: result.message,
            duplicate: !result.created,
        });
    } catch (error) {
        return handleError(res, error);
    }
};
