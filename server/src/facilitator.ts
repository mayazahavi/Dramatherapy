import { createHash, createHmac, timingSafeEqual, scrypt, randomBytes } from "node:crypto";
import { promisify } from "node:util";
import pg from "pg";
const derive = promisify(scrypt);
const digest = (s: string) => createHash("sha256").update(s).digest();
const raw = (s: unknown): s is string =>
  typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);
const obj = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object";
const name = (s: unknown) => {
  if(typeof s!=='string')return ''
  const user=s.trim().normalize('NFKC').toLowerCase()
  if(/^[\p{L}\p{N}_.-]{3,48}$/u.test(user))return user
  return user.length<=254 && /^[^\s@]{1,64}@[a-z0-9.-]+\.[a-z]{2,63}$/i.test(user)?user:''
}
const safePassword = (p: unknown): p is string =>
  typeof p === "string" && p.length >= 12 && p.length <= 128;
let pool: pg.Pool | undefined;
export const db = () =>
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

let localTestAccount: { username: string; password_salt: Buffer; password_hash: Buffer; key_hash: Buffer } | undefined;

export async function prepareLocalTestAccount() {
  const password = process.env.STAGE_LOCAL_TEST_PASSWORD;
  const username = name(process.env.STAGE_LOCAL_TEST_EMAIL);
  const loopback = process.env.STAGE_LOOPBACK_MEDIA === "yes" &&
    process.env.LIVEKIT_URL === "ws://127.0.0.1:7880";
  if (process.env.DATABASE_URL || process.env.STAGE_SHARED_DB === "yes" ||
      (process.env.LIVEKIT_URL && !loopback) || !username || !safePassword(password)) return;
  const salt = randomBytes(16);
  localTestAccount = {
    username,
    password_salt: salt,
    password_hash: (await derive(password, salt, 64)) as Buffer,
    key_hash: randomBytes(32),
  };
  return username;
}

type ResetRow = {
  key_hash: Buffer;
  password_hash: Buffer;
  password_salt: Buffer;
};

async function recoveryAccount(user: string): Promise<ResetRow | undefined> {
  if (!user || process.env.STAGE_SHARED_DB === "yes") return;
  if (process.env.DATABASE_URL) {
    const url = new URL(process.env.DATABASE_URL);
    if (url.hostname !== "127.0.0.1" || url.search) return;
    return (await db().query<ResetRow>(
      "SELECT key_hash,password_hash,password_salt FROM public.stage_facilitators WHERE username=$1 AND enabled AND password_hash IS NOT NULL",
      [user],
    )).rows[0];
  }
  const row = testRegistry.get(user);
  return row && localStaff(row.key_hash) ? row : undefined;
}

// A new password salt/hash invalidates all codes for this account, including
// simultaneous operator-issued codes. Neither the code nor its MAC is stored.
function resetMac(user: string, prefix: string, row: ResetRow) {
  return createHmac("sha256", row.password_hash)
    .update("stage:staff-password-reset:v1\0")
    .update(row.key_hash)
    .update(row.password_salt)
    .update(JSON.stringify([user, prefix]))
    .digest("base64url");
}

// Operator CLI only. This function must never be dispatched over the socket.
export async function issueStaffResetCode(username: unknown, clock = Date.now) {
  const user = name(username);
  const row = await recoveryAccount(user);
  if (!row) return null;
  const prefix = "R1." + clock() + "." + randomBytes(16).toString("base64url");
  return prefix + "." + resetMac(user, prefix, row);
}

export async function resetFacilitatorPassword(c: unknown, clock = Date.now) {
  if (!obj(c) || !safePassword(c.password) || typeof c.code !== "string") return false;
  const user = name(c.username);
  const parsed = /^(R1\.(\d{13})\.[A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{43})$/.exec(c.code);
  if (!parsed || !user) return false;
  const issued = Number(parsed[2]);
  const valid = () => {
    const age = clock() - issued;
    return age >= 0 && age < 600_000;
  };
  if (!valid()) return false;
  try {
    const row = await recoveryAccount(user);
    const expected = resetMac(user, parsed[1], row ?? {
      key_hash: Buffer.alloc(32), password_hash: Buffer.alloc(64), password_salt: Buffer.alloc(16),
    });
    if (!timingSafeEqual(Buffer.from(parsed[3]), Buffer.from(expected)) || !row) return false;
    const salt = randomBytes(16);
    const hash = (await derive(c.password, salt, 64)) as Buffer;
    if (!valid()) return false;
    if (process.env.DATABASE_URL) {
      const result = await db().query(
        `UPDATE public.stage_facilitators SET password_salt=$1, password_hash=$2
          WHERE username=$3 AND enabled AND key_hash=$4 AND password_hash=$5 AND password_salt=$6
          AND clock_timestamp() < to_timestamp($7::double precision / 1000.0)`,
        [salt, hash, user, row.key_hash, row.password_hash, row.password_salt, issued + 600_000],
      );
      return result.rowCount === 1;
    }
    if (!localStaff(row.key_hash) || testRegistry.get(user) !== row) return false;
    testRegistry.set(user, { ...row, username: user, password_salt: salt, password_hash: hash });
    return true;
  } catch {
    return false;
  }
}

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
            process.env.STAGE_SHARED_DB === "yes"
            ? "SELECT key_hash,password_hash,password_salt FROM public.stage_facilitators WHERE username=$1 AND enabled"
            : "SELECT key_hash,password_hash,password_salt FROM stage_facilitators WHERE username=$1 AND enabled",
            [user],
          )
        ).rows[0]
      : (user === localTestAccount?.username ? localTestAccount : testRegistry.get(user));
    const hash = (await derive(
      c.password,
      row?.password_salt ?? Buffer.alloc(16),
      64,
    )) as Buffer;
    return row &&
      timingSafeEqual(hash, row.password_hash) &&
      (process.env.DATABASE_URL || row === localTestAccount || localStaff(row.key_hash))
      ? row.key_hash.toString("hex")
      : null;
  } catch {
    return null;
  }
}
// Used only by the hardened HTTPS trial with read-only registry access.
// Check active accounts without returning hashes or writing to the registry.
export async function activeFacilitator(id: string) {
  if (!process.env.DATABASE_URL || !/^[a-f0-9]{64}$/.test(id)) return false
  try {
    return (await db().query(
      'SELECT 1 FROM public.stage_facilitators WHERE key_hash=$1 AND enabled AND username IS NOT NULL AND password_hash IS NOT NULL',
      [Buffer.from(id, 'hex')],
    )).rowCount === 1
  } catch {
    return false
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
