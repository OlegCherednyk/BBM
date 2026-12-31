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
import {
  MENU_BUTTONS,
  askBankHtml,
  askPhoneHtml,
  bankKeyboard,
  banksLabelFromPrefs,
  bookingConfirmHtml,
  cancelDoneHtml,
  cancelLateHtml,
  contactKeyboard,
  directionsHtml,
  directionsKeyboard,
  escapeHtml,
  formatMyWeekHtml,
  formatOfferHtml,
  formatPickHtml,
  formatScheduleHtml,
  formatWeeklyPromptHtml,
  greetingHtmlWithSite,
  htmlOptions,
  isMenuLabel,
  mainMenuKeyboard,
  myWeekKeyboard,
  pricesHtml,
  resolveMenuAction,
  scheduleKeyboard,
  sessionBankKey,
  settingsHtml,
  settingsKeyboard,
  thanksNameHtml,
  weeklyChoiceHtml,
  weeklyChoiceKeyboard,
  weeklyPromptKeyboard,
  welcomeBackHtml,
} from "./crm-student-copy.js";

export { MENU_BUTTONS, mainMenuKeyboard };

function isPrivate(ctx) {
  return ctx.chat?.type === "private";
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
      await replyHtml(ctx, "Спочатку натисни /start і поділися контактом.");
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

  async function replyHtml(ctx, text, extra = {}) {
    await ctx.reply(text, htmlOptions(extra));
  }

  async function editOrReply(ctx, text, extra = {}) {
    const payload = htmlOptions(extra);
    if (ctx.callbackQuery?.message && typeof ctx.editMessageText === "function") {
      try {
        await ctx.editMessageText(text, payload);
        return;
      } catch {
        // Telegram rejects identical edits; fall through to a new message.
      }
    }
    await ctx.reply(text, payload);
  }

  async function toast(ctx, text) {
    if (typeof ctx.answerCbQuery === "function") {
      await ctx.answerCbQuery(text);
    }
  }

  async function showMenu(ctx, text) {
    await replyHtml(ctx, text, { reply_markup: mainMenuKeyboard() });
  }

  async function upcoming(settings) {
    return listUpcomingSessions({
      supabase,
      now: now(),
      days: 14,
      onlineWeight: onlineWeightFromSettings(settings),
    });
  }

  async function filteredWeeklySessions(student, settings) {
    const sessions = await upcoming(settings);
    const prefs = student?.id ? await loadPreferences(supabase, student.id) : { banks: [], direction_ids: [] };
    const banks = prefs.banks?.length ? prefs.banks : ["right", "left"];
    const directions = prefs.direction_ids || [];
    return sessions.filter((session) => {
      if (!banks.includes(sessionBankKey(session))) return false;
      if (directions.length && session.lesson_type_id && !directions.includes(session.lesson_type_id)) {
        return false;
      }
      return true;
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
      await showMenu(ctx, welcomeBackHtml(student.display_name));
      if (payload.sessionId) {
        await offerSession(ctx, payload.sessionId, flag.settings);
      }
      return { handled: true };
    }
    st.step = "name";
    await replyHtml(ctx, greetingHtmlWithSite(siteUrl));
    return { handled: true };
  }

  async function offerSession(ctx, sessionId, settings) {
    const sessions = await upcoming(settings);
    const session = sessions.find((row) => row.id === sessionId);
    if (!session) {
      await replyHtml(ctx, "Цієї практики вже немає в найближчому розкладі.");
      return;
    }
    await replyHtml(ctx, formatOfferHtml(session), {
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
      await replyHtml(ctx, "Надішли, будь ласка, свій контакт кнопкою нижче.");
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
    await replyHtml(ctx, askBankHtml(), { reply_markup: bankKeyboard() });
    await showMenu(ctx, thanksNameHtml(student.display_name));
    if (st.sessionId) await offerSession(ctx, st.sessionId, flag.settings);
    return { handled: true };
  }

  async function showDirections(ctx, student, { edit = false } = {}) {
    const typesRes = await supabase.from("lesson_types").select("*");
    const prefs = student?.id ? await loadPreferences(supabase, student.id) : { direction_ids: [] };
    const selected = new Set(prefs.direction_ids || []);
    const types = typesRes.data || [];
    if (!types.length) return;
    const send = edit ? editOrReply : replyHtml;
    await send(ctx, directionsHtml(), {
      reply_markup: directionsKeyboard(types, [...selected]),
    });
  }

  async function showSchedule(ctx, settings, { page = 0, edit = false } = {}) {
    const sessions = await upcoming(settings);
    const send = edit ? editOrReply : replyHtml;
    await send(ctx, formatScheduleHtml(sessions, { page }), {
      reply_markup: sessions.length ? scheduleKeyboard(sessions, { page }) : undefined,
    });
  }

  async function loadMyWeek(student) {
    const { data: bookings } = await supabase
      .from("bookings")
      .select("*")
      .eq("student_id", student.id)
      .eq("status", "booked");
    const sessions = await listUpcomingSessions({ supabase, now: now(), days: 14 });
    const byId = new Map(sessions.map((row) => [row.id, row]));
    return (bookings || [])
      .map((booking) => ({ booking, session: byId.get(booking.session_id) }))
      .filter((row) => row.session);
  }

  async function showMyWeek(ctx, student, { page = 0, edit = false } = {}) {
    const mine = await loadMyWeek(student);
    const send = edit ? editOrReply : replyHtml;
    await send(ctx, formatMyWeekHtml(mine, { page }), {
      reply_markup: mine.length ? myWeekKeyboard(mine, { page }) : undefined,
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
    const text = describeSubscriptionForStudent({
      subscription,
      planName,
      bookings: bookings || [],
      today,
    });
    await replyHtml(ctx, text);
  }

  async function showPrices(ctx) {
    await replyHtml(ctx, pricesHtml());
  }

  async function showSettings(ctx, student, settings, { edit = false } = {}) {
    const prefs = await loadPreferences(supabase, student.id);
    const weeklyOn = prefs.weekly_request !== false;
    const send = edit ? editOrReply : replyHtml;
    await send(
      ctx,
      settingsHtml({
        banksLabel: banksLabelFromPrefs(prefs.banks),
        weeklyOn,
        inviteRight: textSetting(settings, "chat_invite_right", "посилання з’явиться пізніше"),
        inviteLeft: textSetting(settings, "chat_invite_left", "посилання з’явиться пізніше"),
      }),
      {
        reply_markup: settingsKeyboard({
          banks: prefs.banks || [],
          weeklyOn,
        }),
      },
    );
  }

  async function showWeeklyList(ctx, student, settings, { page = 0, kind = "weekly_request" } = {}) {
    const mine = await filteredWeeklySessions(student, settings);
    await editOrReply(ctx, formatWeeklyPromptHtml(mine, { kind, page }), {
      reply_markup: weeklyPromptKeyboard(mine, { page }),
    });
  }

  async function handleText(ctx) {
    const flag = await requireEnabled(ctx);
    if (!flag.enabled) return { handled: false };
    const text = String(ctx.message?.text || "").trim();
    if (!text || text.startsWith("/")) return { handled: false };
    const st = userState(ctx.from.id);
    const student = await currentStudent(ctx);

    if (st.step === "name" || (!isRegisteredStudent(student) && !isMenuLabel(text))) {
      if (!isRegisteredStudent(student) && st.step !== "contact") {
        st.name = text.slice(0, 80);
        st.step = "contact";
        await replyHtml(ctx, askPhoneHtml(), { reply_markup: contactKeyboard() });
        return { handled: true };
      }
    }

    if (!isRegisteredStudent(student)) {
      await replyHtml(ctx, "Спочатку натисни /start і поділися контактом.");
      return { handled: true };
    }

    const action = resolveMenuAction(text);
    if (action === "schedule") {
      await showSchedule(ctx, flag.settings);
      return { handled: true };
    }
    if (action === "week") {
      await showMyWeek(ctx, student);
      return { handled: true };
    }
    if (action === "subscription") {
      await showSubscription(ctx, student);
      return { handled: true };
    }
    if (action === "pay") {
      await showPrices(ctx);
      return { handled: true };
    }
    if (action === "settings") {
      await showSettings(ctx, student, flag.settings);
      return { handled: true };
    }
    if (action === "removed_teachers") {
      await showMenu(ctx, "Цю кнопку прибрано з меню. Обери дію нижче.");
      return { handled: true };
    }

    await showMenu(ctx, "Обери дію в меню.");
    return { handled: true };
  }

  async function pickFormat(ctx, session, student) {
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
    await editOrReply(ctx, formatPickHtml(session), {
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
      await editOrReply(ctx, `❌ ${escapeHtml(message)}`);
      return { ok: false, message };
    }
    const sessions = await upcoming(settings);
    const session = sessions.find((row) => row.id === sessionId) || { starts_at: now().toISOString() };
    const extra = format === "subscription" ? "Запис з абонемента збережено." : paymentStubText();
    await editOrReply(ctx, bookingConfirmHtml({ session, format, extra }));
    return { ok: true };
  }

  async function handleCallback(ctx) {
    const flag = await requireEnabled(ctx);
    if (!flag.enabled) return { handled: false };
    const data = String(ctx.callbackQuery?.data || "");
    if (!data.startsWith("crm:")) return { handled: false };
    const student = await currentStudent(ctx);
    if (!isRegisteredStudent(student) && !data.startsWith("crm:bank:")) {
      await toast(ctx, "Спочатку реєстрація");
      await replyHtml(ctx, "Спочатку заверши реєстрацію через /start.");
      return { handled: true };
    }

    if (data === "crm:noop") {
      await toast(ctx);
      return { handled: true };
    }

    if (data.startsWith("crm:spage:")) {
      await toast(ctx);
      await showSchedule(ctx, flag.settings, { page: Number(data.slice("crm:spage:".length)), edit: true });
      return { handled: true };
    }

    if (data.startsWith("crm:wepage:")) {
      await toast(ctx);
      await showMyWeek(ctx, student, { page: Number(data.slice("crm:wepage:".length)), edit: true });
      return { handled: true };
    }

    if (data.startsWith("crm:wpage:")) {
      await toast(ctx);
      await showWeeklyList(ctx, student, flag.settings, { page: Number(data.slice("crm:wpage:".length)) });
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
      await toast(ctx, "Берег збережено");
      await editOrReply(
        ctx,
        invite
          ? `📍 <b>Берег збережено</b>\n\nЧат берега:\n${escapeHtml(invite)}`
          : "📍 <b>Берег збережено</b>",
      );
      await showDirections(ctx, student);
      return { handled: true };
    }

    if (data.startsWith("crm:dir:")) {
      const prefs = await loadPreferences(supabase, student.id);
      const current = new Set(prefs.direction_ids || []);
      if (data === "crm:dir:done") {
        await toast(ctx, "Збережено");
        await editOrReply(ctx, "✅ <b>Напрями збережено</b>");
        return { handled: true };
      }
      const directionId = data.slice("crm:dir:".length);
      if (current.has(directionId)) current.delete(directionId);
      else current.add(directionId);
      await savePreferences(supabase, student.id, { direction_ids: [...current] });
      await toast(ctx, "Оновлено");
      await showDirections(ctx, student, { edit: true });
      return { handled: true };
    }

    if (data === "crm:weekly:toggle") {
      const prefs = await loadPreferences(supabase, student.id);
      await savePreferences(supabase, student.id, { weekly_request: prefs.weekly_request === false });
      await toast(ctx, "Збережено");
      await showSettings(ctx, student, flag.settings, { edit: true });
      return { handled: true };
    }

    if (data.startsWith("crm:book:")) {
      const sessionId = data.slice("crm:book:".length);
      const sessions = await upcoming(flag.settings);
      const session = sessions.find((row) => row.id === sessionId);
      if (!session) {
        await toast(ctx, "Недоступно");
        await editOrReply(ctx, "Цю практику вже не можна обрати.");
        return { handled: true };
      }
      await toast(ctx);
      await pickFormat(ctx, session, student);
      return { handled: true };
    }

    if (data.startsWith("crm:wpick:")) {
      const sessionId = data.slice("crm:wpick:".length);
      const sessions = await upcoming(flag.settings);
      const session = sessions.find((row) => row.id === sessionId);
      if (!session) {
        await toast(ctx, "Недоступно");
        await editOrReply(ctx, "Цю практику вже не можна обрати.");
        return { handled: true };
      }
      await toast(ctx);
      await editOrReply(ctx, weeklyChoiceHtml(session), {
        reply_markup: weeklyChoiceKeyboard(session),
      });
      return { handled: true };
    }

    const formatMatch = data.match(/^crm:fmt:([^:]+):(subscription|single|online)$/);
    if (formatMatch) {
      const result = await completeBooking(ctx, student, formatMatch[1], formatMatch[2], flag.settings);
      await toast(ctx, result.ok ? "Записано" : "Не вийшло");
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
      await toast(ctx, result.ok ? "Скасовано" : "Не вийшло");
      await editOrReply(ctx, result.ok ? cancelDoneHtml({ burned: true }) : "Не вдалося скасувати.");
      return { handled: true };
    }

    if (data.startsWith("crm:cancelno:")) {
      await toast(ctx, "Залишила запис");
      await showMyWeek(ctx, student, { edit: true });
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
        const sessions = await listUpcomingSessions({ supabase, now: now(), days: 14 });
        const session = sessions.find((row) => row.id === sessionId);
        await toast(ctx, "Потрібне підтвердження");
        await editOrReply(ctx, cancelLateHtml(session), {
          reply_markup: {
            inline_keyboard: [
              [{ text: "Так, скасувати", callback_data: `crm:cancelok:${sessionId}` }],
              [{ text: "Залишити запис", callback_data: `crm:cancelno:${sessionId}` }],
            ],
          },
        });
        return { handled: true };
      }
      await toast(ctx, result.ok ? "Скасовано" : "Не вийшло");
      await editOrReply(ctx, result.ok ? cancelDoneHtml({ burned: false }) : "Не вдалося скасувати.");
      return { handled: true };
    }

    const weekMatch = data.match(/^crm:week:([^:]+):(will|online|other|skip)$/);
    if (weekMatch) {
      const [, sessionId, action] = weekMatch;
      if (action === "skip") {
        await toast(ctx, "Пропускаємо");
        await editOrReply(ctx, "Добре, цього разу пропускаємо.");
        return { handled: true };
      }
      if (action === "other") {
        const sessions = await upcoming(flag.settings);
        const session = sessions.find((row) => row.id === sessionId);
        await toast(ctx);
        if (session) await pickFormat(ctx, session, student, flag.settings);
        return { handled: true };
      }
      if (action === "online") {
        const result = await completeBooking(ctx, student, sessionId, "online", flag.settings);
        await toast(ctx, result.ok ? "Записано" : "Не вийшло");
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
      const result = await completeBooking(ctx, student, sessionId, format, flag.settings);
      await toast(ctx, result.ok ? "Записано" : "Не вийшло");
      return { handled: true };
    }

    if (data === "crm:sameweek") {
      await repeatLastWeek(ctx, student, flag.settings);
      return { handled: true };
    }

    await toast(ctx);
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
    await toast(ctx, copied ? "Повторила записи" : "Немає записів");
    await editOrReply(
      ctx,
      copied
        ? `✅ <b>Повторила записи: ${copied}</b>`
        : "Минулого тижня записів для повтору немає.",
    );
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
