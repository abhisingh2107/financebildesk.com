/**
 * Promote a user to Main Admin (Owner).
 *
 * Usage (from project root, with server stopped or running either is ok for Neon;
 * for PGLite use the same DATA dir the app uses):
 *
 *   node scripts/make-owner.mjs you@email.com
 *
 * Optional DATABASE_URL for Neon. Without it, uses local PGLite.
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const email = String(process.argv[2] || "").trim().toLowerCase();
if (!email || !email.includes("@")) {
  console.error("Usage: node scripts/make-owner.mjs your@email.com");
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const databaseUrl = process.env.DATABASE_URL?.trim();

async function runNeon(sqlText) {
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    return await client.query(sqlText);
  } finally {
    await client.end();
  }
}

async function runPglite(sqlText) {
  const { PGlite } = await import("@electric-sql/pglite");
  // Same default data dir pattern as the app when possible
  const dataDir = process.env.PGLITE_DATA_DIR || path.join(root, ".pglite-data");
  const db = new PGlite(dataDir);
  await db.waitReady;
  return db.query(sqlText);
}

const sql = `
WITH u AS (
  SELECT id FROM "user" WHERE lower(email) = lower('${email.replace(/'/g, "''")}')
  LIMIT 1
)
UPDATE profiles
SET role = 'admin',
    status = 'active',
    is_owner = true
WHERE user_id = (SELECT id FROM u)
RETURNING user_id, role, status, is_owner;
`;

const result = databaseUrl ? await runNeon(sql) : await runPglite(sql);
const rows = result.rows || result;

if (!rows?.length) {
  console.error("No profile updated. Check:");
  console.error("  1) Email is correct and user already signed up");
  console.error("  2) profiles row exists (open the site once after signup)");
  console.error("  3) If using Neon, set DATABASE_URL");
  process.exit(1);
}

console.log("Owner set:");
for (const row of rows) {
  console.log(row);
}
console.log("\nLog out and log in again, then open: /admin/admins");
