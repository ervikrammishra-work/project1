import Redis from "ioredis";

export const PRESENCE_SOCKET_PREFIX = "presence:{presence}:socket:";
export const PRESENCE_USER_PREFIX = "presence:{presence}:sockets:";
export const PRESENCE_LAST_SEEN_KEY = "presence:{presence}:last_seen";
export const PRESENCE_ONLINE_USERS_KEY = "presence:{presence}:online_users";
export const PRESENCE_HEARTBEAT_KEY = "presence:{presence}:heartbeats";

const connectScript = `
local socketKey = KEYS[1]
local socketsKey = KEYS[2]
local lastSeenKey = KEYS[3]
local userId = ARGV[1]
local socketId = ARGV[2]
local ttlMs = ARGV[3]
local nowMs = ARGV[4]

local previousOwner = redis.call("GET", socketKey)
if previousOwner and previousOwner ~= userId then
  return {0, "IGNORED"}
end

local before = redis.call("SCARD", socketsKey)
redis.call("SADD", socketsKey, socketId)
redis.call("SET", socketKey, userId, "PX", ttlMs)
redis.call("HSET", KEYS[6], socketId, nowMs)

local remaining = redis.call("SCARD", socketsKey)
if before == 0 and remaining > 0 then
  redis.call("HDEL", lastSeenKey, userId)
  redis.call("SADD", KEYS[5], userId)
  return {1, "ONLINE"}
end
if remaining > 0 then
  redis.call("SADD", KEYS[5], userId)
end
return {0, "ONLINE"}
`;

const disconnectScript = `
local socketKey = KEYS[1]
local socketsKey = KEYS[2]
local lastSeenKey = KEYS[3]
local socketId = ARGV[1]
local userId = ARGV[2]
local nowMs = ARGV[3]

local owner = redis.call("GET", socketKey)
if owner and owner ~= userId then
  return {0, "IGNORED"}
end

local removed = redis.call("SREM", socketsKey, socketId)
redis.call("DEL", socketKey)
redis.call("HDEL", KEYS[5], socketId)
if removed == 0 then
  return {0, "IGNORED"}
end

local remaining = redis.call("SCARD", socketsKey)
if remaining == 0 then
  redis.call("DEL", socketsKey)
  redis.call("SREM", KEYS[4], userId)
  redis.call("HSET", lastSeenKey, userId, nowMs)
  return {1, "OFFLINE", nowMs}
end
return {0, "ONLINE"}
`;

const heartbeatScript = `
local socketKey = KEYS[1]
local owner = redis.call("GET", socketKey)
if not owner or owner ~= ARGV[1] then
  return 0
end
redis.call("PEXPIRE", socketKey, ARGV[2])
redis.call("HSET", KEYS[2], ARGV[3], ARGV[4])
return 1
`;

const reconcileUserScript = `
local socketsKey = KEYS[1]
local socketPrefix = ARGV[1]
local lastSeenKey = KEYS[2]
local userId = ARGV[2]
local nowMs = ARGV[3]

local removed = 0
local lastHeartbeat = 0
local sockets = redis.call("SMEMBERS", socketsKey)
for _, socketId in ipairs(sockets) do
  if redis.call("EXISTS", socketPrefix .. socketId) == 0 then
    local heartbeat = redis.call("HGET", KEYS[4], socketId)
    if heartbeat and tonumber(heartbeat) and tonumber(heartbeat) > lastHeartbeat then
      lastHeartbeat = tonumber(heartbeat)
    end
    redis.call("SREM", socketsKey, socketId)
    redis.call("HDEL", KEYS[4], socketId)
    removed = removed + 1
  end
end

local remaining = redis.call("SCARD", socketsKey)
if remaining == 0 then
  if removed > 0 then
    redis.call("DEL", socketsKey)
    redis.call("SREM", KEYS[3], userId)
    local finalSeen = lastHeartbeat > 0 and lastHeartbeat or tonumber(nowMs)
    redis.call("HSET", lastSeenKey, userId, finalSeen)
    return {1, "OFFLINE", finalSeen}
  end
  return {0, "OFFLINE"}
end
return {0, "ONLINE"}
`;

const getUserScript = `
local socketsKey = KEYS[1]
local socketPrefix = ARGV[1]
local lastSeenKey = KEYS[2]
local userId = ARGV[2]

local staleRemoved = false
local lastHeartbeat = 0
local sockets = redis.call("SMEMBERS", socketsKey)
for _, socketId in ipairs(sockets) do
  if redis.call("EXISTS", socketPrefix .. socketId) == 0 then
    local heartbeat = redis.call("HGET", KEYS[4], socketId)
    if heartbeat and tonumber(heartbeat) and tonumber(heartbeat) > lastHeartbeat then
      lastHeartbeat = tonumber(heartbeat)
    end
    redis.call("SREM", socketsKey, socketId)
    redis.call("HDEL", KEYS[4], socketId)
    staleRemoved = true
  end
end

local remaining = redis.call("SCARD", socketsKey)
if remaining == 0 then
  redis.call("DEL", socketsKey)
  redis.call("SREM", KEYS[3], userId)
  if staleRemoved then
    local finalSeen = lastHeartbeat > 0 and lastHeartbeat or tonumber(ARGV[3])
    redis.call("HSET", lastSeenKey, userId, finalSeen)
  end
  local lastSeen = redis.call("HGET", lastSeenKey, userId)
  return {0, "OFFLINE", lastSeen or ""}
end
return {1, "ONLINE", ""}
`;

export class RedisPresence {
    constructor({
        url = process.env.REDIS_URL,
        socketTtlMs = 60000,
        maxRetriesPerRequest = 3,
    } = {}) {
        this.socketTtlMs = socketTtlMs;
        this.client = new Redis(url, {
            maxRetriesPerRequest,
            enableOfflineQueue: false,
        });
        this.client.on("error", (error) => {
            console.error("Redis presence connection error", { name: error?.name });
        });
    }

    async ready(timeoutMs = 10000) {
        if (this.client.status === "ready") {
            await this.client.ping();
            return;
        }
        await Promise.race([
            new Promise((resolve, reject) => {
                const onReady = () => {
                    cleanup();
                    this.client.ping().then(resolve).catch(reject);
                };
                const onError = (error) => {
                    cleanup();
                    reject(error);
                };
                const cleanup = () => {
                    this.client.off("ready", onReady);
                    this.client.off("error", onError);
                };
                this.client.once("ready", onReady);
                this.client.once("error", onError);
            }),
            new Promise((_, reject) => {
                const timer = setTimeout(
                    () => reject(new Error("Redis presence readiness timeout")),
                    timeoutMs,
                );
                timer.unref?.();
            }),
        ]);
    }

    async ensureReady(timeoutMs = 1000) {
        if (this.client.status === "ready") return;
        await this.ready(timeoutMs);
    }

    async register(userId, socketId) {
        let result;
        try {
            await this.ensureReady();
            result = await this.client.eval(
                connectScript,
                6,
                `${PRESENCE_SOCKET_PREFIX}${socketId}`,
                `${PRESENCE_USER_PREFIX}${userId}`,
                PRESENCE_LAST_SEEN_KEY,
                PRESENCE_USER_PREFIX,
                PRESENCE_ONLINE_USERS_KEY,
                PRESENCE_HEARTBEAT_KEY,
                userId,
                socketId,
                String(this.socketTtlMs),
                String(Date.now()),
            );
        } catch (error) {
            return { transitioned: false, state: "UNKNOWN", error };
        }
        if (result[1] === "IGNORED") {
            return { transitioned: false, state: "IGNORED" };
        }
        return {
            transitioned: Number(result[0]) === 1,
            state: result[1],
        };
    }

    async unregister(userId, socketId) {
        let result;
        try {
            await this.ensureReady();
            result = await this.client.eval(
                disconnectScript,
                5,
                `${PRESENCE_SOCKET_PREFIX}${socketId}`,
                `${PRESENCE_USER_PREFIX}${userId}`,
                PRESENCE_LAST_SEEN_KEY,
                PRESENCE_ONLINE_USERS_KEY,
                PRESENCE_HEARTBEAT_KEY,
                socketId,
                userId,
                String(Date.now()),
            );
        } catch (error) {
            return { transitioned: false, state: "UNKNOWN", error };
        }
        return {
            transitioned: Number(result[0]) === 1,
            state: result[1],
            lastSeen: result[2] ? Number(result[2]) : null,
        };
    }

    async heartbeat(userId, socketId) {
        let result;
        try {
            await this.ensureReady();
            result = await this.client.eval(
                heartbeatScript,
                2,
                `${PRESENCE_SOCKET_PREFIX}${socketId}`,
                PRESENCE_HEARTBEAT_KEY,
                userId,
                String(this.socketTtlMs),
                socketId,
                String(Date.now()),
            );
        } catch {
            return false;
        }
        return Number(result) === 1;
    }

    async getPresence(userId) {
        let result;
        try {
            await this.ensureReady();
            result = await this.client.eval(
                getUserScript,
                4,
                `${PRESENCE_USER_PREFIX}${userId}`,
                PRESENCE_LAST_SEEN_KEY,
                PRESENCE_ONLINE_USERS_KEY,
                PRESENCE_HEARTBEAT_KEY,
                PRESENCE_SOCKET_PREFIX,
                userId,
                String(Date.now()),
            );
        } catch (error) {
            return {
                userId,
                state: "UNKNOWN",
                lastSeen: null,
                error,
            };
        }
        return {
            userId,
            state: result[1],
            lastSeen: result[2] ? Number(result[2]) : null,
        };
    }

    async getPresences(userIds) {
        const uniqueIds = [...new Set(userIds)];
        const presences = [];
        const batchSize = 20;
        for (let index = 0; index < uniqueIds.length; index += batchSize) {
            const batch = uniqueIds.slice(index, index + batchSize);
            presences.push(...await Promise.all(
                batch.map((userId) => this.getPresence(userId)),
            ));
        }
        return Object.fromEntries(
            presences.map((presence) => [presence.userId, presence]),
        );
    }

    async getOnlineUserIds() {
        const userIds = await this.sscanAll(
            PRESENCE_ONLINE_USERS_KEY,
            1000,
            5000,
        );
        const results = await Promise.all(
            userIds.map((userId) => this.getPresence(userId)),
        );
        return results
            .filter((presence) => presence.state === "ONLINE")
            .map((presence) => presence.userId);
    }

    async reconcileUser(userId) {
        let result;
        try {
            await this.ensureReady();
            result = await this.client.eval(
                reconcileUserScript,
                4,
                `${PRESENCE_USER_PREFIX}${userId}`,
                PRESENCE_LAST_SEEN_KEY,
                PRESENCE_ONLINE_USERS_KEY,
                PRESENCE_HEARTBEAT_KEY,
                PRESENCE_SOCKET_PREFIX,
                userId,
                String(Date.now()),
            );
        } catch (error) {
            return { transitioned: false, state: "UNKNOWN", lastSeen: null, error };
        }
        return {
            transitioned: Number(result[0]) === 1,
            state: result[1],
            lastSeen: result[2] ? Number(result[2]) : null,
        };
    }

    async reconcileAll() {
        try {
            await this.ensureReady();
        } catch {
            return [];
        }
        const lockAcquired = await this.client.set(
            "presence:{presence}:reconcile_lock",
            "1",
            "PX",
            String(Math.max(1000, Math.floor(this.socketTtlMs))),
            "NX",
        );
        if (lockAcquired !== "OK") return [];

        const userIds = await this.sscanAll(
            PRESENCE_ONLINE_USERS_KEY,
            500,
            500,
        );
        const results = [];
        for (let index = 0; index < userIds.length; index += 20) {
            const batch = userIds.slice(index, index + 20);
            results.push(...await Promise.all(
                batch.map((userId) => this.reconcileUser(userId)),
            ));
        }
        return results.map((result, index) => ({
            ...result,
            userId: userIds[index],
        }));
    }

    async sscanAll(key, count = 500, maxItems = Infinity) {
        const values = [];
        let cursor = "0";
        await this.ensureReady();
        do {
            const [nextCursor, batch] = await this.client.sscan(
                key,
                cursor,
                "COUNT",
                String(count),
            );
            cursor = nextCursor;
            for (const value of batch) {
                if (values.length >= maxItems) break;
                if (!values.includes(value)) values.push(value);
            }
        } while (cursor !== "0" && values.length < maxItems);
        return [...new Set(values)];
    }

    async close() {
        await this.client.quit();
    }

    async disconnect() {
        this.client.disconnect();
    }
}

export const createPresenceRedis = (options) => new RedisPresence(options);

let sharedPresence;

export const initializeSharedPresence = (options) => {
    if (!sharedPresence) sharedPresence = createPresenceRedis(options);
    return sharedPresence;
};

export const getSharedPresence = () => sharedPresence;

export const closeSharedPresence = async () => {
    if (!sharedPresence) return;
    try {
        await sharedPresence.close();
    } catch {
        sharedPresence.disconnect();
    } finally {
        sharedPresence = null;
    }
};

export const reRegisterLocalSockets = async (
    presence,
    sockets,
    batchSize = 20,
) => {
    const results = [];
    const entries = [...sockets.values()];
    for (let index = 0; index < entries.length; index += batchSize) {
        const batch = entries.slice(index, index + batchSize);
        results.push(...await Promise.all(batch.map(async ({ socket, userId }) => {
            if (!socket.connected) return {
                transitioned: false,
                stale: true,
                socketId: socket.id,
            };
            try {
                return {
                    userId,
                    ...await presence.register(userId, socket.id),
                };
            } catch (error) {
                return {
                    userId,
                    transitioned: false,
                    state: "UNKNOWN",
                    error,
                };
            }
        })));
    }
    return results;
};
