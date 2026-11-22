import { SessionServiceError } from "../lib/sessionErrors.js";
import * as sessionService from "../services/sessionService.js";

const respond = (handler, status = 200) => async (req, res) => {
    try {
        const data = await handler(req);
        return res.status(status).json({ success: true, ...data });
    } catch (error) {
        if (error instanceof SessionServiceError) {
            return res.status(error.status).json({ success: false, message: error.message });
        }
        if (error?.code === 11000) {
            return res.status(409).json({ success: false, message: "Conflicting session state" });
        }
        console.error("Session request failed");
        return res.status(500).json({ success: false, message: "Session request failed" });
    }
};

const actorId = (req) => req.user._id;

export const createSession = respond(async (req) => ({
    ...await sessionService.createSession(actorId(req), req.body),
}), 201);

export const listSessions = respond(async (req) => ({
    sessions: await sessionService.listSessions(actorId(req)),
}));

export const getSession = respond(async (req) => ({
    ...await sessionService.getSession(req.params.sessionId, actorId(req)),
}));

export const updateSession = respond(async (req) => ({
    ...await sessionService.updateSession(req.params.sessionId, actorId(req), req.body),
}));

export const endSession = respond(async (req) => ({
    session: await sessionService.endSession(req.params.sessionId, actorId(req)),
}));

export const leaveSession = respond(async (req) => ({
    membership: await sessionService.leaveSession(req.params.sessionId, actorId(req)),
}));

export const listMembers = respond(async (req) => ({
    members: await sessionService.listMembers(req.params.sessionId, actorId(req)),
}));

export const listInvitations = respond(async (req) => ({
    invitations: await sessionService.listInvitations(req.params.sessionId, actorId(req)),
}));

export const requestJoin = respond(async (req) => ({
    membership: await sessionService.requestJoin(req.params.sessionId, actorId(req)),
}), 202);

export const listJoinRequests = respond(async (req) => ({
    requests: await sessionService.listJoinRequests(req.params.sessionId, actorId(req)),
}));

export const approveJoinRequest = respond(async (req) => ({
    membership: await sessionService.approveJoinRequest(
        req.params.sessionId,
        req.params.userId,
        actorId(req),
    ),
}));

export const rejectJoinRequest = respond(async (req) => ({
    membership: await sessionService.rejectJoinRequest(
        req.params.sessionId,
        req.params.userId,
        actorId(req),
    ),
}));

export const changeMemberRole = respond(async (req) => ({
    membership: await sessionService.changeMemberRole(
        req.params.sessionId,
        req.params.userId,
        actorId(req),
        req.body.role,
    ),
}));

export const removeMember = respond(async (req) => ({
    membership: await sessionService.removeMember(
        req.params.sessionId,
        req.params.userId,
        actorId(req),
    ),
}));

export const createInvitation = respond(async (req) => ({
    ...await sessionService.createInvitation(req.params.sessionId, actorId(req), req.body),
}), 201);

export const revokeInvitation = respond(async (req) => ({
    invitation: await sessionService.revokeInvitation(
        req.params.sessionId,
        req.params.invitationId,
        actorId(req),
    ),
}));

export const acceptInvitation = respond(async (req) => ({
    membership: await sessionService.acceptInvitation(req.params.token, req.user),
}));
