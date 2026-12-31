import { DateTime } from "luxon";
import { parseStartParam } from "./crm-start-param.js";
import { readCrmFlag, textSetting } from "./crm-settings.js";
import {
  collectCrmTesters,
  isCrmTester,
  isCrmV2ActiveForUser,
  isTeacherTelegramUser,
} from "./crm-testers.js";
import { sendWeeklyPrompts } from "./crm-weekly-prompt.js";
import {
  bookPractice,
  cancelHoursFromSettings,
  cancelPracticeBooking,
  defaultBookingFormat,
  describeSubscriptionForStudent,
  onlineWeightFromSettings,
  paymentStubText,
  remainingForSubscription,
} from "./crm-booking.js";
import { KYIV_TZ, listUpcomingSessions } from "./crm-sessions.js";
import {
  findStudentByTelegram,
  isRegisteredStudent,
  loadActiveSubscription,
  loadPreferences,
  markBotStarted,
  registerOrLinkStudent,
  savePreferences,
} from "./crm-student-store.js";

export const MENU_BUTTONS = [
  "Мій тиждень",
  "Розклад",
  "Мій абонемент",
  "Оплатити",
  "Налаштування",
  "Написати педагогиням",
];

const DAY_SHORT = ["Нд", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

export function mainMenuKeyboard() {
  return {
    keyboard: [
      [{ text: MENU_BUTTONS[0] }, { text: MENU_BUTTONS[1] }],
      [{ text: MENU_BUTTONS[2] }, { text: MENU_BUTTONS[3] }],
      [{ text: MENU_BUTTONS[4] }, { text: MENU_BUTTONS[5] }],
    ],
    resize_keyboard: true,
  };
}

function contactKeyboard() {
  return {
    keyboard: [[{ text: "Поділитися контактом", request_contact: true }]],
    resize_keyboard: true,
    one_time_keyboard: true,
  };
}

function isPrivate(ctx) {
  return ctx.chat?.type === "private";
}

function formatSessionLine(session) {
  const starts = DateTime.fromISO(session.starts_at, { zone: "utc" }).setZone(KYIV_TZ);
  const day = DAY_SHORT[starts.weekday % 7];
  const time = starts.toFormat("HH:mm");
  const name = session.lessonType?.name || "Практика";
  const bank = session.slot?.river_bank === "left" || /лів/i.test(session.place?.river_bank || "")
    ? "лівий"
    : "правий";
  return `${day} ${starts.toFormat("dd.LL")} ${time} · ${name} · ${bank} · вільно ${session.free}/${session.capacity}`;
}

function sessionButtons(sessions) {
  return {
    inline_keyboard: sessions.slice(0, 20).map((session) => [
      {
        text: formatSessionLine(session),
        callback_data: `crm:book:${session.id}`,
      },
    ]),
  };
}

export function createStudentBotHandlers({
  supabase,
  env = process.env,
  now = () => new Date(),
  siteUrl = "https://mozok-tilo-ruh.kyiv.ua",
  state = new Map(),
} = {}) {
  async function flagState() {
    return readCrmFlag({ supabase, env });
  }

  async function requireEnabled(ctx) {
    if (!isPrivate(ctx) || !supabase) return { enabled: false };
    const flag = await flagState();
    const testers = collectCrmTesters({ env, settings: flag.settings });
    if (isCrmTester(ctx.from, testers)) {
      return { ...flag, enabled: true };
    }
    if (await isTeacherTelegramUser(supabase, ctx.from?.id)) {
      return { ...flag, enabled: false, teacher: true };
    }
    return {
      ...flag,
      enabled: isCrmV2ActiveForUser({ env, settings: flag.settings, user: ctx.from }),
    };
  }

  async function requireTester(ctx) {
    if (!isPrivate(ctx) || !supabase) return false;
    const flag = await flagState();
    return isCrmTester(ctx.from, collectCrmTesters({ env, settings: flag.settings }));
  }

  async function sendTesterPrompt(ctx, kind) {
    if (!(await requireTester(ctx))) return { handled: false };
    const student = await currentStudent(ctx);
    if (!isRegisteredStudent(student)) {
      await ctx.reply("Спочатку натисни /start і поділися контактом.");
      return { handled: true };
    }
    await sendWeeklyPrompts({
      supabase,
      telegram: ctx.telegram,
      now: now(),
      env,
      kind,
      onlyTelegramUserId: ctx.from.id,
      skipDedup: true,
    });
    return { handled: true };
  }

  async function handleCrmTestWeek(ctx) {
    return sendTesterPrompt(ctx, "weekly_request");
  }

  async function handleCrmTestReminder(ctx) {
    return sendTesterPrompt(ctx, "weekly_reminder");
  }

  function userState(userId) {
    const key = String(userId);
    if (!state.has(key)) state.set(key, {});
    return state.get(key);
  }

  async function currentStudent(ctx) {
    return findStudentByTelegram(supabase, ctx.from.id);
  }

  async function showMenu(ctx, text) {
    await ctx.reply(text, { reply_markup: mainMenuKeyboard() });
  }

  async function upcoming(settings) {
    return listUpcomingSessions({
      supabase,
      now: now(),
      days: 14,
      onlineWeight: onlineWeightFromSettings(settings),
    });
  }

  async function handleStart(ctx) {
    const flag = await requireEnabled(ctx);
    if (!flag.enabled) return { handled: false };
    const payload = parseStartParam(ctx.startPayload || String(ctx.message?.text || "").replace(/^\/start\s*/, ""));
    const st = userState(ctx.from.id);
    st.source = payload.source;
    st.sessionId = payload.sessionId;
    const student = await currentStudent(ctx);
    if (isRegisteredStudent(student)) {
      await markBotStarted(supabase, student, payload.source);
      await showMenu(ctx, `З поверненням, ${student.display_name}. Обери дію в меню.`);
      if (payload.sessionId) {
        await offerSession(ctx, payload.sessionId, flag.settings);
      }
      return { handled: true };
    }
    st.step = "name";
    await ctx.reply(
      [
        "Привіт, це бот мозок.тіло.рух від Віки й Даринки.",
        "Напиши, будь ласка, як тебе звати.",
        "",
        `Продовжуючи, ти погоджуєшся з політикою конфіденційності: ${siteUrl}/privacy`,
      ].join("\n"),
    );
    return { handled: true };
  }

  async function offerSession(ctx, sessionId, settings) {
    const sessions = await upcoming(settings);
    const session = sessions.find((row) => row.id === sessionId);
    if (!session) {
      await ctx.reply("Цієї практики вже немає в найближчому розкладі.");
      return;
    }
    await ctx.reply(`Записатися на:\n${formatSessionLine(session)}`, {
      reply_markup: {
        inline_keyboard: [[{ text: "Записатися", callback_data: `crm:book:${session.id}` }]],
      },
    });
  }

  async function handleContact(ctx) {
    const flag = await requireEnabled(ctx);
    if (!flag.enabled) return { handled: false };
    const contact = ctx.message?.contact;
    if (!contact) return { handled: false };
    if (contact.user_id && Number(contact.user_id) !== Number(ctx.from.id)) {
      await ctx.reply("Надішли, будь ласка, свій контакт кнопкою нижче.");
      return { handled: true };
    }
    const st = userState(ctx.from.id);
    const displayName =
      st.name ||
      [ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(" ").trim() ||
      "Учениця";
    const student = await registerOrLinkStudent({
      supabase,
      telegramUserId: ctx.from.id,
      telegramUsername: ctx.from.username || null,
      displayName,
      phone: contact.phone_number,
      source: st.source || null,
    });
    st.step = "bank";
    st.studentId = student.id;
    await ctx.reply("На якому березі тобі зручніше займатися?", {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "Правий", callback_data: "crm:bank:right" },
            { text: "Лівий", callback_data: "crm:bank:left" },
            { text: "Обидва", callback_data: "crm:bank:both" },
          ],
        ],
      },
    });
    await showMenu(ctx, `Дякую, ${student.display_name}. Можна одразу користуватися меню.`);
    if (st.sessionId) await offerSession(ctx, st.sessionId, flag.settings);
    return { handled: true };
  }

  async function showDirections(ctx, student) {
    const typesRes = await supabase.from("lesson_types").select("*");
    const prefs = student?.id ? await loadPreferences(supabase, student.id) : { direction_ids: [] };
    const selected = new Set(prefs.direction_ids || []);
    const types = typesRes.data || [];
    if (!types.length) return;
    await ctx.reply("Познач напрями, про які хочеш отримувати сповіщення. Порожній список = усі напрями.", {
      reply_markup: {
        inline_keyboard: [
          ...types.map((row) => [
            {
              text: `${selected.has(row.id) ? "✓ " : ""}${row.name}`,
              callback_data: `crm:dir:${row.id}`,
            },
          ]),
          [{ text: "Готово", callback_data: "crm:dir:done" }],
        ],
      },
    });
  }

  async function showSchedule(ctx, settings) {
    const sessions = await upcoming(settings);
    if (!sessions.length) {
      await ctx.reply("Найближчих практик у розкладі поки немає.");
      return;
    }
    const lines = sessions.map((session) => formatSessionLine(session));
    await ctx.reply(["Розклад на найближчі дні:", ...lines].join("\n"), {
      reply_markup: sessionButtons(sessions),
    });
  }

  async function showMyWeek(ctx, student) {
    const { data: bookings } = await supabase
      .from("bookings")
      .select("*")
      .eq("student_id", student.id)
      .eq("status", "booked");
    const sessions = await listUpcomingSessions({ supabase, now: now(), days: 14 });
    const byId = new Map(sessions.map((row) => [row.id, row]));
    const mine = (bookings || [])
      .map((booking) => ({ booking, session: byId.get(booking.session_id) }))
      .filter((row) => row.session);
    if (!mine.length) {
      await ctx.reply("На найближчі практики ти ще не записана. Відкрий «Розклад».");
      return;
    }
    const lines = mine.map(
      ({ booking, session }) =>
        `${formatSessionLine(session)}\nформат: ${booking.format}, оплата: ${booking.payment_status || "unpaid"}`,
    );
    await ctx.reply(["Твої записи:", ...lines].join("\n\n"), {
      reply_markup: {
        inline_keyboard: mine.map(({ session }) => [
          { text: `Скасувати ${formatSessionLine(session)}`, callback_data: `crm:cancel:${session.id}` },
        ]),
      },
    });
  }

  async function showSubscription(ctx, student) {
    const subscription = await loadActiveSubscription(supabase, student.id);
    const { data: bookings } = await supabase.from("bookings").select("*").eq("student_id", student.id);
    let planName = null;
    if (subscription?.plan_id) {
      const plan = await supabase
        .from("subscription_plans")
        .select("*")
        .eq("id", subscription.plan_id)
        .maybeSingle();
      planName = plan.data?.name || null;
    }
    const today = DateTime.fromJSDate(now(), { zone: KYIV_TZ }).toISODate();
    await ctx.reply(
      describeSubscriptionForStudent({
        subscription,
        planName,
        bookings: bookings || [],
        today,
      }),
    );
  }

  async function showPrices(ctx) {
    await ctx.reply(
      [
        "Ціни:",
        "разова 1 год — 550 грн",
        "сучасний танець — 650 грн",
        "онлайн — 300 грн",
        "абонемент 4 — 2000 грн",
        "абонемент 8 — 3600 грн",
        "абонемент 12 — 4800 грн",
        "безліміт — 6000 грн",
        "",
        paymentStubText(),
      ].join("\n"),
    );
  }

  async function showSettings(ctx, student, settings) {
    const prefs = await loadPreferences(supabase, student.id);
    const banks = (prefs.banks || []).join(", ") || "обидва";
    await ctx.reply(
      [
        "Налаштування",
        `Берег: ${banks}`,
        `Щотижневий запит: ${prefs.weekly_request === false ? "вимкнено" : "увімкнено"}`,
        `Чат правого берега: ${textSetting(settings, "chat_invite_right", "посилання з’явиться пізніше")}`,
        `Чат лівого берега: ${textSetting(settings, "chat_invite_left", "посилання з’явиться пізніше")}`,
      ].join("\n"),
      {
        reply_markup: {
          inline_keyboard: [
            [
              { text: "Правий", callback_data: "crm:bank:right" },
              { text: "Лівий", callback_data: "crm:bank:left" },
              { text: "Обидва", callback_data: "crm:bank:both" },
            ],
            [
              {
                text: prefs.weekly_request === false ? "Увімкнути запит у неділю" : "Вимкнути запит у неділю",
                callback_data: "crm:weekly:toggle",
              },
            ],
          ],
        },
      },
    );
  }

  async function handleText(ctx) {
    const flag = await requireEnabled(ctx);
    if (!flag.enabled) return { handled: false };
    const text = String(ctx.message?.text || "").trim();
    if (!text || text.startsWith("/")) return { handled: false };
    const st = userState(ctx.from.id);
    const student = await currentStudent(ctx);

    if (st.step === "name" || (!isRegisteredStudent(student) && !MENU_BUTTONS.includes(text))) {
      if (!isRegisteredStudent(student) && st.step !== "contact") {
        st.name = text.slice(0, 80);
        st.step = "contact";
        await ctx.reply("Поділися номером телефону кнопкою нижче.", {
          reply_markup: contactKeyboard(),
        });
        return { handled: true };
      }
    }

    if (!isRegisteredStudent(student)) {
      await ctx.reply("Спочатку натисни /start і поділися контактом.");
      return { handled: true };
    }

    if (st.step === "teacher_message") {
      st.step = null;
      const teachers = await supabase.from("teachers").select("id, name, chat_id");
      const targets = (teachers.data || []).filter((row) => row.chat_id);
      if (!targets.length) {
        await ctx.reply("Зараз не можу передати повідомлення педагогиням. Спробуй пізніше.");
        return { handled: true };
      }
      for (const teacher of targets) {
        await ctx.telegram.sendMessage(
          teacher.chat_id,
          `Повідомлення від ${student.display_name} (${student.phone}):\n${text}`,
        );
      }
      await showMenu(ctx, "Передала педагогиням.");
      return { handled: true };
    }

    if (text === "Розклад") {
      await showSchedule(ctx, flag.settings);
      return { handled: true };
    }
    if (text === "Мій тиждень") {
      await showMyWeek(ctx, student);
      return { handled: true };
    }
    if (text === "Мій абонемент") {
      await showSubscription(ctx, student);
      return { handled: true };
    }
    if (text === "Оплатити") {
      await showPrices(ctx);
      return { handled: true };
    }
    if (text === "Налаштування") {
      await showSettings(ctx, student, flag.settings);
      return { handled: true };
    }
    if (text === "Написати педагогиням") {
      st.step = "teacher_message";
      await ctx.reply("Напиши повідомлення — я перешлю його Вікі й Даринці.");
      return { handled: true };
    }

    await showMenu(ctx, "Обери дію в меню.");
    return { handled: true };
  }

  async function pickFormat(ctx, session, student, settings) {
    const subscription = await loadActiveSubscription(supabase, student.id);
    const { data: bookings } = await supabase.from("bookings").select("*").eq("student_id", student.id);
    const info = remainingForSubscription(subscription, bookings || []);
    const buttons = [];
    if (subscription && (info.unlimited || Number(info.remaining) > 0) && !info.expired) {
      buttons.push([{ text: "Абонемент", callback_data: `crm:fmt:${session.id}:subscription` }]);
    }
    buttons.push([{ text: "Разово", callback_data: `crm:fmt:${session.id}:single` }]);
    if (session.lessonType?.online_allowed) {
      buttons.push([{ text: "Онлайн", callback_data: `crm:fmt:${session.id}:online` }]);
    }
    await ctx.reply(`Формат для ${formatSessionLine(session)}`, {
      reply_markup: { inline_keyboard: buttons },
    });
  }

  async function completeBooking(ctx, student, sessionId, format, settings) {
    const subscription = await loadActiveSubscription(supabase, student.id);
    const result = await bookPractice({
      supabase,
      studentId: student.id,
      sessionId,
      format,
      subscriptionId: format === "subscription" ? subscription?.id || null : null,
      onlineWeight: onlineWeightFromSettings(settings),
      now: now(),
    });
    if (!result.ok) {
      const message =
        result.reason === "capacity"
          ? "Вільних місць уже немає."
          : result.reason === "already_booked"
            ? "Ти вже записана на цю практику."
            : "Не вдалося записатися.";
      await ctx.reply(message);
      return;
    }
    const extra =
      format === "subscription"
        ? "Запис з абонемента збережено."
        : paymentStubText();
    await ctx.reply(`Готово. ${extra}`);
  }

  async function handleCallback(ctx) {
    const flag = await requireEnabled(ctx);
    if (!flag.enabled) return { handled: false };
    const data = String(ctx.callbackQuery?.data || "");
    if (!data.startsWith("crm:")) return { handled: false };
    await ctx.answerCbQuery();
    const student = await currentStudent(ctx);
    if (!isRegisteredStudent(student) && !data.startsWith("crm:bank:")) {
      await ctx.reply("Спочатку заверши реєстрацію через /start.");
      return { handled: true };
    }

    if (data.startsWith("crm:bank:")) {
      const choice = data.slice("crm:bank:".length);
      const banks = choice === "both" ? ["right", "left"] : [choice];
      if (student?.id) await savePreferences(supabase, student.id, { banks });
      const invite =
        choice === "left"
          ? textSetting(flag.settings, "chat_invite_left")
          : choice === "right"
            ? textSetting(flag.settings, "chat_invite_right")
            : [textSetting(flag.settings, "chat_invite_right"), textSetting(flag.settings, "chat_invite_left")]
                .filter(Boolean)
                .join("\n");
      await ctx.reply(invite ? `Чат берега:\n${invite}` : "Берег збережено.");
      await showDirections(ctx, student);
      return { handled: true };
    }

    if (data.startsWith("crm:dir:")) {
      const prefs = await loadPreferences(supabase, student.id);
      const current = new Set(prefs.direction_ids || []);
      if (data === "crm:dir:done") {
        await ctx.reply("Напрями для сповіщень збережено.");
        return { handled: true };
      }
      const directionId = data.slice("crm:dir:".length);
      if (current.has(directionId)) current.delete(directionId);
      else current.add(directionId);
      await savePreferences(supabase, student.id, { direction_ids: [...current] });
      await showDirections(ctx, student);
      return { handled: true };
    }

    if (data === "crm:weekly:toggle") {
      const prefs = await loadPreferences(supabase, student.id);
      await savePreferences(supabase, student.id, { weekly_request: prefs.weekly_request === false });
      await ctx.reply("Налаштування збережено.");
      return { handled: true };
    }

    if (data.startsWith("crm:book:")) {
      const sessionId = data.slice("crm:book:".length);
      const sessions = await upcoming(flag.settings);
      const session = sessions.find((row) => row.id === sessionId);
      if (!session) {
        await ctx.reply("Цю практику вже не можна обрати.");
        return { handled: true };
      }
      await pickFormat(ctx, session, student, flag.settings);
      return { handled: true };
    }

    const formatMatch = data.match(/^crm:fmt:([^:]+):(subscription|single|online)$/);
    if (formatMatch) {
      await completeBooking(ctx, student, formatMatch[1], formatMatch[2], flag.settings);
      return { handled: true };
    }

    if (data.startsWith("crm:cancelok:")) {
      const sessionId = data.slice("crm:cancelok:".length);
      const result = await cancelPracticeBooking({
        supabase,
        studentId: student.id,
        sessionId,
        cancelledAt: now(),
        confirmLate: true,
        cancelHours: cancelHoursFromSettings(flag.settings),
      });
      await ctx.reply(result.ok ? "Запис скасовано. Практика списалася, бо до початку менше доби." : "Не вдалося скасувати.");
      return { handled: true };
    }

    if (data.startsWith("crm:cancel:")) {
      const sessionId = data.slice("crm:cancel:".length);
      const result = await cancelPracticeBooking({
        supabase,
        studentId: student.id,
        sessionId,
        cancelledAt: now(),
        confirmLate: false,
        cancelHours: cancelHoursFromSettings(flag.settings),
      });
      if (result.reason === "late_needs_confirm") {
        await ctx.reply("До практики менше доби, вона спишеться. Підтвердити скасування?", {
          reply_markup: {
            inline_keyboard: [[{ text: "Так, скасувати", callback_data: `crm:cancelok:${sessionId}` }]],
          },
        });
        return { handled: true };
      }
      await ctx.reply(result.ok ? "Запис скасовано без списання." : "Не вдалося скасувати.");
      return { handled: true };
    }

    const weekMatch = data.match(/^crm:week:([^:]+):(will|online|other|skip)$/);
    if (weekMatch) {
      const [, sessionId, action] = weekMatch;
      if (action === "skip") {
        await ctx.reply("Добре, цього разу пропускаємо.");
        return { handled: true };
      }
      if (action === "other") {
        const sessions = await upcoming(flag.settings);
        const session = sessions.find((row) => row.id === sessionId);
        if (session) await pickFormat(ctx, session, student, flag.settings);
        return { handled: true };
      }
      if (action === "online") {
        await completeBooking(ctx, student, sessionId, "online", flag.settings);
        return { handled: true };
      }
      const subscription = await loadActiveSubscription(supabase, student.id);
      const { data: bookings } = await supabase.from("bookings").select("*").eq("student_id", student.id);
      const info = remainingForSubscription(subscription, bookings || []);
      const format = defaultBookingFormat({
        subscription: subscription
          ? {
              status: subscription.status,
              remaining: info.remaining,
              isUnlimited: info.unlimited,
              expired: info.expired,
            }
          : null,
      });
      await completeBooking(ctx, student, sessionId, format, flag.settings);
      return { handled: true };
    }

    if (data === "crm:sameweek") {
      await repeatLastWeek(ctx, student, flag.settings);
      return { handled: true };
    }

    return { handled: true };
  }

  async function repeatLastWeek(ctx, student, settings) {
    const sessions = await upcoming(settings);
    const { data: bookings } = await supabase.from("bookings").select("*").eq("student_id", student.id);
    const { data: allSessions } = await supabase.from("practice_sessions").select("*");
    const sessionsById = new Map((allSessions || []).map((row) => [row.id, row]));
    const previous = (bookings || []).filter((row) => row.status === "booked" || row.status === "attended");
    let copied = 0;
    for (const session of sessions) {
      const match = previous.find((booking) => {
        const oldSession = sessionsById.get(booking.session_id);
        if (!oldSession || !session.schedule_slot_id) return false;
        if (oldSession.schedule_slot_id !== session.schedule_slot_id) return false;
        const delta = new Date(session.starts_at).getTime() - new Date(oldSession.starts_at).getTime();
        return delta > 0 && delta <= 8 * 24 * 60 * 60 * 1000;
      });
      if (!match) continue;
      const result = await bookPractice({
        supabase,
        studentId: student.id,
        sessionId: session.id,
        format: match.format,
        subscriptionId: match.subscription_id,
        onlineWeight: onlineWeightFromSettings(settings),
        now: now(),
      });
      if (result.ok) copied += 1;
    }
    await ctx.reply(copied ? `Повторила записи: ${copied}.` : "Минулого тижня записів для повтору немає.");
  }

  return {
    handleStart,
    handleText,
    handleContact,
    handleCallback,
    handleCrmTestWeek,
    handleCrmTestReminder,
    flagState,
  };
}

export function registerCrmStudentBot(bot, deps) {
  if (!bot) return;
  const handlers = createStudentBotHandlers(deps);

  bot.start(async (ctx, next) => {
    const result = await handlers.handleStart(ctx);
    if (!result.handled) return next();
  });

  bot.command("crm_test_week", async (ctx, next) => {
    const result = await handlers.handleCrmTestWeek(ctx);
    if (!result.handled) return next();
  });

  bot.command("crm_test_reminder", async (ctx, next) => {
    const result = await handlers.handleCrmTestReminder(ctx);
    if (!result.handled) return next();
  });

  bot.on("contact", async (ctx, next) => {
    const result = await handlers.handleContact(ctx);
    if (!result.handled) return next();
  });

  bot.on("callback_query", async (ctx, next) => {
    const data = String(ctx.callbackQuery?.data || "");
    if (!data.startsWith("crm:")) return next();
    const result = await handlers.handleCallback(ctx);
    if (!result.handled) return next();
  });

  bot.on("text", async (ctx, next) => {
    const result = await handlers.handleText(ctx);
    if (!result.handled) return next();
  });
}
