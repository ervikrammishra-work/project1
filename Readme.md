# Real-Time Collaborative Chat Platform

A full-stack messaging application built with **React, Node.js, Express,
MongoDB, Socket.IO, Redis, and BullMQ**. It supports real-time direct
messaging and collaborative group sessions, with a horizontally scalable
WebSocket layer powered by the Socket.IO Redis adapter.

> **Project focus:** real-time communication, backend reliability,
> distributed event delivery, session-level access control, caching, and
> graceful service lifecycle management.

------------------------------------------------------------------------

## Table of Contents

-   [Highlights](#highlights)
-   [Architecture](#architecture)
-   [How cross-instance messaging
    works](#how-cross-instance-messaging-works)
-   [Core workflows](#core-workflows)
-   [Technology stack](#technology-stack)
-   [Reliability and engineering
    decisions](#reliability-and-engineering-decisions)
-   [Getting started](#getting-started)
-   [Environment configuration](#environment-configuration)
-   [Testing](#testing)
-   [Project structure](#project-structure)
-   [Known limitations and roadmap](#known-limitations-and-roadmap)

------------------------------------------------------------------------

## Highlights

### Real-time messaging

-   Direct messaging over Socket.IO.
-   Persistent message storage in MongoDB.
-   Socket authentication using the application's existing
    authentication flow.
-   User-specific and session-specific Socket.IO rooms.
-   Redis-backed message caching for frequently accessed conversations.

### Collaborative group sessions

-   Create and manage focused group chat sessions.
-   Invite participants and handle invitation acceptance or decline.
-   Session-level membership and access checks.
-   Admin controls for member removal and session termination.
-   Real-time session events for messages, membership changes, and
    session state.

### Multi-instance WebSocket delivery

-   Multiple independent Socket.IO server instances can use the same
    Redis Pub/Sub adapter.
-   Events emitted by one instance can reach sockets connected to
    another instance.
-   Existing room naming and application event contracts are retained.
-   Redis reconnect behaviour is covered by integration tests, including
    a real Redis stop/start exercise.

### Backend processing and AI integration

-   BullMQ infrastructure for asynchronous background jobs.
-   AI-assisted session summarisation integration, subject to provider
    configuration and availability.
-   The application keeps MongoDB as the durable source of truth; Redis
    Pub/Sub is used for cross-instance event propagation, not message
    persistence.

------------------------------------------------------------------------

## Architecture

The application separates durable application data from real-time event
transport and supporting infrastructure.

``` mermaid
flowchart TB
    Browser["React client"]
    API["Express / HTTP API"]
    Socket["Socket.IO layer"]
    Mongo[("MongoDB<br/>Durable application data")]
    Cache[("Redis<br/>Message cache")]
    PubSub[("Redis Pub/Sub<br/>Socket.IO adapter")]
    Queue["BullMQ queue"]
    Worker["Background worker"]
    AI["AI model provider"]

    Browser -->|"REST / HTTP"| API
    Browser <-->|"WebSocket events"| Socket
    API --> Mongo
    API --> Cache
    API --> Queue
    Worker --> Queue
    Worker --> Mongo
    API --> AI
    Socket <--> PubSub
```

### Multi-instance real-time topology

``` mermaid
flowchart TB
    C1["Client A"] --> S1["Socket.IO instance 1"]
    C2["Client B"] --> S2["Socket.IO instance 2"]
    S1 <--> R[("Redis Pub/Sub adapter")]
    S2 <--> R
    S1 --> M[("MongoDB")]
    S2 --> M
```

Each Socket.IO instance owns its local connections. The Redis adapter
propagates room operations and broadcasts between instances. MongoDB
remains the durable store for messages, sessions, membership, and other
application records.

**Important distinction:** the Redis adapter distributes Socket.IO
events; it does not automatically make arbitrary in-memory state (such
as a JavaScript online-user map) globally shared. Distributed presence
uses a separate Redis-backed presence service.

------------------------------------------------------------------------

## User presence

Presence is user-based: a user is `ONLINE` while at least one authenticated
socket remains registered. The final socket transition sets `OFFLINE` and
records `LAST_SEEN` in milliseconds.

Redis stores:

- `presence:{presence}:sockets:<userId>`: set of active socket IDs.
- `presence:{presence}:socket:<socketId>`: socket owner, with a Redis PX TTL.
- `presence:{presence}:last_seen`: hash of user IDs to their final offline timestamp.
- `presence:{presence}:online_users`: set of currently online users.
- `presence:{presence}:heartbeats`: hash of socket heartbeat timestamps.

Socket registration, duplicate-safe disconnection and stale-socket
reconciliation use Redis Lua scripts. Redis executes each script atomically,
so concurrent connect/disconnect operations on separate application instances
cannot use separate non-atomic read-modify-write commands.

```mermaid
flowchart LR
    T1["Tab/device socket"] -->|authenticated connect| S1["API instance"]
    T2["Another socket"] -->|authenticated connect| S2["API instance"]
    S1 --> P[("Redis presence keys")]
    S2 --> P
    P -->|atomic Lua state| S1
    P -->|atomic Lua state| S2
    S1 -->|Socket.IO Redis adapter| C["Authenticated clients"]
    S2 -->|Socket.IO Redis adapter| C
```

On connect, the socket joins its existing `user:<userId>` room and registers
its socket ID with a TTL. A heartbeat extends the socket TTL. On disconnect,
an atomic Lua script removes only that socket. It updates `LAST_SEEN` only
if the user set becomes empty.

Every instance periodically reconciles Redis socket sets. Socket IDs whose
`presence:socket:<socketId>` keys have expired are removed. This prevents stale
presence after crashes or abrupt process termination.

Socket events:

- `getOnlineUsers`: compatibility event containing the current online user ID array.
- `presence:online`: `{ userId, lastSeen: null }`.
- `presence:offline`: `{ userId, lastSeen }`.
- `presence:get`: authenticated acknowledgement request with
  `{ userId }` or `{ userIds: [...] }`; returns only the requested presence.
- `presence:error`: Redis presence unavailable.

REST endpoint:

- `GET /api/auth/presence/:userId`: protected, authenticated lookup.

When Redis presence is unavailable, socket registration and lookup fail safely
and do not infer `OFFLINE`. Persistent MongoDB message delivery remains
unchanged. A Redis outage can temporarily cause stale/unknown presence rather
than falsely marking users offline. The TTL reconciliation is eventually
consistent with abrupt network failures and process crashes.

The presence Lua scripts support Redis Cluster because every key in an
individual script shares the `{presence}` hash tag. Deploy the presence
service on a Redis deployment that includes the Socket.IO adapter, cache,
BullMQ and presence keys, or provide them in a dedicated Redis deployment
with the same Redis URL. Cluster re-sharding and Redis failover do not
change the key design.

------------------------------------------------------------------------

## How cross-instance messaging works

1.  A client establishes a Socket.IO connection to an application
    instance.
2.  The server authenticates the socket and joins it to the relevant
    user or session room.
3.  The application persists a message or state change through its
    normal backend service.
4.  The originating instance emits the corresponding Socket.IO event to
    a room.
5.  The Redis adapter propagates the broadcast to the other Socket.IO
    instances.
6.  Connected clients in that room receive the event, regardless of
    which instance accepted their connection.

``` mermaid
sequenceDiagram
    participant A as Client A
    participant S1 as Socket.IO instance 1
    participant R as Redis Pub/Sub
    participant S2 as Socket.IO instance 2
    participant B as Client B
    participant DB as MongoDB

    A->>S1: Send message
    S1->>DB: Persist message
    DB-->>S1: Persisted message
    S1->>R: Publish room event
    R-->>S2: Deliver room event
    S2-->>B: Emit real-time message
    S1-->>A: Emit/acknowledge application result
```

The diagram describes the intended message flow; exact acknowledgement
and event payload semantics are defined by the implementation.

------------------------------------------------------------------------

## Core workflows

### Direct message

``` mermaid
flowchart TD
    A["Authenticated sender"] --> B["Submit message"]
    B --> C["Validate recipient and request"]
    C --> D["Persist message in MongoDB"]
    D --> E["Update / invalidate conversation cache"]
    E --> F["Emit Socket.IO room event"]
    F --> G["Recipient receives message"]
```

### Collaborative session lifecycle

``` mermaid
stateDiagram-v2
    [*] --> Created
    Created --> Active: Session becomes available
    Active --> Active: Invite / accept / decline
    Active --> Active: Member joins or is removed
    Active --> Ended: Admin terminates session
    Ended --> [*]
```

Session membership and administrative actions are enforced by the
backend. Clients should treat server-side authorization as authoritative
rather than relying on UI state.

### AI-assisted session summary

A session summary can turn a conversation into a more useful record of
decisions and follow-up work.

Typical output structure:

-   Summary of the discussion
-   Key decisions
-   Action items
-   Unresolved questions

The AI provider is an external dependency. Requests can fail because of
provider rate limits, model availability, network errors, or missing
configuration; the application should surface those failures without
treating an unsuccessful generation as a completed summary.

------------------------------------------------------------------------

## Technology stack

  Layer                              Technologies
  ---------------------------------- ------------------------------------------------------------
  Frontend                           React, Vite
  Backend                            Node.js, Express
  Real-time communication            Socket.IO
  Database                           MongoDB, Mongoose
  Cache and Pub/Sub                  Redis, node-redis / ioredis
  Cross-instance WebSocket adapter   `@socket.io/redis-adapter`
  Background jobs                    BullMQ
  Authentication                     JWT-based socket/API authentication
  AI integration                     Configurable external model provider
  Testing                            Node.js test tooling, Socket.IO clients, integration tests

------------------------------------------------------------------------

## Reliability and engineering decisions

### MongoDB is the source of truth

Messages, sessions, membership, and durable application records are
stored in MongoDB. Redis caching and Pub/Sub improve responsiveness and
event distribution but are not substitutes for durable persistence.

### Separate Redis responsibilities

Redis is used for distinct responsibilities: - Conversation/message
caching. - Socket.IO adapter Pub/Sub. - BullMQ job infrastructure.

Connections are explicitly owned and closed by the relevant lifecycle
code.

### Startup is dependency-aware

Redis-dependent components are initialized in a controlled order. If
startup fails after resources have been created, the application
attempts to close those resources before propagating the original error.

### Bounded shutdown

The server handles termination signals through a shared shutdown
lifecycle: - Stop accepting new work and close Socket.IO/HTTP
resources. - Close queues and owned Redis connections. - Attempt MongoDB
disconnection. - Use a bounded forced-cleanup path if graceful shutdown
exceeds its deadline.

The forced path is a last resort: it may interrupt in-flight
asynchronous work. Background jobs and message operations should
therefore be designed to tolerate retries.

### Integration testing

The backend test suite has been reported to cover: - Cross-instance
user-room and session-room delivery. - Duplicate-delivery checks for
tested scenarios. - Publisher and subscriber reconnection. - Startup
timeout and cleanup. - Repeated shutdown calls. - Shutdown timeout
behaviour using child processes.

A separate real-container exercise also tested Redis stop/start recovery
across two Socket.IO instances. Test counts can change as the code
evolves; run the suite locally for the current result.

------------------------------------------------------------------------

## Getting started

### Prerequisites

-   Node.js version supported by the backend dependencies.
-   npm.
-   MongoDB.
-   Redis.
-   A configured AI provider if AI summarisation is enabled.

### Installation

``` bash
git clone <your-repository-url>
cd <repository-directory>

# Install frontend dependencies
cd client
npm install

# Install backend dependencies
cd ../server
npm install
```

### Configure environment variables

Create local environment files using the repository's example files:

``` bash
cp server/.env.example server/.env
```

If the frontend has its own example environment file, copy that as well
and configure its API base URL according to the frontend configuration.

Set valid local MongoDB and Redis connection strings, authentication
secrets, and any optional AI provider credentials. Never commit `.env`
files or expose API keys in screenshots, logs, issue reports, or source
control.

### Run the application

Start MongoDB and Redis first. Then start the backend and frontend using
the scripts defined in their respective `package.json` files.

``` bash
# Terminal 1
cd server
npm run dev

# Terminal 2
cd client
npm run dev
```

> Check the actual scripts in `server/package.json` and
> `client/package.json`; adjust the commands above if your repository
> uses different script names.

------------------------------------------------------------------------

## Environment configuration

Use `server/.env.example` as the source of truth for supported backend
variable names. Common configuration categories include:

  Category                Purpose
  ----------------------- ------------------------------------
  MongoDB URI             Database connection
  Redis URL               Redis connectivity
  JWT secret              Authentication token verification
  Redis startup timeout   Bounds dependency readiness checks
  Shutdown timeout        Bounds graceful shutdown
  AI provider key/model   Optional summary generation

Do not paste real credentials into this README. Keep local secrets in
ignored environment files and production secrets in the deployment
platform's secret manager.

------------------------------------------------------------------------

## Testing

Run the backend test suite:

``` bash
cd server
npm test
```

Run syntax checks for changed server files when debugging a change:

``` bash
node --check server.js
```

For the multi-instance integration scenario, run two Socket.IO instances
against the same Redis service and connect separate clients to each
instance. Verify that a room event emitted on one instance reaches the
client connected to the other.

For failure-path testing, test both: - Startup with Redis unavailable. -
SIGTERM while resources are active, including the configured shutdown
deadline.

Do not rely only on mocked unit tests for distributed behaviour; use a
real Redis service for adapter and recovery verification.

------------------------------------------------------------------------

## Project structure

The following is a high-level view; individual filenames may differ as
the project evolves.

``` text
project/
├── client/
│   └── src/
│       ├── components/
│       ├── context/
│       └── ...
└── server/
    ├── controllers/
    ├── middleware/
    ├── models/
    ├── routes/
    ├── services/
    ├── socket/
    ├── queues/
    ├── worker/
    ├── lib/
    │   ├── redis.js
    │   ├── redisLifecycle.js
    │   └── serverLifecycle.js
    ├── test/
    └── server.js
```

------------------------------------------------------------------------

## Known limitations and roadmap

The following items should only be marked complete after they are
implemented and verified:

-   **Load balancing and deployment:** production reverse proxy/load
    balancer configuration, health checks, and deployment orchestration.
-   **Durable message recovery:** client-side cursor-based replay or
    equivalent recovery for messages missed during disconnection.
-   **Operational observability:** per-instance connection counts,
    message throughput, delivery latency, cache hit ratio, Redis health,
    and BullMQ queue metrics.
-   **End-to-end production validation:** live MongoDB failure/recovery,
    deployment-level Redis failure testing, and load testing.

These are intentionally listed as roadmap items rather than claimed as
completed capabilities.

------------------------------------------------------------------------

## Engineering summary

This project demonstrates practical backend engineering beyond basic
CRUD:

-   Real-time communication using Socket.IO.
-   Cross-instance event propagation using Redis Pub/Sub.
-   Persistent data modelling with MongoDB.
-   Cache integration and lifecycle management.
-   Asynchronous job infrastructure with BullMQ.
-   Session-level authorization and collaborative workflows.
-   Failure-path testing, reconnection handling, and graceful shutdown.

The emphasis is on building a real-time application whose data, event
delivery, and process lifecycle have clearly defined responsibilities.

------------------------------------------------------------------------

## Author

**\[Your Name\]**\
Software Engineering \| Backend Development \| Distributed Systems

-   GitHub: \[https://github.com/ervikrammishra-work/mern_chat_app]
-   LinkedIn: \[https://www.linkedin.com/in/vikram-mishra-811903367/]
