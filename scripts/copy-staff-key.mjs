// Invoked explicitly by the developer; the key is copied locally, never written to stdout.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { local, privateValue } from "./local.mjs";
if (process.platform !== "darwin")
  throw Error("Use npm run facilitator:key on this platform.");
const r = spawnSync("/usr/bin/pbcopy", [], {
  input: process.argv.includes("--shared")
    ? readFileSync(local+(process.argv.includes("--second")?"shared-staff-key-2":"shared-staff-key"),"utf8").trim()
    : privateValue(process.argv.includes("--second")?"staff-key-2":"staff-key",32),
  encoding: "utf8",
});
if (r.error || r.status !== 0) throw Error("Could not copy local staff key.");
console.log("קוד המנחה הועתק. אפשר להדביק אותו בטופס ההפעלה.");
