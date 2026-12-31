import { normalizePhone, phonesMatch } from "./crm-phone.js";

export function isRegisteredStudent(student) {
  return Boolean(student?.id && String(student.display_name || "").trim() && String(student.phone || "").trim());
}

export async function findStudentByTelegram(supabase, telegramUserId) {
  const { data, error } = await supabase
    .from("students")
    .select("*")
    .eq("telegram_user_id", telegramUserId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function findStudentByPhone(supabase, phone) {
  const { data, error } = await supabase.from("students").select("*");
  if (error) throw new Error(error.message);
  const matches = (data || []).filter((row) => phonesMatch(row.phone, phone));
  return matches.length === 1 ? matches[0] : matches.length > 1 ? matches[0] : null;
}

export async function registerOrLinkStudent({
  supabase,
  telegramUserId,
  telegramUsername,
  displayName,
  phone,
  source,
}) {
  const normalizedPhone = normalizePhone(phone);
  const byTelegram = await findStudentByTelegram(supabase, telegramUserId);
  const byPhone = normalizedPhone ? await findStudentByPhone(supabase, normalizedPhone) : null;
  const now = new Date().toISOString();
  const patch = {
    display_name: String(displayName || "").trim() || byTelegram?.display_name || "Учениця",
    telegram_username: telegramUsername || byTelegram?.telegram_username || null,
    phone: normalizedPhone || byTelegram?.phone || byPhone?.phone || null,
    bot_started_at: now,
    updated_at: now,
    privacy_accepted_at: now,
  };
  if (source && !(byTelegram?.source || byPhone?.source)) {
    patch.source = source;
  }

  if (byTelegram) {
    const { data, error } = await supabase
      .from("students")
      .update(patch)
      .eq("id", byTelegram.id)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    await ensurePreferences(supabase, data.id);
    return data;
  }

  if (byPhone) {
    const { data, error } = await supabase
      .from("students")
      .update({ ...patch, telegram_user_id: telegramUserId })
      .eq("id", byPhone.id)
      .select("*")
      .maybeSingle();
    if (error) throw new Error(error.message);
    await ensurePreferences(supabase, data.id);
    return data;
  }

  const insertRow = {
    telegram_user_id: telegramUserId,
    ...patch,
    source: source || null,
    created_at: now,
  };
  const { data, error } = await supabase.from("students").insert(insertRow).select("*").single();
  if (error) throw new Error(error.message);
  await ensurePreferences(supabase, data.id);
  return data;
}

export async function ensurePreferences(supabase, studentId) {
  const existing = await supabase
    .from("student_preferences")
    .select("*")
    .eq("student_id", studentId)
    .maybeSingle();
  if (existing.data) return existing.data;
  const row = {
    student_id: studentId,
    banks: ["right", "left"],
    direction_ids: [],
    weekly_request: true,
    quiet_mode: false,
    reminder_settings: {},
  };
  const inserted = await supabase.from("student_preferences").insert(row).select("*").maybeSingle();
  if (inserted.error) {
    const again = await supabase
      .from("student_preferences")
      .select("*")
      .eq("student_id", studentId)
      .maybeSingle();
    return again.data || row;
  }
  return inserted.data || row;
}

export async function loadPreferences(supabase, studentId) {
  const { data } = await supabase
    .from("student_preferences")
    .select("*")
    .eq("student_id", studentId)
    .maybeSingle();
  return data || { student_id: studentId, banks: ["right", "left"], direction_ids: [], weekly_request: true };
}

export async function savePreferences(supabase, studentId, patch) {
  await ensurePreferences(supabase, studentId);
  const { data, error } = await supabase
    .from("student_preferences")
    .update(patch)
    .eq("student_id", studentId)
    .select("*")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function loadActiveSubscription(supabase, studentId) {
  const { data, error } = await supabase
    .from("subscriptions")
    .select("*")
    .eq("student_id", studentId)
    .eq("status", "active");
  if (error) throw new Error(error.message);
  const rows = data || [];
  return rows.find((row) => row.rules_kind === "v2") || rows[0] || null;
}

export async function markBotStarted(supabase, student, source) {
  if (!student?.id) return student;
  const patch = { bot_started_at: new Date().toISOString() };
  if (source && !student.source) patch.source = source;
  const { data } = await supabase.from("students").update(patch).eq("id", student.id).select("*").maybeSingle();
  return data || student;
}
