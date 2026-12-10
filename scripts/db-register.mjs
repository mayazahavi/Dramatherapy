import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { privateValue } from "./local.mjs";
if (!process.env.DATABASE_URL)
  throw Error("Set DATABASE_URL for the designated development database.");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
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
