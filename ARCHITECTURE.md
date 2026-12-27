# Krikbuzz Live architecture

## Component map

```mermaid
flowchart LR
  Browser[React + Vite] -->|HTTP /api| Express[Express API]
  Browser <-->|WebSocket /ws| WS[ws server]
  Express --> Auth[JWT + role middleware]
  Express --> Services[Match / prediction / chat services]
  Services --> Mongo[(MongoDB via Mongoose)]
  Delivery[Delivery engine] --> Mongo
  Delivery -->|saved ball, then publish| WS
  Services --> Gemini[Gemini REST API]
  Gemini -->|moderation decision / commentary| Services
```

Vite development proxy forwards `/api` and `/ws` to the Express listener on port 3000. Server startup connects Mongoose before accepting HTTP or WebSocket traffic.

For separate production origins, frontend build variables set API and WebSocket URLs; backend `CORS_ORIGIN` is an explicit comma-separated allowlist used for HTTP preflight and WebSocket origin checks. Same-origin reverse proxy hosting avoids CORS configuration. Keep one persistent backend process: simulator timers and live fan-out are local process state, not distributed coordination.

## Data model

- `User`: normalized unique email, bcryptjs password hash (selected out by default), Fan/Admin role, timestamps.
- `Match`: string ID (including `demo`), teams, innings, current innings, status, scoreboard totals, `lastBallSeq` allocator.
- `Ball`: immutable delivery record with match, innings/over/ball, unique per-match `seq`, players, batter runs, extras/type, wicket details, legality, optional AI commentary, timestamp. Compound match/sequence and innings position indexes support replay and scorecard reads.
- `Prediction`: user/match/innings/over/bucket/points/scored, with a unique compound index preventing a second prediction for the same user and over.
- `ChatMessage`: accepted text and server-derived user identity/name.
- `ChatRate`: per-user timestamps used by an atomic MongoDB update pipeline for a rolling ten-second quota.

## Delivery and reconnect

The delivery service serializes writes per match inside the server process. It reserves `lastBallSeq` with an atomic `$inc`, writes the Ball, updates scoreboard totals, then publishes the ball. Live messages are never held for commentary. The client reconnects with `since` equal to its last seen sequence. WebSocket registration buffers new events while the database replay query runs; replay is sent in ascending sequence order, duplicates are suppressed, then buffered live events are flushed. This protects ordering within one server process. The in-memory delivery queue and broadcaster are not a distributed lock/pub-sub system; multiple server replicas need a shared ordering/broadcast design before horizontal scaling.

Overs and `over` indexes are zero-based in stored data. Wides and no-balls use `legal: false`; they add runs/extras but do not advance legal-ball totals. Prediction buckets sum batter runs plus extras. Scoring updates each prediction with a filter requiring `scored: false`.

## Security and AI

Passwords are bcrypt hashes. JWTs use HS256 with `JWT_SECRET` and one-hour expiry; authenticated routes apply server-side role checks. Public signup cannot choose Admin. Admin provisioning is an operator-controlled database task, not an API.

Gemini calls happen only server-side, with an abort timeout and bounded output. Chat moderation is fail-closed: provider failure returns an error and does not store the message. Commentary starts after delivery persistence/broadcast and is isolated from delivery failures. Ask the Match currently computes supported facts directly from stored match/ball data; unsupported questions return an unavailable response. This avoids letting prompt text influence facts.

## Trade-offs and limitations

MongoDB is required at startup; health cannot be observed from the API when connection fails. Prediction uniqueness is database-enforced; in-memory service state is not relied on for it. Chat quota uses a MongoDB atomic pipeline and requires a MongoDB version supporting update pipelines. No MongoDB or Gemini integration test can be considered passed without live configured services. No deployment target or production deployment was supplied/verified.
