import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createMemoryCrmDb } from "./crm-memory-db.js";
import { createStudentBotHandlers } from "./crm-student-bot.js";
import { sendWeeklyPrompts } from "./crm-weekly-prompt.js";
import {
  collectCrmTesters,
  isCrmTester,
  isCrmV2ActiveForUser,
  studentMatchesTester,
} from "./crm-testers.js";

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

function setup({ flagOn = false, testers = [], env = {}, teachers = [] } = {}) {
  const db = createMemoryCrmDb();
  db.tables.app_settings.push({ key: "crm_v2_enabled", value: flagOn });
  db.tables.app_settings.push({ key: "crm_v2_testers", value: testers });
  db.tables.app_settings.push({ key: "online_weight", value: 0.5 });
  db.tables.app_settings.push({ key: "cancel_hours", value: 24 });
  db.tables.places.push({
    id: "place-right",
    name: "Правий берег · Кирилівська",
    river_bank: "Правий берег",
    capacity: 6,
  });
  db.tables.lesson_types.push({
    id: "lt-flow",
    slug: "gentle_flow",
    name: "Дбайливий flow",
    duration_minutes: 60,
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
  for (const teacher of teachers) db.tables.teachers.push(teacher);
  const handlers = createStudentBotHandlers({
    supabase: db,
    env,
    now: () => new Date("2027-01-03T10:00:00.000Z"),
    siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
    state: new Map(),
  });
  return { db, handlers };
}

function seedRegisteredStudent(db, { id, telegramUserId, username, phone = "380501234567" }) {
  db.tables.students.push({
    id,
    telegram_user_id: telegramUserId,
    telegram_username: username || null,
    display_name: "Олена",
    phone,
  });
  db.tables.student_preferences.push({
    student_id: id,
    banks: ["right", "left"],
    direction_ids: [],
    weekly_request: true,
  });
}

describe("crm testers parsing", () => {
  it("reads numeric ids and usernames from settings and env, ignoring @ and case", () => {
    const testers = collectCrmTesters({
      env: { CRM_V2_TESTERS: "222, @OwnerNick" },
      settings: { crm_v2_testers: ["333", "olena"] },
    });
    assert.equal(isCrmTester({ id: 222, username: "someone" }, testers), true);
    assert.equal(isCrmTester({ id: 1, username: "ownernick" }, testers), true);
    assert.equal(isCrmTester({ id: 333 }, testers), true);
    assert.equal(isCrmTester({ id: 9, username: "Olena" }, testers), true);
    assert.equal(isCrmTester({ id: 9, username: "other" }, testers), false);
  });

  it("treats a missing testers setting as an empty list", () => {
    const testers = collectCrmTesters({ env: {}, settings: {} });
    assert.equal(testers.ids.size, 0);
    assert.equal(testers.usernames.size, 0);
  });

  it("activates CRM for a tester while the global flag stays off", () => {
    assert.equal(
      isCrmV2ActiveForUser({
        env: {},
        settings: { crm_v2_enabled: false, crm_v2_testers: ["@Olena"] },
        user: { id: 111, username: "olena" },
      }),
      true,
    );
    assert.equal(
      isCrmV2ActiveForUser({
        env: {},
        settings: { crm_v2_enabled: false, crm_v2_testers: ["@Olena"] },
        user: { id: 999, username: "guest" },
      }),
      false,
    );
  });

  it("matches a student row by telegram_user_id or telegram_username", () => {
    const testers = collectCrmTesters({
      env: {},
      settings: { crm_v2_testers: ["111", "@OwnerNick"] },
    });
    assert.equal(studentMatchesTester({ telegram_user_id: 111 }, testers), true);
    assert.equal(studentMatchesTester({ telegram_username: "ownernick" }, testers), true);
    assert.equal(studentMatchesTester({ telegram_user_id: 5, telegram_username: "guest" }, testers), false);
  });
});

describe("student bot tester mode", () => {
  it("lets a tester use private /start while the global flag is off", async () => {
    const { handlers } = setup({ flagOn: false, testers: ["111"] });
    const ctx = createCtx({ text: "/start instagram", startPayload: "instagram" });
    const result = await handlers.handleStart(ctx);
    assert.equal(result.handled, true);
    assert.match(ctx.replies[0].text, /Вік/);
  });

  it("lets a tester matched by username use the text menu while the flag is off", async () => {
    const { db, handlers } = setup({ flagOn: false, testers: ["@Olena"] });
    seedRegisteredStudent(db, { id: "stu-1", telegramUserId: 111, username: "olena" });
    const ctx = createCtx({ text: "Розклад" });
    const result = await handlers.handleText(ctx);
    assert.equal(result.handled, true);
    const appButton = ctx.replies
      .flatMap((row) => row.extra?.reply_markup?.keyboard?.flat() || [])
      .find((btn) => btn.web_app);
    assert.equal(appButton?.text, "📱 Відкрити застосунок");
    assert.equal(appButton?.web_app?.url, "https://mozok-tilo-ruh.kyiv.ua/app");
  });

  it("lets a tester use crm callbacks while the flag is off", async () => {
    const { db, handlers } = setup({ flagOn: false, testers: [111] });
    seedRegisteredStudent(db, { id: "stu-1", telegramUserId: 111, username: "olena" });
    const missing = createCtx({ callbackData: "crm:book:missing" });
    const result = await handlers.handleCallback(missing);
    assert.equal(result.handled, true);
    const session = db.tables.practice_sessions[0];
    assert.ok(session);
    const ctx = createCtx({ callbackData: `crm:book:${session.id}` });
    await handlers.handleCallback(ctx);
    assert.match(ctx.replies.map((row) => row.text).join("\n"), /Формат/);
  });

  it("lets a tester share a contact while the flag is off", async () => {
    const { handlers } = setup({ flagOn: false, testers: ["111"] });
    await handlers.handleStart(createCtx({ text: "/start", startPayload: "" }));
    await handlers.handleText(createCtx({ text: "Олена Коваль" }));
    const ctx = createCtx({
      contact: { phone_number: "+380501234567", user_id: 111, first_name: "Олена" },
    });
    const result = await handlers.handleContact(ctx);
    assert.equal(result.handled, true);
    assert.ok(ctx.replies.length > 0);
  });

  it("still ignores a non-tester when the global flag is off", async () => {
    const { handlers } = setup({ flagOn: false, testers: ["999"] });
    const start = createCtx({ text: "/start", startPayload: "" });
    const text = createCtx({ text: "Розклад" });
    const contact = createCtx({
      contact: { phone_number: "+380501234567", user_id: 111, first_name: "Олена" },
    });
    const callback = createCtx({ callbackData: "crm:book:missing" });
    assert.equal((await handlers.handleStart(start)).handled, false);
    assert.equal((await handlers.handleText(text)).handled, false);
    assert.equal((await handlers.handleContact(contact)).handled, false);
    assert.equal((await handlers.handleCallback(callback)).handled, false);
    assert.equal(start.replies.length, 0);
    assert.equal(text.replies.length, 0);
  });

  it("reads testers from CRM_V2_TESTERS when settings are empty", async () => {
    const { handlers } = setup({
      flagOn: false,
      testers: [],
      env: { CRM_V2_TESTERS: "@olena" },
    });
    const ctx = createCtx({ text: "/start", startPayload: "" });
    const result = await handlers.handleStart(ctx);
    assert.equal(result.handled, true);
  });
});

describe("teacher /start safety", () => {
  it("does not hijack private /start for a teacher even when the global flag is on", async () => {
    const { handlers } = setup({
      flagOn: true,
      teachers: [{ id: "t-1", name: "Віка", chat_id: "111" }],
    });
    const ctx = createCtx({ text: "/start", startPayload: "" });
    const result = await handlers.handleStart(ctx);
    assert.equal(result.handled, false);
    assert.equal(ctx.replies.length, 0);
  });

  it("still lets a non-teacher student use /start when the flag is on", async () => {
    const { handlers } = setup({
      flagOn: true,
      teachers: [{ id: "t-1", name: "Віка", chat_id: "555" }],
    });
    const ctx = createCtx({ text: "/start", startPayload: "" });
    const result = await handlers.handleStart(ctx);
    assert.equal(result.handled, true);
    assert.ok(ctx.replies.length > 0);
  });
});

describe("tester teacher override", () => {
  const owner = { id: 617431901, first_name: "Олег", username: "Olegaa" };
  const teacherRow = { id: "t-test", name: "Тест", chat_id: "617431901" };

  it("gives a tester who is also a teacher the full private student flow", async () => {
    const { db, handlers } = setup({
      flagOn: false,
      testers: ["617431901", "@Olegaa"],
      teachers: [teacherRow],
    });
    const start = createCtx({ from: owner, text: "/start", startPayload: "" });
    assert.equal((await handlers.handleStart(start)).handled, true);
    assert.match(start.replies[0].text, /Вік/);

    const name = createCtx({ from: owner, text: "Олег" });
    assert.equal((await handlers.handleText(name)).handled, true);
    assert.match(name.replies[0].text, /телефон|контакт/i);

    const contact = createCtx({
      from: owner,
      contact: { phone_number: "+380501112233", user_id: 617431901, first_name: "Олег" },
    });
    assert.equal((await handlers.handleContact(contact)).handled, true);
    const student = db.tables.students.find((row) => Number(row.telegram_user_id) === 617431901);
    assert.ok(student);

    const menu = createCtx({ from: owner, text: "Розклад" });
    assert.equal((await handlers.handleText(menu)).handled, true);
    const appButton = menu.replies
      .flatMap((row) => row.extra?.reply_markup?.keyboard?.flat() || [])
      .find((btn) => btn.web_app);
    assert.equal(appButton?.web_app?.url, "https://mozok-tilo-ruh.kyiv.ua/app");

    await handlers.handleCallback(createCtx({ from: owner, callbackData: "crm:book:missing" }));
    const session = db.tables.practice_sessions[0];
    assert.ok(session);
    const callback = createCtx({ from: owner, callbackData: `crm:book:${session.id}` });
    assert.equal((await handlers.handleCallback(callback)).handled, true);

    const week = createCtx({ from: owner, text: "/crm_test_week" });
    const reminder = createCtx({ from: owner, text: "/crm_test_reminder" });
    assert.equal((await handlers.handleCrmTestWeek(week)).handled, true);
    assert.equal((await handlers.handleCrmTestReminder(reminder)).handled, true);
    assert.equal(week.telegram.sent.length, 1);
    assert.equal(reminder.telegram.sent.length, 1);
  });

  it("keeps the teacher flow for a non-tester teacher when the global flag is on", async () => {
    const { handlers } = setup({
      flagOn: true,
      testers: ["999"],
      teachers: [{ id: "t-1", name: "Віка", chat_id: "111" }],
    });
    const start = createCtx({ text: "/start", startPayload: "" });
    const text = createCtx({ text: "Розклад" });
    const contact = createCtx({
      contact: { phone_number: "+380501234567", user_id: 111, first_name: "Олена" },
    });
    const callback = createCtx({ callbackData: "crm:book:missing" });
    assert.equal((await handlers.handleStart(start)).handled, false);
    assert.equal((await handlers.handleText(text)).handled, false);
    assert.equal((await handlers.handleContact(contact)).handled, false);
    assert.equal((await handlers.handleCallback(callback)).handled, false);
    assert.equal(start.replies.length, 0);
    assert.equal(text.replies.length, 0);
  });

  it("falls through for a non-tester non-teacher when the flag is off", async () => {
    const { handlers } = setup({
      flagOn: false,
      testers: ["617431901"],
      teachers: [teacherRow],
    });
    const start = createCtx({ text: "/start", startPayload: "" });
    const text = createCtx({ text: "Розклад" });
    assert.equal((await handlers.handleStart(start)).handled, false);
    assert.equal((await handlers.handleText(text)).handled, false);
    assert.equal(start.replies.length, 0);
  });

  it("still sends weekly prompts to a registered tester who is also a teacher", async () => {
    const db = createMemoryCrmDb();
    db.tables.app_settings.push({ key: "crm_v2_enabled", value: false });
    db.tables.app_settings.push({ key: "crm_v2_testers", value: ["617431901"] });
    db.tables.teachers.push(teacherRow);
    seedRegisteredStudent(db, {
      id: "stu-owner",
      telegramUserId: 617431901,
      username: "Olegaa",
    });
    db.tables.places.push({ id: "place-right", river_bank: "Правий берег", capacity: 6 });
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
    const weekly = await sendWeeklyPrompts({
      supabase: db,
      telegram,
      now: new Date("2027-01-03T10:00:00.000Z"),
      env: {},
    });
    const reminder = await sendWeeklyPrompts({
      supabase: db,
      telegram,
      now: new Date("2027-01-04T07:00:00.000Z"),
      env: {},
      kind: "weekly_reminder",
    });
    assert.equal(weekly.sent, 1);
    assert.equal(reminder.sent, 1);
    assert.equal(telegram.sent[0].chatId, 617431901);
    assert.equal(telegram.sent[1].chatId, 617431901);
  });

  it("does not route outbound teacher digests, polls or signups through the student bot", () => {
    const serverJs = readFileSync(new URL("./server.js", import.meta.url), "utf8");
    assert.equal(serverJs.includes("registerCrmStudentBot"), true);
    assert.match(serverJs, /teachers/);
    assert.match(serverJs, /chat_id/);
    assert.equal(serverJs.includes("isTeacherTelegramUser"), false);
  });
});

describe("weekly cron tester audience", () => {
  function weeklyDb({ flagOn, testers }) {
    const db = createMemoryCrmDb();
    db.tables.app_settings.push({ key: "crm_v2_enabled", value: flagOn });
    db.tables.app_settings.push({ key: "crm_v2_testers", value: testers });
    seedRegisteredStudent(db, { id: "stu-tester", telegramUserId: 111, username: "olena" });
    seedRegisteredStudent(db, {
      id: "stu-other",
      telegramUserId: 222,
      username: "maria",
      phone: "380509999999",
    });
    db.tables.places.push({ id: "place-right", river_bank: "Правий берег", capacity: 6 });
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
    return db;
  }

  it("sends Sunday prompts only to testers when the global flag is off", async () => {
    const db = weeklyDb({ flagOn: false, testers: ["111"] });
    const telegram = {
      sent: [],
      async sendMessage(chatId, text, extra) {
        this.sent.push({ chatId, text, extra });
      },
    };
    const result = await sendWeeklyPrompts({
      supabase: db,
      telegram,
      now: new Date("2027-01-03T10:00:00.000Z"),
      env: {},
    });
    assert.equal(result.sent, 1);
    assert.equal(telegram.sent.length, 1);
    assert.equal(telegram.sent[0].chatId, 111);
  });

  it("sends Monday reminders only to testers when the global flag is off", async () => {
    const db = weeklyDb({ flagOn: false, testers: ["@maria"] });
    const telegram = {
      sent: [],
      async sendMessage(chatId, text, extra) {
        this.sent.push({ chatId, text, extra });
      },
    };
    const result = await sendWeeklyPrompts({
      supabase: db,
      telegram,
      now: new Date("2027-01-04T07:00:00.000Z"),
      env: {},
      kind: "weekly_reminder",
    });
    assert.equal(result.sent, 1);
    assert.equal(telegram.sent[0].chatId, 222);
    assert.match(telegram.sent[0].text, /Нагадую/);
  });

  it("still sends to every registered student when the global flag is on", async () => {
    const db = weeklyDb({ flagOn: true, testers: ["111"] });
    const telegram = {
      sent: [],
      async sendMessage(chatId, text, extra) {
        this.sent.push({ chatId, text, extra });
      },
    };
    const result = await sendWeeklyPrompts({
      supabase: db,
      telegram,
      now: new Date("2027-01-03T10:00:00.000Z"),
      env: {},
    });
    assert.equal(result.sent, 2);
    assert.equal(telegram.sent.length, 2);
  });
});

describe("on-demand tester commands", () => {
  it("sends the Sunday prompt immediately for a tester and bypasses weekly dedup", async () => {
    const { db, handlers } = setup({ flagOn: false, testers: ["111"] });
    seedRegisteredStudent(db, { id: "stu-1", telegramUserId: 111, username: "olena" });
    db.tables.bot_deliveries.push({
      kind: "weekly_request",
      student_id: "stu-1",
      period_key: "2026-12-28",
      session_id: null,
    });
    const first = createCtx({ text: "/crm_test_week" });
    const second = createCtx({ text: "/crm_test_week" });
    assert.equal((await handlers.handleCrmTestWeek(first)).handled, true);
    assert.equal((await handlers.handleCrmTestWeek(second)).handled, true);
    assert.equal(first.telegram.sent.length, 1);
    assert.equal(second.telegram.sent.length, 1);
    assert.match(first.telegram.sent[0].text, /тиждень/i);
  });

  it("sends the Monday reminder immediately for a tester", async () => {
    const { db, handlers } = setup({ flagOn: false, testers: ["@olena"] });
    seedRegisteredStudent(db, { id: "stu-1", telegramUserId: 111, username: "olena" });
    const ctx = createCtx({ text: "/crm_test_reminder" });
    const result = await handlers.handleCrmTestReminder(ctx);
    assert.equal(result.handled, true);
    assert.equal(ctx.telegram.sent.length, 1);
    assert.match(ctx.telegram.sent[0].text, /Нагадую/);
  });

  it("ignores /crm_test_week and /crm_test_reminder from non-testers", async () => {
    const { db, handlers } = setup({ flagOn: true, testers: ["999"] });
    seedRegisteredStudent(db, { id: "stu-1", telegramUserId: 111, username: "olena" });
    const week = createCtx({ text: "/crm_test_week" });
    const reminder = createCtx({ text: "/crm_test_reminder" });
    assert.equal((await handlers.handleCrmTestWeek(week)).handled, false);
    assert.equal((await handlers.handleCrmTestReminder(reminder)).handled, false);
    assert.equal(week.telegram.sent.length, 0);
    assert.equal(reminder.telegram.sent.length, 0);
    assert.equal(week.replies.length, 0);
  });
});

describe("tester wiring", () => {
  it("registers tester commands and keeps cron able to run for testers", () => {
    const studentBot = readFileSync(new URL("./crm-student-bot.js", import.meta.url), "utf8");
    const weekly = readFileSync(new URL("./crm-weekly-prompt.js", import.meta.url), "utf8");
    assert.equal(studentBot.includes("crm_test_week"), true);
    assert.equal(studentBot.includes("crm_test_reminder"), true);
    assert.equal(weekly.includes("collectCrmTesters") || weekly.includes("crm-testers"), true);
  });
});
