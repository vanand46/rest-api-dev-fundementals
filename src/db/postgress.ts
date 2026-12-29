import { Pool } from "pg";
import { env } from "../config/env.js";

export const pool = new Pool({
    connectionString: env.databaseUrl,
    ssl: env.isProduction
        ? { rejectUnauthorized: false }
        : undefined,
    max: 10
});

export async function checkPostgres(): Promise<void> {
    await pool.query("SELECT 1");
}