# REST API Architecture Fundamentals (TypeScript + Express)

A hands-on backend API built in **strict TypeScript** and **Express**, covering core REST API architecture patterns from scratch — keeping every design choice, security boundary, and trade-off clear and deliberate.

> **Current Status:** **Day 1 (Phases 1–5)** and **Day 2 Phase 1** are done and working. Day 2 Phases **2–5** are planned. See [ARCHITECTURE_NOTES.md](ARCHITECTURE_NOTES.md) for standalone concept notes.

---

## Tech Stack

- **Runtime & Language:** Node.js, TypeScript (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, ESM / `NodeNext`)
- **Framework:** Express 5 (`express`)
- **Validation:** Zod 4 (`zod`)
- **Auth:** `jsonwebtoken`, `cookie-parser`
- **Databases & Config:** PostgreSQL 16 (`pg`), Redis 7 (`ioredis`), `dotenv`, Docker Compose
- **Rate Limiting:** `express-rate-limit`
- **Tooling:** `pnpm`, `tsx watch`

---

## Project Structure

```text
.
├── .env.example              # Safe env template (committed)
├── docker-compose.yml        # Local PostgreSQL 16 + Redis 7 services
└── src/
    ├── auth/
    │   └── tokens.ts         # JWT sign/verify helpers + in-memory refresh allowlist
    ├── config/
    │   └── env.ts            # Fail-fast env loader (centralized process.env)
    ├── db/
    │   ├── postgress.ts      # PostgreSQL connection pool + health query
    │   └── redis.ts          # Redis client (fail-fast) + ping helper
    ├── errors/
    │   └── app-error.ts      # Custom operational error class (AppError)
    ├── middleware/
    │   ├── error-handler.ts  # Centralized Express error handler
    │   ├── rate-limit.ts     # Tiered API & auth rate limiters
    │   ├── require-auth.ts   # Bearer Access Token guard middleware
    │   └── validate.ts       # Zod request validation + response guardrail
    ├── routes/
    │   ├── auth.ts           # /api/auth/login, /refresh, /logout
    │   ├── stream.ts         # Protected SSE stream (GET /api/stream)
    │   └── tasks.ts          # Protected task routes (POST /api/tasks, GET /api/tasks/:id)
    ├── schemas/
    │   ├── stream.schema.ts  # Zod schema & inferred TS type for SSE events
    │   └── task.schema.ts    # Shared Zod schemas & inferred TS types
    ├── types/
    │   └── express.d.ts      # Express.Request module augmentation for req.user
    └── server.ts             # App wiring, middleware order, deep health check
```

---

## Architecture Roadmap

| Phase | Pattern | Status |
| :--- | :--- | :--- |
| **Phase 1** | Strict TypeScript + Express setup + Centralized `AppError` handling | Done |
| **Phase 2** | Reusable Zod request validation & response contract guardrail | Done |
| **Phase 3** | JWT Access Token (15m) + `HttpOnly` Refresh Token (7d) with rotation/revocation | Done |
| **Phase 4** | Rate Limiting (`express-rate-limit`) | Done |
| **Phase 5** | Typed Server-Sent Events (`GET /api/stream`) with disconnect cleanup | Done |

### Day 2 — PostgreSQL & Redis Roadmap

| Phase | Pattern | Status |
| :--- | :--- | :--- |
| **Day 2 Phase 1** | Docker Compose (PostgreSQL + Redis), fail-fast `env.ts`, deep `/api/health` | Done |
| **Day 2 Phase 2** | Users & Tasks tables in PostgreSQL + `bcrypt` password hashing | Planned |
| **Day 2 Phase 3** | Indexing & `EXPLAIN ANALYZE` (Seq Scan vs Index Scan) | Planned |
| **Day 2 Phase 4** | Transactions (`BEGIN / COMMIT / ROLLBACK`) & N+1 query fix | Planned |
| **Day 2 Phase 5** | Redis refresh token allowlist (TTL), `rate-limit-redis`, Pub/Sub to SSE | Planned |

---

## Architecture Decisions

### Phase 1 — Strict TypeScript & Centralized Error Handling *(Done)*
- **Files:** `tsconfig.json`, `src/errors/app-error.ts`, `src/middleware/error-handler.ts`, `src/server.ts`
- Uses strict TS guardrails to catch bugs at compile time.
- Separates **operational errors** (`AppError`, expected 4xx/5xx) from **unexpected crashes** (logged internally, generic `500` returned).
- Single `errorHandler` middleware registered **last** maps `ZodError` → `400 VALIDATION_ERROR` and `AppError` → structured JSON error. Stack traces are never leaked.

### Phase 2 — Runtime Validation on Both Boundaries *(Done)*
- **Files:** `src/middleware/validate.ts`, `src/schemas/task.schema.ts`, `src/routes/tasks.ts`
- `validateRequest` parses and strips unknown keys from `body`, `query`, and `params` before route handlers run.
- `sendValidated` checks outgoing JSON against Zod schemas (`safeParse`) to prevent accidental field leaks (e.g., `internalSecret` in `tasks.ts` is stripped automatically) and catch contract drift early.
- TS types are inferred directly from Zod schemas (`z.infer<...>`) as a single source of truth.

### Phase 3 — JWT Access Token + `HttpOnly` Refresh Token Auth *(Done)*
- **Files:** `src/types/express.d.ts`, `src/auth/tokens.ts`, `src/middleware/require-auth.ts`, `src/routes/auth.ts`
- **No long-lived JWT in `localStorage`:** `localStorage` is readable by JS, so one XSS bug can steal the token.
- **Two-token split:**

| Token | Lifetime | Stored | Sent via | Payload |
| :--- | :--- | :--- | :--- | :--- |
| **Access Token** | `15m` | Client memory (RAM) | `Authorization: Bearer` header | `{ sub, email, role }` |
| **Refresh Token** | `7d` | `HttpOnly; SameSite=Strict` cookie | Auto-sent only on `/api/auth` | `{ sub }` only |

- **Cookie security:**
  - `httpOnly: true` hides the cookie from `document.cookie` (stops JS token theft).
  - `sameSite: "strict"` blocks cross-site sending (CSRF protection).
  - `secure: true` in production restricts cookie to HTTPS.
  - `path: "/api/auth"` keeps it off normal API calls, and `clearCookie` passes the same `path` so logout deletes the exact cookie.
- **Two separate signing secrets:** `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` ensure an Access Token can never be accepted as a Refresh Token. Dev fallbacks exist only for local runs; production uses env vars / secret manager.
- **Rotation & revocation:** `POST /api/auth/refresh` verifies signature + expiry, checks the allowlist (`activeRefreshTokens`), deletes the old token, and issues a fresh Access Token + new Refresh Token cookie. Normal API calls never rotate the cookie.
- **Type safety:** `src/types/express.d.ts` uses module augmentation (`declare global` → `namespace Express` → `interface Request`) to add optional `user?: AuthUser` without touching `node_modules`.
- **Production swap:** In-memory `Map`/`Set` and demo user will be replaced with **PostgreSQL** (`bcrypt`/`argon2`) and **Redis** (shared refresh token store across instances).

### Phase 4 — Rate Limiting *(Done)*
- **Files:** `src/middleware/rate-limit.ts`, wired in `src/server.ts`
- **Why rate limiting is required:**
  - Stops **brute-force attacks** (like guessing passwords on `/api/auth/login`).
  - Protects the server from **traffic spikes, scraping, and DDoS/abuse** so one noisy client cannot slow down the API for everyone else.
  - Controls **infrastructure and downstream costs** (CPU, DB queries, and paid external/AI API calls).
- **Tiered limits:** Instead of one global limit, routes get separate limits based on risk:
  - `apiLimiter` — broader limit for general routes like `/api/tasks` (e.g. `100` requests / `15m`).
  - `authLimiter` — strict limit for `/api/auth` (e.g. `5` requests / `1m` locally, tuned higher window in prod) to stop brute-force login and refresh spam.
- **Health checks excluded:** `/api/health` stays unthrottled so load-balancer and uptime probes never receive `429`.
- **Middleware order:** `apiLimiter` runs **before** `requireAuth` so invalid/missing token spam still counts against the caller's quota.
- **Consistent error contract:** Custom `handler` calls `next(new AppError(429, "RATE_LIMIT_EXCEEDED", ...))` so rate-limit failures follow the same `{ error: { code, message } }` shape from Phase 1.
- **Standard headers:** Enables `standardHeaders: true` (`RateLimit-*`) and disables deprecated `X-RateLimit-*` headers so clients know remaining quota and retry timing.
- **Fixed vs sliding window:** `express-rate-limit` uses a fixed window by default; for smoother burst control across multiple instances in production, move the counter to **Redis** (`rate-limit-redis` or sorted-set/Lua sliding window).
- **Behind a reverse proxy:** Configure `app.set("trust proxy", 1)` behind Nginx/ALB/Cloudflare so limits track the real client IP, not the proxy IP.

### Phase 5 — Typed Server-Sent Events *(Done)*
- **Files:** `src/schemas/stream.schema.ts`, `src/routes/stream.ts`, wired in `src/server.ts`
- **Why SSE:** Standard transport for one-way real-time updates and LLM token streaming. Simpler than WebSockets, works over standard HTTP/2, and supports auto-reconnect via browser `EventSource`.
- **Disable proxy buffering:** Set `X-Accel-Buffering: no` and call `res.flushHeaders()` so Nginx/ALB sends chunks immediately instead of buffering until the stream ends.
- **Disconnect cleanup with `AbortController`:** Tie `req.on("close")` to an `AbortController` (and clear timers) so closing the browser tab stops timers, DB cursors, or upstream LLM API calls right away — preventing memory leaks and wasted token spend.

### Day 2 Phase 1 — Docker, Env, PostgreSQL & Redis Clients *(Done)*
- **Files:** `docker-compose.yml`, `.env.example`, `src/config/env.ts`, `src/db/postgress.ts`, `src/db/redis.ts`, `src/server.ts`
- **Local infra:** Docker Compose runs pinned `postgres:16-alpine` (with named volume `pgdata`) and `redis:7-alpine`.
- **Centralized fail-fast env:** All `process.env` reads live in `src/config/env.ts`. Missing required vars throw immediately on startup. `.env` stays ignored by Git; `.env.example` documents required keys.
- **Connection pooling:** `pg` `Pool` reuses up to `max: 10` connections instead of connecting per query; SSL is enabled when `env.isProduction` is true.
- **Fail-fast Redis:** Configured `enableOfflineQueue: false`, `maxRetriesPerRequest: 1`, `connectTimeout: 2000`, and an `error` listener so stopped Redis fails immediately instead of hanging requests.
- **Deep health check:** `GET /api/health` runs `SELECT 1` and `redis.ping()` in parallel and returns `500` cleanly through `errorHandler` if either service is down.

---

## Run Locally

```bash
cp .env.example .env   # fill in random JWT secrets
docker compose up -d   # start PostgreSQL and Redis
pnpm install
pnpm dev
```

Server runs at `http://localhost:3000`.

### Quick Verification

```bash
# Phase 1: Health & centralized error
curl -s http://localhost:3000/api/health
curl -s http://localhost:3000/api/test-error

# Phase 3: Protected route without token -> 401 UNAUTHORIZED
curl -s http://localhost:3000/api/tasks/00000000-0000-0000-0000-000000000000

# Login and save HttpOnly refresh cookie to cookies.txt
curl -s -c cookies.txt -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"anand@example.com","password":"secret123"}'

# Phase 2 + 3: Valid POST with Bearer token -> 201 Created (internalSecret stripped)
curl -s -X POST http://localhost:3000/api/tasks \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -d '{"title":"Verify JWT middleware","priority":"high"}'

# Invalid body -> 400 VALIDATION_ERROR
curl -s -X POST http://localhost:3000/api/tasks \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -d '{"title":"Hi","priority":"urgent"}'

# Rotate refresh token using HttpOnly cookie -> new accessToken + updated cookie
curl -s -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/refresh

# Logout -> 204 No Content (revokes token and clears cookie)
curl -s -i -b cookies.txt -c cookies.txt -X POST http://localhost:3000/api/auth/logout

# Phase 4: Hit login 6 times in 1 min -> 6th returns 429 RATE_LIMIT_EXCEEDED
for i in 1 2 3 4 5 6; do
  curl -s -i -X POST http://localhost:3000/api/auth/login \
    -H "Content-Type: application/json" \
    -d '{"email":"anand@example.com","password":"wrong"}' | grep -E "HTTP/|RateLimit|error"
done

# Phase 5: Live SSE stream (-N disables curl buffering; Ctrl+C triggers AbortController cleanup)
curl -N -H "Authorization: Bearer <ACCESS_TOKEN>" \
  http://localhost:3000/api/stream
```
