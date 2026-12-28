// sign/verify both tokens and track active refresh tokens in memory

import jwt from "jsonwebtoken";
import { z } from "zod";
import type { AuthUser } from "../types/express.js";

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET ?? "dev-access-secret-change-me";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET ?? "dev-refresh-secret-change-me";

const AuthUserSchema = z.object({
    sub: z.string(),
    email: z.email(),
    role: z.enum(["engineer", "architect"])
})


// In-memory allowlist (replaced with Redis in proudction)
export const activeRefreshTokens = new Set<string>();

export function signAccessToken(user: AuthUser): string {
    return jwt.sign(user, ACCESS_SECRET, { expiresIn: "15m" })
}

export function signRefreshToken(user: AuthUser): string {
    const token = jwt.sign({ sub: user.sub }, REFRESH_SECRET, { expiresIn: "7d" })
    activeRefreshTokens.add(token);
    return token;
}

export function verifyAccessToken(token: string): AuthUser {
    const payload = jwt.verify(token, ACCESS_SECRET);
    return AuthUserSchema.parse(payload);
}

export function verifyRefreshToken(token: string): { sub: string } {
    return jwt.verify(token, REFRESH_SECRET) as { sub: string };
}