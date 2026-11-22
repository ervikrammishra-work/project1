import assert from "node:assert/strict";
import { test } from "node:test";
import { assertTransactionsSupported } from "../lib/sessionTransaction.js";
import { SessionServiceError } from "../lib/sessionErrors.js";

const connectionFor = (type) => ({
    getClient: () => ({
        topology: { description: { type } },
    }),
});

test("transaction guard accepts replica-set and sharded MongoDB topologies", () => {
    assert.doesNotThrow(() => assertTransactionsSupported(connectionFor("ReplicaSetWithPrimary")));
    assert.doesNotThrow(() => assertTransactionsSupported(connectionFor("Sharded")));
});

test("transaction guard rejects standalone and disconnected MongoDB deployments safely", () => {
    assert.throws(
        () => assertTransactionsSupported(connectionFor("Single")),
        (error) => error instanceof SessionServiceError && error.status === 503,
    );
    assert.throws(
        () => assertTransactionsSupported({ getClient() { throw new Error("Not connected"); } }),
        (error) => error instanceof SessionServiceError && error.status === 503,
    );
});
