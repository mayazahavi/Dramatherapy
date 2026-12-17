import { fileURLToPath } from "node:url";
import { isAbsolute, join } from "node:path";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
export const root = fileURLToPath(new URL("../", import.meta.url));
export const local = root + ".local/";
// Reuse an existing private settings directory without copying keys into another checkout.
export function teamFile(name) {
  const dir = process.env.STAGE_TEAM_SETTINGS ?? local;
  if (!isAbsolute(dir)) throw Error("Use an absolute path for private team settings.");
  return join(dir, name);
}
export function privateValue(name, n) {
  mkdirSync(local, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(local + name, randomBytes(n).toString("base64url"), {
      flag: "wx",
      mode: 0o600,
    });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
  return readFileSync(local + name, "utf8").trim();
}
