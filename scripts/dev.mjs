import { spawn, spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { root, local, privateValue } from "./local.mjs";
import { sharedSettings } from "./supabase.mjs";
import { cloudSettings } from "./cloud-settings.mjs";
// Use the project-scoped runtime, if available, when macOS's default Node is too old.
const version = process.versions.node.split(".").map(Number);
const projectNode = path.join(local, "tools/node_modules/node/bin/node");
if (
  (version[0] < 22 || (version[0] === 22 && version[1] < 22)) &&
  existsSync(projectNode)
) {
  const r = spawnSync(
    projectNode,
    [
      decodeURIComponent(new URL(import.meta.url).pathname),
      ...process.argv.slice(2),
    ],
    { stdio: "inherit", env: process.env },
  );
  process.exit(r.status ?? 1);
}
const env = { ...process.env };
const mediaEnv = process.argv.includes("--media-env");
if (mediaEnv) {
  if (env.DATABASE_URL || process.argv.includes("--cloud") || process.argv.includes("--shared-db")) {
    console.error("dev:env is for media with local accounts only. Use a separate shell without DATABASE_URL.");
    process.exit(1);
  }
  const { readFileSync } = await import("node:fs");
  const { mediaSettings } = await import("./media-env.mjs");
  try {
    Object.assign(env, mediaSettings(readFileSync(root + ".env", "utf8")));
  } catch {
    console.error("Check .env in the project root. Set LIVEKIT_URL, LIVEKIT_API_KEY and LIVEKIT_API_SECRET as in .env.example.");
    process.exit(1);
  }
}
const portOption = process.argv.find((arg) => arg.startsWith('--port='));
const webPort = portOption ? Number(portOption.slice('--port='.length)) : 4310;
if (!Number.isInteger(webPort) || webPort < 1024 || webPort > 65534) {
  console.error('Use --port=<number> between 1024 and 65534.');
  process.exit(1);
}
const apiPort = webPort + 1;
env.STAGE_PORT = String(apiPort);
env.STAGE_DEV_WEB_PORT = String(webPort);
if (process.argv.includes("--cloud")) Object.assign(env, cloudSettings());
if (process.argv.includes("--shared-db")) {
  const db = sharedSettings();
  env.DATABASE_URL = db.connectionString;
  env.NODE_EXTRA_CA_CERTS = db.ca;
  env.STAGE_SHARED_DB = "yes";
}
const key = privateValue("staff-key", 32);
env.STAGE_STAFF_KEY = key;
env.STAGE_STAFF_KEY_2 = privateValue("staff-key-2", 32);
const children = [];
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const p of children) if (p.exitCode === null) p.kill("SIGTERM");
  process.exitCode = code;
  const guard = setTimeout(() => {
    for (const p of children) if (p.exitCode === null) p.kill("SIGKILL");
  }, 4000);
  guard.unref();
}
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => stop(0));
function start(bin, args, opts = {}) {
  const p = spawn(bin, args, { cwd: root, env, stdio: "inherit", ...opts });
  children.push(p);
  p.once("error", (e) => {
    console.error(e.message);
    stop(1);
  });
  p.once("exit", (code) => {
    if (!stopping) stop(code || 1);
  });
  return p;
}
async function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect(port, "127.0.0.1");
    const done = (v) => {
      s.destroy();
      resolve(v);
    };
    s.once("connect", () => done(true));
    s.once("error", () => done(false));
    s.setTimeout(500, () => done(false));
  });
}
async function ensureFree(port) {
  if (await portOpen(port))
    throw Error(
      "Port " + port + " already in use. Leave the existing process untouched.",
    );
}
async function waitFor(port) {
  for (let i = 0; i < 120 && !stopping; i++) {
    if (await portOpen(port)) return;
    await new Promise((r) => setTimeout(r, 120));
  }
  throw Error("Service did not start on port " + port);
}
function run(bin, args) {
  const r = spawnSync(bin, args, { cwd: root, env, stdio: "inherit" });
  if (r.error || r.status !== 0)
    throw Error("Local setup failed: " + path.basename(bin));
}
try {
  await Promise.all([webPort, apiPort].map(ensureFree));
  const embedded =
    local +
    "tools/node_modules/@embedded-postgres/" +
    process.platform +
    "-" +
    process.arch +
    "/native/bin";
  const pgBin =
    env.STAGE_POSTGRES_BIN ||
    (existsSync(embedded + "/initdb") ? embedded : null);
  if (!mediaEnv && pgBin && !env.DATABASE_URL) {
    await ensureFree(55432);
    const pwd = privateValue("postgres-password", 32),
      data = local + "pgdata";
    if (!existsSync(data + "/PG_VERSION"))
      run(pgBin + "/initdb", [
        "-D",
        data,
        "-U",
        "stage_dev",
        "--auth=scram-sha-256",
        "--pwfile=" + local + "postgres-password",
        "--encoding=UTF8",
        "--no-locale",
      ]);
    env.DATABASE_URL =
      "postgres://stage_dev:" + pwd + "@127.0.0.1:55432/postgres";
    start(pgBin + "/postgres", [
      "-D",
      data,
      "-h",
      "127.0.0.1",
      "-p",
      "55432",
      "-k",
      "",
      "-c",
      "log_statement=none",
      "-c",
      "log_min_messages=warning",
    ]);
    await waitFor(55432);
    run(process.execPath, ["scripts/db-register.mjs"]);
  }
  const configured = [
    "LIVEKIT_URL",
    "LIVEKIT_API_KEY",
    "LIVEKIT_API_SECRET",
  ].map((k) => !!env[k]);
  if (configured.some(Boolean) && !configured.every(Boolean))
    throw Error(
      "Incomplete LiveKit configuration. Set all three variables or unset all three.",
    );
  const bundled = local + (process.platform === "win32" ? "livekit-server.exe" : "livekit-server");
  const lk = env.STAGE_LIVEKIT_BIN || (existsSync(bundled) ? bundled : null);
  delete env.STAGE_LOOPBACK_MEDIA;
  if (lk && !env.LIVEKIT_URL) {
    await ensureFree(7880);
    env.LIVEKIT_URL = "ws://127.0.0.1:7880";
    env.LIVEKIT_API_KEY = privateValue("media-key", 18);
    env.LIVEKIT_API_SECRET = privateValue("media-secret", 36);
    const conf = local + "livekit.yaml";
    writeFileSync(
      conf,
      [
        "port: 7880",
        "bind_addresses: [127.0.0.1]",
        "room:",
        "  auto_create: false",
        "rtc:",
        "  node_ip: 127.0.0.1",
        "  use_external_ip: false",
        "  use_ice_lite: true",
        "  enable_loopback_candidate: true",
        "  tcp_port: 0",
        "  udp_port: 7882",
        "  ips:",
        "    includes: [127.0.0.1/32]",
        "logging:",
        "  level: error",
        "keys:",
        "  " + env.LIVEKIT_API_KEY + ": " + env.LIVEKIT_API_SECRET,
        "",
      ].join("\n"),
      { mode: 0o600 },
    );
    start(lk, ["--config", conf]);
    await waitFor(7880);
    env.STAGE_LOOPBACK_MEDIA = "yes";
  }
  if (!env.DATABASE_URL && (!env.LIVEKIT_URL || env.STAGE_LOOPBACK_MEDIA === "yes") && !process.argv.includes('--cloud')) {
    env.STAGE_LOCAL_TEST_EMAIL ??= 'therapist@example.test';
    env.STAGE_LOCAL_TEST_PASSWORD = privateValue('test-facilitator-password', 18);
  }
  console.log(
    `Room http://127.0.0.1:${webPort} | Media ` +
      (env.LIVEKIT_URL ? "configured" : "disabled") +
      " | Staff registry " +
      (env.DATABASE_URL ? "PostgreSQL" : "local key"),
  );
  start(
    process.execPath,
    [root + "node_modules/tsx/dist/cli.mjs", "src/main.ts"],
    { cwd: root + "server" },
  );
  const webEnv = { ...env };
  for (const name of Object.keys(webEnv))
    if (/^(LIVEKIT_|STAGE_|DATABASE_URL$|DIRECT_URL$|PGPASSWORD$|NODE_EXTRA_CA_CERTS$)/.test(name))
      delete webEnv[name];
  webEnv.STAGE_DEV_API_PORT = String(apiPort);
  start(process.execPath, [root + "node_modules/vite/bin/vite.js", '--port', String(webPort)], {
    cwd: root + "web",
    env: webEnv,
  });
} catch (e) {
  console.error(e.message);
  stop(1);
}
