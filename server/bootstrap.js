import "dotenv/config";
import { assertServerConfig } from "./lib/serverConfig.js";

assertServerConfig();

const { default: app } = await import("./server.js");

export default app;
