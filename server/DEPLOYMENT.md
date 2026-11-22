# Backend deployment requirements

The current backend starts an HTTP server that also owns the Socket.IO server. It must run as a persistent Node.js process; a request-scoped/serverless function must not be used as the live Socket.IO process.

Run the API and notification worker as separate, continuously supervised processes:

```sh
npm start
npm run worker
```

Both processes need the same production environment configuration, including `MONGODB_URI`, `REDIS_URL`, and `JWT_SECRET`. The API additionally requires the configured client origin; AI and Cloudinary credentials are needed only for those features. Session mutations require MongoDB replica-set or sharded deployment support for transactions.

Use a process manager or container orchestrator that forwards `SIGINT`/`SIGTERM` and allows graceful shutdown. The worker closes its BullMQ worker and Redis connection on those signals. Do not rely on an ephemeral web request to run the worker.

The current Socket.IO room and presence state is process-local. A single persistent API process supports the implementation as written. Before running multiple API instances, add and configure a Socket.IO Redis adapter and shared presence tracking; otherwise sockets in separate instances will not share user/session rooms or presence. Configure HTTPS, production client origins, trusted proxy hops, and Redis/Mongo network access for the deployment.

No hosting architecture is changed by this documentation; actual deployment topology and service availability must be verified in the target environment.
