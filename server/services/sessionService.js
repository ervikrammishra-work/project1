import { createHash, randomBytes } from "node:crypto";
import mongoose from "mongoose";
import AuditEvent from "../models/AuditEvent.js";
import Membership from "../models/Membership.js";
import Notification from "../models/Notification.js";
import Session from "../models/Session.js";
import SessionInvitation from "../models/SessionInvitation.js";
import User from "../models/User.js";
import { SessionServiceError } from "../lib/sessionErrors.js";
import { withSessionTransaction } from "../lib/sessionTransaction.js";
import {
    removeSessionMemberSockets,
    removeSessionRoomSockets,
    emitToUser,
} from "../lib/sessionRealtime.js";
import {
    publishNotification,
    serializeNotification,
} from "./notificationService.js";

const INVITATION_LIFETIME_MS = 72 * 60 * 60 * 1000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const tokenHash = (token) => createHash("sha256").update(token).digest("hex");
const idString = (id) => id?.toString();
const transactionOptions = (session) => (session ? { session } : undefined);

const findSession = (sessionId, transaction) =>
    Session.findById(sessionId, null, transactionOptions(transaction));

const findMembership = (filter, transaction) =>
    Membership.findOne(filter, null, transactionOptions(transaction));

const findInvitation = (filter, transaction) =>
    SessionInvitation.findOne(filter, null, transactionOptions(transaction));

const createOneInTransaction = async (Model, document, transaction) => {
    const [created] = await Model.create([document], transactionOptions(transaction));
    return created;
};

const recordAudit = (event, transaction) =>
    createOneInTransaction(AuditEvent, event, transaction);

const requireSession = async (sessionId, transaction) => {
    const session = await findSession(sessionId, transaction);
    if (!session) throw new SessionServiceError(404, "Session not found");
    const ownerMembership = await findMembership({
        sessionId,
        userId: session.ownerId,
        role: "OWNER",
        status: "ACTIVE",
    }, transaction);
    if (!ownerMembership) {
        throw new SessionServiceError(409, "Session ownership records are inconsistent");
    }
    return session;
};

const requireActiveMembership = async (sessionId, userId, transaction) => {
    const membership = await findMembership({
        sessionId,
        userId,
        status: "ACTIVE",
    }, transaction);
    if (!membership) throw new SessionServiceError(403, "Active session membership required");
    const session = await findSession(sessionId, transaction);
    if (
        !session
        || (membership.role === "OWNER" && idString(userId) !== idString(session.ownerId))
        || (idString(userId) === idString(session.ownerId) && membership.role !== "OWNER")
    ) {
        throw new SessionServiceError(409, "Session ownership records are inconsistent");
    }
    return membership;
};

const requireActiveSession = (session) => {
    if (session.status !== "ACTIVE") {
        throw new SessionServiceError(409, "Session has ended");
    }
};

const requireAdminRole = (membership) => {
    if (membership.role !== "OWNER" && membership.role !== "ADMIN") {
        throw new SessionServiceError(403, "Session administrator permission required");
    }
};

const requireOwnerRole = (membership) => {
    if (membership.role !== "OWNER") {
        throw new SessionServiceError(403, "Session owner permission required");
    }
};

const newMembershipState = (existing, fields, transaction) => existing
    ? Membership.findByIdAndUpdate(existing._id, {
        $set: fields,
    }, { new: true, runValidators: true, session: transaction })
    : createOneInTransaction(Membership, fields, transaction);

const memberAlreadyActive = (membership) => {
    if (membership?.status === "ACTIVE") {
        throw new SessionServiceError(409, "User is already an active session member");
    }
};

const toSessionResponse = (session, membership) => ({
    session,
    membership: {
        role: membership.role,
        status: membership.status,
        joinedAt: membership.joinedAt,
    },
});

export const createSession = async (userId, body) => withSessionTransaction(async (transaction) => {
    const now = new Date();
    const [session] = await Session.create([{
        name: body.name.trim(),
        description: body.description?.trim() ?? "",
        ownerId: userId,
        joinPolicy: body.joinPolicy ?? "INVITE_ONLY",
        status: "ACTIVE",
        endedAt: null,
    }], transactionOptions(transaction));
    const [membership] = await Membership.create([{
        sessionId: session._id,
        userId,
        role: "OWNER",
        status: "ACTIVE",
        joinedAt: now,
    }], transactionOptions(transaction));
    await recordAudit({
        sessionId: session._id,
        actorId: userId,
        action: "SESSION_CREATED",
        metadata: { joinPolicy: session.joinPolicy },
    }, transaction);
    return toSessionResponse(session, membership);
});

export const listSessions = async (userId) => {
    const memberships = await Membership.find({ userId, status: "ACTIVE" });
    if (memberships.length === 0) return [];
    const sessions = await Session.find({
        _id: { $in: memberships.map((membership) => membership.sessionId) },
    });
    const membershipsBySession = new Map(
        memberships.map((membership) => [idString(membership.sessionId), membership]),
    );
    return sessions.map((session) => toSessionResponse(
        session,
        membershipsBySession.get(idString(session._id)),
    ));
};

export const authorizeSessionMember = async (sessionId, userId, transaction) => {
    const session = await requireSession(sessionId, transaction);
    const membership = await requireActiveMembership(sessionId, userId, transaction);
    return { session, membership };
};

export const serializeActiveSessionActivity = async (sessionId, transaction) => {
    const session = await Session.findOneAndUpdate(
        { _id: sessionId, status: "ACTIVE" },
        { $inc: { activityVersion: 1 } },
        { new: true, session: transaction },
    );
    if (!session) throw new SessionServiceError(409, "Session has ended");
    return session;
};

export const getSession = async (sessionId, userId) => {
    const { session, membership } = await authorizeSessionMember(sessionId, userId);
    return toSessionResponse(session, membership);
};

export const updateSession = async (sessionId, userId, body) =>
    withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        const actor = await requireActiveMembership(sessionId, userId, transaction);
        requireOwnerRole(actor);
        requireActiveSession(session);

        const changes = {};
        if (body.name !== undefined) changes.name = body.name.trim();
        if (body.description !== undefined) changes.description = body.description.trim();
        if (body.joinPolicy !== undefined) changes.joinPolicy = body.joinPolicy;
        const updated = await Session.findByIdAndUpdate(
            sessionId,
            { $set: changes },
            { new: true, runValidators: true, session: transaction },
        );
        await recordAudit({
            sessionId,
            actorId: userId,
            action: "SESSION_UPDATED",
            metadata: { fields: Object.keys(changes) },
        }, transaction);
        return toSessionResponse(updated, actor);
    });

export const endSession = async (sessionId, userId) => {
    const ended = await withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        const actor = await requireActiveMembership(sessionId, userId, transaction);
        requireOwnerRole(actor);
        requireActiveSession(session);
        const endedAt = new Date();
        const updated = await Session.findByIdAndUpdate(
            sessionId,
            { $set: { status: "ENDED", endedAt } },
            { new: true, runValidators: true, session: transaction },
        );
        await recordAudit({
            sessionId,
            actorId: userId,
            action: "SESSION_ENDED",
        }, transaction);
        return updated;
    });
    await removeSessionRoomSockets(sessionId, ended.endedAt);
    return ended;
};

export const listMembers = async (sessionId, userId) => {
    await requireSession(sessionId);
    await requireActiveMembership(sessionId, userId);
    const memberships = await Membership.find({ sessionId, status: "ACTIVE" });
    return Promise.all(memberships.map(async (membership) => {
        const user = await User.findById(membership.userId).select("fullname");
        return {
            _id: membership._id,
            sessionId: membership.sessionId,
            userId: membership.userId,
            fullname: user?.fullname ?? "Session participant",
            role: membership.role,
            status: membership.status,
            joinedAt: membership.joinedAt,
        };
    }));
};

export const listInvitations = async (sessionId, userId) => {
    await requireSession(sessionId);
    const actor = await requireActiveMembership(sessionId, userId);
    requireAdminRole(actor);
    const invitations = await SessionInvitation.find({ sessionId });
    const now = Date.now();
    return invitations.map((invitation) => ({
        _id: invitation._id,
        sessionId: invitation.sessionId,
        inviteeEmail: invitation.inviteeEmail,
        status: invitation.status === "PENDING" && invitation.expiresAt.getTime() <= now
            ? "EXPIRED"
            : invitation.status,
        expiresAt: invitation.expiresAt,
        acceptedAt: invitation.acceptedAt,
        revokedAt: invitation.revokedAt,
        createdAt: invitation.createdAt,
    }));
};

export const requestJoin = async (sessionId, userId) =>
    withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        requireActiveSession(session);
        if (session.joinPolicy !== "REQUEST_TO_JOIN") {
            throw new SessionServiceError(403, "This session is invitation only");
        }
        const existing = await findMembership({ sessionId, userId }, transaction);
        memberAlreadyActive(existing);
        if (existing?.status === "PENDING") {
            throw new SessionServiceError(409, "A join request is already pending");
        }
        const membership = await newMembershipState(existing, {
            sessionId,
            userId,
            role: "MEMBER",
            status: "PENDING",
            joinedAt: null,
        }, transaction);
        await recordAudit({
            sessionId,
            actorId: userId,
            targetUserId: userId,
            action: "JOIN_REQUESTED",
        }, transaction);
        return membership;
    });

export const listJoinRequests = async (sessionId, userId) => {
    await requireSession(sessionId);
    const actor = await requireActiveMembership(sessionId, userId);
    requireAdminRole(actor);
    const requests = await Membership.find({ sessionId, status: "PENDING" });
    return Promise.all(requests.map(async (membership) => {
        const user = await User.findById(membership.userId).select("fullname");
        return {
            _id: membership._id,
            sessionId: membership.sessionId,
            userId: membership.userId,
            fullname: user?.fullname ?? "Session participant",
            status: membership.status,
            createdAt: membership.createdAt,
        };
    }));
};

const requireManageableMembership = (actor, target) => {
    if (target.role === "OWNER") {
        throw new SessionServiceError(403, "The session owner cannot be modified");
    }
    if (actor.role === "ADMIN" && target.role !== "MEMBER") {
        throw new SessionServiceError(403, "Admins may manage ordinary members only");
    }
};

export const approveJoinRequest = async (sessionId, targetUserId, actorUserId) =>
    withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        requireActiveSession(session);
        const actor = await requireActiveMembership(sessionId, actorUserId, transaction);
        requireAdminRole(actor);
        const target = await findMembership({
            sessionId,
            userId: targetUserId,
            status: "PENDING",
        }, transaction);
        if (!target) throw new SessionServiceError(404, "Join request not found");
        const updated = await Membership.findByIdAndUpdate(target._id, {
            $set: { status: "ACTIVE", role: "MEMBER", joinedAt: new Date() },
        }, { new: true, runValidators: true, session: transaction });
        await recordAudit({
            sessionId,
            actorId: actorUserId,
            targetUserId,
            action: "JOIN_APPROVED",
        }, transaction);
        return updated;
    });

export const rejectJoinRequest = async (sessionId, targetUserId, actorUserId) =>
    withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        requireActiveSession(session);
        const actor = await requireActiveMembership(sessionId, actorUserId, transaction);
        requireAdminRole(actor);
        const target = await findMembership({
            sessionId,
            userId: targetUserId,
            status: "PENDING",
        }, transaction);
        if (!target) throw new SessionServiceError(404, "Join request not found");
        const updated = await Membership.findByIdAndUpdate(target._id, {
            $set: { status: "REJECTED", joinedAt: null },
        }, { new: true, runValidators: true, session: transaction });
        await recordAudit({
            sessionId,
            actorId: actorUserId,
            targetUserId,
            action: "JOIN_REJECTED",
        }, transaction);
        return updated;
    });

export const changeMemberRole = async (sessionId, targetUserId, actorUserId, role) =>
    withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        requireActiveSession(session);
        const actor = await requireActiveMembership(sessionId, actorUserId, transaction);
        requireOwnerRole(actor);
        const target = await findMembership({
            sessionId,
            userId: targetUserId,
            status: "ACTIVE",
        }, transaction);
        if (!target) throw new SessionServiceError(404, "Active member not found");
        if (target.role === "OWNER" || idString(target.userId) === idString(session.ownerId)) {
            throw new SessionServiceError(403, "The session owner role cannot be changed");
        }
        if (target.role === role) {
            throw new SessionServiceError(409, "Member already has this role");
        }
        const updated = await Membership.findByIdAndUpdate(target._id, {
            $set: { role },
        }, { new: true, runValidators: true, session: transaction });
        await recordAudit({
            sessionId,
            actorId: actorUserId,
            targetUserId,
            action: "ROLE_CHANGED",
            metadata: { from: target.role, to: role },
        }, transaction);
        return updated;
    });

export const removeMember = async (sessionId, targetUserId, actorUserId) => {
    const removed = await withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        requireActiveSession(session);
        const actor = await requireActiveMembership(sessionId, actorUserId, transaction);
        requireAdminRole(actor);
        const target = await findMembership({
            sessionId,
            userId: targetUserId,
            status: "ACTIVE",
        }, transaction);
        if (!target) throw new SessionServiceError(404, "Active member not found");
        requireManageableMembership(actor, target);
        await serializeActiveSessionActivity(sessionId, transaction);
        const updated = await Membership.findByIdAndUpdate(target._id, {
            $set: { status: "REMOVED", joinedAt: null },
        }, { new: true, runValidators: true, session: transaction });
        await recordAudit({
            sessionId,
            actorId: actorUserId,
            targetUserId,
            action: "MEMBER_REMOVED",
        }, transaction);
        return updated;
    });
    await removeSessionMemberSockets(sessionId, targetUserId);
    return removed;
};

export const leaveSession = async (sessionId, userId) => {
    const left = await withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        requireActiveSession(session);
        const actor = await requireActiveMembership(sessionId, userId, transaction);
        if (actor.role === "OWNER" || idString(session.ownerId) === idString(userId)) {
            throw new SessionServiceError(409, "The owner cannot leave an active session");
        }
        await serializeActiveSessionActivity(sessionId, transaction);
        const updated = await Membership.findByIdAndUpdate(actor._id, {
            $set: { status: "REMOVED", joinedAt: null },
        }, { new: true, runValidators: true, session: transaction });
        await recordAudit({
            sessionId,
            actorId: userId,
            targetUserId: userId,
            action: "MEMBER_LEFT",
        }, transaction);
        return updated;
    });
    await removeSessionMemberSockets(sessionId, userId);
    return left;
};

export const createInvitation = async (sessionId, actorUserId, body) => {
    const result = await withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        requireActiveSession(session);
        const actor = await requireActiveMembership(sessionId, actorUserId, transaction);
        requireAdminRole(actor);

        let inviteeUserId = null;
        let inviteeEmail = null;
        if (body.userId) {
            inviteeUserId = body.userId;
            const invitee = await User.findById(inviteeUserId, null, transactionOptions(transaction));
            if (!invitee) throw new SessionServiceError(404, "Invitee not found");
            inviteeEmail = String(invitee.email).trim().toLowerCase();
            const existingMembership = await findMembership({
                sessionId,
                userId: inviteeUserId,
            }, transaction);
            memberAlreadyActive(existingMembership);
        } else {
            inviteeEmail = body.email.trim().toLowerCase();
            const emailPattern = new RegExp(`^${inviteeEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i");
            const invitee = await User.findOne({ email: emailPattern }, null, transactionOptions(transaction));
            if (invitee) {
                inviteeUserId = invitee._id;
                const existingMembership = await findMembership({
                    sessionId,
                    userId: inviteeUserId,
                }, transaction);
                memberAlreadyActive(existingMembership);
            }
        }

        const inviteeFilter = inviteeUserId
            ? { inviteeUserId }
            : { inviteeEmail };
        await SessionInvitation.updateMany({
            sessionId,
            status: "PENDING",
            expiresAt: { $lte: new Date() },
            ...inviteeFilter,
        }, {
            $set: { status: "EXPIRED" },
        }, { ...transactionOptions(transaction), runValidators: true });
        if (inviteeEmail) {
            await SessionInvitation.updateMany({
                sessionId,
                status: "PENDING",
                expiresAt: { $lte: new Date() },
                inviteeEmail,
            }, {
                $set: { status: "EXPIRED" },
            }, { ...transactionOptions(transaction), runValidators: true });
        }
        const pending = await findInvitation({
            sessionId,
            status: "PENDING",
            expiresAt: { $gt: new Date() },
            ...inviteeFilter,
        }, transaction);
        const pendingByEmail = inviteeEmail
            ? await findInvitation({
                sessionId,
                status: "PENDING",
                expiresAt: { $gt: new Date() },
                inviteeEmail,
            }, transaction)
            : null;
        if (pending || pendingByEmail) {
            throw new SessionServiceError(409, "A pending invitation already exists");
        }

        const token = randomBytes(32).toString("base64url");
        const expiresAt = new Date(Date.now() + INVITATION_LIFETIME_MS);
        const [invitation] = await SessionInvitation.create([{
            sessionId,
            inviterId: actorUserId,
            inviteeUserId,
            inviteeEmail,
            tokenHash: tokenHash(token),
            status: "PENDING",
            expiresAt,
        }], transactionOptions(transaction));
        let notification = null;
        if (inviteeUserId) {
            const inviter = await User.findById(
                actorUserId,
                null,
                transactionOptions(transaction),
            ).select("fullname");
            [notification] = await Notification.create([{
                recipient: inviteeUserId,
                type: "SESSION_INVITATION",
                title: "Session invitation",
                message: `${inviter?.fullname || "A session administrator"} invited you to join ${session.name}`,
                sessionId,
                invitationId: invitation._id,
                invitationStatus: "PENDING",
                readAt: null,
                idempotencyKey: `session-invitation:${invitation._id}`,
            }], transactionOptions(transaction));
        }
        await recordAudit({
            sessionId,
            actorId: actorUserId,
            targetUserId: inviteeUserId,
            action: "INVITATION_CREATED",
            metadata: { inviteeEmail: inviteeUserId ? undefined : inviteeEmail },
        }, transaction);

        return {
            invitation: {
                _id: invitation._id,
                sessionId: invitation.sessionId,
                inviteeEmail: invitation.inviteeEmail,
                status: invitation.status,
                expiresAt: invitation.expiresAt,
            },
            token,
            notification,
            recipientId: inviteeUserId,
        };
    });
    if (result.notification) {
        publishNotification(result.recipientId, "notification:new", result.notification);
    }
    return { invitation: result.invitation, token: result.token };
};

export const revokeInvitation = async (sessionId, invitationId, actorUserId) => {
    const result = await withSessionTransaction(async (transaction) => {
        const session = await requireSession(sessionId, transaction);
        requireActiveSession(session);
        const actor = await requireActiveMembership(sessionId, actorUserId, transaction);
        requireAdminRole(actor);
        const invitation = await SessionInvitation.findOneAndUpdate({
            _id: invitationId,
            sessionId,
            status: "PENDING",
        }, {
            $set: { status: "REVOKED", revokedAt: new Date() },
        }, { new: true, runValidators: true, session: transaction });
        if (!invitation) throw new SessionServiceError(404, "Pending invitation not found");
        let notification = null;
        if (invitation.inviteeUserId) {
            notification = await Notification.findOneAndUpdate({
                recipient: invitation.inviteeUserId,
                invitationId: invitation._id,
                type: "SESSION_INVITATION",
            }, {
                $set: { invitationStatus: "REVOKED" },
            }, { new: true, runValidators: true, session: transaction });
        }
        await recordAudit({
            sessionId,
            actorId: actorUserId,
            targetUserId: invitation.inviteeUserId,
            action: "INVITATION_REVOKED",
        }, transaction);
        return {
            invitation: {
            _id: invitation._id,
            sessionId: invitation.sessionId,
            inviteeUserId: invitation.inviteeUserId,
            inviteeEmail: invitation.inviteeEmail,
            status: invitation.status,
            expiresAt: invitation.expiresAt,
            revokedAt: invitation.revokedAt,
            },
            notification,
            recipientId: invitation.inviteeUserId,
        };
    });
    if (result.notification) {
        publishNotification(result.recipientId, "notification:updated", result.notification);
    }
    return result.invitation;
};

const requireInvitationRecipient = (invitation, user) => {
    const userId = user._id;
    if (
        (invitation.inviteeUserId && idString(invitation.inviteeUserId) !== idString(userId))
        || (
            invitation.inviteeEmail
            && invitation.inviteeEmail !== String(user.email).trim().toLowerCase()
        )
    ) {
        throw new SessionServiceError(403, "Invitation belongs to another user");
    }
};

const acceptInvitationInTransaction = async (invitation, user, transaction) => {
    const now = new Date();
    if (invitation.expiresAt <= now) throw new SessionServiceError(410, "Invitation has expired");
    requireInvitationRecipient(invitation, user);
    const session = await requireSession(invitation.sessionId, transaction);
    requireActiveSession(session);
    const accepted = await SessionInvitation.findOneAndUpdate({
        _id: invitation._id,
        status: "PENDING",
        expiresAt: { $gt: now },
    }, {
        $set: { status: "ACCEPTED", acceptedAt: now },
    }, { new: false, runValidators: true, session: transaction });
    if (!accepted) throw new SessionServiceError(404, "Invitation not found or expired");

    const userId = user._id;
    const existing = await findMembership({
        sessionId: invitation.sessionId,
        userId,
    }, transaction);
    memberAlreadyActive(existing);
    const membership = await newMembershipState(existing, {
        sessionId: invitation.sessionId,
        userId,
        role: "MEMBER",
        status: "ACTIVE",
        joinedAt: now,
    }, transaction);
    const notification = await Notification.findOneAndUpdate({
        recipient: userId,
        invitationId: invitation._id,
        type: "SESSION_INVITATION",
    }, {
        $set: { readAt: now, invitationStatus: "ACCEPTED" },
    }, { new: true, runValidators: true, session: transaction });
    await recordAudit({
        sessionId: invitation.sessionId,
        actorId: userId,
        targetUserId: userId,
        action: "INVITATION_ACCEPTED",
    }, transaction);
    return {
        membership,
        sessionId: invitation.sessionId,
        invitationId: invitation._id,
        userId,
        inviterId: invitation.inviterId,
        notification,
    };
};

const publishInvitationAction = (result, event) => {
    if (result.notification) {
        publishNotification(result.userId, "notification:updated", result.notification);
    }
    emitToUser(result.inviterId, event, {
        sessionId: idString(result.sessionId),
        invitationId: idString(result.invitationId),
        status: event === "session:invitation-accepted" ? "ACCEPTED" : "DECLINED",
    });
};

export const acceptInvitation = async (token, user) => {
    const result = await withSessionTransaction(async (transaction) => {
        if (typeof token !== "string" || token.length < 40 || token.length > 100) {
            return { notFound: true };
        }
        const now = new Date();
        const invitation = await findInvitation({
            tokenHash: tokenHash(token),
            status: "PENDING",
        }, transaction);
        if (!invitation) return { notFound: true };
        if (invitation.expiresAt <= now) {
            await SessionInvitation.findOneAndUpdate({
                _id: invitation._id,
                status: "PENDING",
            }, {
                $set: { status: "EXPIRED" },
            }, { new: true, runValidators: true, session: transaction });
            const notification = await Notification.findOneAndUpdate({
                recipient: user._id,
                invitationId: invitation._id,
                type: "SESSION_INVITATION",
            }, {
                $set: { invitationStatus: "EXPIRED" },
            }, { new: true, runValidators: true, session: transaction });
            return { expired: true, notification, userId: user._id };
        }
        return acceptInvitationInTransaction(invitation, user, transaction);
    });
    if (result.notFound) throw new SessionServiceError(404, "Invitation not found");
    if (result.expired) {
        if (result.notification) {
            publishNotification(result.userId, "notification:updated", result.notification);
        }
        throw new SessionServiceError(410, "Invitation has expired");
    }
    publishInvitationAction(result, "session:invitation-accepted");
    return result.membership;
};

export const acceptInvitationNotification = async (notificationId, user) => {
    const result = await withSessionTransaction(async (transaction) => {
        const notification = await Notification.findOne({
            _id: notificationId,
            recipient: user._id,
            type: "SESSION_INVITATION",
        }, null, { session: transaction });
        if (!notification) throw new SessionServiceError(404, "Notification not found");
        const invitation = await findInvitation({
            _id: notification.invitationId,
            status: "PENDING",
        }, transaction);
        if (!invitation) throw new SessionServiceError(409, "Invitation is no longer pending");
        return acceptInvitationInTransaction(invitation, user, transaction);
    });
    publishInvitationAction(result, "session:invitation-accepted");
    return result.membership;
};

export const declineInvitationNotification = async (notificationId, user) => {
    const result = await withSessionTransaction(async (transaction) => {
        const notification = await Notification.findOne({
            _id: notificationId,
            recipient: user._id,
            type: "SESSION_INVITATION",
        }, null, { session: transaction });
        if (!notification) throw new SessionServiceError(404, "Notification not found");
        const invitation = await findInvitation({
            _id: notification.invitationId,
            status: "PENDING",
        }, transaction);
        if (!invitation) throw new SessionServiceError(409, "Invitation is no longer pending");
        requireInvitationRecipient(invitation, user);
        const now = new Date();
        if (invitation.expiresAt <= now) {
            throw new SessionServiceError(410, "Invitation has expired");
        }
        const declined = await SessionInvitation.findOneAndUpdate({
            _id: invitation._id,
            status: "PENDING",
            expiresAt: { $gt: now },
        }, {
            $set: { status: "DECLINED" },
        }, { new: true, runValidators: true, session: transaction });
        if (!declined) throw new SessionServiceError(409, "Invitation is no longer pending");
        const updatedNotification = await Notification.findOneAndUpdate({
            _id: notification._id,
            recipient: user._id,
        }, {
            $set: { readAt: now, invitationStatus: "DECLINED" },
        }, { new: true, runValidators: true, session: transaction });
        await recordAudit({
            sessionId: invitation.sessionId,
            actorId: user._id,
            targetUserId: user._id,
            action: "INVITATION_DECLINED",
        }, transaction);
        return {
            membership: null,
            sessionId: invitation.sessionId,
            invitationId: invitation._id,
            userId: user._id,
            inviterId: invitation.inviterId,
            notification: updatedNotification,
        };
    });
    publishInvitationAction(result, "session:invitation-declined");
    return result.notification ? serializeNotification(result.notification) : null;
};

export const validateInvitationInput = (body) => {
    const hasUserId = body?.userId !== undefined;
    const hasEmail = body?.email !== undefined;
    if (hasUserId === hasEmail) {
        throw new SessionServiceError(400, "Provide exactly one invitee userId or email");
    }
    if (hasUserId && (
        typeof body.userId !== "string"
        || !/^[a-f\d]{24}$/i.test(body.userId)
        || !mongoose.isValidObjectId(body.userId)
    )) {
        throw new SessionServiceError(400, "Invalid invitee userId");
    }
    if (hasEmail && (
        typeof body.email !== "string"
        || body.email.trim().length > 254
        || !EMAIL_PATTERN.test(body.email.trim())
    )) {
        throw new SessionServiceError(400, "Invalid invitee email");
    }
};
