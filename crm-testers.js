import { isCrmV2Enabled } from "./crm-feature-flag.js";

function normalizeUsername(value) {
  return String(value ?? "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase();
}

function parseTesterEntry(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  const withoutAt = value.replace(/^@/, "");
  if (/^\d+$/.test(withoutAt)) return { kind: "id", value: withoutAt };
  const username = normalizeUsername(withoutAt);
  return username ? { kind: "username", value: username } : null;
}

function entriesFrom(value) {
  if (value == null || value === "") return [];
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[")) {
      try {
        const parsed = JSON.parse(trimmed);
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return trimmed.split(",");
      }
    }
    return trimmed.split(",");
  }
  return [];
}

export function collectCrmTesters({ env = process.env, settings = {} } = {}) {
  const ids = new Set();
  const usernames = new Set();
  const rawEntries = [
    ...entriesFrom(settings?.crm_v2_testers),
    ...entriesFrom(env?.CRM_V2_TESTERS),
  ];
  for (const raw of rawEntries) {
    const parsed = parseTesterEntry(raw);
    if (!parsed) continue;
    if (parsed.kind === "id") ids.add(parsed.value);
    else usernames.add(parsed.value);
  }
  return { ids, usernames };
}

export function isCrmTester(user, testers) {
  if (!user || !testers) return false;
  if (user.id != null && testers.ids.has(String(user.id).trim())) return true;
  const username = normalizeUsername(user.username);
  return Boolean(username && testers.usernames.has(username));
}

export function studentMatchesTester(student, testers) {
  if (!student || !testers) return false;
  if (student.telegram_user_id != null && testers.ids.has(String(student.telegram_user_id).trim())) {
    return true;
  }
  const username = normalizeUsername(student.telegram_username);
  return Boolean(username && testers.usernames.has(username));
}

export function isCrmV2ActiveForUser({ env = process.env, settings = {}, user } = {}) {
  if (isCrmV2Enabled({ env, settings })) return true;
  return isCrmTester(user, collectCrmTesters({ env, settings }));
}

export async function isTeacherTelegramUser(supabase, userId) {
  if (!supabase || userId == null || userId === "") return false;
  const { data, error } = await supabase.from("teachers").select("id, chat_id");
  if (error) return false;
  const needle = String(userId).trim();
  return (data || []).some((row) => String(row.chat_id ?? "").trim() === needle);
}
