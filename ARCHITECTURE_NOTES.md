# Architecture Notes

Short reference notes for the key design points in this project.

---

## 1. TypeScript `declare global` (`src/types/express.d.ts`)
- Adding `export` makes a file a module (private scope). `declare global` lets TypeScript merge types into the global scope where `@types/express` lives.
- `namespace Express` keeps Express's `Request` separate from global Web `fetch`'s `Request`.
- Adds optional `user?: AuthUser` to `Request` at **compile time only** (no runtime JS, no changes in `node_modules`).
- Optional (`?`) because public routes (`/api/health`, `/api/auth/login`) do not set `req.user`.

---

## 2. JWT Secrets & Tokens (`src/auth/tokens.ts`)
- **Secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`):** Hardcoded values after `??` are only for local dev. In production, generate random keys (`openssl rand -hex 32`) and load from env vars / secret manager. Fail fast on startup if missing.
- **Two separate secrets:** Stops an Access Token from being accepted as a Refresh Token.
- **How JWT uses the secret:** Token has 3 parts: `header.payload.signature`. Payload is Base64-encoded (**not encrypted**). The secret is never appended — it is only used to create/verify the signature (`HMAC_SHA256`).
- **`sub`:** Standard JWT field for unique user ID.
- **Access Token (`15m`):** `{ sub, email, role }`, returned in JSON, kept in client memory (RAM), sent via `Authorization: Bearer`. Server does not store it (stateless).
- **Refresh Token (`7d`):** `{ sub }` only, saved in `activeRefreshTokens` on server and sent in an `HttpOnly` cookie. Minimal payload avoids trusting stale `email`/`role`.
- **`as unknown as AuthUser`:** Needed because `jwt.verify()` returns `string | JwtPayload`. Better upgrade: validate with Zod (`AuthUserSchema.parse(payload)`).

---

## 3. Cookies, `HttpOnly` & Rotation (`src/routes/auth.ts`)
- **Cookie vs `localStorage`:** Cookies can be set by server, auto-sent on HTTP requests, have expiry (`maxAge`), and can be hidden from JS (`httpOnly: true`). `localStorage` is always readable by JS (XSS risk).
- **`HttpOnly`:** Blocks `document.cookie` in JS so XSS cannot steal the token. You can still see it in DevTools Network tab (that is normal).
- **Other cookie flags:** `sameSite: "strict"` (CSRF protection), `secure: true` in prod (HTTPS only), `path: "/api/auth"` (not sent on `/api/tasks`).
- **`clearCookie` path:** Must pass `{ path: "/api/auth" }` on logout, or the browser looks at `/` and does not delete the real cookie. Logout returns `204 No Content` (success, no body).
- **Rotation:** Refresh Token updates only on `POST /api/auth/refresh` (every ~15m when AT expires or on page reload), not on every API call.
- **`/refresh` checks both:** `activeRefreshTokens.has(token)` (revoked?) and `verifyRefreshToken(token)` (valid signature + within 7 days?). If user is inactive for 7+ days, they must log in again.

---

## 4. Rate Limiting (`src/middleware/rate-limit.ts`)
- **Why needed:** Stops brute-force login attempts, handles traffic spikes/bots, and controls DB/API costs.
- **Time math:** `15 * 60 * 1000` = 15 mins in ms (`900,000`). `7 * 24 * 60 * 60 * 1000` = 7 days in ms (`604,800,000`).
- **Headers (`standardHeaders: true`):** `RateLimit-Limit` (max allowed), `RateLimit-Remaining` (left), `RateLimit-Reset` (seconds until reset). `legacyHeaders: false` hides old `X-RateLimit-*` headers.
- **`handler`:** Sends `new AppError(429, "RATE_LIMIT_EXCEEDED", ...)` so error JSON matches Phase 1.
- **`app.set("trust proxy", 1)`:** Put right after `const app = express()` in `server.ts` when behind Nginx/ALB/Cloudflare, so Express reads the real client IP from `X-Forwarded-For` instead of the proxy IP. Use exact hop count (`1`, `2`), not blind `true`.
- **Shared NAT / office Wi-Fi / mobile CGNAT:** Many users share one public IP. In production:
  - Public routes → higher IP limit.
  - Login (`/api/auth/login`) → key by `IP + email`.
  - Authenticated routes (`/api/tasks`) → key by user ID (`req.user.sub`).
- **TODO:** Move rate-limit counters from Node memory to **Redis** (`rate-limit-redis` / Lua sliding window) so multiple server instances share one counter.

---

## 5. Server-Sent Events — SSE (`src/routes/stream.ts`)
- **Why SSE over WebSockets:** Best fit for one-way updates (live status, dashboards, LLM token streaming). Works over standard HTTP/2 and auto-reconnects via `EventSource`.
- **Wire format:** `event: <name>\ndata: <json>\n\n` (blank line `\n\n` ends each event).
- **Proxy buffering:** Set `X-Accel-Buffering: no` and call `res.flushHeaders()` so Nginx/ALB pushes chunks live instead of holding them until the stream ends.
- **Disconnect cleanup:** Tie `req.on("close")` to an `AbortController` (plus `clearInterval`) so a closed tab immediately stops timers, DB cursors, or upstream LLM API calls — avoiding memory leaks and wasted token spend.
- **Browser auth note:** Native `EventSource` cannot send custom `Authorization: Bearer` headers. Use `fetch()` streaming with `ReadableStream` when sending Bearer tokens, or authenticate via `HttpOnly` cookie.

---

## 6. Function Style
- Top-level helpers/middleware use `function` declarations (hoisted, clean to scan, named stack traces).
- Inline callbacks use arrow functions (`=>`).
- None of these auth/middleware helpers use `this`, so both behave the same.
