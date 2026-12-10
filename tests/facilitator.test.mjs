import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { authorizeFacilitator } from "../server/src/facilitator.ts";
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
