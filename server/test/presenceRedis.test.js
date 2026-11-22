import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import Redis from "ioredis";
import {
    RedisPresence,
    reRegisterLocalSockets,
    PRESENCE_USER_PREFIX,
    PRESENCE_SOCKET_PREFIX,
    PRESENCE_ONLINE_USERS_KEY,
    PRESENCE_LAST_SEEN_KEY,
    PRESENCE_HEARTBEAT_KEY,
} from "../lib/presenceRedis.js";

const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379";
let presence;
let cleanupClient;
let redisAvailable = true;

before(async () => {
    cleanupClient = new Redis(redisUrl, { maxRetriesPerRequest: null });
    cleanupClient.on("error", () => {});
    try {
        await cleanupClient.ping();
    } catch {
        redisAvailable = false;
    }
    presence = new RedisPresence({
        url: redisUrl,
        socketTtlMs: 80,
    });
    presence.client.on("error", () => {});
});

beforeEach(async () => {
    if (!redisAvailable) return;
    const keys = await cleanupClient.keys(
        "presence:*",
    );
    if (keys.length > 0) await cleanupClient.del(keys);
});

after(async () => {
    if (presence?.client) {
        presence.client.disconnect();
    }
    cleanupClient?.disconnect();
});

const requiresRedis = redisAvailable
    ? {}
    : { skip: "Redis is unavailable" };

test("single socket connection transitions online", requiresRedis, async () => {
    const result = await presence.register("user-1", "socket-1");
    assert.equal(result.transitioned, true);
    assert.equal(result.state, "ONLINE");
    assert.equal((await presence.getPresence("user-1")).state, "ONLINE");
});

test("single socket disconnection transitions offline and records lastSeen", requiresRedis, async () => {
    await presence.register("user-2", "socket-2");
    const beforeDisconnect = Date.now();
    const result = await presence.unregister("user-2", "socket-2");
    const afterDisconnect = Date.now();
    assert.equal(result.transitioned, true);
    assert.equal(result.state, "OFFLINE");
    assert.ok(result.lastSeen >= beforeDisconnect);
    assert.ok(result.lastSeen <= afterDisconnect);
});

test("two sockets keep a user online until the final socket disconnects", requiresRedis, async () => {
    await presence.register("user-3", "socket-3a");
    await presence.register("user-3", "socket-3b");
    assert.equal((await presence.unregister("user-3", "socket-3a")).transitioned, false);
    assert.equal((await presence.getPresence("user-3")).state, "ONLINE");
    const final = await presence.unregister("user-3", "socket-3b");
    assert.equal(final.transitioned, true);
    assert.equal(final.state, "OFFLINE");
});

test("rapid reconnect produces no incorrect final state", requiresRedis, async () => {
    await presence.register("user-4", "socket-4");
    await Promise.all([
        presence.unregister("user-4", "socket-4"),
        presence.register("user-4", "socket-4b"),
    ]);
    assert.equal((await presence.getPresence("user-4")).state, "ONLINE");
});

test("duplicate disconnect does not change lastSeen", requiresRedis, async () => {
    await presence.register("user-5", "socket-5");
    const first = await presence.unregister("user-5", "socket-5");
    const second = await presence.unregister("user-5", "socket-5");
    assert.equal(first.transitioned, true);
    assert.equal(second.transitioned, false);
    assert.equal((await presence.getPresence("user-5")).lastSeen,
        first.lastSeen);
});

test("concurrent connections across instances remain online", requiresRedis, async () => {
    const secondPresence = new RedisPresence({
        url: redisUrl,
        socketTtlMs: 80,
    });
    secondPresence.client.on("error", () => {});
    await Promise.all([
        presence.register("user-6", "socket-6a"),
        secondPresence.register("user-6", "socket-6b"),
    ]);
    assert.equal((await presence.unregister("user-6", "socket-6a")).transitioned, false);
    assert.equal((await secondPresence.getPresence("user-6")).state, "ONLINE");
    await secondPresence.unregister("user-6", "socket-6b");
    await secondPresence.close();
});

test("heartbeat prevents stale socket cleanup", requiresRedis, async () => {
    await presence.register("user-7", "socket-7");
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(await presence.heartbeat("user-7", "socket-7"), true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal((await presence.reconcileUser("user-7")).state, "ONLINE");
});

test("stale socket is cleaned and marks final offline transition", requiresRedis, async () => {
    await presence.register("user-8", "socket-8");
    await new Promise((resolve) => setTimeout(resolve, 120));
    const reconciled = await presence.reconcileUser("user-8");
    assert.equal(reconciled.transitioned, true);
    assert.equal(reconciled.state, "OFFLINE");
    assert.equal((await presence.getPresence("user-8")).state, "OFFLINE");
});

test("reconciliation after a duplicate final disconnect is ignored", requiresRedis, async () => {
    await presence.register("user-10", "socket-10");
    const disconnected = await presence.unregister("user-10", "socket-10");
    const reconciled = await presence.reconcileUser("user-10");
    assert.equal(disconnected.transitioned, true);
    assert.equal(reconciled.transitioned, false);
    assert.equal(reconciled.state, "OFFLINE");
});

test("Redis outage is surfaced as UNKNOWN without marking presence offline", async () => {
    const unavailable = new RedisPresence({
        url: "redis://127.0.0.1:6399",
        socketTtlMs: 80,
        maxRetriesPerRequest: 1,
    });
    unavailable.client.on("error", () => {});
    const registered = await unavailable.register("user-9", "socket-9");
    assert.equal(registered.state, "UNKNOWN");
    const queried = await unavailable.getPresence("user-9");
    assert.equal(queried.state, "UNKNOWN");
    unavailable.disconnect();
});

test("local sockets re-register after Redis recovery without duplicate online transitions", requiresRedis, async () => {
    await presence.register("recovery-user", "recovery-tab");
    await cleanupClient.del(
        `${PRESENCE_USER_PREFIX}recovery-user`,
        `${PRESENCE_SOCKET_PREFIX}recovery-tab`,
        PRESENCE_ONLINE_USERS_KEY,
        PRESENCE_LAST_SEEN_KEY,
        PRESENCE_HEARTBEAT_KEY,
    );
    const registry = new Map([
        ["recovery-tab", {
            socket: { id: "recovery-tab", connected: true },
            userId: "recovery-user",
        }],
    ]);
    const results = await reRegisterLocalSockets(presence, registry);
    assert.equal(results.length, 1);
    assert.equal(results[0].state, "ONLINE");
    assert.equal((await presence.getPresence("recovery-user")).state, "ONLINE");
});

test("stale ownership cannot overwrite a newer socket owner", requiresRedis, async () => {
    await presence.register("new-owner", "same-socket");
    const stale = await presence.register("old-owner", "same-socket");
    assert.equal(stale.state, "IGNORED");
    const newOwnerPresence = await presence.getPresence("new-owner");
    assert.equal(newOwnerPresence.state, "ONLINE");
});

test("multiple instances re-register sockets without duplicate online transitions", requiresRedis, async () => {
    const secondPresence = new RedisPresence({
        url: redisUrl,
        socketTtlMs: 80,
    });
    secondPresence.client.on("error", () => {});

    const registryA = new Map([
        ["multi-a", {
            socket: { id: "multi-a", connected: true },
            userId: "multi-user",
        }],
    ]);
    const registryB = new Map([
        ["multi-b", {
            socket: { id: "multi-b", connected: true },
            userId: "multi-user",
        }],
    ]);

    const [resultsA, resultsB] = await Promise.all([
        reRegisterLocalSockets(presence, registryA),
        reRegisterLocalSockets(secondPresence, registryB),
    ]);
    const transitionCount = [...resultsA, ...resultsB]
        .filter((result) => result.transitioned).length;
    assert.ok(transitionCount <= 1);
    assert.equal((await presence.getPresence("multi-user")).state, "ONLINE");
    await secondPresence.close();
});
