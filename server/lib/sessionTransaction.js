import mongoose from "mongoose";
import { SessionServiceError } from "./sessionErrors.js";

export const assertTransactionsSupported = (connection = mongoose.connection) => {
    let topologyType;
    try {
        topologyType = connection.getClient()?.topology?.description?.type;
    } catch {
        topologyType = undefined;
    }
    if (topologyType !== "ReplicaSetWithPrimary" && topologyType !== "Sharded") {
        throw new SessionServiceError(
            503,
            "Session changes require a MongoDB replica set or sharded deployment",
        );
    }
};

export const withSessionTransaction = async (operation) => {
    assertTransactionsSupported();

    const transaction = await mongoose.startSession();
    try {
        let result;
        await transaction.withTransaction(async () => {
            result = await operation(transaction);
        });
        return result;
    } catch (error) {
        if (error?.code === 20 || error?.codeName === "IllegalOperation") {
            throw new SessionServiceError(
                503,
                "MongoDB transactions are unavailable for this deployment",
            );
        }
        throw error;
    } finally {
        await transaction.endSession();
    }
};
