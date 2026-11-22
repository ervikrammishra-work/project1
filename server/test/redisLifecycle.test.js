import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { spawn } from "node:child_process";
import {
    RedisReadinessTimeoutError,
    waitForRedisReady,
} from "../lib/redisLifecycle.js";
import { installApiGracefulShutdown } from "../lib/serverLifecycle.js";

test("Redis startup fails with a bounded timeout", async () => {
    await assert.rejects(
        waitForRedisReady([{
            ping: () => new Promise(() => {}),
        }], 20),
        (error) => error instanceof RedisReadinessTimeoutError,
    );
});

test("queue Redis connection and queue are both closed", async () => {
    const operations = [];
    const processObject = new EventEmitter();
    processObject.exitCode = 0;
    const lifecycle = installApiGracefulShutdown({
        io: {
            close: (callback) => callback(),
        },
        httpServer: { listening: false },
        redisClients: [{
            name: "Cache",
            client: { quit: async () => operations.push("cache") },
        }],
        notificationQueue: { close: async () => operations.push("queue") },
        notificationQueueRedis: {
            quit: async () => operations.push("queue-redis"),
        },
        mongoose: { disconnect: async () => operations.push("mongo") },
        processObject,
        shutdownTimeoutMs: 100,
        logger: { error: () => {} },
    });

    await lifecycle.shutdown();
    lifecycle.removeSignalHandlers();

    assert.deepEqual(operations, [
        "cache",
        "queue",
        "queue-redis",
        "mongo",
    ]);
});

test("repeated shutdown calls execute cleanup once", async () => {
    let closes = 0;
    const processObject = new EventEmitter();
    const lifecycle = installApiGracefulShutdown({
        io: {
            close: (callback) => {
                closes += 1;
                callback();
            },
        },
        httpServer: { listening: false },
        redisClients: [],
        notificationQueue: { close: async () => {} },
        notificationQueueRedis: { quit: async () => {} },
        mongoose: { disconnect: async () => {} },
        processObject,
        shutdownTimeoutMs: 100,
        logger: { error: () => {} },
    });

    await Promise.all([
        lifecycle.shutdown(),
        lifecycle.shutdown(),
        lifecycle.shutdown(),
    ]);
    lifecycle.removeSignalHandlers();

    assert.equal(closes, 1);
});

test("shutdown timeout is bounded and reported", async () => {
    const processObject = new EventEmitter();
    processObject.exitCode = 0;
    const errors = [];
    const lifecycle = installApiGracefulShutdown({
        io: {
            close: () => {},
        },
        httpServer: { listening: true },
        redisClients: [],
        notificationQueue: { close: async () => {} },
        notificationQueueRedis: { quit: async () => {} },
        mongoose: { disconnect: async () => {} },
        processObject,
        shutdownTimeoutMs: 20,
        logger: { error: (...args) => errors.push(args) },
    });

    await lifecycle.shutdown();
    lifecycle.removeSignalHandlers();

    assert.equal(processObject.exitCode, 1);
    assert.deepEqual(errors, [["Graceful shutdown deadline exceeded"]]);
});

test("startup with unavailable Redis exits without leaving a queue process", async () => {
    const child = spawn(
        process.execPath,
        ["--input-type=module", "-e",
            'import("./server.js").catch(() => process.exit(1));'],
        {
            cwd: new URL("..", import.meta.url).pathname,
            env: {
                ...process.env,
                REDIS_URL: "redis://127.0.0.1:6399",
                REDIS_STARTUP_TIMEOUT_MS: "150",
                JWT_SECRET: "test-secret-with-at-least-32-characters",
                NODE_ENV: "test",
                MONGODB_URI: "mongodb://127.0.0.1:27017",
            },
        },
    );

    const exit = await Promise.race([
        new Promise((resolve) => child.once("exit", (code) => resolve(code))),
        new Promise((resolve) => setTimeout(() => resolve("timeout"), 3000)),
    ]);

    if (exit === "timeout") child.kill("SIGKILL");
    assert.equal(exit, 1);
});

test("shutdown timeout forces an HTTP and Socket.IO child process to exit", async () => {
    const script = `
        import http from "node:http";
        import { installApiGracefulShutdown } from "./lib/serverLifecycle.js";
        const httpServer = http.createServer((_req, res) => {
            res.writeHead(200);
            res.write("open");
        });
        httpServer.keepAliveTimeout = 10000;
        httpServer.listen(0, "127.0.0.1", async () => {
            const io = {
                disconnectSockets: () => {},
                engine: { close: () => {} },
                close: () => {},
            };
            installApiGracefulShutdown({
                io,
                httpServer,
                redisClients: [],
                notificationQueue: null,
                notificationQueueRedis: null,
                mongoose: { disconnect: async () => {} },
                shutdownTimeoutMs: 100,
            });
            process.kill(process.pid, "SIGTERM");
        });
    `;
    const child = spawn(process.execPath, ["--input-type=module", "-e", script], {
        cwd: new URL("..", import.meta.url).pathname,
    });

    const exit = await Promise.race([
        new Promise((resolve) => child.once("exit", (code) => resolve(code))),
        new Promise((resolve) => setTimeout(() => resolve("timeout"), 2000)),
    ]);

    if (exit === "timeout") child.kill("SIGKILL");
    assert.equal(exit, 1);
});
