import { createLaunchToken } from "./crm-webapp-auth.js";
import { readCrmFlag } from "./crm-settings.js";
import {
  collectCrmTesters,
  isCrmTester,
  isCrmV2ActiveForUser,
  isTeacherTelegramUser,
} from "./crm-testers.js";

export const APP_MENU_BUTTON_TEXT = "ЗАСТОСУНОК";
export const APP_MENU_BUTTON_ALIASES = [
  APP_MENU_BUTTON_TEXT,
  "Застосунок",
  "📱 Відкрити застосунок",
  "Відкрити застосунок",
];
export const STUDENT_BOT_COMMANDS = [
  { command: "start", description: "Почати" },
  { command: "app", description: "Застосунок" },
];

const appliedMenu = new Map();
const appliedCommands = new Map();

export function studentAppUrl(siteUrl, screen, launchToken) {
  const origin = String(siteUrl || "https://mozok-tilo-ruh.kyiv.ua").replace(/\/$/, "");
  const url = new URL(`${origin}/app`);
  if (screen) url.searchParams.set("screen", screen);
  if (launchToken) url.searchParams.set("launch", launchToken);
  return url.toString();
}

export function openAppInlineKeyboard(siteUrl, { screen } = {}) {
  return {
    inline_keyboard: [
      [
        {
          text: APP_MENU_BUTTON_TEXT,
          web_app: { url: studentAppUrl(siteUrl, screen) },
        },
      ],
    ],
  };
}

export function studentAppReplyKeyboard(siteUrl, { userId, botToken, nowMs = Date.now() } = {}) {
  const launchToken = userId && botToken ? createLaunchToken({ userId, botToken, nowMs }) : "";
  return {
    keyboard: [
      [
        {
          text: APP_MENU_BUTTON_TEXT,
          web_app: { url: studentAppUrl(siteUrl, null, launchToken) },
        },
      ],
    ],
    is_persistent: true,
    resize_keyboard: true,
  };
}

function logTelegramError(method, chatId, error) {
  console.error(
    `[crm-app] ${method} failed for chat ${chatId}:`,
    error?.description || error?.message || error,
  );
}

export async function applyStudentMenuButton(telegram, { chatId, enabled, siteUrl }) {
  if (!telegram?.setChatMenuButton || chatId == null) return;
  const key = String(chatId);
  const next = enabled ? `web_app:${APP_MENU_BUTTON_TEXT}` : "default";
  if (appliedMenu.get(key) === next) return;
  const menuButton = enabled
    ? {
        type: "web_app",
        text: APP_MENU_BUTTON_TEXT,
        web_app: { url: studentAppUrl(siteUrl) },
      }
    : { type: "commands" };
  try {
    await telegram.setChatMenuButton({ chatId, menuButton });
    appliedMenu.set(key, next);
  } catch (error) {
    logTelegramError("setChatMenuButton", chatId, error);
  }
}

export async function applyStudentBotCommands(telegram, { chatId, enabled }) {
  if (chatId == null) return;
  const key = String(chatId);
  const next = enabled ? "student" : "default";
  if (appliedCommands.get(key) === next) return;
  const scope = { type: "chat", chat_id: chatId };
  try {
    if (enabled) {
      if (!telegram?.setMyCommands) return;
      await telegram.setMyCommands(STUDENT_BOT_COMMANDS, { scope });
    } else {
      if (!telegram?.deleteMyCommands) return;
      await telegram.deleteMyCommands({ scope });
    }
    appliedCommands.set(key, next);
  } catch (error) {
    logTelegramError(enabled ? "setMyCommands" : "deleteMyCommands", chatId, error);
  }
}

export async function applyDefaultMenuButton(telegram, { siteUrl } = {}) {
  if (!telegram?.setChatMenuButton) return;
  try {
    await telegram.setChatMenuButton({
      menuButton: {
        type: "web_app",
        text: APP_MENU_BUTTON_TEXT,
        web_app: { url: studentAppUrl(siteUrl) },
      },
    });
  } catch (error) {
    logTelegramError("setChatMenuButton", "default", error);
  }
}

export async function ensureStudentChatUi(telegram, { chatId, enabled, siteUrl }) {
  await applyStudentMenuButton(telegram, { chatId, enabled, siteUrl });
  await applyStudentBotCommands(telegram, { chatId, enabled });
}

export async function refreshStudentMenuButtons({ supabase, telegram, env = process.env, siteUrl } = {}) {
  await applyDefaultMenuButton(telegram, { siteUrl });
  if (!supabase || !telegram) return { updated: 0 };
  const { data } = await supabase.from("students").select("telegram_user_id, telegram_username");
  let updated = 0;
  for (const student of data || []) {
    if (!student?.telegram_user_id) continue;
    const user = {
      id: student.telegram_user_id,
      username: student.telegram_username || "",
    };
    const enabled = await isStudentAppEnabled({ supabase, env, user });
    if (!enabled) continue;
    await applyStudentMenuButton(telegram, {
      chatId: student.telegram_user_id,
      enabled: true,
      siteUrl,
    });
    updated += 1;
  }
  return { updated };
}

export async function isStudentAppEnabled({ supabase, env = process.env, user } = {}) {
  if (!supabase || !user) return false;
  const flag = await readCrmFlag({ supabase, env });
  const testers = collectCrmTesters({ env, settings: flag.settings });
  if (isCrmTester(user, testers)) return true;
  if (await isTeacherTelegramUser(supabase, user.id)) return false;
  return isCrmV2ActiveForUser({ env, settings: flag.settings, user });
}

export function registerCrmWebAppBot(bot, { supabase, env = process.env, siteUrl, botToken = "" } = {}) {
  if (!bot) return;

  bot.use(async (ctx, next) => {
    if (ctx.chat?.type === "private" && ctx.from?.id && ctx.telegram) {
      const enabled = await isStudentAppEnabled({ supabase, env, user: ctx.from });
      await ensureStudentChatUi(ctx.telegram, {
        chatId: ctx.chat.id,
        enabled,
        siteUrl,
      });
    }
    return next();
  });

  bot.command("app", async (ctx, next) => {
    if (ctx.chat?.type !== "private") return next();
    const enabled = await isStudentAppEnabled({ supabase, env, user: ctx.from });
    if (!enabled) return next();
    await ensureStudentChatUi(ctx.telegram, {
      chatId: ctx.chat.id,
      enabled: true,
      siteUrl,
    });
    await ctx.reply("Застосунок студії відкривається кнопкою нижче.", {
      reply_markup: studentAppReplyKeyboard(siteUrl, {
        userId: ctx.from.id,
        botToken,
      }),
    });
  });
}
