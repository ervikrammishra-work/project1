import express from "express";
import {
    approveJoinRequest,
    changeMemberRole,
    createInvitation,
    createSession,
    endSession,
    getSession,
    leaveSession,
    listInvitations,
    listJoinRequests,
    listMembers,
    listSessions,
    rejectJoinRequest,
    removeMember,
    requestJoin,
    revokeInvitation,
    updateSession,
} from "../controllers/sessionController.js";
import {
    createCode,
    listCodes,
    revokeCode,
} from "../controllers/invitationCodeController.js";
import {
    createSessionMessageHandler,
    getSessionMessagesHandler,
} from "../controllers/sessionMessageController.js";
import {
    askSessionAi,
    generateSessionAiArtifact,
    getSessionAiArtifact,
    listSessionAiArtifacts,
} from "../controllers/sessionAiController.js";
import { protectRoute } from "../middleware/auth.js";
import { protectCsrf } from "../middleware/csrf.js";
import { createRateLimiter } from "../middleware/rateLimit.js";
import {
    validateCreateSession,
    validateEmptyBody,
    validateInvitation,
    validateRoleChange,
    validateSessionAndUserIds,
    validateSessionId,
    validateSessionInvitationId,
    validateMessagePagination,
    validateSessionMessage,
    validateSessionUpdate,
} from "../middleware/sessionValidation.js";
import {
    validateCreateInvitationCode,
    validateInvitationCodeId,
} from "../middleware/invitationCodeValidation.js";
import {
    validateAiArtifactId,
    validateAiArtifactQuery,
    validateAiQuestion,
    validateAiRequest,
    validateAiSessionId,
} from "../middleware/sessionAiValidation.js";

const sessionsRoutes = express.Router();
const joinRequestLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 20 });
const invitationLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 20 });
const sessionAiLimit = createRateLimiter({ windowMs: 15 * 60 * 1000, maxRequests: 10 });

sessionsRoutes.use(protectRoute);
sessionsRoutes.use(protectCsrf);

sessionsRoutes.post("/", validateCreateSession, createSession);
sessionsRoutes.get("/", listSessions);
sessionsRoutes.get("/:sessionId", validateSessionId, getSession);
sessionsRoutes.get(
    "/:sessionId/messages",
    validateSessionId,
    validateMessagePagination,
    getSessionMessagesHandler,
);
sessionsRoutes.post(
    "/:sessionId/ai/generate",
    validateAiSessionId,
    validateAiRequest,
    sessionAiLimit,
    generateSessionAiArtifact,
);
sessionsRoutes.post(
    "/:sessionId/ai/ask",
    validateAiSessionId,
    validateAiQuestion,
    sessionAiLimit,
    askSessionAi,
);
sessionsRoutes.get(
    "/:sessionId/ai/artifacts",
    validateAiSessionId,
    validateAiArtifactQuery,
    listSessionAiArtifacts,
);
sessionsRoutes.get(
    "/:sessionId/ai/artifacts/:artifactId",
    validateAiSessionId,
    validateAiArtifactId,
    getSessionAiArtifact,
);
sessionsRoutes.post(
    "/:sessionId/messages",
    validateSessionId,
    validateSessionMessage,
    createSessionMessageHandler,
);
sessionsRoutes.patch("/:sessionId", validateSessionId, validateSessionUpdate, updateSession);
sessionsRoutes.post("/:sessionId/end", validateSessionId, validateEmptyBody, endSession);
sessionsRoutes.post("/:sessionId/leave", validateSessionId, validateEmptyBody, leaveSession);
sessionsRoutes.get("/:sessionId/members", validateSessionId, listMembers);
sessionsRoutes.get("/:sessionId/invitations", validateSessionId, listInvitations);
sessionsRoutes.post(
    "/:sessionId/join-requests",
    validateSessionId,
    joinRequestLimit,
    validateEmptyBody,
    requestJoin,
);
sessionsRoutes.get("/:sessionId/join-requests", validateSessionId, listJoinRequests);
sessionsRoutes.post(
    "/:sessionId/join-requests/:userId/approve",
    validateSessionAndUserIds,
    validateEmptyBody,
    approveJoinRequest,
);
sessionsRoutes.post(
    "/:sessionId/join-requests/:userId/reject",
    validateSessionAndUserIds,
    validateEmptyBody,
    rejectJoinRequest,
);
sessionsRoutes.patch(
    "/:sessionId/members/:userId/role",
    validateSessionAndUserIds,
    validateRoleChange,
    changeMemberRole,
);
sessionsRoutes.delete(
    "/:sessionId/members/:userId",
    validateSessionAndUserIds,
    removeMember,
);
sessionsRoutes.post(
    "/:sessionId/invitations",
    validateSessionId,
    invitationLimit,
    validateInvitation,
    createInvitation,
);
sessionsRoutes.post(
    "/:sessionId/invitation-codes",
    validateSessionId,
    invitationLimit,
    validateCreateInvitationCode,
    createCode,
);
sessionsRoutes.get(
    "/:sessionId/invitation-codes",
    validateSessionId,
    listCodes,
);
sessionsRoutes.delete(
    "/:sessionId/invitation-codes/:codeId",
    validateSessionId,
    validateInvitationCodeId,
    validateEmptyBody,
    revokeCode,
);
sessionsRoutes.delete(
    "/:sessionId/invitations/:invitationId",
    validateSessionId,
    validateSessionInvitationId,
    revokeInvitation,
);

export default sessionsRoutes;
