// Read-only check against the local development database, no credential values printed.
import { readFileSync } from "node:fs";
import pg from "pg";
const f = (n) =>
  readFileSync(new URL("../.local/" + n, import.meta.url), "utf8").trim();
const c = new pg.Client({
  host: "127.0.0.1",
  port: 55432,
  user: "stage_dev",
  password: f("postgres-password"),
  database: "postgres",
});
await c.connect();
try {
  const r = await c.query(
    "SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name",
  );
  if (r.rows.length !== 1 || r.rows[0].table_name !== "stage_facilitators")
    throw Error("Unexpected table inventory for local development database");
  const cols = await c.query(
    "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='stage_facilitators' ORDER BY ordinal_position",
  );
  if (
    cols.rows.map((r) => r.column_name).join(",") !==
    "key_hash,enabled,registered_at,username,password_salt,password_hash"
  )
    throw Error("Unexpected facilitator registry schema");
  const n = await c.query(
    "SELECT count(*)::int AS n FROM stage_facilitators WHERE enabled",
  );
  if (n.rows[0].n < 2) throw Error("No enabled facilitator");
  console.log(
    "PASS: private PostgreSQL registry only; expected columns and an active development facilitator.",
  );
} finally {
  await c.end();
}
