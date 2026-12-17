// Explicit opt-in. Makes a short real WebRTC call using synthetic devices, on the team's configured cloud project.
import { installEncryptedPeer } from './encrypted-peer.mjs'
import { chromium } from "playwright";
import { RoomServiceClient } from "livekit-server-sdk";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync, existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { root, local } from "../scripts/local.mjs";
import { cloudSettings } from "../scripts/cloud-settings.mjs";
const config = cloudSettings(),
  key = randomBytes(32).toString("base64url"),
  port = 4335;
const ctl = spawn(process.execPath, [root + "server/dist/main.js"], {
  cwd: root,
  env: {
    PATH: process.env.PATH,
    ...config,
    STAGE_PORT: String(port),
    STAGE_STAFF_KEY: key,
  },
  stdio: ["ignore", "pipe", "ignore"],
});
let browser,
  host,
  roomName,
  step = "startup";
const service = new RoomServiceClient(
  config.LIVEKIT_URL.replace(/^wss:/, "https:"),
  config.LIVEKIT_API_KEY,
  config.LIVEKIT_API_SECRET,
  { requestTimeout: 6 },
);
const cmd = (p, op, extra = {}) =>
  p.evaluate(
    ([op, args]) =>
      window.ioClient.timeout(4500).emitWithAck("command", { op, ...args }),
    [op, extra],
  );
try {
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(Error("Local cloud test startup timed out")),
      6000,
    );
    ctl.stdout.on("data", (d) => {
      if (d.toString().includes("Stage server ready")) {
        clearTimeout(timeout);
        resolve();
      }
    });
    ctl.once("exit", () => {
      clearTimeout(timeout);
      reject(Error("Local cloud test server unavailable"));
    });
  });
  browser = await chromium.launch({
    channel: existsSync("/Applications/Google Chrome.app")
      ? "chrome"
      : undefined,
    args: [
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  async function peer() {
    const c = await browser.newContext({
      permissions: ["camera", "microphone"],
    });
    const p = await c.newPage();
    await p.goto("http://127.0.0.1:4311/");
    await p.setContent("<!doctype html><body></body>");
    for (const path of [
      "socket.io-client/dist/socket.io.min.js",
      "livekit-client/dist/livekit-client.umd.js",
    ])
      await p.addScriptTag({ path: root + "node_modules/" + path });
    await installEncryptedPeer(p)
    await p.evaluate((port) => {
      const { Room, RoomEvent } = window.LivekitClient;
      const sock = (window.ioClient = window.io("http://127.0.0.1:" + port, {
        transports: ["websocket"],
        reconnection: false,
      }));
      sock.on("state", (v) => (window.stage = v.status));
      const encrypted = window.encryptedPeer(sock)
      sock.on("media:ticket", async (t) => {
        if (!t) return;
        window.generation = t.generation;
        try {
          const r = (window.room = await encrypted(t, {
            videoCaptureDefaults: {
              resolution: { width: 320, height: 180, frameRate: 10 },
            },
            publishDefaults: { simulcast: false },
          }));
          r.on(RoomEvent.TrackSubscribed, (track) => {
            const el = track.attach();
            document.body.append(el);
            void el.play().catch(() => {});
          });
          await r.connect(t.url, t.token);
          window.confirmEncrypted(sock, r, t);
          for (
            let i = 0;
            !r.localParticipant.permissions?.canPublish && i < 120;
            i++
          )
            await new Promise((ok) => setTimeout(ok, 75));
          await r.localParticipant.setMicrophoneEnabled(true);
          await r.localParticipant.setCameraEnabled(true);
        } catch {
          window.transportFailed = true;
        }
      });
    }, port);
    await p.waitForFunction(() => window.ioClient.connected, null, {
      timeout: 8000,
    });
    return p;
  }
  step = "connecting two test browsers to local control socket";
  const peers = await Promise.all([peer(), peer()]);
  [host] = peers;
  step = "creating supervised room";
  const a = await cmd(host, "create", {
    name: "synthetic-host",
    credential: key,
  });
  assert.equal(a.ok, true);
  const b = await cmd(peers[1], "join", {
    name: "synthetic-participant",
    roomId: a.roomId,
  });
  assert.equal(b.ok, true);
  assert.equal((await cmd(host, "start")).ok, true);
  assert.equal((await cmd(host, "approve", { id: b.selfId })).ok, true);
  step = "waiting for the first media ticket";
  await host.waitForFunction(() => !!window.generation, null, {
    timeout: 13000,
  });
  roomName = await host.evaluate(() => window.generation);
  async function measure(p) {
    return p.evaluate(async () => {
      const tracks = [
        ...(window.room?.remoteParticipants?.values() || []),
      ].flatMap((r) => [...r.trackPublications.values()]);
      const o = { audio: 0, frames: 0 };
      for (const pub of tracks) {
        if (!pub.isEncrypted) throw Error('Unencrypted publication');
        const stats = await pub.track?.getRTCStatsReport();
        for (const s of stats?.values() ?? []) {
          if (s.type === "inbound-rtp" && s.kind === "audio")
            o.audio += s.bytesReceived ?? 0;
          if (s.type === "inbound-rtp" && s.kind === "video")
            o.frames += s.framesDecoded ?? 0;
        }
      }
      return o;
    });
  }
  step = "receiving bidirectional audio and video";
  let prev;
  for (let i = 0; i < 120; i++) {
    prev = await Promise.all(peers.map(measure));
    if (prev.every((s) => s.frames > 0 && s.audio > 0)) break;
    await delay(250);
  }
  assert.ok(
    prev.every((s) => s.frames > 0 && s.audio > 0),
    "No bidirectional synthetic media",
  );
  await delay(1800);
  const next = await Promise.all(peers.map(measure));
  assert.ok(
    next.every((s, i) => s.audio > prev[i].audio && s.frames > prev[i].frames),
    "Synthetic streams did not advance",
  );
  assert.equal((await cmd(host, "end")).ok, true);
  step = "waiting for both clients to disconnect";
  await Promise.all(
    peers.map((p) =>
      p.waitForFunction(
        () => window.stage === "ended" && window.room?.state === "disconnected",
        null,
        { timeout: 6500 },
      ),
    ),
  );
  for (let i = 0; i < 12 && (await service.listRooms([roomName])).length; i++)
    await delay(200);
  assert.equal((await service.listRooms([roomName])).length, 0);
  console.log(
    "PASS: actual LiveKit Cloud through the project backend. Two isolated Chrome clients sent and received synthetic audio/video. Both disconnected and provider confirmed the test room was removed.",
  );
} catch (e) {
  console.error(
    "Cloud call did not pass:",
    step,
    e instanceof assert.AssertionError
      ? String(e.message).slice(0, 130)
      : e.name,
  );
  process.exitCode = 1;
} finally {
  if (roomName) {
    try {
      if ((await service.listRooms([roomName])).length)
        await service.deleteRoom(roomName);
    } catch {
      console.error("Test room cleanup not verified");
      process.exitCode = 1;
    }
  }
  await browser?.close();
  ctl.kill("SIGTERM");
}
