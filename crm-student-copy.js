import { DateTime } from "luxon";
import { KYIV_TZ } from "./crm-sessions.js";

export const PAGE_SIZE = 6;
export const BUTTON_MAX = 25;

export const MENU = {
  week: "📅 Мій тиждень",
  schedule: "🗓 Розклад",
  subscription: "💳 Мій абонемент",
  pay: "💰 Оплатити",
  settings: "⚙️ Налаштування",
};

export const MENU_BUTTONS = [
  MENU.week,
  MENU.schedule,
  MENU.subscription,
  MENU.pay,
  MENU.settings,
];

const MENU_ALIASES = {
  [MENU.week]: "week",
  "Мій тиждень": "week",
  [MENU.schedule]: "schedule",
  Розклад: "schedule",
  [MENU.subscription]: "subscription",
  "Мій абонемент": "subscription",
  [MENU.pay]: "pay",
  Оплатити: "pay",
  [MENU.settings]: "settings",
  "Налаштування": "settings",
  "Написати педагогиням": "removed_teachers",
};

const DAY_SHORT = ["Нд", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
const DAY_FULL = ["Неділя", "Понеділок", "Вівторок", "Середа", "Четвер", "П'ятниця", "Субота"];

const FORMAT_LABELS = {
  subscription: "абонемент",
  single: "разово",
  online: "онлайн",
};

const PAYMENT_LABELS = {
  unpaid: "не оплачено",
  not_required: "не потрібна",
  paid: "оплачено",
};

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export function htmlOptions(extra = {}) {
  return { parse_mode: "HTML", ...extra };
}

export function resolveMenuAction(text) {
  return MENU_ALIASES[String(text || "").trim()] || null;
}

export function isMenuLabel(text) {
  return Boolean(resolveMenuAction(text));
}

export function mainMenuKeyboard() {
  return {
    keyboard: [
      [{ text: MENU.week }, { text: MENU.schedule }],
      [{ text: MENU.subscription }, { text: MENU.pay }],
      [{ text: MENU.settings }],
    ],
    resize_keyboard: true,
  };
}

export function contactKeyboard() {
  return {
    keyboard: [[{ text: "📱 Поділитися контактом", request_contact: true }]],
    resize_keyboard: true,
    one_time_keyboard: true,
  };
}

export function sessionStart(session) {
  return DateTime.fromISO(session.starts_at, { zone: "utc" }).setZone(KYIV_TZ);
}

export function sessionBankKey(session) {
  if (session.slot?.river_bank) return session.slot.river_bank;
  const raw = `${session.place?.river_bank || ""}`.toLowerCase();
  return raw.includes("лів") ? "left" : "right";
}

export function sessionBankLabel(session) {
  return sessionBankKey(session) === "left" ? "Лівий берег" : "Правий берег";
}

export function sessionDayKey(session) {
  return sessionStart(session).toISODate();
}

export function sessionDayHeader(session) {
  const starts = sessionStart(session);
  return `<b>📅 ${DAY_FULL[starts.weekday % 7]}, ${starts.toFormat("dd.LL")}</b>`;
}

export function sessionDayShort(session) {
  const starts = sessionStart(session);
  return `${DAY_SHORT[starts.weekday % 7]} ${starts.toFormat("dd.LL")}`;
}

export function freeSpotsLabel(free) {
  const n = Number(free);
  if (!Number.isFinite(n) || n <= 0) return "немає місць";
  const rounded = Math.round(n * 10) / 10;
  if (!Number.isInteger(rounded)) return `${rounded} місця`;
  const mod10 = rounded % 10;
  const mod100 = rounded % 100;
  if (mod10 === 1 && mod100 !== 11) return `${rounded} місце`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${rounded} місця`;
  return `${rounded} місць`;
}

export function formatPracticeBlockHtml(session) {
  const starts = sessionStart(session);
  const lines = [
    `🕒 <b>${starts.toFormat("HH:mm")}</b>`,
    `💃 ${escapeHtml(session.lessonType?.name || "Практика")}`,
    `📍 ${sessionBankLabel(session)}`,
  ];
  if (session.lessonType?.online_allowed) lines.push("💻 Можна онлайн");
  lines.push(`👥 Вільно: ${freeSpotsLabel(session.free)}`);
  return lines.join("\n");
}

export function formatSessionLineHtml(session) {
  return formatPracticeBlockHtml(session);
}

export function formatSessionTitleHtml(session) {
  return [sessionDayHeader(session), "", formatPracticeBlockHtml(session)].join("\n");
}

function truncateButton(text) {
  const value = String(text || "");
  if (value.length <= BUTTON_MAX) return value;
  return `${value.slice(0, BUTTON_MAX - 1)}…`;
}

export function formatSessionButton(session) {
  const starts = sessionStart(session);
  const day = DAY_SHORT[starts.weekday % 7];
  const time = starts.toFormat("HH:mm");
  const name = session.lessonType?.name || "Практика";
  return truncateButton(`${day} ${time} ${name}`);
}

export function paginate(items, page = 0, pageSize = PAGE_SIZE) {
  const list = items || [];
  const pages = Math.max(1, Math.ceil(list.length / pageSize) || 1);
  const safePage = Math.min(Math.max(0, Number(page) || 0), pages - 1);
  const start = safePage * pageSize;
  return {
    page: safePage,
    pages,
    items: list.slice(start, start + pageSize),
  };
}

export function groupSessionsByDay(sessions) {
  const groups = [];
  const index = new Map();
  for (const session of sessions || []) {
    const key = sessionDayKey(session);
    if (!index.has(key)) {
      const group = { key, header: sessionDayHeader(session), sessions: [] };
      index.set(key, group);
      groups.push(group);
    }
    index.get(key).sessions.push(session);
  }
  return groups;
}

function groupedSessionLines(sessions) {
  const blocks = [];
  const groups = groupSessionsByDay(sessions);
  groups.forEach((group, groupIndex) => {
    if (groupIndex > 0) blocks.push("");
    blocks.push(group.header);
    for (const session of group.sessions) {
      blocks.push("");
      blocks.push(formatPracticeBlockHtml(session));
    }
  });
  return blocks;
}

function paginationRow(page, pages, prefix) {
  if (pages <= 1) return [];
  const row = [];
  if (page > 0) row.push({ text: "← Назад", callback_data: `${prefix}:${page - 1}` });
  row.push({ text: `${page + 1}/${pages}`, callback_data: "crm:noop" });
  if (page < pages - 1) row.push({ text: "Далі →", callback_data: `${prefix}:${page + 1}` });
  return [row];
}

export function formatScheduleHtml(sessions, { page = 0, title = "Розклад" } = {}) {
  if (!sessions?.length) {
    return `🗓 <b>${escapeHtml(title)}</b>\n\nНайближчих практик у розкладі поки немає.`;
  }
  const slice = paginate(sessions, page);
  return [
    `🗓 <b>${escapeHtml(title)}</b>`,
    "",
    "Обери практику кнопкою нижче.",
    "",
    ...groupedSessionLines(slice.items),
  ].join("\n");
}

export function scheduleKeyboard(sessions, { page = 0, prefix = "crm:book", pagePrefix = "crm:spage" } = {}) {
  const slice = paginate(sessions, page);
  const rows = slice.items.map((session) => [
    { text: formatSessionButton(session), callback_data: `${prefix}:${session.id}` },
  ]);
  rows.push(...paginationRow(slice.page, slice.pages, pagePrefix));
  return { inline_keyboard: rows };
}

export function formatMyWeekHtml(rows, { page = 0 } = {}) {
  if (!rows?.length) {
    return "📅 <b>Мій тиждень</b>\n\nНа найближчі практики ти ще не записана.\nВідкрий «Розклад», щоб обрати зручний час.";
  }
  const slice = paginate(rows, page);
  const blocks = ["📅 <b>Мій тиждень</b>", ""];
  const groups = groupSessionsByDay(slice.items.map((row) => row.session));
  groups.forEach((group, groupIndex) => {
    if (groupIndex > 0) blocks.push("");
    blocks.push(group.header);
    for (const session of group.sessions) {
      const row = slice.items.find((item) => item.session.id === session.id);
      const format = FORMAT_LABELS[row?.booking?.format] || escapeHtml(row?.booking?.format || "разово");
      const payment =
        PAYMENT_LABELS[row?.booking?.payment_status] ||
        escapeHtml(row?.booking?.payment_status || "не оплачено");
      blocks.push("");
      blocks.push(formatPracticeBlockHtml(session));
      blocks.push(`Формат: ${format}`);
      blocks.push(`Оплата: ${payment}`);
    }
  });
  return blocks.join("\n");
}

export function myWeekKeyboard(rows, { page = 0 } = {}) {
  const slice = paginate(rows, page);
  const buttons = slice.items.map(({ session }) => [
    {
      text: truncateButton(`Скасувати ${sessionStart(session).toFormat("HH:mm")}`),
      callback_data: `crm:cancel:${session.id}`,
    },
  ]);
  buttons.push(...paginationRow(slice.page, slice.pages, "crm:wepage"));
  return { inline_keyboard: buttons };
}

export function formatWeeklyPromptHtml(sessions, { kind = "weekly_request", page = 0 } = {}) {
  const heading =
    kind === "weekly_reminder"
      ? "🔔 <b>Нагадую про тиждень</b>"
      : "🌿 <b>Розклад на тиждень</b>";
  if (!sessions?.length) {
    return `${heading}\n\nНаступного тижня практик за твоїми налаштуваннями немає.`;
  }
  const slice = paginate(sessions, page);
  return [
    heading,
    "",
    "Обери практику, потім формат: буду, онлайн чи інший варіант.",
    "",
    ...groupedSessionLines(slice.items),
  ].join("\n");
}

export function weeklyPromptKeyboard(sessions, { page = 0 } = {}) {
  const slice = paginate(sessions, page);
  const rows = slice.items.map((session) => [
    { text: formatSessionButton(session), callback_data: `crm:wpick:${session.id}` },
  ]);
  rows.push(...paginationRow(slice.page, slice.pages, "crm:wpage"));
  rows.push([{ text: "Як минулого тижня", callback_data: "crm:sameweek" }]);
  return { inline_keyboard: rows };
}

export function weeklyChoiceHtml(session) {
  return [
    "🌿 <b>Як будеш на практиці?</b>",
    "",
    formatSessionTitleHtml(session),
  ].join("\n");
}

export function weeklyChoiceKeyboard(session) {
  const rows = [[{ text: "✅ Буду", callback_data: `crm:week:${session.id}:will` }]];
  if (session.lessonType?.online_allowed) {
    rows.push([{ text: "💻 Онлайн", callback_data: `crm:week:${session.id}:online` }]);
  }
  rows.push([{ text: "🎛 Інший формат", callback_data: `crm:week:${session.id}:other` }]);
  rows.push([{ text: "Не цього разу", callback_data: `crm:week:${session.id}:skip` }]);
  rows.push([{ text: "← До списку", callback_data: "crm:wpage:0" }]);
  return { inline_keyboard: rows };
}

export function formatOfferHtml(session) {
  return ["🗓 <b>Записатися на практику?</b>", "", formatSessionTitleHtml(session)].join("\n");
}

export function formatPickHtml(session) {
  return ["🎛 <b>Формат практики</b>", "", formatSessionTitleHtml(session)].join("\n");
}

export function bookingConfirmHtml({ session, format, extra }) {
  const formatLabel = FORMAT_LABELS[format] || escapeHtml(format);
  return [
    "✅ <b>Запис збережено</b>",
    "",
    formatSessionTitleHtml(session),
    "",
    `Формат: ${formatLabel}`,
    extra ? `\n${extra}` : "",
  ]
    .filter((line, index, arr) => !(line === "" && arr[index - 1] === ""))
    .join("\n")
    .trim();
}

export function cancelLateHtml(session) {
  return [
    "⚠️ <b>До практики менше доби</b>",
    "",
    session ? formatSessionTitleHtml(session) : "",
    "",
    "Якщо скасуєш зараз, практика спишеться.",
    "Підтвердити скасування?",
  ]
    .filter((line, index, arr) => line !== "" || arr[index - 1] !== "")
    .join("\n")
    .trim();
}

export function cancelDoneHtml({ burned }) {
  return burned
    ? "❌ <b>Запис скасовано</b>\n\nПрактика списалася, бо до початку менше доби."
    : "✅ <b>Запис скасовано</b>\n\nМісце звільнилося, практика не списалася.";
}

export function paymentStubHtml() {
  return [
    "💳 <b>Оплата скоро</b>",
    "",
    "Поки що можна оплатити в студії.",
    "Педагогиня позначить оплату пізніше.",
  ].join("\n");
}

export function pricesHtml() {
  return [
    "💰 <b>Оплата</b>",
    "",
    "Разова 1 год — 550 грн",
    "Сучасний танець — 650 грн",
    "Онлайн — 300 грн",
    "Абонемент 4 — 2000 грн",
    "Абонемент 8 — 3600 грн",
    "Абонемент 12 — 4800 грн",
    "Безліміт — 6000 грн",
    "",
    paymentStubHtml(),
  ].join("\n");
}

export function greetingHtmlWithSite(siteUrl) {
  const url = escapeHtml(siteUrl || "https://mozok-tilo-ruh.kyiv.ua");
  return [
    "🌿 <b>Привіт</b>",
    "",
    "Це бот <b>мозок.тіло.рух</b> від Віки й Даринки.",
    "Напиши, будь ласка, як тебе звати.",
    "",
    `Продовжуючи, ти погоджуєшся з <a href="${url}/privacy">політикою конфіденційності</a>.`,
  ].join("\n");
}

export function welcomeBackHtml(name) {
  return `🌿 <b>З поверненням, ${escapeHtml(name)}</b>\n\nОбери дію в меню.`;
}

export function thanksNameHtml(name) {
  return `✅ <b>Дякую, ${escapeHtml(name)}</b>\n\nМожна одразу користуватися меню.`;
}

export function askPhoneHtml() {
  return "📱 <b>Номер телефону</b>\n\nПоділися контактом кнопкою нижче.";
}

export function askBankHtml() {
  return "📍 <b>Берег</b>\n\nНа якому березі тобі зручніше займатися?";
}

export function bankKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: "Правий", callback_data: "crm:bank:right" },
        { text: "Лівий", callback_data: "crm:bank:left" },
        { text: "Обидва", callback_data: "crm:bank:both" },
      ],
    ],
  };
}

export function settingsHtml({ banksLabel, weeklyOn, inviteRight, inviteLeft }) {
  return [
    "⚙️ <b>Налаштування</b>",
    "",
    `📍 Берег: ${escapeHtml(banksLabel)}`,
    `🔔 Щотижневий запит: ${weeklyOn ? "увімкнено" : "вимкнено"}`,
    "",
    "💬 <b>Чати берегів</b>",
    `Правий: ${escapeHtml(inviteRight)}`,
    `Лівий: ${escapeHtml(inviteLeft)}`,
  ].join("\n");
}

export function settingsKeyboard({ banks, weeklyOn }) {
  const selected = new Set(banks || []);
  const both = selected.has("right") && selected.has("left");
  const mark = (on) => (on ? "✅" : "⬜");
  return {
    inline_keyboard: [
      [
        { text: `${mark(!both && selected.has("right"))} Правий`, callback_data: "crm:bank:right" },
        { text: `${mark(!both && selected.has("left"))} Лівий`, callback_data: "crm:bank:left" },
        { text: `${mark(both || selected.size === 0)} Обидва`, callback_data: "crm:bank:both" },
      ],
      [
        {
          text: weeklyOn ? "✅ Запит у неділю" : "⬜ Запит у неділю",
          callback_data: "crm:weekly:toggle",
        },
      ],
    ],
  };
}

export function directionsHtml() {
  return "🔔 <b>Напрями</b>\n\nПознач, про що хочеш отримувати сповіщення.\nПорожній список означає всі напрями.";
}

export function directionsKeyboard(types, selectedIds) {
  const selected = new Set(selectedIds || []);
  return {
    inline_keyboard: [
      ...(types || []).map((row) => [
        {
          text: `${selected.has(row.id) ? "✅" : "⬜"} ${row.name}`.slice(0, 64),
          callback_data: `crm:dir:${row.id}`,
        },
      ]),
      [{ text: "Готово", callback_data: "crm:dir:done" }],
    ],
  };
}

export function banksLabelFromPrefs(banks) {
  const list = banks || [];
  if (!list.length || (list.includes("right") && list.includes("left"))) return "обидва";
  if (list.includes("left")) return "лівий";
  if (list.includes("right")) return "правий";
  return "обидва";
}

export function formatDateUk(isoDate) {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(isoDate))) return escapeHtml(isoDate || "");
  const dt = DateTime.fromISO(String(isoDate), { zone: KYIV_TZ });
  return dt.isValid ? dt.toFormat("dd.LL.yyyy") : escapeHtml(isoDate);
}
