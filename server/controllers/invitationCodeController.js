import { SessionServiceError } from "../lib/sessionErrors.js";
import * as invitationCodeService from "../services/invitationCodeService.js";

const respond = (handler, status = 200) => async (req, res) => {
    try {
        return res.status(status).json({ success: true, ...(await handler(req)) });
    } catch (error) {
        if (error instanceof SessionServiceError) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "Invitation code conflict" });
        }
        console.error("Invitation code request failed");
        return res.status(500).json({ success: false, message: "Invitation code request failed" });
    }
};

export const createCode = respond(async (req) => invitationCodeService.createInvitationCode(
    req.params.sessionId,
    req.user._id,
    req.body,
), 201);

export const listCodes = respond(async (req) => ({
    invitationCodes: await invitationCodeService.listInvitationCodes(
        req.params.sessionId,
        req.user._id,
    ),
}));

export const revokeCode = respond(async (req) => ({
    invitationCode: await invitationCodeService.revokeInvitationCode(
        req.params.sessionId,
        req.params.codeId,
        req.user._id,
    ),
}));

export const redeemCode = respond(async (req) => invitationCodeService.redeemInvitationCode(
    req.user._id,
    req.body.code,
));
