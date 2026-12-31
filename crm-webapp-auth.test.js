import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  createLaunchToken,
  validateLaunchToken,
  validateTelegramInitData,
} from "./crm-webapp-auth.js";

const BOT_TOKEN = "123456:TESTTOKEN";

function signInitData(fields, botToken = BOT_TOKEN) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    params.set(key, String(value));
  }
  const pairs = [];
  for (const [key, value] of params.entries()) {
    if (key === "hash") continue;
    pairs.push(`${key}=${value}`);
  }
  pairs.sort();
  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = crypto.createHmac("sha256", secret).update(pairs.join("\n")).digest("hex");
  params.set("hash", hash);
  return params.toString();
}

function userJson(overrides = {}) {
  return JSON.stringify({
    id: 111,
    first_name: "Олена",
    last_name: "Коваль",
    username: "olena",
    language_code: "uk",
    ...overrides,
  });
}

describe("validateTelegramInitData", () => {
  it("accepts a correctly signed payload and returns the Telegram user", () => {
    const now = 1_800_000_000;
    const initData = signInitData({
      auth_date: now - 30,
      query_id: "AAEtest",
      user: userJson(),
    });
    const result = validateTelegramInitData(initData, BOT_TOKEN, { nowMs: now * 1000 });
    assert.equal(result.ok, true);
    assert.equal(result.user.id, 111);
    assert.equal(result.user.username, "olena");
    assert.equal(result.authDate, now - 30);
  });

  it("rejects a tampered hash", () => {
    const now = 1_800_000_000;
    const initData = signInitData({
      auth_date: now,
      user: userJson(),
    });
    const tampered = initData.replace(/hash=[0-9a-f]+/, "hash=" + "ab".repeat(32));
    const result = validateTelegramInitData(tampered, BOT_TOKEN, { nowMs: now * 1000 });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "bad_hash");
  });

  it("rejects a payload signed with a different bot token", () => {
    const now = 1_800_000_000;
    const initData = signInitData(
      { auth_date: now, user: userJson() },
      "999:OTHER",
    );
    const result = validateTelegramInitData(initData, BOT_TOKEN, { nowMs: now * 1000 });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "bad_hash");
  });

  it("rejects missing hash, empty initData, and missing bot token", () => {
    assert.equal(validateTelegramInitData("", BOT_TOKEN).reason, "missing");
    assert.equal(validateTelegramInitData("auth_date=1&user=%7B%7D", BOT_TOKEN).reason, "missing_hash");
    const signed = signInitData({ auth_date: 1_800_000_000, user: userJson() });
    assert.equal(validateTelegramInitData(signed, "").reason, "missing_token");
  });

  it("rejects stale auth_date older than the freshness window", () => {
    const now = 1_800_000_000;
    const initData = signInitData({
      auth_date: now - 86_401,
      user: userJson(),
    });
    const result = validateTelegramInitData(initData, BOT_TOKEN, {
      nowMs: now * 1000,
      maxAgeSec: 86_400,
    });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "expired");
  });

  it("rejects auth_date too far in the future", () => {
    const now = 1_800_000_000;
    const initData = signInitData({
      auth_date: now + 120,
      user: userJson(),
    });
    const result = validateTelegramInitData(initData, BOT_TOKEN, { nowMs: now * 1000 });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "expired");
  });

  it("rejects a signed payload without a user id", () => {
    const now = 1_800_000_000;
    const initData = signInitData({
      auth_date: now,
      user: JSON.stringify({ first_name: "Олена" }),
    });
    const result = validateTelegramInitData(initData, BOT_TOKEN, { nowMs: now * 1000 });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "missing_user");
  });
});

describe("launch token", () => {
  it("accepts a signed token for the same user before expiry", () => {
    const now = 1_800_000_000;
    const token = createLaunchToken({
      userId: 111,
      botToken: BOT_TOKEN,
      nowMs: now * 1000,
    });
    const result = validateLaunchToken(token, BOT_TOKEN, { nowMs: now * 1000 });
    assert.equal(result.ok, true);
    assert.equal(result.user.id, 111);
  });

  it("rejects an expired launch token", () => {
    const now = 1_800_000_000;
    const token = createLaunchToken({
      userId: 111,
      botToken: BOT_TOKEN,
      nowMs: now * 1000,
      ttlSec: 30,
    });
    const result = validateLaunchToken(token, BOT_TOKEN, { nowMs: (now + 31) * 1000 });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "expired");
  });

  it("rejects a tampered launch token", () => {
    const now = 1_800_000_000;
    const token = createLaunchToken({
      userId: 111,
      botToken: BOT_TOKEN,
      nowMs: now * 1000,
    });
    const tampered = token.replace(/^111\./, "222.");
    const result = validateLaunchToken(tampered, BOT_TOKEN, { nowMs: now * 1000 });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "bad_hash");
  });

  it("rejects a token signed with a different bot token", () => {
    const now = 1_800_000_000;
    const token = createLaunchToken({
      userId: 111,
      botToken: "999:OTHER",
      nowMs: now * 1000,
    });
    const result = validateLaunchToken(token, BOT_TOKEN, { nowMs: now * 1000 });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "bad_hash");
  });
});
