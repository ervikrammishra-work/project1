import Membership from "../models/Membership.js";
import Message from "../models/Message.js";

export const getAuthorizedPresenceUserIds = async (viewerId) => {
    const authorized = new Set([viewerId.toString()]);

    const directMessages = await Message.find({
        $or: [
            { senderId: viewerId },
            { receiverId: viewerId },
        ],
    }).select("senderId receiverId").lean();
    for (const message of directMessages) {
        authorized.add(message.senderId.toString());
        authorized.add(message.receiverId.toString());
    }

    const memberships = await Membership.find({
        userId: viewerId,
        status: "ACTIVE",
    }).select("sessionId").lean();
    const sessionIds = [...new Set(memberships.map(({ sessionId }) =>
        sessionId.toString(),
    ))];
    if (sessionIds.length > 0) {
        const sessionMembers = await Membership.find({
            sessionId: { $in: sessionIds },
            status: "ACTIVE",
        }).select("userId").lean();
        for (const membership of sessionMembers) {
            authorized.add(membership.userId.toString());
        }
    }

    return [...authorized];
};

export const authorizePresenceLookup = async (viewerId, requestedIds) =>
    getAuthorizedPresenceUserIds(viewerId).then((authorizedIds) => {
        const authorized = new Set(authorizedIds);
        return [...new Set(requestedIds)].filter((id) => authorized.has(id));
    });

export const emitPresenceToAuthorizedUsers = async (
    io,
    subjectUserId,
    event,
    payload,
) => {
    const recipients = await getAuthorizedPresenceUserIds(subjectUserId);
    for (const recipientId of recipients) {
        io.to(`user:${recipientId}`).emit(event, payload);
    }
};
