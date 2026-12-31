import { DateTime } from "luxon";
import { readCrmFlag, textSetting } from "./crm-settings.js";
import { KYIV_TZ, listUpcomingSessions } from "./crm-sessions.js";
import { loadPreferences } from "./crm-student-store.js";
import { onlineWeightFromSettings } from "./crm-booking.js";
import { collectCrmTesters, studentMatchesTester } from "./crm-testers.js";

const DAY_SHORT = ["Нд", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

export function shouldRunWeeklyPrompt({ nowKyiv, weekday = 0, time = "12:00" }) {
  const [hour, minute] = String(time).split(":").map((part) => Number(part));
  const jsWeekday = nowKyiv.weekday % 7;
  return jsWeekday === Number(weekday) && nowKyiv.hour === hour && nowKyiv.minute === minute;
}

export function shouldRunMondayReminder({ nowKyiv, time = "09:00" }) {
  const [hour, minute] = String(time).split(":").map((part) => Number(part));
  return nowKyiv.weekday === 1 && nowKyiv.hour === hour && nowKyiv.minute === minute;
}

function periodKey(nowKyiv) {
  return nowKyiv.startOf("week").toISODate();
}

function formatSessionLine(session) {
  const starts = DateTime.fromISO(session.starts_at, { zone: "utc" }).setZone(KYIV_TZ);
  const day = DAY_SHORT[starts.weekday % 7];
  return `${day} ${starts.toFormat("dd.LL HH:mm")} · ${session.lessonType?.name || "Практика"} · вільно ${session.free}/${session.capacity}`;
}

function sessionBank(session) {
  if (session.slot?.river_bank) return session.slot.river_bank;
  const raw = `${session.place?.river_bank || ""}`.toLowerCase();
  return raw.includes("лів") ? "left" : "right";
}

async function alreadySent(supabase, { kind, studentId, period }) {
  const { data } = await supabase
    .from("bot_deliveries")
    .select("*")
    .eq("kind", kind)
    .eq("student_id", studentId)
    .eq("period_key", period);
  return Array.isArray(data) && data.length > 0;
}

async function markSent(supabase, { kind, studentId, period }) {
  await supabase.from("bot_deliveries").insert({
    kind,
    student_id: studentId,
    session_id: null,
    period_key: period,
    sent_at: new Date().toISOString(),
  });
}

function promptKeyboard(sessions) {
  const rows = [];
  for (const session of sessions.slice(0, 12)) {
    const line = [
      { text: "Буду", callback_data: `crm:week:${session.id}:will` },
      { text: "Не цього разу", callback_data: `crm:week:${session.id}:skip` },
    ];
    rows.push([{ text: formatSessionLine(session), callback_data: `crm:book:${session.id}` }]);
    const actions = [...line];
    if (session.lessonType?.online_allowed) {
      actions.splice(1, 0, { text: "Онлайн", callback_data: `crm:week:${session.id}:online` });
    }
    actions.splice(1, 0, { text: "Інший формат", callback_data: `crm:week:${session.id}:other` });
    rows.push(actions);
  }
  rows.push([{ text: "Як минулого тижня", callback_data: "crm:sameweek" }]);
  return { inline_keyboard: rows };
}

export async function sendWeeklyPrompts({
  supabase,
  telegram,
  now = new Date(),
  env = process.env,
  kind = "weekly_request",
  onlyTelegramUserId = null,
  skipDedup = false,
}) {
  const flag = await readCrmFlag({ supabase, env });
  const testers = collectCrmTesters({ env, settings: flag.settings });
  const hasTesters = testers.ids.size > 0 || testers.usernames.size > 0;
  if (!flag.enabled && !hasTesters && onlyTelegramUserId == null) return { sent: 0, skipped: 0 };
  const nowKyiv = DateTime.fromJSDate(now instanceof Date ? now : new Date(now), { zone: KYIV_TZ });
  const period = periodKey(nowKyiv);
  const sessions = await listUpcomingSessions({
    supabase,
    now,
    days: 14,
    onlineWeight: onlineWeightFromSettings(flag.settings),
  });
  const studentsRes = await supabase.from("students").select("*");
  let students = (studentsRes.data || []).filter((row) => row.phone && row.telegram_user_id);
  if (!flag.enabled) {
    students = students.filter((row) => studentMatchesTester(row, testers));
  }
  if (onlyTelegramUserId != null) {
    students = students.filter((row) => String(row.telegram_user_id) === String(onlyTelegramUserId));
  }
  let sent = 0;
  let skipped = 0;

  for (const student of students) {
    const prefs = await loadPreferences(supabase, student.id);
    if (prefs.weekly_request === false) {
      skipped += 1;
      continue;
    }
    if (!skipDedup && (await alreadySent(supabase, { kind, studentId: student.id, period }))) {
      skipped += 1;
      continue;
    }
    if (kind === "weekly_reminder") {
      const { data: booked } = await supabase
        .from("bookings")
        .select("id")
        .eq("student_id", student.id)
        .eq("status", "booked");
      if (Array.isArray(booked) && booked.length > 0) {
        skipped += 1;
        continue;
      }
    }
    const banks = prefs.banks?.length ? prefs.banks : ["right", "left"];
    const directions = prefs.direction_ids || [];
    const mine = sessions.filter((session) => {
      if (!banks.includes(sessionBank(session))) return false;
      if (directions.length && session.lesson_type_id && !directions.includes(session.lesson_type_id)) {
        return false;
      }
      return true;
    });
    const lines = mine.length
      ? mine.map((session) => formatSessionLine(session))
      : ["Наступного тижня практик за твоїми налаштуваннями немає."];
    const text = [
      kind === "weekly_reminder"
        ? "Нагадую: можна відмітити практики на тиждень."
        : "Розклад на тиждень. Відміть, куди прийдеш:",
      ...lines,
    ].join("\n");
    await telegram.sendMessage(student.telegram_user_id, text, {
      reply_markup: promptKeyboard(mine),
    });
    if (!skipDedup) {
      await markSent(supabase, { kind, studentId: student.id, period });
    }
    sent += 1;
  }

  return { sent, skipped };
}

export function startCrmStudentCron({ supabase, bot, env = process.env }) {
  if (!supabase || !bot) {
    console.log("[crm-student-cron] disabled: bot or supabase missing");
    return;
  }
  let lastWeeklyKey = "";
  let lastReminderKey = "";

  const tick = async () => {
    try {
      const flag = await readCrmFlag({ supabase, env });
      const testers = collectCrmTesters({ env, settings: flag.settings });
      const hasTesters = testers.ids.size > 0 || testers.usernames.size > 0;
      if (!flag.enabled && !hasTesters) return;
      const nowKyiv = DateTime.now().setZone(KYIV_TZ);
      const dateKey = nowKyiv.toFormat("yyyy-LL-dd HH:mm");
      const weekday = Number(flag.settings.weekly_request_weekday ?? 0);
      const time = textSetting(flag.settings, "weekly_request_time", "12:00");
      const reminderTime = textSetting(flag.settings, "monday_reminder_time", "09:00");
      if (shouldRunWeeklyPrompt({ nowKyiv, weekday, time }) && lastWeeklyKey !== dateKey) {
        lastWeeklyKey = dateKey;
        const result = await sendWeeklyPrompts({
          supabase,
          telegram: bot.telegram,
          now: nowKyiv.toJSDate(),
          env,
        });
        console.log(`[crm-student-cron] weekly sent=${result.sent} skipped=${result.skipped}`);
      }
      if (shouldRunMondayReminder({ nowKyiv, time: reminderTime }) && lastReminderKey !== dateKey) {
        lastReminderKey = dateKey;
        const result = await sendWeeklyPrompts({
          supabase,
          telegram: bot.telegram,
          now: nowKyiv.toJSDate(),
          env,
          kind: "weekly_reminder",
        });
        console.log(`[crm-student-cron] monday reminder sent=${result.sent} skipped=${result.skipped}`);
      }
    } catch (error) {
      console.error("[crm-student-cron]", error?.message || error);
    }
  };

  void tick();
  setInterval(() => {
    void tick();
  }, 30_000);
  console.log("[crm-student-cron] watching Sunday weekly prompt (flag- or tester-gated)");
}
