# Krikbuzz Live

Krikbuzz Live is a cricket match centre with live score and ball history, predictions, leaderboard, fan chat, AI delivery commentary, and match-data questions. The browser client is React + Vite; the API and WebSocket server run on Express and persist match data in MongoDB through Mongoose.

## Feature status

| Area | Implementation | Verification |
|---|---|---|
| Match list, match history, live scoreboard and ball feed | Implemented | Score/delivery logic and replay ordering covered by automated tests; live Atlas session not verified in the current environment |
| Signup/login, JWT authentication and Fan/Admin route checks | Implemented | Auth and role behavior covered by automated tests; live signup/login not verified |
| Admin bootstrap and simulator start/stop | Implemented | Bootstrap requires a live MongoDB connection; simulator persistence/live cadence not verified end to end |
| Predictions and leaderboard | Implemented | Validation/scoring/locking logic tested; database constraints and live aggregation not verified against Atlas |
| Fan chat | Implemented with Gemini moderation and MongoDB-backed rate limiting | Policy/failure cases tested with doubles; live Gemini and MongoDB behavior not verified |
| Ball commentary and Ask the Match | Implemented | Commentary isolation and grounded answer logic tested; live Gemini commentary not verified; Ask reads stored data |
| Responsive React interface | Implemented | Production build passes; browser integration depends on API availability |
| Redis pub/sub (G1) | Not implemented | Delivery fan-out is in-process `ws`; no Redis dependency or adapter |
| AI innings summary (G2) | Not implemented | No innings-summary endpoint or UI flow |
| Wicket notifications | Not implemented | No dedicated notification event/flow |
| PWA | Partial | Web manifest exists; no service worker/offline install flow is configured |
| Voice Ask the Match | Not implemented | Ask the Match is text-only |

The demo match uses `demo` as its match ID. The backend seed/simulator currently creates India vs Australia, while the demo hero uses the fictional Harbor Hawks and Valley Vipers identities. This presentation/data identity mismatch is known; the score and delivery values still come from the selected match record.

## Technology and folders

- `client/`: React 19, Vite 6, JavaScript, UI assets and responsive styles.
- `server/`: Express 4 API, Mongoose 8 models, JWT/auth middleware, match delivery engine, simulator, Gemini REST integration and native `ws` server.
- MongoDB collections are represented by `User`, `Match`, `Ball`, `Prediction`, `ChatMessage`, and `ChatRate` models.

All project code is JavaScript/JSX. There are no TypeScript source files.

## Requirements

- Node.js 22 or newer (the scripts use Node's `--env-file` options).
- npm.
- MongoDB Atlas or a reachable MongoDB deployment.
- A Gemini API key for chat moderation and generated ball commentary. Without it, moderation fails closed and commentary is unavailable.

## Local setup

1. Copy `.env.example` to a root `.env` file. Fill in `MONGODB_URI` and a long random `JWT_SECRET`. Keep `.env` local; Git ignores it.
2. Install each package set when npm registry access is available:

   ```sh
   cd server && npm install
   cd ../client && npm install
   ```

3. Start the backend and frontend in separate terminals from the repository root:

   ```sh
   npm run dev:server
   npm run dev:client
   ```

   The API defaults to port 3000; Vite defaults to port 5173 and proxies `/api` and `/ws` to `http://127.0.0.1:3000`. If using another API port, set `API_PROXY_TARGET`, for example `http://127.0.0.1:3099`, for the Vite process.

4. Open the URL printed by Vite. The backend must connect to MongoDB before it starts listening; `/api/health` is unavailable when startup fails.

To build the frontend and run backend tests:

```sh
cd client && npm run build
cd ../server && npm test
```

Seed the demo record explicitly if needed (the operation is an upsert):

```sh
cd server && node --env-file=../.env src/seedDemo.js
```

The simulator's Admin start route also finds or creates the `demo` match if it is absent.

## Environment variables

See [.env.example](.env.example). Secret values are intentionally blank there.

| Variable | Required | Purpose |
|---|---|---|
| `MONGODB_URI` | Yes | MongoDB connection string; backend startup waits for connection |
| `JWT_SECRET` | Yes | HS256 token signing secret |
| `PORT` | No | API port; defaults to 3000 |
| `NODE_ENV` | No | Runtime mode |
| `GEMINI_API_KEY` | For moderation/commentary | Server-only Gemini API key |
| `GEMINI_MODEL` | No | Model ID; current project default is `gemini-3.5-flash-lite` |
| `CORS_ORIGIN` | For split origins | Comma-separated exact browser origins allowed by HTTP and WebSocket checks |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Only for one-time bootstrap | Initial Admin identity; password must be at least 12 characters |
| `VITE_API_BASE_URL` | No | Public API origin for a separately hosted frontend; never a secret |
| `VITE_WS_URL` | No | Public WebSocket endpoint ending in `/ws`; use `wss://` in production |
| `API_PROXY_TARGET` | No | Local Vite proxy target when API is not on port 3000 |

Configure production values in the hosting provider's secret/environment settings. Never put server secrets in `VITE_` variables.

## Admin and demo login

There are no shared or seeded login credentials. Create a Fan account through the signup UI. Public signup always assigns the `Fan` role.

To create the initial Admin, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` locally or in the controlled deployment environment, then run once:

```sh
cd server && npm run bootstrap:admin
```

The script refuses to run when an Admin already exists. Remove the bootstrap credentials from the environment after successful provisioning. Admin users sign in through the normal login UI and receive the Admin role from the server. Do not share credentials in source control or add a public role-edit endpoint.

## API overview

All HTTP paths below are relative to `/api`.

| Method | Path | Access | Result |
|---|---|---|---|
| `GET` | `/health` | Public | `{ "status": "ok" }` (only after backend startup) |
| `POST` | `/auth/signup` | Public | Fan account and `{ token, user }` |
| `POST` | `/auth/login` | Public | `{ token, user }` |
| `GET` | `/matches` | Public | Match list |
| `GET` | `/matches/:id/balls?since=<seq>` | Public | `{ balls }` ordered by increasing `seq` |
| `POST` | `/matches/:id/simulate` | Admin | Starts the in-process simulator |
| `POST` | `/matches/:id/simulate/stop` | Admin | Stops the simulator for that process |
| `POST` | `/matches/:id/predictions` | Fan | One bucket prediction per innings/over |
| `GET` | `/matches/:id/leaderboard` | Public | Ranked points from stored predictions |
| `POST` | `/matches/:id/chat` | Fan | Moderated, persisted message |
| `POST` | `/matches/:id/ask` | Public | Factual answer computed from stored match data |

Prediction body: `{ "innings": 1, "over": 5, "bucket": "6-10" }`; over indexes are zero-based. Chat body: `{ "text": "..." }`. Ask body: `{ "question": "..." }`.

WebSocket endpoint: `/ws?matchId=<id>&since=<seq>`. Ball messages include `type: "ball"` and an increasing integer sequence. Reconnect with the highest received sequence; saved later balls replay in order before buffered live events. Chat and commentary use `type: "chat"` and `type: "commentary"` events.

## Tests and actual verification log

The server uses Node's built-in test runner; tests use in-memory doubles for service boundaries and do **not** prove live MongoDB or Gemini connectivity. The suite covers score/legal-ball calculations, WebSocket replay ordering/fan-out, role middleware, prediction validation/scoring/locking and index declaration, chat quota/moderation outcomes, commentary failure isolation, grounded/unavailable Ask answers, and safe startup error classification.

Latest executed local results in this workspace:

- `cd server && npm test`: **11 passed, 0 failed**.
- `cd client && npm run build`: **passed** (Vite production build).
- Real Atlas/Gemini/API end-to-end verification: **pending**. The latest backend attempt could not resolve the Atlas SRV/TXT DNS queries (`ECONNREFUSED`), so the server exited before `/api/health` could be requested. No live Gemini result is claimed.

See [AI_USAGE.md](AI_USAGE.md) for development assistance and application AI behavior.

## Deployment preparation (Render + Vercel)

Deployment has **not** been performed. The repository includes `render.yaml` for a persistent Render Node web service and `client/vercel.json` for Vite SPA deep-link fallback. Render's `starter` plan is selected because the simulator is an in-process long-running timer; free services can sleep and are unsuitable for dependable simulator operation. Render supports inbound WebSockets on web services, but deploys/restarts can interrupt sockets and the client must reconnect. This app's live fan-out and simulator state are in memory, so use one backend instance and restart the simulator after a backend restart.

1. Import this repository into Render using the root `render.yaml`. Confirm root directory `server`, runtime Node, build command `npm install`, start command `node src/index.js`, health check `/api/health`, and one instance on the **Starter** plan. Do not replace the start command with `npm start`: that local script expects the root `.env`, which is not present on Render.
2. In Render environment settings, provide `MONGODB_URI`, a newly generated high-entropy `JWT_SECRET`, exact `CORS_ORIGIN`, and `GEMINI_API_KEY` as secret values. Set `CORS_ORIGIN` to the final Vercel origin (for example `https://<project>.vercel.app`, no trailing slash). `NODE_ENV=production`, `NODE_VERSION=22`, and `GEMINI_MODEL=gemini-3.5-flash-lite` are in the Blueprint. Keep Atlas network access restricted to Render's outbound IP ranges for the chosen region; do not use a broad allow-all rule. Atlas connectivity from Render remains unverified.
3. Create a Vercel project from the same repository with **Root Directory** `client`, framework **Vite**, build command `npm run build`, and output directory `dist`. Add these Vercel environment variables for Production (and Preview only if a matching preview API/CORS setup exists):

   ```text
   VITE_API_BASE_URL=https://<render-service>.onrender.com
   VITE_WS_URL=wss://<render-service>.onrender.com/ws
   ```

   These are public service URLs, not secrets. Redeploy after setting them because Vite embeds `VITE_` values at build time. The SPA rewrite is provided by `client/vercel.json`.
4. After Vercel creates the final origin, update Render `CORS_ORIGIN` to that exact origin and redeploy/restart the backend. Verify `GET https://<render-service>.onrender.com/api/health`, then verify signup/login, Admin bootstrap, simulator, WebSocket, MongoDB, and Gemini from the deployed site. Run Admin bootstrap once from a trusted operator environment connected to production MongoDB; do not leave bootstrap credentials configured in the public service.
5. Atlas allowlisting and successful production database access remain operator steps. Render outbound IP ranges depend on service region; use the Render service dashboard/docs rather than guessing them.

Provider references: [Render WebSockets](https://render.com/docs/websocket), [Render web services](https://render.com/docs/web-services), [Render outbound IP addresses](https://render.com/docs/outbound-ip-addresses), [Vercel Vite](https://vercel.com/docs/frameworks/frontend/vite), and [Vercel build settings](https://vercel.com/docs/builds/configure-a-build).
