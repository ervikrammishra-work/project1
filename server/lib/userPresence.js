export const userSocketMap = new Map();

export const registerUserSocket = (userId, socketId) => {
    let sockets = userSocketMap.get(userId);
    if (!sockets) {
        sockets = new Set();
        userSocketMap.set(userId, sockets);
    }
    const wasOffline = sockets.size === 0;
    sockets.add(socketId);
    return wasOffline;
};

export const unregisterUserSocket = (userId, socketId) => {
    const sockets = userSocketMap.get(userId);
    if (!sockets) return false;

    sockets.delete(socketId);
    if (sockets.size > 0) return false;

    userSocketMap.delete(userId);
    return true;
};

export const getOnlineUserIds = () => [...userSocketMap.keys()];

export const isUserOnline = (userId) => userSocketMap.has(userId);
