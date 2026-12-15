import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { privateValue } from "./local.mjs";
if (!process.env.DATABASE_URL)
  throw Error("Set DATABASE_URL for the designated development database.");
// During local recovery PostgreSQL can listen before accepting connections.
// Retry only startup errors and never retry a migration or a transaction.
async function connect() {
  for (let attempt = 0; ; attempt++) {
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    try {
      await client.connect();
      return client;
    } catch (error) {
      await client.end().catch(() => {});
      if (error.code !== "57P03" || attempt >= 40) throw error;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
  }
}
const db = await connect();
try {
  await db.query("BEGIN");
  for (const migration of ["001_facilitators.sql", "002_staff_login.sql"])
    await db.query(
      await readFile(
        new URL("../database/" + migration, import.meta.url),
        "utf8",
      ),
    );
  for (const staff of ["staff-key", "staff-key-2"]) {
    const h = createHash("sha256").update(privateValue(staff, 32)).digest();
    await db.query(
      "INSERT INTO stage_facilitators(key_hash) VALUES($1) ON CONFLICT DO NOTHING",
      [h],
    );
  }
  await db.query("COMMIT");
  console.log(
    "Local facilitator identities ready. Existing settings preserved.",
  );
} catch (e) {
  await db.query("ROLLBACK");
  throw e;
} finally {
  await db.end();
}
