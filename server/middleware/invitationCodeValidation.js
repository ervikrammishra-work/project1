import mongoose from "mongoose";
import { validateInvitationCodeExpiry } from "../services/invitationCodeService.js";
import { SessionServiceError } from "../lib/sessionErrors.js";

const invalid = (res, message) => res.status(400).json({ success: false, message });

export const validateInvitationCodeId = (req, res, next) => {
    if (!/^[a-f\d]{24}$/i.test(req.params.codeId ?? "")
        || !mongoose.isValidObjectId(req.params.codeId)) {
        return invalid(res, "Invalid codeId");
    }
    return next();
};

export const validateCreateInvitationCode = (req, res, next) => {
    try {
        validateInvitationCodeExpiry(req.body);
        return next();
    } catch (error) {
        if (error instanceof SessionServiceError) return invalid(res, error.message);
        throw error;
    }
};

export const validateRedeemInvitationCode = (req, res, next) => {
    if (
        req.body === null
        || typeof req.body !== "object"
        || Array.isArray(req.body)
        || Object.keys(req.body).some((key) => key !== "code")
        || typeof req.body.code !== "string"
        || req.body.code.length > 64
        || req.body.code.length < 16
    ) {
        return invalid(res, "Invalid invitation code");
    }
    return next();
};
