import { createHash, timingSafeEqual, scrypt, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";
const derive = promisify(scrypt);
const digest = (s: string) => createHash("sha256").update(s).digest();
const raw = (s: unknown): s is string =>
  typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
const obj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object";
const name = (s: unknown) =>
  typeof s === "string" &&
  /^[\p{L}\p{N}_.-]{3,48}$/u.test(s.trim().normalize("NFKC"))
    ? s.trim().normalize("NFKC").toLowerCase()
    : "";
const safePassword = (p: unknown): p is string =>
  typeof p === "string" && p.length >= 12 && p.length <= 128;
let pool: pg.Pool | undefined;
const db = () =>
  (pool ??= new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 3,
    connectionTimeoutMillis: process.env.STAGE_SHARED_DB === "yes" ? 5000 : 2000,
    idleTimeoutMillis: 5000,
    allowExitOnIdle: true,
  }));
const testRegistry = new Map<
  string,
  {
    username: string;
    password_salt: Buffer;
    password_hash: Buffer;
    key_hash: Buffer;
  }
>();
const localStaff = (h: Buffer) =>
  [process.env.STAGE_STAFF_KEY, process.env.STAGE_STAFF_KEY_2].some(
    (k) => raw(k) && timingSafeEqual(h, digest(k)),
  );
export async function authenticateFacilitator(
  c: unknown,
): Promise<string | null> {
  try {
    if (raw(c)) {
      const h = digest(c);
      const ok = process.env.DATABASE_URL
        ? (
            await db().query(
              process.env.STAGE_SHARED_DB === "yes"
                ? "SELECT 1 FROM public.stage_facilitators WHERE key_hash=$1 AND enabled AND username IS NULL"
                : "SELECT 1 FROM stage_facilitators WHERE key_hash=$1 AND enabled",
              [h],
            )
          ).rowCount === 1
        : localStaff(h);
      return ok ? h.toString("hex") : null;
    }
    if (!obj(c) || !name(c.username) || !safePassword(c.password)) return null;
    const user = name(c.username);
    const row = process.env.DATABASE_URL
      ? (
          await db().query(
            "SELECT key_hash,password_hash,password_salt FROM stage_facilitators WHERE username=$1 AND enabled",
            [user],
          )
        ).rows[0]
      : testRegistry.get(user);
    const hash = (await derive(
      c.password,
      row?.password_salt ?? Buffer.alloc(16),
      64,
    )) as Buffer;
    return row &&
      timingSafeEqual(hash, row.password_hash) &&
      (process.env.DATABASE_URL || localStaff(row.key_hash))
      ? row.key_hash.toString("hex")
      : null;
  } catch {
    return null;
  }
}
export async function authorizeFacilitator(c: unknown) {
  return (await authenticateFacilitator(c)) !== null;
}
export async function registerFacilitator(c: unknown) {
  if (
    !obj(c) ||
    !raw(c.invitation) ||
    !name(c.username) ||
    !safePassword(c.password)
  )
    return false;
  const auth = await authenticateFacilitator(c.invitation);
  if (!auth) return false;
  try {
    const user = name(c.username),
      h = Buffer.from(auth, "hex"),
      salt = randomBytes(16),
      hash = (await derive(c.password, salt, 64)) as Buffer;
    if (process.env.DATABASE_URL)
      return (
        (
          await db().query(
            "UPDATE stage_facilitators SET username=$1,password_salt=$2,password_hash=$3 WHERE key_hash=$4 AND enabled AND username IS NULL",
            [user, salt, hash, h],
          )
        ).rowCount === 1
      );
    if (
      testRegistry.has(user) ||
      [...testRegistry.values()].some((v) => timingSafeEqual(v.key_hash, h))
    )
      return false;
    testRegistry.set(user, {
      username: user,
      key_hash: h,
      password_hash: hash,
      password_salt: salt,
    });
    return true;
  } catch {
    return false;
  }
}
