import mongoose from "mongoose";

const invalid = (res, message) =>
    res.status(400).json({ success: false, message });

export const validateMessageId = (req, res, next) => {
    const { id } = req.params;
    if (
        typeof id !== "string"
        || !/^[a-f\d]{24}$/i.test(id)
        || !mongoose.isValidObjectId(id)
    ) {
        return invalid(res, "Invalid message ID");
    }
    return next();
};

export const validateRecipientId = (req, res, next) => {
    const { id } = req.params;
    if (
        typeof id !== "string"
        || !/^[a-f\d]{24}$/i.test(id)
        || !mongoose.isValidObjectId(id)
    ) {
        return invalid(res, "Invalid recipient ID");
    }
    return next();
};

export const validateDirectMessage = (req, res, next) => {
    const body = req.body;
    const allowedKeys = ["clientMessageId", "text", "image"];
    if (
        !body
        || typeof body !== "object"
        || Array.isArray(body)
        || Object.keys(body).some((key) => !allowedKeys.includes(key))
        || typeof body.clientMessageId !== "string"
        || !/^[A-Za-z0-9_-]{8,128}$/.test(body.clientMessageId)
    ) {
        return invalid(res, "Invalid message details");
    }

    if (
        (body.text !== undefined
            && (typeof body.text !== "string" || body.text.trim().length > 4000))
        || (body.image !== undefined
            && (
                typeof body.image !== "string"
                || body.image.length > 4 * 1024 * 1024
                || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(body.image)
            ))
        || (!body.text?.trim() && !body.image)
    ) {
        return invalid(res, "Message must contain text or a supported image");
    }

    if (body.text !== undefined) body.text = body.text.trim();
    return next();
};
