import assert from "node:assert/strict";
import http from "node:http";
import { after, before, test } from "node:test";
import { Server } from "socket.io";
import { io as createClient } from "socket.io-client";
import Redis from "ioredis";
import { createAdapter } from "@socket.io/redis-adapter";
import { RedisPresence } from "../lib/presenceRedis.js";

const redisUrl = process.env.REDIS_URL || "redis://127.0.0.1:6379";
const wait = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

let httpServers;
let ioServers;
let pubClients;
let subClients;
let clientA;
let clientB;

before(async () => {
    httpServers = [http.createServer(), http.createServer()];
    ioServers = [new Server(httpServers[0]), new Server(httpServers[1])];
    pubClients = [];
    subClients = [];

    await Promise.all(httpServers.map((server) => new Promise((resolve) => {
        server.listen(0, "127.0.0.1", resolve);
    })));

    for (let index = 0; index < ioServers.length; index += 1) {
        const pubClient = new Redis(redisUrl, { maxRetriesPerRequest: null });
        const subClient = pubClient.duplicate();
        await Promise.all([pubClient.ping(), subClient.ping()]);
        pubClient.on("error", (error) => {
            console.error("Test Redis publisher error", { name: error?.name });
        });
        subClient.on("error", (error) => {
            console.error("Test Redis subscriber error", { name: error?.name });
        });
        ioServers[index].adapter(createAdapter(pubClient, subClient));
        pubClients.push(pubClient);
        subClients.push(subClient);
    }

    clientA = createClient(`http://127.0.0.1:${httpServers[0].address().port}`, {
        transports: ["websocket"],
        forceNew: true,
    });
    clientB = createClient(`http://127.0.0.1:${httpServers[1].address().port}`, {
        transports: ["websocket"],
        forceNew: true,
    });

    await Promise.all([
        new Promise((resolve) => clientA.on("connect", resolve)),
        new Promise((resolve) => clientB.on("connect", resolve)),
    ]);

    const socketA = await ioServers[0].in(clientA.id).fetchSockets();
    const socketB = await ioServers[1].in(clientB.id).fetchSockets();
    await socketA[0].join("session:test-session");
    await socketB[0].join("session:test-session");
});

after(async () => {
    clientA?.disconnect();
    clientB?.disconnect();

    await Promise.all(ioServers?.map((io) => new Promise((resolve) => io.close(resolve))) ?? []);
    await Promise.all(pubClients.map((client) => client.quit()));
    await Promise.all(subClients.map((client) => client.quit()));
});

test("Redis adapter delivers room and user-room events across servers without duplicates", async () => {
    const sessionEvents = [];
    const userEvents = [];
    clientB.on("test:session-event", (payload) => sessionEvents.push(payload));
    clientB.on("test:user-event", (payload) => userEvents.push(payload));

    const socketB = (await ioServers[1].in(clientB.id).fetchSockets())[0];
    await socketB.join("user:test-user");

    ioServers[0].to("session:test-session").emit("test:session-event", {
        message: "from-server-a",
    });
    ioServers[0].to("user:test-user").emit("test:user-event", {
        message: "from-server-a",
    });

    await wait(150);

    assert.deepEqual(sessionEvents, [{ message: "from-server-a" }]);
    assert.deepEqual(userEvents, [{ message: "from-server-a" }]);
});

test("Redis adapter resumes cross-server delivery after subscriber reconnect", async () => {
    const events = [];
    clientB.on("test:reconnect-event", (payload) => events.push(payload));

    subClients[1].disconnect();
    await wait(100);
    subClients[1].connect();
    await new Promise((resolve) => {
        if (subClients[1].status === "ready") return resolve();
        subClients[1].once("ready", resolve);
    });
    await wait(50);

    ioServers[0].to("session:test-session").emit("test:reconnect-event", {
        message: "after-reconnect",
    });
    await wait(150);

    assert.deepEqual(events, [{ message: "after-reconnect" }]);
});

test("Redis adapter resumes cross-server delivery after publisher reconnect", async () => {
    const events = [];
    clientB.on("test:publisher-reconnect-event", (payload) => events.push(payload));

    pubClients[0].disconnect();
    await wait(100);
    await pubClients[0].connect();
    await new Promise((resolve) => {
        if (pubClients[0].status === "ready") return resolve();
        pubClients[0].once("ready", resolve);
    });
    await wait(50);

    ioServers[0].to("session:test-session").emit(
        "test:publisher-reconnect-event",
        { message: "publisher-after-reconnect" },
    );
    await wait(150);

    assert.deepEqual(events, [{ message: "publisher-after-reconnect" }]);
});

test("presence online and offline events cross instances through the Redis adapter", async () => {
    const presence = new RedisPresence({
        url: redisUrl,
        socketTtlMs: 500,
    });
    presence.client.on("error", () => {});

    const onlineEvents = [];
    const offlineEvents = [];
    clientB.on("presence:online", (payload) => onlineEvents.push(payload));
    clientB.on("presence:offline", (payload) => offlineEvents.push(payload));

    const first = await presence.register("presence-user", "presence-tab-a");
    if (first.transitioned) {
        ioServers[0].emit("presence:online", {
            userId: "presence-user",
            lastSeen: null,
        });
    }
    await presence.register("presence-user", "presence-tab-b");
    await wait(100);
    const oneDisconnect = await presence.unregister(
        "presence-user",
        "presence-tab-a",
    );
    await wait(100);
    assert.equal(oneDisconnect.transitioned, false);
    assert.deepEqual(onlineEvents, [{
        userId: "presence-user",
        lastSeen: null,
    }]);
    assert.deepEqual(offlineEvents, []);

    const finalDisconnect = await presence.unregister(
        "presence-user",
        "presence-tab-b",
    );
    if (finalDisconnect.transitioned) {
        ioServers[0].emit("presence:offline", {
            userId: "presence-user",
            lastSeen: finalDisconnect.lastSeen,
        });
    }
    await wait(100);
    assert.equal(offlineEvents.length, 1);
    assert.equal(offlineEvents[0].userId, "presence-user");
    assert.equal(
        offlineEvents[0].lastSeen,
        finalDisconnect.lastSeen,
    );
    await presence.close();
});
