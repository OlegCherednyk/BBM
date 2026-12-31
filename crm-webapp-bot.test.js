import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Telegraf, Telegram } from "telegraf";
import { createMemoryCrmDb } from "./crm-memory-db.js";
import { registerCrmStudentBot } from "./crm-student-bot.js";
import {
  APP_MENU_BUTTON_TEXT,
  STUDENT_BOT_COMMANDS,
  applyStudentBotCommands,
  applyDefaultMenuButton,
  applyStudentMenuButton,
  openAppInlineKeyboard,
  registerCrmWebAppBot,
  studentAppReplyKeyboard,
  studentAppUrl,
} from "./crm-webapp-bot.js";

function stubTelegramApi() {
  const calls = [];
  const original = Telegram.prototype.callApi;
  Telegram.prototype.callApi = async function callApi(method, payload) {
    calls.push({ method, payload });
    if (method === "getMe") {
      return { id: 1, is_bot: true, first_name: "Bot", username: "MozokTiloRuh_bot" };
    }
    if (method === "sendMessage") {
      return { message_id: calls.length, chat: { id: payload.chat_id }, date: 1, text: payload.text };
    }
    return true;
  };
  return {
    calls,
    restore() {
      Telegram.prototype.callApi = original;
    },
  };
}

function startUpdate(chatId = 617431901) {
  return {
    update_id: chatId,
    message: {
      message_id: 1,
      date: 1,
      chat: { id: chatId, type: "private", first_name: "Олег" },
      from: { id: chatId, is_bot: false, first_name: "Олег", username: "Olegaa" },
      text: "/start",
      entities: [{ type: "bot_command", offset: 0, length: 6 }],
    },
  };
}

describe("student Mini App bot hook", () => {
  it("builds the HTTPS Mini App URL from the site origin", () => {
    assert.equal(studentAppUrl("https://mozok-tilo-ruh.kyiv.ua"), "https://mozok-tilo-ruh.kyiv.ua/app");
    assert.equal(studentAppUrl("https://mozok-tilo-ruh.kyiv.ua/"), "https://mozok-tilo-ruh.kyiv.ua/app");
    assert.equal(
      studentAppUrl("https://mozok-tilo-ruh.kyiv.ua", "schedule"),
      "https://mozok-tilo-ruh.kyiv.ua/app?screen=schedule",
    );
  });

  it("exposes a web_app inline button with the studio label", () => {
    const keyboard = openAppInlineKeyboard("https://mozok-tilo-ruh.kyiv.ua");
    const button = keyboard.inline_keyboard[0][0];
    assert.equal(button.text, "ЗАСТОСУНОК");
    assert.equal(APP_MENU_BUTTON_TEXT, "ЗАСТОСУНОК");
    assert.equal(button.web_app.url, "https://mozok-tilo-ruh.kyiv.ua/app");
    assert.equal(keyboard.inline_keyboard.length, 1);
    assert.equal(keyboard.inline_keyboard[0].length, 1);
  });

  it("deep-links the Mini App button to a screen when asked", () => {
    const keyboard = openAppInlineKeyboard("https://mozok-tilo-ruh.kyiv.ua", { screen: "schedule" });
    assert.equal(
      keyboard.inline_keyboard[0][0].web_app.url,
      "https://mozok-tilo-ruh.kyiv.ua/app?screen=schedule",
    );
  });

  it("sets a per-chat web_app menu button only when the student flow is enabled", async () => {
    const stub = stubTelegramApi();
    try {
      const telegram = new Telegram("000:TEST");
      await applyStudentMenuButton(telegram, {
        chatId: 617431901,
        enabled: true,
        siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
      });
      const enabledCall = stub.calls.find((row) => row.method === "setChatMenuButton");
      assert.equal(enabledCall.payload.chat_id, 617431901);
      assert.equal(enabledCall.payload.menu_button.type, "web_app");
      assert.equal(enabledCall.payload.menu_button.text, "ЗАСТОСУНОК");
      assert.equal(enabledCall.payload.menu_button.web_app.url, "https://mozok-tilo-ruh.kyiv.ua/app");

      await applyStudentMenuButton(telegram, {
        chatId: 222,
        enabled: false,
        siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
      });
      const disabledCall = stub.calls.filter((row) => row.method === "setChatMenuButton").at(-1);
      assert.equal(disabledCall.payload.chat_id, 222);
      assert.equal(disabledCall.payload.menu_button.type, "commands");
    } finally {
      stub.restore();
    }
  });

  it("sets the default chat menu button to ЗАСТОСУНОК on startup", async () => {
    const stub = stubTelegramApi();
    try {
      const telegram = new Telegram("000:TEST");
      await applyDefaultMenuButton(telegram, {
        siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
      });
      const call = stub.calls.find((row) => row.method === "setChatMenuButton");
      assert.equal(call.payload.chat_id, undefined);
      assert.equal(call.payload.menu_button.type, "web_app");
      assert.equal(call.payload.menu_button.text, "ЗАСТОСУНОК");
      assert.equal(call.payload.menu_button.web_app.url, "https://mozok-tilo-ruh.kyiv.ua/app");
    } finally {
      stub.restore();
    }
  });

  it("scopes student commands to /start and /app and leaves other chats alone", async () => {
    const setCalls = [];
    const deleteCalls = [];
    const telegram = {
      async setMyCommands(commands, extra) {
        setCalls.push({ commands, extra });
      },
      async deleteMyCommands(extra) {
        deleteCalls.push(extra);
      },
    };

    await applyStudentBotCommands(telegram, { chatId: 111, enabled: true });
    assert.deepEqual(
      setCalls[0].commands.map((row) => row.command),
      ["start", "app"],
    );
    assert.deepEqual(STUDENT_BOT_COMMANDS.map((row) => row.command), ["start", "app"]);
    assert.deepEqual(setCalls[0].extra, { scope: { type: "chat", chat_id: 111 } });

    await applyStudentBotCommands(telegram, { chatId: 222, enabled: false });
    assert.equal(setCalls.length, 1);
    assert.deepEqual(deleteCalls[0], { scope: { type: "chat", chat_id: 222 } });
  });

  it("builds a persistent reply keyboard with one Mini App button", () => {
    const keyboard = studentAppReplyKeyboard("https://mozok-tilo-ruh.kyiv.ua");
    assert.equal(keyboard.is_persistent, true);
    assert.equal(keyboard.resize_keyboard, true);
    assert.equal(keyboard.keyboard.length, 1);
    assert.equal(keyboard.keyboard[0].length, 1);
    assert.equal(keyboard.keyboard[0][0].text, "ЗАСТОСУНОК");
    assert.equal(keyboard.keyboard[0][0].web_app.url, "https://mozok-tilo-ruh.kyiv.ua/app");
  });

  it("puts a signed launch token only on the reply keyboard URL", () => {
    const keyboard = studentAppReplyKeyboard("https://mozok-tilo-ruh.kyiv.ua", {
      userId: 111,
      botToken: "123456:TESTTOKEN",
      nowMs: 1_800_000_000_000,
    });
    const url = new URL(keyboard.keyboard[0][0].web_app.url);
    assert.equal(url.origin + url.pathname, "https://mozok-tilo-ruh.kyiv.ua/app");
    assert.ok(url.searchParams.get("launch"));
    assert.equal(openAppInlineKeyboard("https://mozok-tilo-ruh.kyiv.ua").inline_keyboard[0][0].web_app.url, "https://mozok-tilo-ruh.kyiv.ua/app");
  });

  it("applies the chat menu button and commands on a returning tester /start", async () => {
    const stub = stubTelegramApi();
    const db = createMemoryCrmDb();
    db.tables.app_settings.push({ key: "crm_v2_enabled", value: false });
    db.tables.app_settings.push({ key: "crm_v2_testers", value: ["617431902"] });
    db.tables.students.push({
      id: "stu-owner",
      telegram_user_id: 617431902,
      display_name: "Олег",
      phone: "380501112233",
    });
    try {
      const bot = new Telegraf("000:TEST");
      registerCrmStudentBot(bot, {
        supabase: db,
        env: {},
        siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
      });
      registerCrmWebAppBot(bot, {
        supabase: db,
        env: {},
        siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
      });
      await bot.handleUpdate(startUpdate(617431902));
      const menu = stub.calls.find((row) => row.method === "setChatMenuButton");
      const commands = stub.calls.find((row) => row.method === "setMyCommands");
      assert.ok(menu, "expected setChatMenuButton on /start");
      assert.equal(menu.payload.chat_id, 617431902);
      assert.equal(menu.payload.menu_button.type, "web_app");
      assert.equal(menu.payload.menu_button.text, "ЗАСТОСУНОК");
      assert.ok(commands, "expected setMyCommands on /start");
      assert.deepEqual(
        commands.payload.commands.map((row) => row.command),
        ["start", "app"],
      );
      assert.deepEqual(commands.payload.scope, { type: "chat", chat_id: 617431902 });
    } finally {
      stub.restore();
    }
  });

  it("does not set the student menu button for a teacher /start", async () => {
    const stub = stubTelegramApi();
    const db = createMemoryCrmDb();
    db.tables.app_settings.push({ key: "crm_v2_enabled", value: true });
    db.tables.teachers.push({ id: "t-1", name: "Віка", chat_id: "555" });
    try {
      const bot = new Telegraf("000:TEST");
      registerCrmStudentBot(bot, {
        supabase: db,
        env: {},
        siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
      });
      registerCrmWebAppBot(bot, {
        supabase: db,
        env: {},
        siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
      });
      await bot.handleUpdate({
        update_id: 555,
        message: {
          message_id: 1,
          date: 1,
          chat: { id: 555, type: "private", first_name: "Віка" },
          from: { id: 555, is_bot: false, first_name: "Віка" },
          text: "/start",
          entities: [{ type: "bot_command", offset: 0, length: 6 }],
        },
      });
      const menu = stub.calls.find((row) => row.method === "setChatMenuButton");
      assert.equal(menu?.payload?.menu_button?.type === "web_app", false);
    } finally {
      stub.restore();
    }
  });
});
