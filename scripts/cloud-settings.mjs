import { readFileSync, statSync, lstatSync } from "node:fs";
import { teamFile } from "./local.mjs";
export function cloudSettings() {
  const file = teamFile("livekit-cloud.json"),
    info = lstatSync(file);
  if (!info.isFile() || (info.mode & 0o077) !== 0)
    throw Error("Use a regular owner-only local credential file.");
  const obj = JSON.parse(readFileSync(file, "utf8"));
  const u = new URL(obj.LIVEKIT_URL);
  if (
    u.protocol !== "wss:" ||
    !u.hostname.endsWith(".livekit.cloud") ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/" ||
    typeof obj.LIVEKIT_API_KEY !== "string" ||
    typeof obj.LIVEKIT_API_SECRET !== "string"
  )
    throw Error("Invalid LiveKit Cloud configuration.");
  return {
    LIVEKIT_URL: u.origin,
    LIVEKIT_API_KEY: obj.LIVEKIT_API_KEY,
    LIVEKIT_API_SECRET: obj.LIVEKIT_API_SECRET,
  };
}
