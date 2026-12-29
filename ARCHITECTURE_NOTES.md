# Architecture Notes

Short, standalone reference notes on REST API design patterns and concepts.

---

## 1. TypeScript Module Augmentation & Contextual Typing
- **Module Augmentation (`declare global`):** Any file with `export` is a private module. `declare global` merges types into the global scope (e.g. extending `Express.Request` with `user?: AuthUser`) without editing `node_modules`.
- **`namespace`:** Groups related types to avoid name clashes (e.g. `Express.Request` vs global Web `fetch`'s `Request`). Compile-time only, zero runtime JS.
- **Contextual Typing:** A TypeScript feature where TS reads the surrounding code to infer parameter types. Inline callbacks (`router.get("/", (req, res) => ...)`, `arr.map(n => ...)`) need no explicit types. Standalone functions need explicit parameter types.
- **Schema-first Types (`z.infer`):** Infer TS types directly from runtime validation schemas (e.g. Zod) so runtime checks and compile-time types never drift apart.

---

## 2. Error Handling & Boundary Validation
- **Operational vs unexpected errors:** Separate expected 4xx/5xx failures (custom `AppError`) from crashes. Log crashes internally, return a generic `500` to clients, and never leak stack traces.
- **Centralized error middleware:** Register one error handler last so every endpoint returns the same `{ error: { code, message } }` shape.
- **Validate both boundaries:** Validate incoming `body`, `query`, and `params` before handlers run, and validate outgoing responses with `safeParse` to strip internal fields and catch contract drift.

---

## 3. JWT Secrets & Two-Token Auth
- **Signing secrets:** Hardcoded fallbacks are for local dev only. In production, generate cryptographically random keys (`openssl rand -hex 32`), store them in env vars / secret manager, and fail fast on startup if missing.
- **Separate secrets:** Use different keys for Access Token and Refresh Token so one can never be accepted as the other.
- **How JWT uses the secret:** A JWT has 3 Base64 parts: `header.payload.signature`. The payload is readable (**not encrypted**). The secret is never appended; it signs and verifies the `signature` (`HMAC_SHA256`) to detect tampering without DB lookups.
- **`sub`:** Standard JWT claim (RFC 7519) for unique user ID.
- **Two-token split:**
  - **Access Token (`15m`):** Carries `{ sub, email, role }`. Returned in JSON, stored in client memory (RAM), sent via `Authorization: Bearer`. Stateless on the server.
  - **Refresh Token (`7d`):** Carries `{ sub }` only (avoids trusting stale roles in a 7-day cookie). Stored on server allowlist (Redis in prod) and sent in an `HttpOnly` cookie.
- **Verify safety:** Avoid blind `as unknown as T` casts on decoded JWT payloads; parse with a runtime schema (Zod) instead.

---

## 4. Cookies, `HttpOnly` & Token Rotation
- **Cookie vs `localStorage`:** Cookies can be set by the server, auto-sent on HTTP requests, expire via `maxAge`, and stay hidden from JS (`httpOnly`). `localStorage` is always readable by JS (XSS risk).
- **`HttpOnly`:** Blocks `document.cookie` so XSS scripts cannot steal tokens. Browsers still show the cookie in DevTools Network tab; `HttpOnly` blocks **page JavaScript**, not the browser owner.
- **Cookie flags:**
  - `httpOnly: true` — hidden from JS.
  - `sameSite: "strict"` — blocks cross-site sending (CSRF protection).
  - `secure: true` — HTTPS only in production.
  - `path: "/api/auth"` — restricts sending strictly to auth endpoints.
- **Logout & `clearCookie`:** Browsers match cookies by **`name` + `domain` + `path`**. Always pass the same `path` when clearing, or the real cookie stays alive. Return **`204 No Content`** (success, no body).
- **Rotation:** Refresh tokens rotate only on the separate `/refresh` call (when AT expires or on page reload), not on every API call. `/refresh` checks both **revocation** (allowlist) and **signature + expiry**.

---

## 5. Rate Limiting
- **Why needed:** Stops brute-force login attempts, absorbs traffic spikes/bots, and controls server/DB/AI costs.
- **Tiered limits:** Use stricter limits on auth routes (e.g. `5 / 1m`) and broader limits on general APIs (e.g. `100 / 15m`). Skip health-check routes (`/health`) so uptime probes never get `429`.
- **Middleware order:** Run IP rate limiting **before** auth checks so invalid-token spam still counts against the caller's quota.
- **Time math:** `15 * 60 * 1000` = `900,000` ms (15 mins). `7 * 24 * 60 * 60 * 1000` = `604,800,000` ms (7 days).
- **Reverse proxy (`trust proxy`):** Behind Nginx/ALB/Cloudflare, set `app.set("trust proxy", <hop-count>)` so Express reads the real client IP from `X-Forwarded-For` instead of grouping everyone under the proxy IP. Use exact hop count (`1`, `2`), not blind `true`.
- **Shared NAT / office Wi-Fi / mobile CGNAT:** Many users share one public IP. Key strategy:
  - Public routes: higher IP limit.
  - Login: `IP + email`.
  - Authenticated routes: user ID (`sub`).
- **Scaling:** Default in-memory counters work for 1 server only. Across multiple instances, use a shared **Redis** store (fixed window or sorted-set/Lua sliding window).

---

## 6. Server-Sent Events (SSE) & TCP
- **Why SSE over WebSockets:** Best for one-way updates (live status, dashboards, LLM token streaming). Works over standard HTTP/2 and auto-reconnects via `EventSource`.
- **Wire format:** `event: <name>\ndata: <json>\n\n`. No special start marker; a single `\n` separates fields inside one event, and a blank line (`\n\n`) ends and dispatches the event.
- **TCP flow (phone call model):** Normal REST opens TCP, sends full JSON, and hangs up (`res.end()`). SSE opens **one** TCP connection, sends headers immediately (`res.flushHeaders()`), and keeps writing chunks (`res.write(...)`) over the same open line without calling `res.end()`.
- **Disable proxy buffering:** Imagine Nginx as a waiter between kitchen (server) and table (browser). By default it waits to fill a tray before delivering. `X-Accel-Buffering: no` forces it to deliver every chunk immediately.
- **Disconnect cleanup:** Tie `req.on("close")` to an `AbortController` (and clear timers) so closing a tab stops timers, DB cursors, or upstream LLM API calls immediately.
- **`AbortController`:** Built-in JS/Node object (no package needed) to cancel async work. `controller.abort()` is the stop button; pass `controller.signal` to `fetch()`, streams, or listeners (`addEventListener("abort", ...)`).
- **Who closes the stream:** `\n\n` ends **one event**, not the stream. Ongoing streams (tickers, alerts) close when the client disconnects; finite streams (LLM replies, job progress) close when the server calls `res.end()`. Because `EventSource` auto-reconnects after a server close, send a final `event: done` and call `eventSource.close()` on the client.
- **Browser auth note:** Native `EventSource` cannot send custom `Authorization: Bearer` headers. Use `fetch()` with `ReadableStream` for Bearer auth, or authenticate via `HttpOnly` cookie.

---

## 7. HTTP Headers Quick Reference

### Request Headers (Client → Server)
| Header | Purpose |
| :--- | :--- |
| `Content-Type: application/json` | Tells server to parse request body as JSON. |
| `Authorization: Bearer <token>` | Carries short-lived Access Token for protected routes. |
| `Cookie: <name>=<value>` | Browser auto-sends matching cookies (e.g. refresh token on auth routes). |
| `X-Forwarded-For` | Added by reverse proxy to carry the real client IP. |

### Response Headers (Server → Client)
| Header | Purpose |
| :--- | :--- |
| `Content-Type: application/json` | Standard JSON API and error responses. |
| `Set-Cookie` | Instructs browser to store or clear a cookie with security flags. |
| `RateLimit-Limit` | Total requests allowed in current window. |
| `RateLimit-Remaining` | Requests left before `429`. |
| `RateLimit-Reset` | Seconds left until quota resets. |
| `Content-Type: text/event-stream` | Marks response as SSE stream for `EventSource`. |
| `Cache-Control: no-cache` | Stops browsers/proxies from caching or holding a live stream. |
| `Connection: keep-alive` | Tells HTTP/1.1 not to close the TCP connection after headers. |
| `X-Accel-Buffering: no` | Disables Nginx/proxy buffering so SSE chunks arrive live. |

---

## 8. Function Style
- Top-level reusable helpers/middleware often use `function` declarations (hoisted, easy to scan, named stack traces).
- Inline callbacks use arrow functions (`=>`, concise, lexical `this`).
- Normal functions have their own `this`/`arguments` and support `new`; arrow functions inherit `this` from the outer scope.

---

## 9. Infrastructure: Docker, PostgreSQL & Redis

### Docker Compose Basics
- Pin major image versions (e.g. `postgres:16-alpine`, `redis:7-alpine`) so every environment runs the same DB version. `alpine` keeps images small and fast.
- `ports: "HOST:CONTAINER"` maps laptop ports to container ports.
- `restart: unless-stopped` auto-restarts on crashes or reboots, except manual stops.
- **Named volumes require two entries:** root-level `volumes:` declares the Docker-managed volume (no host path needed); service-level `volumes:` mounts it at the container path (e.g. `/var/lib/postgresql/data`). Bind mounts (`./dir:/dir`) skip the root declaration.

### PostgreSQL vs Redis
- **PostgreSQL (disk, SQL, ACID):** Primary source of truth for permanent data (`users`, `tasks`, `orders`). Must always have persistent storage (volume or managed DB).
- **Redis (RAM, key-value, TTL):** Extremely fast store for temporary or auto-expiring data (cache, rate limits, refresh tokens, Pub/Sub). Complements PostgreSQL, never replaces it.

### Redis Production Standard
- **Managed & HA:** Prefer managed services (ElastiCache, Memorystore, Azure Cache, Upstash) with primary + replica failover so sessions survive node failures.
- **Persistence by use case:**
  - Pure cache: persistence off (rebuild from PostgreSQL).
  - Sessions / tokens / queues: enable **AOF (`appendonly yes`, `appendfsync everysec`)** + RDB snapshots with a persistent volume.
- **Memory & eviction (`maxmemory`):**
  - Cache: `allkeys-lru` (evict least-recently-used keys).
  - Sessions / tokens / queues: `noeviction` (never silently drop active sessions).
- **Security:** Keep inside a private VPC/subnet, enable TLS (`rediss://`), and enforce auth/ACLs.
- **TTLs & isolation:** Set expiry on every temporary key, and separate critical auth/session Redis from heavy caching when traffic grows.
- **Fail-fast clients & health checks:** By default, `ioredis` queues commands forever when disconnected (`enableOfflineQueue: true`). Set `enableOfflineQueue: false`, `maxRetriesPerRequest: 1`, a short `connectTimeout`, and attach `redis.on("error", ...)` so health checks fail immediately instead of hanging load-balancer probes.
- **Fail-fast env loading:** Keep all `process.env` reads in one config module and crash on startup if required variables are missing. In production, platform secrets are injected directly into `process.env` (no `.env` file); `dotenv` does not overwrite existing env vars.

### Connection Pooling (RDBMS)
- **Why pooling:** Opening a DB connection per query is slow (TCP + TLS + auth + DB process) and crashes the DB under spikes. A pool reuses a fixed set of open connections across requests — standard across all RDBMSs (PostgreSQL `Pool`, MySQL, HikariCP, SQLAlchemy).
- **Container sizing formula:** `per-container max = (DB max_connections - safety buffer) / max replicas`. Keep ~10–20% free for migrations, monitoring, and rolling deploys.
- **Keep it small:** Start around `5–10` per container and make it configurable via env var (`DB_POOL_MAX`). Too many connections slow Postgres down.
- **High scale / serverless:** Put **PgBouncer** or **AWS RDS Proxy** in front of PostgreSQL so many containers share one small pool of real DB connections.
- **SSL in production:** Always enable SSL for cloud DBs; prefer a verified CA cert (`rejectUnauthorized: true`) over `rejectUnauthorized: false`.
