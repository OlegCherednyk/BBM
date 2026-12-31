import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  APP_MENU_BUTTON_TEXT,
  applyStudentMenuButton,
  openAppInlineKeyboard,
  studentAppUrl,
} from "./crm-webapp-bot.js";

describe("student Mini App bot hook", () => {
  it("builds the HTTPS Mini App URL from the site origin", () => {
    assert.equal(studentAppUrl("https://mozok-tilo-ruh.kyiv.ua"), "https://mozok-tilo-ruh.kyiv.ua/app");
    assert.equal(studentAppUrl("https://mozok-tilo-ruh.kyiv.ua/"), "https://mozok-tilo-ruh.kyiv.ua/app");
  });

  it("exposes a web_app inline button with the studio label", () => {
    const keyboard = openAppInlineKeyboard("https://mozok-tilo-ruh.kyiv.ua");
    const button = keyboard.inline_keyboard[0][0];
    assert.equal(button.text, APP_MENU_BUTTON_TEXT);
    assert.equal(button.web_app.url, "https://mozok-tilo-ruh.kyiv.ua/app");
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
    assert.equal(calls[0].menu_button.web_app.url, "https://mozok-tilo-ruh.kyiv.ua/app");

    await applyStudentMenuButton(telegram, {
      chatId: 222,
      enabled: false,
      siteUrl: "https://mozok-tilo-ruh.kyiv.ua",
    });
    assert.equal(calls[1].menu_button.type, "default");
  });
});
