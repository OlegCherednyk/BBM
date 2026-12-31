import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createMemoryCrmDb } from "./crm-memory-db.js";
import {
  MENU_BUTTONS,
  createStudentBotHandlers,
} from "./crm-student-bot.js";
import { sendWeeklyPrompts, shouldRunWeeklyPrompt } from "./crm-weekly-prompt.js";
import { DateTime } from "luxon";

function createCtx({
  chatType = "private",
  text,
  contact,
  callbackData,
  startPayload,
  from = { id: 111, first_name: "Олена", last_name: "Коваль", username: "olena" },
} = {}) {
  const replies = [];
  const ctx = {
    from,
    chat: { id: from.id, type: chatType },
    startPayload,
    message: text || contact ? { text, contact, from, chat: { id: from.id, type: chatType } } : undefined,
    callbackQuery: callbackData
      ? { data: callbackData, message: { message_id: 7 }, from }
      : undefined,
    replies,
    async reply(body, extra) {
      replies.push({ text: body, extra });
      return { message_id: replies.length };
    },
    async editMessageText(body, extra) {
      replies.push({ text: body, extra, edited: true });
      return { message_id: 7 };
    },
    async answerCbQuery(text) {
      ctx.toast = text;
    },
    telegram: {
      sent: [],
      async sendMessage(chatId, body, extra) {
        this.sent.push({ chatId, text: body, extra });
        replies.push({ chatId, text: body, extra });
        return { message_id: this.sent.length };
      },
    },
  };
  return ctx;
}

function setup({ flagOn = true } = {}) {
  const db = createMemoryCrmDb();
  db.tables.app_settings.push({ key: "crm_v2_enabled", value: flagOn });
  db.tables.app_settings.push({ key: "online_weight", value: 0.5 });
  db.tables.app_settings.push({ key: "cancel_hours", value: 24 });
  db.tables.app_settings.push({ key: "chat_invite_right", value: "https://t.me/+right" });
  db.tables.app_settings.push({ key: "chat_invite_left", value: "https://t.me/+left" });
  db.tables.places.push({
    id: "place-right",
    name: "Правий берег · Кирилівська",
    river_bank: "Правий берег",
    capacity: 6,
    address: "вул. Кирилівська, 40Б, Київ",
  });
  db.tables.lesson_types.push({
    id: "lt-flow",
    slug: "gentle_flow",
    name: "Дбайливий flow",
    duration_minutes: 60,
    online_allowed: false,
    description: "м'яка практика",
    intensity: 1,
  });
  db.tables.crm_schedule_slots.push({
    id: "slot-mon-flow",
    river_bank: "right",
    lesson_type_slug: "gentle_flow",
    day_of_week: 1,
    start_time: "18:00:00",
    duration_minutes: 60,
    effective_from: "2027-01-04",
  });
  const handlers = createStudentBotHandlers({
    supabase: db,
    env: {},
    now: () => new Date("2027-01-03T10:00:00.000Z"),
    siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
    state: new Map(),
  });
  return { db, handlers };
}

describe("CRM student bot flag", () => {
  it("ignores private /start when the flag is off", async () => {
    const { handlers } = setup({ flagOn: false });
    const ctx = createCtx({ text: "/start instagram" });
    const result = await handlers.handleStart(ctx);
    assert.equal(result.handled, false);
    assert.equal(ctx.replies.length, 0);
  });

  it("does not intercept group messages even when the flag is on", async () => {
    const { handlers } = setup({ flagOn: true });
    const ctx = createCtx({ chatType: "supergroup", text: "Мій тиждень" });
    const result = await handlers.handleText(ctx);
    assert.equal(result.handled, false);
    assert.equal(ctx.replies.length, 0);
  });
});

describe("registration", () => {
  it("asks for a name, then a contact, stores the start source and shows the main menu", async () => {
    const { db, handlers } = setup();
    const start = createCtx({ text: "/start instagram_ads", startPayload: "instagram_ads" });
    await handlers.handleStart(start);
    assert.match(start.replies[0].text, /Вік/);
    assert.match(start.replies[0].text, /\/privacy|конфіденцій/);
    assert.equal(start.replies[0].extra.parse_mode, "HTML");

    const name = createCtx({ text: "Олена Коваль" });
    await handlers.handleText(name);
    assert.match(name.replies[0].text, /телефон|контакт/i);
    assert.equal(
      name.replies[0].extra.reply_markup.keyboard[0][0].request_contact,
      true,
    );

    const contact = createCtx({
      contact: { phone_number: "+380501234567", user_id: 111, first_name: "Олена" },
    });
    await handlers.handleContact(contact);
    const student = db.tables.students.find((row) => row.telegram_user_id === 111);
    assert.ok(student);
    assert.equal(student.display_name, "Олена Коваль");
    assert.equal(student.phone, "380501234567");
    assert.equal(student.source, "instagram_ads");
    const menu = contact.replies.at(-1);
    const labels = menu.extra.reply_markup.keyboard.flat().map((btn) => btn.text);
    assert.deepEqual(labels, MENU_BUTTONS);
  });

  it("links an existing student by phone instead of creating a duplicate", async () => {
    const { db, handlers } = setup();
    db.tables.students.push({
      id: "legacy-1",
      telegram_user_id: 999,
      display_name: "Олена",
      phone: "0501234567",
    });
    await handlers.handleStart(createCtx({ text: "/start", startPayload: "" }));
    await handlers.handleText(createCtx({ text: "Олена Коваль" }));
    await handlers.handleContact(
      createCtx({
        contact: { phone_number: "380501234567", user_id: 111, first_name: "Олена" },
      }),
    );
    assert.equal(db.tables.students.length, 1);
    assert.equal(db.tables.students[0].id, "legacy-1");
    assert.equal(db.tables.students[0].telegram_user_id, 111);
  });

  it("does not ask name and phone again on a later /start", async () => {
    const { db, handlers } = setup();
    db.tables.students.push({
      id: "stu-1",
      telegram_user_id: 111,
      display_name: "Олена Коваль",
      phone: "380501234567",
      source: "old",
    });
    const ctx = createCtx({ text: "/start site", startPayload: "site" });
    await handlers.handleStart(ctx);
    assert.equal(db.tables.students[0].source, "old");
    const labels = ctx.replies.at(-1).extra.reply_markup.keyboard.flat().map((btn) => btn.text);
    assert.deepEqual(labels, MENU_BUTTONS);
    assert.equal(
      ctx.replies.some((row) => /як тебе звати|поділися контактом/i.test(row.text)),
      false,
    );
  });
});

describe("menu and booking", () => {
  async function registered() {
    const env = setup();
    env.db.tables.students.push({
      id: "stu-1",
      telegram_user_id: 111,
      display_name: "Олена Коваль",
      phone: "380501234567",
    });
    env.db.tables.student_preferences.push({
      student_id: "stu-1",
      banks: ["right", "left"],
      direction_ids: [],
      weekly_request: true,
    });
    return env;
  }

  it("lists upcoming sessions with free places from Розклад", async () => {
    const { handlers } = await registered();
    const ctx = createCtx({ text: "Розклад" });
    await handlers.handleText(ctx);
    assert.match(ctx.replies[0].text, /Дбайливий flow/);
    assert.match(ctx.replies[0].text, /місц|немає місць/i);
    assert.match(ctx.replies[0].text, /<b>📅 Понеділок, /);
    assert.equal(ctx.replies[0].text.includes(" · "), false);
    assert.equal(ctx.replies[0].extra.parse_mode, "HTML");
    const buttons = ctx.replies[0].extra.reply_markup.inline_keyboard.flat();
    assert.ok(buttons.every((btn) => btn.text.length <= 25));
  });

  it("books a single visit as unpaid and shows the payment stub", async () => {
    const { db, handlers } = await registered();
    await handlers.handleText(createCtx({ text: "Розклад" }));
    const session = db.tables.practice_sessions[0];
    assert.ok(session);
    const pick = createCtx({ callbackData: `crm:book:${session.id}` });
    await handlers.handleCallback(pick);
    const format = createCtx({ callbackData: `crm:fmt:${session.id}:single` });
    await handlers.handleCallback(format);
    const booking = db.tables.bookings.find((row) => row.student_id === "stu-1");
    assert.equal(booking.format, "single");
    assert.equal(booking.payment_status, "unpaid");
    assert.match(format.replies.map((row) => row.text).join("\n"), /Оплата скоро|студі/);
  });

  it("shows remaining subscription visits from Мій абонемент", async () => {
    const { db, handlers } = await registered();
    db.tables.subscriptions.push({
      id: "sub-1",
      student_id: "stu-1",
      rules_kind: "v2",
      status: "active",
      total_visits: 8,
      is_unlimited: false,
      starts_on: "2027-01-07",
      freeze_days: 0,
    });
    db.tables.subscription_plans.push({
      id: "plan-8",
      name: "Абонемент на 8 практик",
    });
    db.tables.bookings.push({
      id: "b1",
      student_id: "stu-1",
      session_id: "other",
      status: "attended",
      format: "subscription",
      subscription_id: "sub-1",
    });
    const ctx = createCtx({ text: "Мій абонемент" });
    await handlers.handleText(ctx);
    assert.match(ctx.replies[0].text, /7 з 8/);
    assert.match(ctx.replies[0].text, /<b>Мій абонемент<\/b>/);
  });

  it("shows a payment stub from Оплатити", async () => {
    const { handlers } = await registered();
    const ctx = createCtx({ text: "Оплатити" });
    await handlers.handleText(ctx);
    assert.match(ctx.replies[0].text, /Оплата скоро/);
  });

  it("still routes old menu labels and does not message teachers", async () => {
    const { db, handlers } = await registered();
    db.tables.teachers.push({ id: "t-1", name: "Віка", chat_id: "555" });
    const schedule = createCtx({ text: "Розклад" });
    await handlers.handleText(schedule);
    assert.match(schedule.replies[0].text, /Розклад/);

    const removed = createCtx({ text: "Написати педагогиням" });
    await handlers.handleText(removed);
    assert.match(removed.replies[0].text, /прибрано/);
    assert.equal(
      removed.replies.some((row) => /перешлю|педагогин/i.test(row.text) && !/прибрано/.test(row.text)),
      false,
    );
    assert.equal(removed.telegram.sent.length, 0);
  });

  it("opens weekly format choices only after a practice is picked", async () => {
    const { db, handlers } = await registered();
    await handlers.handleText(createCtx({ text: "Розклад" }));
    const session = db.tables.practice_sessions[0];
    const pick = createCtx({ callbackData: `crm:wpick:${session.id}` });
    await handlers.handleCallback(pick);
    const labels = pick.replies[0].extra.reply_markup.inline_keyboard.flat().map((btn) => btn.text);
    assert.ok(labels.some((text) => /Буду/.test(text)));
    assert.ok(labels.includes("Не цього разу"));
    assert.equal(pick.replies[0].edited, true);
  });
});

describe("weekly prompt", () => {
  it("runs on Sunday 12:00 Kyiv and stays idle at other times", () => {
    const sunday = DateTime.fromISO("2027-01-03T12:00:00", { zone: "Europe/Kyiv" });
    const monday = DateTime.fromISO("2027-01-04T12:00:00", { zone: "Europe/Kyiv" });
    assert.equal(shouldRunWeeklyPrompt({ nowKyiv: sunday, weekday: 0, time: "12:00" }), true);
    assert.equal(shouldRunWeeklyPrompt({ nowKyiv: monday, weekday: 0, time: "12:00" }), false);
  });

  it("sends one Sunday prompt per registered student and skips a second send", async () => {
    const db = createMemoryCrmDb();
    db.tables.app_settings.push({ key: "crm_v2_enabled", value: true });
    db.tables.students.push({
      id: "stu-1",
      telegram_user_id: 111,
      display_name: "Олена",
      phone: "380501234567",
    });
    db.tables.student_preferences.push({
      student_id: "stu-1",
      banks: ["right"],
      direction_ids: [],
      weekly_request: true,
    });
    db.tables.places.push({
      id: "place-right",
      river_bank: "Правий берег",
      capacity: 6,
    });
    db.tables.lesson_types.push({
      id: "lt-flow",
      slug: "gentle_flow",
      name: "Дбайливий flow",
      online_allowed: false,
    });
    db.tables.crm_schedule_slots.push({
      id: "slot-mon-flow",
      river_bank: "right",
      lesson_type_slug: "gentle_flow",
      day_of_week: 1,
      start_time: "18:00:00",
      duration_minutes: 60,
      effective_from: "2027-01-04",
    });
    const telegram = {
      sent: [],
      async sendMessage(chatId, text, extra) {
        this.sent.push({ chatId, text, extra });
      },
    };
    const now = new Date("2027-01-03T10:00:00.000Z");
    const first = await sendWeeklyPrompts({ supabase: db, telegram, now, env: {} });
    const second = await sendWeeklyPrompts({ supabase: db, telegram, now, env: {} });
    assert.equal(first.sent, 1);
    assert.equal(second.sent, 0);
    assert.equal(telegram.sent.length, 1);
    assert.match(telegram.sent[0].text, /тиждень/i);
    assert.equal(telegram.sent[0].extra.parse_mode, "HTML");
    const labels = telegram.sent[0].extra.reply_markup.inline_keyboard.flat().map((btn) => btn.text);
    assert.equal(labels.includes("Буду"), false);
    assert.ok(telegram.sent[0].extra.reply_markup.inline_keyboard.flat().some((btn) => String(btn.callback_data).startsWith("crm:wpick:")));
  });

  it("does not send weekly prompts when the flag is off", async () => {
    const db = createMemoryCrmDb();
    db.tables.app_settings.push({ key: "crm_v2_enabled", value: false });
    db.tables.students.push({
      id: "stu-1",
      telegram_user_id: 111,
      display_name: "Олена",
      phone: "380501234567",
    });
    const telegram = { sent: [], async sendMessage() { this.sent.push(1); } };
    const result = await sendWeeklyPrompts({
      supabase: db,
      telegram,
      now: new Date("2027-01-03T10:00:00.000Z"),
      env: {},
    });
    assert.equal(result.sent, 0);
    assert.equal(telegram.sent.length, 0);
  });
});
