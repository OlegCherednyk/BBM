import { readCrmFlag } from "./crm-settings.js";
import {
  collectCrmTesters,
  isCrmTester,
  isCrmV2ActiveForUser,
  isTeacherTelegramUser,
} from "./crm-testers.js";

export const APP_MENU_BUTTON_TEXT = "📱 Відкрити застосунок";

const appliedMenu = new Map();

export function studentAppUrl(siteUrl) {
  const origin = String(siteUrl || "https://mozok-tilo-ruh.kyiv.ua").replace(/\/$/, "");
  return `${origin}/app`;
}

export function openAppInlineKeyboard(siteUrl) {
  return {
    inline_keyboard: [
      [
        {
          text: APP_MENU_BUTTON_TEXT,
          web_app: { url: studentAppUrl(siteUrl) },
        },
      ],
    ],
  };
}

export async function applyStudentMenuButton(telegram, { chatId, enabled, siteUrl }) {
  if (!telegram?.setChatMenuButton || chatId == null) return;
  const key = String(chatId);
  const next = enabled ? "web_app" : "default";
  if (appliedMenu.get(key) === next) return;
  const menu_button = enabled
    ? {
        type: "web_app",
        text: "Застосунок",
        web_app: { url: studentAppUrl(siteUrl) },
      }
    : { type: "default" };
  try {
    await telegram.setChatMenuButton({ chat_id: chatId, menu_button });
    appliedMenu.set(key, next);
  } catch (error) {
    console.warn("[crm-app] setChatMenuButton failed:", error?.description || error?.message || error);
  }
}

export async function isStudentAppEnabled({ supabase, env = process.env, user } = {}) {
  if (!supabase || !user) return false;
  const flag = await readCrmFlag({ supabase, env });
  const testers = collectCrmTesters({ env, settings: flag.settings });
  if (isCrmTester(user, testers)) return true;
  if (await isTeacherTelegramUser(supabase, user.id)) return false;
  return isCrmV2ActiveForUser({ env, settings: flag.settings, user });
}

export function registerCrmWebAppBot(bot, { supabase, env = process.env, siteUrl } = {}) {
  if (!bot) return;

  bot.use(async (ctx, next) => {
    if (ctx.chat?.type === "private" && ctx.from?.id && ctx.telegram) {
      const enabled = await isStudentAppEnabled({ supabase, env, user: ctx.from });
      await applyStudentMenuButton(ctx.telegram, {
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
    await ctx.reply("Застосунок студії відкривається кнопкою нижче.", {
      reply_markup: openAppInlineKeyboard(siteUrl),
    });
  });
}
