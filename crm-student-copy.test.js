import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BUTTON_MAX,
  MENU_BUTTONS,
  PAGE_SIZE,
  escapeHtml,
  bookingConfirmHtml,
  cancelLateHtml,
  formatMyWeekHtml,
  formatScheduleHtml,
  formatSessionButton,
  formatWeeklyPromptHtml,
  weeklyChoiceHtml,
  freeSpotsLabel,
  htmlOptions,
  mainMenuKeyboard,
  resolveMenuAction,
  scheduleKeyboard,
  weeklyPromptKeyboard,
} from "./crm-student-copy.js";

function session({
  id,
  startsAt,
  name = "Дбайливий flow",
  bank = "right",
  free = 3,
  capacity = 6,
  online = false,
} = {}) {
  return {
    id,
    starts_at: startsAt,
    free,
    capacity,
    lessonType: { name, online_allowed: online },
    slot: { river_bank: bank },
    place: { river_bank: bank === "left" ? "Лівий берег" : "Правий берег" },
  };
}

describe("escapeHtml", () => {
  it("escapes user and database text before HTML parse_mode", () => {
    assert.equal(escapeHtml(`Олена <script> & "Віка"`), "Олена &lt;script&gt; &amp; \"Віка\"");
  });
});

describe("freeSpotsLabel", () => {
  it("uses readable Ukrainian place counts", () => {
    assert.equal(freeSpotsLabel(0), "немає місць");
    assert.equal(freeSpotsLabel(1), "1 місце");
    assert.equal(freeSpotsLabel(3), "3 місця");
    assert.equal(freeSpotsLabel(5), "5 місць");
    assert.equal(freeSpotsLabel(4.5), "4.5 місця");
  });
});

describe("schedule copy", () => {
  const sessions = [
    session({ id: "s1", startsAt: "2027-01-04T16:00:00.000Z", free: 3 }),
    session({
      id: "s2",
      startsAt: "2027-01-04T17:00:00.000Z",
      name: "Стретчинг",
      free: 0,
      online: true,
    }),
    session({
      id: "s3",
      startsAt: "2027-01-05T07:00:00.000Z",
      name: "Пробуджуюча руханка",
      bank: "left",
      free: 1,
    }),
  ];

  it("groups practices by day with bold headers and escaped names", () => {
    const html = formatScheduleHtml(
      [
        ...sessions,
        session({
          id: "xss",
          startsAt: "2027-01-05T08:00:00.000Z",
          name: "Flow <b>hack</b>",
        }),
      ],
      { page: 0 },
    );
    assert.match(html, /<b>Розклад<\/b>/);
    assert.match(html, /<b>📅 Понеділок, 04\.01<\/b>/);
    assert.match(html, /<b>📅 Вівторок, 05\.01<\/b>/);
    assert.match(
      html,
      /🕒 <b>18:00<\/b>\n💃 Дбайливий flow\n📍 Правий берег\n👥 Вільно: 3 місця/,
    );
    assert.match(
      html,
      /🕒 <b>19:00<\/b>\n💃 Стретчинг\n📍 Правий берег\n💻 Можна онлайн\n👥 Вільно: немає місць/,
    );
    assert.match(html, /📍 Лівий берег/);
    assert.match(html, /👥 Вільно: 1 місце/);
    assert.match(html, /Flow &lt;b&gt;hack&lt;\/b&gt;/);
    assert.equal(html.includes(" · "), false);
    assert.equal(html.includes("<script>"), false);
  });

  it("keeps one short button per practice and paginates long lists", () => {
    const many = Array.from({ length: 14 }, (_, i) =>
      session({
        id: `id-${i}`,
        startsAt: `2027-01-${String(4 + (i % 10)).padStart(2, "0")}T16:00:00.000Z`,
        name: "Пробуджуюча руханка",
      }),
    );
    const keyboard = scheduleKeyboard(many, { page: 0, prefix: "crm:book" });
    const practiceButtons = keyboard.inline_keyboard
      .flat()
      .filter((btn) => String(btn.callback_data).startsWith("crm:book:"));
    assert.equal(practiceButtons.length, PAGE_SIZE);
    assert.ok(keyboard.inline_keyboard.length < 24);
    for (const btn of practiceButtons) {
      assert.ok(btn.text.length <= BUTTON_MAX, btn.text);
    }
    assert.ok(keyboard.inline_keyboard.flat().some((btn) => btn.callback_data === "crm:spage:1"));
    assert.equal(formatSessionButton(many[0]).length <= BUTTON_MAX, true);
  });
});

describe("weekly prompt copy", () => {
  it("uses a two-step keyboard: pick a practice, then choose a format", () => {
    const sessions = [
      session({ id: "s1", startsAt: "2027-01-04T16:00:00.000Z", online: true }),
      session({ id: "s2", startsAt: "2027-01-05T07:00:00.000Z", name: "Стретчинг" }),
    ];
    const html = formatWeeklyPromptHtml(sessions, { kind: "weekly_request" });
    assert.match(html, /тиждень/i);
    assert.match(html, /<b>📅 Понеділок, 04\.01<\/b>/);
    assert.match(html, /🕒 <b>18:00<\/b>/);
    assert.match(html, /💻 Можна онлайн/);
    assert.equal(html.includes(" · "), false);

    const keyboard = weeklyPromptKeyboard(sessions, { page: 0 });
    const labels = keyboard.inline_keyboard.flat().map((btn) => btn.text);
    assert.equal(labels.includes("Буду"), false);
    assert.equal(labels.includes("Не цього разу"), false);
    assert.ok(keyboard.inline_keyboard.flat().some((btn) => btn.callback_data === "crm:wpick:s1"));
    assert.ok(labels.includes("Як минулого тижня"));
    for (const row of keyboard.inline_keyboard) {
      assert.ok(row.length <= 2);
    }
  });
});

describe("menu", () => {
  it("uses a two-column emoji keyboard and still routes old labels", () => {
    const keyboard = mainMenuKeyboard();
    assert.equal(keyboard.resize_keyboard, true);
    assert.equal(keyboard.keyboard.length, 3);
    assert.deepEqual(
      keyboard.keyboard.map((row) => row.length),
      [2, 2, 1],
    );
    assert.deepEqual(keyboard.keyboard.flat().map((btn) => btn.text), MENU_BUTTONS);
    assert.equal(MENU_BUTTONS.includes("Написати педагогиням"), false);
    assert.equal(resolveMenuAction("Розклад"), "schedule");
    assert.equal(resolveMenuAction("🗓 Розклад"), "schedule");
    assert.equal(resolveMenuAction("Написати педагогиням"), "removed_teachers");
  });
});

describe("practice blocks", () => {
  const flow = session({ id: "s1", startsAt: "2027-01-04T16:00:00.000Z", free: 3 });
  const stretch = session({
    id: "s2",
    startsAt: "2027-01-04T17:00:00.000Z",
    name: "Стретчинг",
    free: 0,
    online: true,
  });

  it("uses the same stacked block in week, booking, cancel and weekly step 2", () => {
    const week = formatMyWeekHtml([
      { booking: { format: "subscription", payment_status: "not_required" }, session: flow },
    ]);
    const booking = bookingConfirmHtml({ session: flow, format: "single", extra: "" });
    const cancel = cancelLateHtml(flow);
    const choice = weeklyChoiceHtml(stretch);
    for (const html of [week, booking, cancel, choice]) {
      assert.match(html, /<b>📅 Понеділок, 04\.01<\/b>/);
      assert.equal(html.includes(" · "), false);
    }
    assert.match(week, /🕒 <b>18:00<\/b>\n💃 Дбайливий flow\n📍 Правий берег\n👥 Вільно: 3 місця/);
    assert.match(week, /Формат: абонемент/);
    assert.match(week, /Оплата: не потрібна/);
    assert.match(choice, /💻 Можна онлайн/);
    assert.match(choice, /👥 Вільно: немає місць/);
  });
});

describe("htmlOptions", () => {
  it("always sets Telegram HTML parse_mode", () => {
    assert.equal(htmlOptions().parse_mode, "HTML");
    assert.equal(htmlOptions({ reply_markup: { inline_keyboard: [] } }).parse_mode, "HTML");
  });
});
