# Krikbuzz Live

Krikbuzz Live is a React match centre backed by an Express API and MongoDB. It includes match score/history, Fan/Admin accounts, over predictions and leaderboard, moderated fan chat, AI delivery commentary, Ask the Match, and a demo simulator.

## Stack and layout

- `client/`: React 19 and Vite 6 frontend. Vite proxies `/api` and `/ws` to port 3000.
- `server/`: Express 4, Mongoose 8, `ws`, bcryptjs and JavaScript ES modules.
- MongoDB stores users, matches, balls, predictions, chat messages and chat rate windows.

## Setup

Use Node.js 22 or a compatible recent LTS release and npm. Configure MongoDB Atlas or a local MongoDB server, then create a **local, untracked** root `.env` from `.env.example`:

```dotenv
PORT=3000
MONGODB_URI=mongodb+srv://<user>:<password>@<cluster>/<database>
JWT_SECRET=<long-random-secret>
GEMINI_API_KEY=<server-side-key>
GEMINI_MODEL=gemini-2.0-flash
```

Replace placeholders locally. Never commit `.env`. Gemini is needed for chat moderation and generated commentary; moderation intentionally fails closed when unavailable. Ask the Match uses stored match data and does not need Gemini.

For deployment, use a persistent Node.js web service and a static frontend host (or a reverse proxy serving both from one origin). Configure `NODE_ENV=production`, `PORT`, `MONGODB_URI`, and a strong `JWT_SECRET` on the backend. Set `CORS_ORIGIN` to the exact frontend origin when frontend and API are separate. On the frontend build environment, set `VITE_API_BASE_URL` to the API origin and `VITE_WS_URL` to the WebSocket URL ending in `/ws` (for example, the `wss://` API host URL). These `VITE_` values are public URLs, never secrets. Same-origin deployment can leave them blank. Use Atlas network access rules to allow only the chosen backend egress where possible and keep TLS enabled in the Atlas URI.

The simulator uses an in-process timer and WebSocket fan-out is in-process. Deploy one persistent backend instance for simulator operation and live fan-out. Serverless functions or horizontally scaled instances without sticky/shared pub-sub delivery do not meet these lifecycle requirements. No hosting provider has been selected or validated in this repository.

Dependencies are declared in `client/package.json` and `server/package.json`. Install them with `npm install` in each folder when registry access is available. The server package lock is committed; the client currently has no lockfile.

## Run and verify

From the repository root, in separate terminals:

```sh
npm run dev:server
npm run dev:client
```

Open the Vite URL shown (normally `http://localhost:5173`). For a production client build:

```sh
cd client && npm run build
```

For server tests:

```sh
cd server && npm test
```

The server connects to MongoDB before listening. With missing or unreachable MongoDB configuration it exits instead of running a partially usable API. Seed the fictional demo match once MongoDB is available:

```sh
cd server && node --env-file=../.env src/seedDemo.js
```

## API and live feed

- `GET /api/health` returns `{ "status": "ok" }` after successful server startup.
- `POST /api/auth/signup` and `POST /api/auth/login` return `{ token, user }`.
- `GET /api/matches` lists matches; `GET /api/matches/:id/balls?since=<seq>` returns `{ balls }` in sequence order.
- `POST /api/matches/:id/simulate` requires an Admin bearer token.
- `POST /api/matches/:id/predictions`, `GET /api/matches/:id/leaderboard`, `POST /api/matches/:id/chat`, and `POST /api/matches/:id/ask` implement predictions, standings, moderated chat, and factual match questions.
- WebSocket endpoint: `/ws?matchId=<id>&since=<seq>`. Ball events contain `type: "ball"` and `seq`; other event types include `chat` and `commentary`.

Prediction `over` uses a zero-based innings over index, matching stored Ball records. A reconnect sends the last received sequence in `since`; the server replays later saved balls before flushing buffered live events.

## Accounts and Admin provisioning

There are no seeded or shared test logins. Create a Fan through signup. Public signup always assigns `Fan`; it cannot request Admin. Provision an Admin only through a trusted operator workflow against MongoDB (for example, a controlled administrative script that updates a reviewed account’s `role` to `Admin`). Do not expose a public role-edit endpoint or share real credentials in this repository.

## Verification status and test log

Automated tests use Node’s built-in test runner and in-memory doubles for policy/service boundaries. They do not connect to MongoDB or Gemini. Current covered cases include score/legal-ball calculation, WebSocket replay ordering/fan-out, role middleware, prediction validation/scoring/index declaration/over locking, chat rate-window policy/moderation outcomes/persist+broadcast behavior, commentary provider failure containment, and grounded/unsupported Ask answers. A Mongoose unique index declaration is checked, but duplicate insert enforcement requires MongoDB.

Latest recorded verifiable checks: `npm test` in `server/` passed 10 tests; `npm run build` in `client/` passed after production URL configuration. MongoDB-backed API/unique-index/seed tests and real Gemini calls are not verified here. Verify health and provider paths with configured services before deployment.
