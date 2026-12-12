import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { authorizeFacilitator, prepareLocalTestAccount } from "../server/src/facilitator.ts";
test("test login with media requires the local runner and its exact loopback endpoint", async () => {
  const original = process.env;
  const username = "demo@example.test";
  const password = randomBytes(24).toString("base64url");
  try {
    process.env = { STAGE_LOCAL_TEST_EMAIL: username, STAGE_LOCAL_TEST_PASSWORD: password,
      LIVEKIT_URL: "ws://127.0.0.1:7880" };
    assert.equal(await prepareLocalTestAccount(), undefined);
    process.env.STAGE_LOOPBACK_MEDIA = "yes";
    process.env.LIVEKIT_URL = "wss://example.livekit.cloud";
    assert.equal(await prepareLocalTestAccount(), undefined);
    process.env.LIVEKIT_URL = "ws://127.0.0.1:7880";
    process.env.DATABASE_URL = "postgres://127.0.0.1:1/denied";
    assert.equal(await prepareLocalTestAccount(), undefined);
    delete process.env.DATABASE_URL;
    assert.equal(await prepareLocalTestAccount(), username);
    assert.equal(await authorizeFacilitator({ username, password }), true);
    assert.equal(await authorizeFacilitator({ username, password: password + "x" }), false);
  } finally {
    process.env = original;
  }
});
const key = randomBytes(32).toString("base64url");
test("no fallback password; unpredictable staff key only", async () => {
  delete process.env.DATABASE_URL;
  delete process.env.STAGE_STAFF_KEY;
  assert.equal(await authorizeFacilitator(""), false);
  assert.equal(await authorizeFacilitator(key), false);
  process.env.STAGE_STAFF_KEY = key;
  assert.equal(await authorizeFacilitator({ key }), false);
  assert.equal(await authorizeFacilitator(key + "x"), false);
  assert.equal(await authorizeFacilitator(key), true);
});
test("configured but unavailable PostgreSQL denies access even when local key matches", async () => {
  process.env.DATABASE_URL = "postgres://127.0.0.1:1/denied";
  process.env.STAGE_STAFF_KEY = key;
  assert.equal(await authorizeFacilitator(key), false);
  delete process.env.DATABASE_URL;
});
