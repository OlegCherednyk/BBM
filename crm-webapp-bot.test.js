import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  APP_MENU_BUTTON_TEXT,
  STUDENT_BOT_COMMANDS,
  applyStudentBotCommands,
  applyStudentMenuButton,
  openAppInlineKeyboard,
  studentAppUrl,
} from "./crm-webapp-bot.js";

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
    assert.equal(button.text, "Відкрити застосунок");
    assert.equal(APP_MENU_BUTTON_TEXT, "Відкрити застосунок");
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
    const calls = [];
    const telegram = {
      async setChatMenuButton(payload) {
        calls.push(payload);
      },
    };
    await applyStudentMenuButton(telegram, {
      chatId: 111,
      enabled: true,
      siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
    });
    assert.equal(calls[0].chat_id, 111);
    assert.equal(calls[0].menu_button.type, "web_app");
    assert.equal(calls[0].menu_button.text, "Застосунок");
    assert.equal(calls[0].menu_button.web_app.url, "https://mozok-tilo-ruh.kyiv.ua/app");

    await applyStudentMenuButton(telegram, {
      chatId: 222,
      enabled: false,
      siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
    });
    assert.equal(calls[1].menu_button.type, "default");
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
});
