// Optional developer tools. No system-wide installations, external accounts or service registration.
import {
  mkdirSync,
  existsSync,
  chmodSync,
  copyFileSync,
  writeFileSync,
  openSync,
  closeSync,
} from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { join } from "node:path";
import { root, local } from "./local.mjs";
mkdirSync(local, { recursive: true, mode: 0o700 });
const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, { cwd: root, stdio: "inherit", ...options });
run("npm", [
  "install",
  "--no-fund",
  "--no-audit",
  "--prefix",
  join(local, "tools"),
  "embedded-postgres@17.11.0-beta.19",
  "node@24",
]);
const target = join(local, "livekit-server");
if (!existsSync(target)) {
  if (process.env.STAGE_LIVEKIT_BIN) {
    copyFileSync(process.env.STAGE_LIVEKIT_BIN, target);
  } else if (
    process.platform === "darwin" &&
    spawnSync("brew", ["--version"], { stdio: "ignore" }).status === 0
  ) {
    const env = { ...process.env, HOMEBREW_NO_AUTO_UPDATE: "1" };
    run("brew", ["fetch", "--force-bottle", "livekit"], { env });
    const bottle = execFileSync(
      "brew",
      ["--cache", "--force-bottle", "livekit"],
      { encoding: "utf8", env },
    ).trim();
    const entries = execFileSync("tar", ["-tzf", bottle], { encoding: "utf8" })
      .split("\n")
      .filter((p) => /^livekit\/[^/]+\/bin\/livekit-server$/.test(p));
    if (entries.length !== 1)
      throw Error(
        "Expected one verified livekit-server binary in Homebrew bottle.",
      );
    const fd = openSync(target, "wx", 0o700);
    try {
      execFileSync("tar", ["-xOzf", bottle, entries[0]], {
        stdio: ["ignore", fd, "inherit"],
      });
    } finally {
      closeSync(fd);
    }
  } else
    console.log(
      "Set STAGE_LIVEKIT_BIN to an official local livekit-server binary, or configure the three LiveKit environment variables.",
    );
}
if (existsSync(target)) {
  chmodSync(target, 0o700);
  run(target, ["--version"]);
}
console.log("Local tools ready. Run npm run dev.");
