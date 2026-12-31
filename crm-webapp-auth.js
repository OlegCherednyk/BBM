import crypto from "node:crypto";

const DEFAULT_MAX_AGE_SEC = 86_400;
const FUTURE_SKEW_SEC = 60;
export const LAUNCH_TOKEN_TTL_SEC = 30 * 24 * 60 * 60;

function timingSafeEqualHex(left, right) {
  const a = Buffer.from(String(left || ""), "utf8");
  const b = Buffer.from(String(right || ""), "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function launchSignature(payload, botToken) {
  return crypto.createHmac("sha256", String(botToken)).update(`launch:${payload}`).digest("base64url");
}

export function createLaunchToken({
  userId,
  botToken,
  nowMs = Date.now(),
  ttlSec = LAUNCH_TOKEN_TTL_SEC,
} = {}) {
  const id = String(userId ?? "").trim();
  if (!id || !String(botToken || "").trim()) return "";
  const exp = Math.floor(Number(nowMs) / 1000) + Number(ttlSec);
  const payload = `${id}.${exp}`;
  return `${payload}.${launchSignature(payload, botToken)}`;
}

export function validateLaunchToken(token, botToken, { nowMs = Date.now() } = {}) {
  if (!String(botToken || "").trim()) {
    return { ok: false, reason: "missing_token" };
  }
  const raw = String(token || "").trim();
  if (!raw) return { ok: false, reason: "missing" };
  const parts = raw.split(".");
  if (parts.length !== 3) return { ok: false, reason: "bad_hash" };
  const [userId, expRaw, signature] = parts;
  if (!/^\d+$/.test(userId)) return { ok: false, reason: "missing_user" };
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= 0) return { ok: false, reason: "expired" };
  const payload = `${userId}.${expRaw}`;
  const expected = launchSignature(payload, botToken);
  if (!timingSafeEqualHex(expected, signature)) {
    return { ok: false, reason: "bad_hash" };
  }
  const nowSec = Math.floor(Number(nowMs) / 1000);
  if (nowSec > exp) return { ok: false, reason: "expired" };
  return {
    ok: true,
    user: {
      id: Number(userId),
      first_name: "",
      last_name: "",
      username: "",
      language_code: "",
    },
    exp,
  };
}

export function parseInitData(initData) {
  const raw = String(initData || "").trim();
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  const fields = {};
  for (const [key, value] of params.entries()) {
    fields[key] = value;
  }
  return fields;
}

export function buildDataCheckString(fields) {
  return Object.keys(fields)
    .filter((key) => key !== "hash")
    .sort()
    .map((key) => `${key}=${fields[key]}`)
    .join("\n");
}

export function signTelegramInitData(fields, botToken) {
  const secret = crypto.createHmac("sha256", "WebAppData").update(String(botToken)).digest();
  return crypto.createHmac("sha256", secret).update(buildDataCheckString(fields)).digest("hex");
}

/**
 * Validate Telegram Mini App initData with the bot token (WebAppData HMAC).
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function validateTelegramInitData(
  initData,
  botToken,
  { nowMs = Date.now(), maxAgeSec = DEFAULT_MAX_AGE_SEC } = {},
) {
  if (!String(botToken || "").trim()) {
    return { ok: false, reason: "missing_token" };
  }
  const fields = parseInitData(initData);
  if (!fields) return { ok: false, reason: "missing" };
  const hash = String(fields.hash || "").trim().toLowerCase();
  if (!hash) return { ok: false, reason: "missing_hash" };

  const expected = signTelegramInitData(fields, botToken);
  if (!timingSafeEqualHex(expected, hash)) {
    return { ok: false, reason: "bad_hash" };
  }

  const authDate = Number(fields.auth_date);
  if (!Number.isFinite(authDate) || authDate <= 0) {
    return { ok: false, reason: "expired" };
  }
  const nowSec = Math.floor(Number(nowMs) / 1000);
  if (authDate > nowSec + FUTURE_SKEW_SEC) {
    return { ok: false, reason: "expired" };
  }
  if (nowSec - authDate > Number(maxAgeSec)) {
    return { ok: false, reason: "expired" };
  }

  let user = null;
  try {
    user = fields.user ? JSON.parse(fields.user) : null;
  } catch {
    user = null;
  }
  if (!user || user.id == null || user.id === "") {
    return { ok: false, reason: "missing_user" };
  }

  return {
    ok: true,
    user: {
      id: user.id,
      first_name: user.first_name || "",
      last_name: user.last_name || "",
      username: user.username || "",
      language_code: user.language_code || "",
    },
    authDate,
    queryId: fields.query_id || null,
  };
}
