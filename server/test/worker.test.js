import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { test } from "node:test";
import { processNotificationJob } from "../worker/notificationHandler.js";
import { installGracefulShutdown } from "../worker/lifecycle.js";

test("notification processing logs job metadata but never logs private payload fields", async () => {
    const logs = [];
    await processNotificationJob({
        id: "job-1",
        name: "new-message",
        data: {
            receiverId: "private-user-id",
            text: "private message body",
            email: "private@example.com",
        },
    }, {
        info: (...args) => logs.push(args),
    });

    assert.deepEqual(logs, [[
        "Processing notification job",
        { jobId: "job-1", name: "new-message" },
    ]]);
    assert.doesNotMatch(JSON.stringify(logs), /private message body|private@example\.com|private-user-id/);
});

test("worker shutdown closes BullMQ and Redis once on a termination signal", async () => {
    const processObject = new EventEmitter();
    const operations = [];
    processObject.exitCode = 0;
    const lifecycle = installGracefulShutdown({
        worker: { close: async () => operations.push("worker") },
        redisConnection: { quit: async () => operations.push("redis") },
        processObject,
        logger: { error: (...args) => operations.push(args) },
    });

    processObject.emit("SIGTERM");
    await lifecycle.shutdown();
    lifecycle.removeSignalHandlers();

    assert.deepEqual(operations, ["worker", "redis"]);
});

test("worker shutdown surfaces failures without logging exception messages", async () => {
    const processObject = new EventEmitter();
    const logs = [];
    processObject.exitCode = 0;
    const lifecycle = installGracefulShutdown({
        worker: { close: async () => { throw new Error("sensitive exception details"); } },
        redisConnection: { quit: async () => {} },
        processObject,
        logger: { error: (...args) => logs.push(args) },
    });

    await lifecycle.shutdown();
    lifecycle.removeSignalHandlers();

    assert.equal(processObject.exitCode, 1);
    assert.deepEqual(logs, [[
        "Notification worker shutdown failed",
        { name: "Error" },
    ]]);
    assert.doesNotMatch(JSON.stringify(logs), /sensitive exception details/);
});
