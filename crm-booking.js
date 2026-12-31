import {
  remainingSubscriptionVisits,
  startSubscriptionOnFirstVisit,
  isSubscriptionExpired,
  usesLegacySubscriptionRules,
} from "./crm-rules.js";
import { numericSetting } from "./crm-settings.js";
import { escapeHtml, formatDateUk, paymentStubHtml } from "./crm-student-copy.js";

function asIso(value) {
  if (!value) return new Date().toISOString();
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function addDaysIso(isoDate, days) {
  const [year, month, day] = String(isoDate).split("-").map(Number);
  const utc = Date.UTC(year, month - 1, day + Number(days));
  return new Date(utc).toISOString().slice(0, 10);
}

function withComputedEnd(mapped) {
  if (!mapped || usesLegacySubscriptionRules(mapped) || !mapped.startsOn || mapped.endsOn) {
    return mapped;
  }
  const durationDays = Number(mapped.durationDays) || 28;
  const freezeDays = Math.max(0, Number(mapped.freezeDays) || 0);
  return { ...mapped, endsOn: addDaysIso(mapped.startsOn, durationDays + freezeDays) };
}

export function defaultBookingFormat({ subscription }) {
  if (!subscription) return "single";
  if (subscription.expired) return "single";
  if (subscription.status && subscription.status !== "active") return "single";
  if (subscription.isUnlimited) return "subscription";
  if (Number(subscription.remaining) > 0) return "subscription";
  return "single";
}

export function mapSubscriptionForRules(row) {
  if (!row) return null;
  return {
    rulesKind: row.rules_kind || "legacy",
    visitsCount: row.total_visits,
    durationDays: 28,
    isUnlimited: Boolean(row.is_unlimited) || row.total_visits == null,
    startsOn: row.starts_on || null,
    endsOn: row.valid_until || row.ends_on || null,
    validUntil: row.valid_until || null,
    freezeDays: Number(row.freeze_days) || 0,
    freezeUsed: Boolean(row.freeze_used),
    usedVisits: Number(row.used_visits_override) || 0,
    status: row.status,
  };
}

export function remainingForSubscription(row, bookings = []) {
  const mapped = mapSubscriptionForRules(row);
  if (!mapped) return { remaining: 0, expired: true, mapped: null };
  const related = (bookings || [])
    .filter((booking) => !booking.subscription_id || booking.subscription_id === row.id)
    .map((booking) => ({
      status: booking.status,
      burnsVisit: booking.burns_visit ?? booking.burnsVisit,
    }));
  const remaining = remainingSubscriptionVisits(mapped, related);
  const today = new Date().toISOString().slice(0, 10);
  const started = withComputedEnd(
    mapped.startsOn ? startSubscriptionOnFirstVisit(mapped, mapped.startsOn) : mapped,
  );
  const expired = isSubscriptionExpired(
    { ...started, validUntil: mapped.validUntil, endsOn: started.endsOn || mapped.endsOn },
    today,
  );
  return { remaining, expired, mapped: started, unlimited: mapped.isUnlimited };
}

export function describeSubscriptionForStudent({
  subscription,
  planName,
  bookings = [],
  today,
}) {
  if (!subscription) {
    return "💳 <b>Мій абонемент</b>\n\nАктивного абонемента зараз немає.\nМожна записатися разово або онлайн.";
  }
  const mapped = mapSubscriptionForRules(subscription);
  const related = (bookings || []).map((booking) => ({
    status: booking.status,
    burnsVisit: booking.burns_visit ?? booking.burnsVisit,
  }));
  const remaining = remainingSubscriptionVisits(mapped, related);
  let started = mapped;
  if (!usesLegacySubscriptionRules(mapped) && mapped.startsOn) {
    started = withComputedEnd(startSubscriptionOnFirstVisit(mapped, mapped.startsOn));
  }
  const endsOn = started.endsOn || mapped.validUntil || "після першої практики + 4 тижні";
  const expired = isSubscriptionExpired(
    { ...started, validUntil: mapped.validUntil },
    today || new Date().toISOString().slice(0, 10),
  );
  const title = escapeHtml(planName || (mapped.isUnlimited ? "Безлімітний абонемент" : "Абонемент"));
  const until = formatDateUk(endsOn) || escapeHtml(endsOn);
  const expiredNote = expired ? " · уже завершився" : "";
  if (mapped.isUnlimited || remaining == null) {
    return [
      "💳 <b>Мій абонемент</b>",
      "",
      `<b>${title}</b>`,
      "Безліміт",
      `Діє до: ${until}${expiredNote}`,
    ].join("\n");
  }
  const total = mapped.visitsCount ?? "?";
  const starts = mapped.startsOn ? formatDateUk(mapped.startsOn) : "з першої відвіданої практики";
  return [
    "💳 <b>Мій абонемент</b>",
    "",
    `<b>${title}</b>`,
    `Залишок: <b>${remaining} з ${total}</b>`,
    `Початок: ${starts}`,
    `Діє до: ${until}${expiredNote}`,
  ].join("\n");
}

async function loadBookingRow(supabase, bookingId) {
  const { data, error } = await supabase.from("bookings").select("*").eq("id", bookingId).maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}

export async function bookPractice({
  supabase,
  studentId,
  sessionId,
  format,
  subscriptionId = null,
  onlineWeight = 0.5,
  now = new Date(),
}) {
  const paymentStatus = format === "subscription" ? "not_required" : "unpaid";
  const { data, error } = await supabase.rpc("crm_book_practice", {
    p_student_id: studentId,
    p_session_id: sessionId,
    p_format: format,
    p_subscription_id: subscriptionId,
    p_payment_status: paymentStatus,
    p_online_weight: onlineWeight,
    p_now: asIso(now),
  });
  if (error) return { ok: false, reason: "db", error: error.message };
  const payload = data || {};
  if (!payload.ok) return { ok: false, reason: payload.reason || "rejected", ...payload };
  const booking = payload.booking || (await loadBookingRow(supabase, payload.booking_id));
  return { ok: true, booking, bookingId: payload.booking_id };
}

export async function cancelPracticeBooking({
  supabase,
  studentId,
  sessionId,
  cancelledAt = new Date(),
  confirmLate = false,
  cancelHours = 24,
}) {
  const { data, error } = await supabase.rpc("crm_cancel_booking", {
    p_student_id: studentId,
    p_session_id: sessionId,
    p_cancelled_at: asIso(cancelledAt),
    p_confirm_late: Boolean(confirmLate),
    p_cancel_hours: cancelHours,
  });
  if (error) return { ok: false, reason: "db", error: error.message };
  const payload = data || {};
  if (!payload.ok) return { ok: false, ...payload, reason: payload.reason || "rejected" };
  const booking = payload.booking || (await loadBookingRow(supabase, payload.booking_id));
  return {
    ok: true,
    booking,
    inTime: payload.inTime ?? payload.in_time,
    burnsVisit: payload.burnsVisit ?? payload.burns_visit,
  };
}

export function paymentStubText() {
  return paymentStubHtml();
}

export function onlineWeightFromSettings(settings) {
  return numericSetting(settings, "online_weight", 0.5);
}

export function cancelHoursFromSettings(settings) {
  return numericSetting(settings, "cancel_hours", 24);
}
