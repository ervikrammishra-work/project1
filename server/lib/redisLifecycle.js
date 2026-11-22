export const readPositiveTimeout = (name, fallback) => {
    const value = process.env[name];
    if (value === undefined || value === "") return fallback;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
        throw new Error(`${name} must be a positive integer`);
    }
    return parsed;
};

export class RedisReadinessTimeoutError extends Error {
    constructor() {
        super("Redis became unavailable before startup readiness completed");
        this.name = "RedisReadinessTimeoutError";
    }
}

export class ShutdownTimeoutError extends Error {
    constructor() {
        super("Graceful shutdown deadline exceeded");
        this.name = "ShutdownTimeoutError";
    }
}

export const withDeadline = (operation, timeoutMs, timeoutError) => {
    let timer;
    return Promise.race([
        Promise.resolve().then(operation),
        new Promise((_, reject) => {
            timer = setTimeout(() => reject(
                typeof timeoutError === "function" ? timeoutError() : timeoutError,
            ), timeoutMs);
            timer.unref?.();
        }),
    ]).finally(() => clearTimeout(timer));
};

export const waitForRedisReady = async (clients, timeoutMs) =>
    withDeadline(
        () => Promise.all(clients.map((client) => client.ping())),
        timeoutMs,
        () => new RedisReadinessTimeoutError(),
    );

export const waitForAdapterSubscriptions = async (
    subscriber,
    timeoutMs,
    probeChannel = "socket.io-readiness-probe",
) => {
    try {
        await withDeadline(
            () => subscriber.psubscribe(probeChannel),
            timeoutMs,
            () => new RedisReadinessTimeoutError(),
        );
    } catch (error) {
        throw error;
    }
    try {
        await subscriber.punsubscribe(probeChannel);
    } catch {
        // A best-effort probe cleanup must not replace successful adapter readiness.
    }
};
