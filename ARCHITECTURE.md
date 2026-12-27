# Architecture

## System overview

```mermaid
flowchart LR
  Browser[React + Vite] -->|HTTP /api| API[Express API]
  Browser <-->|/ws matchId + since| WS[Native ws server]
  API --> Auth[JWT authentication and role checks]
  API --> MatchServices[Match, prediction, chat and question services]
  MatchServices --> Mongo[(MongoDB via Mongoose)]
  Simulator[In-process demo simulator] --> Delivery[Serialized delivery engine]
  Delivery --> Mongo
  Delivery -->|persisted ball event| WS
  Chat[Chat service] --> Gemini[Gemini REST API]
  Commentary[Async commentary worker] --> Gemini
  MatchServices -->|stored facts only| Browser
```

The backend connects to MongoDB before opening its HTTP/WebSocket listener. Vite proxies `/api` and `/ws` to port 3000 in development; `API_PROXY_TARGET` can point to another local port. Production split-origin deployments need exact `CORS_ORIGIN` values and public `VITE_API_BASE_URL`/`VITE_WS_URL` build variables. These frontend variables must never contain secrets.

## Backend data model

- **User**: normalized unique email, bcryptjs password hash excluded from normal query/JSON output, role `Fan` or `Admin`, timestamps.
- **Match**: string ID (including `demo`), two team identities, innings array, current innings, status, current score/wickets/legal balls/run rate, and `lastBallSeq`.
- **Ball**: match ID, innings, zero-based over index, delivery number, per-match increasing integer `seq`, batter/bowler, batter runs, extras/type, wicket metadata, legal-ball flag, timestamp, optional commentary. Unique compound index on `{ match, seq }`; secondary innings/over/delivery index.
- **Prediction**: match/user/innings/over/bucket/points/scored. Unique index `{ match, user, innings, over }` enforces one prediction per user per over.
- **ChatMessage**: accepted text plus user ID and server-resolved display name.
- **ChatRate**: per-user message timestamps, updated atomically in MongoDB for the rolling ten-second limit; old documents expire by TTL.

## HTTP, authentication and roles

Signup accepts name/email/password only and always creates `Fan`. Login returns a one-hour HS256 JWT and a password-free public user object. `authenticate` validates signature and expiry; `requireRole` protects Admin simulator routes and Fan prediction/chat routes. Admin provisioning is an operator-run one-time script using `ADMIN_EMAIL` and `ADMIN_PASSWORD`; no public role promotion endpoint exists.

Public routes list matches, retrieve ball history, read leaderboard, and ask factual match questions. Ask the Match computes supported answers directly from stored Match/Ball data; unsupported questions return unavailable rather than invented facts.

## Delivery, scoreboard and replay

The delivery service serializes processing per match in the Node process. It loads match state, computes score/legality, atomically increments `lastBallSeq`, inserts the Ball, updates Match totals, then publishes the ball. Wides/no-balls add their runs/extras but do not increment legal balls or overs. Run rate is total runs divided by legal overs. An over is scored for predictions after six legal balls; actual over runs include extras. Prediction updates require `scored: false` to prevent repeat settlement.

Clients connect to `/ws?matchId=<id>&since=<seq>`. The server registers a replaying subscriber before querying stored balls above `since`. New events queue during replay; history is sent in sequence order, queued ball duplicates are suppressed, then pending live events flush. The client reconnects with its last seen sequence. This preserves replay-before-live ordering within one server process. Delivery serialization, simulator timers and fan-out are in-memory; multiple replicas need distributed ordering and pub/sub before horizontal scaling.

## Simulator

Only an authenticated Admin can call `POST /api/matches/:id/simulate` or `POST /api/matches/:id/simulate/stop`. The default demo ID is `demo`; start finds or creates it and schedules a delivery every three seconds. Each delivery uses the same persistence/scoring/broadcast pipeline as other deliveries. One timer loop per match is enforced within a server process. A persistent, non-sleeping service with one active instance is required for predictable operation.

## AI integration

Gemini is called server-side via the Generative Language REST endpoint using `GEMINI_API_KEY` and `GEMINI_MODEL` (configured default `gemini-3.5-flash-lite`) with timeouts.

- Chat moderation receives untrusted message text and must return `ALLOW` or `BLOCK`. A block returns 422; provider/invalid response failure returns 503 and is fail-closed. Only allowed messages persist and broadcast.
- Commentary starts asynchronously after the saved delivery has been broadcast. It receives only delivery fields, saves the generated one-line commentary, and broadcasts a commentary event. Provider failure is caught and cannot roll back or delay the score event.
- Ask the Match currently does not use Gemini; it queries stored data and computes supported facts. This is a deliberate grounding trade-off.

The current environment has not verified a real Gemini call. A configured model string is not evidence that the key, account access or model endpoint works.

## Trade-offs and status

- MongoDB is a startup dependency; health is not served if connection fails.
- Unique prediction enforcement depends on MongoDB indexes; service tests do not prove duplicate inserts against Atlas.
- Chat rate limiting requires MongoDB atomic update-pipeline support.
- In-process simulator and WebSocket fan-out favor a simple single-instance deployment over multi-replica scaling.
- Redis pub/sub (G1), AI innings summaries (G2), dedicated wicket notifications, and voice Ask the Match are not implemented. A web manifest exists, but no service worker/offline PWA flow is configured.
- Automated backend suite most recently passed 11 tests and frontend build passed. These are local tests/builds, not live integration verification. The latest Atlas SRV/TXT resolution attempt returned `ECONNREFUSED`, preventing server startup and live end-to-end checks.

## Deployment topology

The prepared target is one Render Node web service (`server` root, `node src/index.js`, `/api/health` health check, Starter plan) plus a Vercel static Vite project (`client` root, `npm run build`, output `dist`). The Render service receives `PORT` from the platform; server secrets and database URL are configured only in Render's environment settings. Vercel receives only the public `VITE_API_BASE_URL` and `VITE_WS_URL` build settings. The backend's exact `CORS_ORIGIN` must match the final Vercel origin. Render supports WebSocket upgrades, but reconnect/replay remains important during instance replacement. A single backend instance is required because simulator loop state and fan-out are in memory. Deployment and production Atlas connectivity are not verified.
