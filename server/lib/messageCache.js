import redisClient from "./redis.js";

export const conversationCacheKeys = (firstUserId, secondUserId) => [
    `messages:${firstUserId}:${secondUserId}`,
    `messages:${secondUserId}:${firstUserId}`,
];

export const invalidateConversationCache = async (firstUserId, secondUserId) => {
    const results = await Promise.allSettled(
        conversationCacheKeys(firstUserId, secondUserId)
            .map((key) => Promise.resolve().then(() => redisClient.del(key))),
    );
    const succeeded = results.every((result) => result.status === "fulfilled");
    if (!succeeded) {
        console.error("Direct-message cache invalidation failed");
    }
    return succeeded;
};

export const getCachedConversation = async (key) => {
    try {
        return await redisClient.get(key);
    } catch {
        console.error("Direct-message cache read failed");
        return null;
    }
};

export const cacheConversation = async (key, messages) => {
    try {
        await redisClient.set(key, JSON.stringify(messages), { EX: 300 });
    } catch {
        console.error("Direct-message cache write failed");
    }
};
