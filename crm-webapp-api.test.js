import { describe, it } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import http from "node:http";
import express from "express";
import { DateTime } from "luxon";
import { createMemoryCrmDb } from "./crm-memory-db.js";
import { createCrmWebApp } from "./crm-webapp.js";
import { isPublicStaticPath } from "./public-static.js";
import { isCrmAppDemoAllowed } from "./crm-webapp.js";
import { createLaunchToken } from "./crm-webapp-auth.js";

const BOT_TOKEN = "123456:TESTTOKEN";
const NOW = DateTime.fromISO("2027-01-03T10:00:00", { zone: "Europe/Kyiv" }).toJSDate();

function signInitData(fields, botToken = BOT_TOKEN) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    params.set(key, String(value));
  }
  const pairs = [];
  for (const [key, value] of params.entries()) {
    if (key === "hash") continue;
    pairs.push(`${key}=${value}`);
  }
  pairs.sort();
  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = crypto.createHmac("sha256", secret).update(pairs.join("\n")).digest("hex");
  params.set("hash", hash);
  return params.toString();
}

function initDataFor(user, authDate = Math.floor(NOW.getTime() / 1000)) {
  return signInitData({
    auth_date: authDate,
    user: JSON.stringify(user),
  });
}

function seedCatalog(db, { flagOn = false, testers = ["111"] } = {}) {
  db.tables.app_settings.push({ key: "crm_v2_enabled", value: flagOn });
  db.tables.app_settings.push({ key: "crm_v2_testers", value: testers });
  db.tables.app_settings.push({ key: "online_weight", value: 0.5 });
  db.tables.app_settings.push({ key: "cancel_hours", value: 24 });
  db.tables.places.push({
    id: "place-right",
    name: "Правий берег · Кирилівська",
    river_bank: "Правий берег",
    capacity: 6,
    address: "вул. Кирилівська, 40Б, Київ",
  });
  db.tables.places.push({
    id: "place-left",
    name: "Лівий берег",
    river_bank: "Лівий берег",
    capacity: 8,
    address: "Лівий берег",
  });
  db.tables.lesson_types.push({
    id: "lt-flow",
    slug: "gentle_flow",
    name: "Дбайливий flow",
    duration_minutes: 60,
    online_allowed: false,
    intensity: 1,
  });
  db.tables.lesson_types.push({
    id: "lt-stretch",
    slug: "stretching",
    name: "Стретчинг",
    duration_minutes: 60,
    online_allowed: true,
    intensity: 1,
  });
  db.tables.prices = db.tables.prices || [];
  db.tables.prices.push(
    { price_kind: "single", visits_count: 1, amount_uah: 550, lesson_types: { slug: "training" } },
    { price_kind: "single", visits_count: 1, amount_uah: 650, lesson_types: { slug: "contemporary" } },
    { price_kind: "online", visits_count: 1, amount_uah: 300, lesson_types: { slug: "training" } },
    { price_kind: "abon", visits_count: 4, amount_uah: 2000, lesson_types: { slug: "training" } },
    { price_kind: "abon", visits_count: 8, amount_uah: 3600, lesson_types: { slug: "training" } },
    { price_kind: "abon", visits_count: 12, amount_uah: 4800, lesson_types: { slug: "training" } },
    { price_kind: "abon", visits_count: null, amount_uah: 6000, lesson_types: { slug: "training" } },
  );
  db.tables.crm_schedule_slots.push({
    id: "slot-mon-flow",
    river_bank: "right",
    lesson_type_slug: "gentle_flow",
    day_of_week: 1,
    start_time: "18:00:00",
    duration_minutes: 60,
    effective_from: "2027-01-04",
  });
  db.tables.crm_schedule_slots.push({
    id: "slot-tue-stretch",
    river_bank: "left",
    lesson_type_slug: "stretching",
    day_of_week: 2,
    start_time: "19:00:00",
    duration_minutes: 60,
    effective_from: "2027-01-04",
  });
}

function registeredStudent(db, overrides = {}) {
  db.tables.students.push({
    id: "stu-1",
    telegram_user_id: 111,
    telegram_username: "olena",
    display_name: "Олена Коваль",
    phone: "380501234567",
    ...overrides,
  });
}

async function withServer(options, fn) {
  const app = express();
  app.use(express.json());
  app.use(createCrmWebApp(options));
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

async function api(base, path, { method = "GET", initData, body, headers = {} } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      ...(initData ? { "X-Telegram-Init-Data": initData } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  return { status: res.status, json, headers: res.headers };
}

const olena = { id: 111, first_name: "Олена", username: "olena" };
const stranger = { id: 222, first_name: "Інша", username: "other" };

describe("CRM Mini App static path", () => {
  it("allows /app assets and keeps secrets blocked", () => {
    assert.equal(isPublicStaticPath("/app"), true);
    assert.equal(isPublicStaticPath("/app/"), true);
    assert.equal(isPublicStaticPath("/app/index.html"), true);
    assert.equal(isPublicStaticPath("/app/app.js"), true);
    assert.equal(isPublicStaticPath("/app/qrcode.js"), true);
    assert.equal(isPublicStaticPath("/app/styles.css"), true);
    assert.equal(isPublicStaticPath("/app/fonts/FixelVariable.woff2"), true);
    assert.equal(isPublicStaticPath("/app/fonts/MartianMono-Variable.woff2"), true);
    assert.equal(isPublicStaticPath("/app/logo.png"), true);
    assert.equal(isPublicStaticPath("/.env"), false);
    assert.equal(isPublicStaticPath("/server.js"), false);
    assert.equal(isPublicStaticPath("/privacy"), true);
    assert.equal(isPublicStaticPath("/privacy.html"), true);
  });

  it("lets the Mini App load Telegram SDK styles without weakening the rest of the site", async () => {
    const { appShellHeaders } = await import("./crm-webapp.js");
    const csp = appShellHeaders()["Content-Security-Policy"];
    assert.match(csp, /style-src 'self' 'unsafe-inline'/);
    assert.match(csp, /script-src 'self' https:\/\/telegram.org/);
    const site = readFileSync(new URL("./index.html", import.meta.url), "utf8");
    assert.doesNotMatch(site, /unsafe-inline/);
  });

  it("keeps the Mini App light-only, without a Settings screen, and with distinct pass/wallet icons", () => {
    const html = readFileSync(new URL("./app/index.html", import.meta.url), "utf8");
    const js = readFileSync(new URL("./app/app.js", import.meta.url), "utf8");
    const css = readFileSync(new URL("./app/styles.css", import.meta.url), "utf8");
    assert.match(html, /color-scheme" content="light"/);
    assert.doesNotMatch(html, /data-screen="settings"/);
    assert.doesNotMatch(js, /open-settings|renderSettings|go\("settings"\)|screen === "settings"/);
    assert.doesNotMatch(js, /themeParams|colorScheme|prefers-color-scheme|forcedTheme/);
    assert.match(js, /setHeaderColor/);
    assert.match(js, /setBackgroundColor/);
    assert.match(js, /setBottomBarColor/);
    assert.match(js, /home-foot/);
    assert.match(js, /Правила/);
    assert.match(js, /Приватність/);
    assert.match(js, /data-icon="pass"/);
    assert.match(js, /data-icon="prices"/);
    assert.match(js, /Ціни/);
    assert.doesNotMatch(js, /до попереднього/);
    assert.match(js, /price-pill/);
    assert.match(js, /Купити/);
    assert.match(js, /price-best-tag/);
    assert.match(js, /\/ практика/);
    assert.match(js, /price-pack__buycol/);
    assert.match(js, /<button type="button" class="price-pack/);
    assert.match(js, /aria-label="Купити:/);
    assert.match(js, /<span class="price-buy">Купити<\/span>/);
    assert.doesNotMatch(js, /<button class="price-buy"/);
    assert.doesNotMatch(js, /price-buy--best/);
    assert.match(js, /function startPurchase\(/);
    assert.match(css, /\.price-pack \{[^}]*cursor:\s*pointer/s);
    assert.match(css, /\.price-pack:active/);
    assert.match(css, /\.price-buy \{[^}]*height:\s*32px/s);
    assert.match(css, /\.price-buy \{[^}]*width:\s*100%/s);
    assert.match(css, /\.price-buy \{[^}]*border-radius:\s*4px/s);
    assert.match(css, /\.price-buy \{[^}]*background:\s*var\(--brown\)/s);
    assert.match(css, /\.price-buy \{[^}]*color:\s*var\(--cream\)/s);
    assert.match(css, /\.price-pack__buycol \{[^}]*width:\s*max-content/s);
    assert.match(css, /\.price-buy::before/);
    assert.match(css, /\.price-best-tag/);
    assert.match(js, /банківський переказ на повну суму/);
    assert.match(js, /paymentBanks/);
    assert.match(js, /payment-bank/);
    assert.match(js, /Скопіювати/);
    assert.match(js, /payment-qr/);
    assert.match(js, /clipboard/);
    assert.match(js, /from "\.\/qrcode\.js"/);
    assert.doesNotMatch(js, /openExternal\(item\.paymentUrl\)/);
    assert.doesNotMatch(js, /Онлайн-оплата з’явиться скоро/);
    assert.match(js, /Закрити/);
    assert.match(css, /\.payment-banks/);
    assert.match(css, /\.sheet__card \{[^}]*overflow:\s*auto/s);
    assert.doesNotMatch(js, /Економія/);
    assert.doesNotMatch(js, /data-go="payment"/);
    assert.match(js, /Складність \$\{/);
    assert.match(js, /intensityDots/);
    assert.match(js, /intensity--\$\{/);
    assert.doesNotMatch(js, /DIRECTION_COLORS/);
    assert.match(js, /isVersionAtLeast/);
    assert.match(js, /data-go="rules"/);
    assert.match(js, /data-go="privacy"/);
    assert.match(js, /BackButton/);
    assert.match(js, /function inTelegram\(/);
    assert.match(js, /X-App-Launch-Token/);
    assert.match(js, /id="retry-boot"/);
    assert.match(js, /inTelegram\(\)\s*\?\s*""/);
    assert.doesNotMatch(js, /href="\$\{rules\}"/);
    assert.doesNotMatch(js, /href="\$\{privacy\}"/);
    assert.match(js, /async function go\(screen\) \{[\s\S]*render\(\);[\s\S]*await loadWeek/);
    assert.match(js, /На цей день практик немає/);
    assert.match(js, /Поки тихо/);
    assert.match(css, /--tabs-pad/);
    assert.match(html, /data-icon="pass"/);
    assert.match(html, /data-icon="prices"/);
    assert.match(html, /ціни/);
    assert.doesNotMatch(css, /data-theme="dark"|prefers-color-scheme/);
    assert.match(css, /#fff1ea/i);
    assert.match(css, /#351d13/i);
    assert.match(css, /\.intensity \.dot \{[^}]*width:\s*8px/s);
    assert.match(css, /\.intensity--1[^{]*\{[^}]*#cdaa8e/is);
    assert.match(css, /\.intensity--2[^{]*\{[^}]*#70872c/is);
    assert.match(css, /\.intensity--3[^{]*\{[^}]*#351d13/is);
    assert.match(css, /\.bar \{[^}]*background:\s*var\(--intensity/s);
  });
});

describe("demo flag", () => {
  it("allows demo outside production and blocks it in production unless CRM_APP_DEMO is on", () => {
    assert.equal(isCrmAppDemoAllowed({ NODE_ENV: "test" }), true);
    assert.equal(isCrmAppDemoAllowed({ NODE_ENV: "development" }), true);
    assert.equal(isCrmAppDemoAllowed({ NODE_ENV: "production" }), false);
    assert.equal(isCrmAppDemoAllowed({ NODE_ENV: "production", CRM_APP_DEMO: "1" }), true);
  });
});

describe("CRM Mini App auth and gating", () => {
  it("returns 401 without initData", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const res = await api(base, "/api/app/me");
        assert.equal(res.status, 401);
        assert.equal(res.json.ok, false);
        assert.equal(res.json.reason, "missing");
      },
    );
  });

  it("accepts a signed launch token when initData is missing", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: false, testers: ["111"] });
    db.tables.students.push({
      id: "stu-1",
      telegram_user_id: 111,
      display_name: "Олена",
      phone: "380501234567",
    });
    const token = createLaunchToken({
      userId: 111,
      botToken: BOT_TOKEN,
      nowMs: NOW.getTime(),
    });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const res = await api(base, "/api/app/me", {
          headers: { "X-App-Launch-Token": token },
        });
        assert.equal(res.status, 200);
        assert.equal(res.json.registered, true);
      },
    );
  });

  it("rejects an unsigned user id query instead of a launch token", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const res = await api(base, "/api/app/me?user_id=111");
        assert.equal(res.status, 401);
      },
    );
  });

  it("returns 401 for invalid initData", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const res = await api(base, "/api/app/me", { initData: "auth_date=1&hash=00" });
        assert.equal(res.status, 401);
      },
    );
  });

  it("returns 403 when the flag is off and the user is not a tester", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: false, testers: ["111"] });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const res = await api(base, "/api/app/me", { initData: initDataFor(stranger) });
        assert.equal(res.status, 403);
        assert.equal(res.json.reason, "gated");
      },
    );
  });

  it("lets a tester in while the global flag is off", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: false, testers: ["111"] });
    registeredStudent(db);
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const res = await api(base, "/api/app/me", { initData: initDataFor(olena) });
        assert.equal(res.status, 200);
        assert.equal(res.json.ok, true);
        assert.equal(res.json.registered, true);
        assert.equal(res.json.student.displayName, "Олена Коваль");
        assert.equal("id" in (res.json.student || {}), false);
      },
    );
  });

  it("lets any non-teacher student in when the global flag is on", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true, testers: [] });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const res = await api(base, "/api/app/me", { initData: initDataFor(stranger) });
        assert.equal(res.status, 200);
        assert.equal(res.json.registered, false);
      },
    );
  });

  it("keeps a teacher out unless they are a tester", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true, testers: [] });
    db.tables.teachers.push({ id: "t1", chat_id: "222" });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const blocked = await api(base, "/api/app/me", { initData: initDataFor(stranger) });
        assert.equal(blocked.status, 403);
      },
    );

    const db2 = createMemoryCrmDb();
    seedCatalog(db2, { flagOn: true, testers: ["222"] });
    db2.tables.teachers.push({ id: "t1", chat_id: "222" });
    await withServer(
      { supabase: db2, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const allowed = await api(base, "/api/app/me", { initData: initDataFor(stranger) });
        assert.equal(allowed.status, 200);
      },
    );
  });
});

describe("CRM Mini App registration and student data", () => {
  it("registers by name and phone and never trusts a client student id", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: false, testers: ["111"] });
    registeredStudent(db, {
      id: "stu-other",
      telegram_user_id: 999,
      display_name: "Чужа",
      phone: "380501111111",
    });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const before = await api(base, "/api/app/week", { initData: initDataFor(olena) });
        assert.equal(before.status, 409);
        assert.equal(before.json.reason, "unregistered");

        const registered = await api(base, "/api/app/register", {
          method: "POST",
          initData: initDataFor(olena),
          body: { displayName: "Олена Коваль", phone: "0501234567", studentId: "stu-other" },
        });
        assert.equal(registered.status, 200);
        assert.equal(registered.json.registered, true);
        const mine = db.tables.students.find((row) => Number(row.telegram_user_id) === 111);
        assert.ok(mine);
        assert.equal(mine.phone, "380501234567");
        assert.notEqual(mine.id, "stu-other");
        assert.equal(db.tables.students.find((row) => row.id === "stu-other").telegram_user_id, 999);
      },
    );
  });

  it("books and lists the week for the authenticated student only", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true, testers: [] });
    registeredStudent(db);
    db.tables.students.push({
      id: "stu-2",
      telegram_user_id: 222,
      display_name: "Інша",
      phone: "380501111111",
    });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const schedule = await api(base, "/api/app/schedule", { initData: initDataFor(olena) });
        assert.equal(schedule.status, 200);
        assert.ok(schedule.json.sessions.length >= 1);
        const session = schedule.json.sessions.find((row) => row.directionSlug === "gentle_flow");
        assert.ok(session);
        assert.equal(session.bank, "right");
        assert.equal(session.intensity, 1);
        db.tables.lesson_types.find((row) => row.slug === "gentle_flow").intensity = 3;
        const remapped = await api(base, "/api/app/schedule", { initData: initDataFor(olena) });
        assert.equal(remapped.json.sessions.find((row) => row.directionSlug === "gentle_flow")?.intensity, 3);
        db.tables.lesson_types.find((row) => row.slug === "gentle_flow").intensity = 1;
        assert.ok(session.formats.includes("single"));
        assert.equal(session.formats.includes("online"), false);

        const booked = await api(base, "/api/app/book", {
          method: "POST",
          initData: initDataFor(olena),
          body: { sessionId: session.id, format: "single", studentId: "stu-2" },
        });
        assert.equal(booked.status, 200);
        assert.equal(booked.json.ok, true);
        assert.equal(db.tables.bookings[0].student_id, "stu-1");

        const week = await api(base, "/api/app/week", { initData: initDataFor(olena) });
        assert.equal(week.status, 200);
        assert.equal(week.json.bookings.length, 1);
        assert.equal(week.json.bookings[0].sessionId, session.id);
        assert.equal(week.json.bookings[0].intensity, 1);

        const otherWeek = await api(base, "/api/app/week", { initData: initDataFor(stranger) });
        assert.equal(otherWeek.json.bookings.length, 0);
      },
    );
  });

  it("filters the 14-day schedule by bank and direction and offers online when allowed", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true });
    registeredStudent(db);
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const left = await api(base, "/api/app/schedule?bank=left", { initData: initDataFor(olena) });
        assert.ok(left.json.sessions.every((row) => row.bank === "left"));
        const stretch = await api(base, "/api/app/schedule?direction=stretching", {
          initData: initDataFor(olena),
        });
        assert.ok(stretch.json.sessions.length >= 1);
        assert.ok(stretch.json.sessions.every((row) => row.directionSlug === "stretching"));
        assert.ok(stretch.json.sessions[0].formats.includes("online"));
        assert.ok(stretch.json.sessions[0].free >= 0);
      },
    );
  });

  it("requires late-cancel confirmation inside the 24h window", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true });
    registeredStudent(db);
    const soon = DateTime.fromJSDate(NOW, { zone: "utc" }).plus({ hours: 10 }).toJSDate();
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const schedule = await api(base, "/api/app/schedule", { initData: initDataFor(olena) });
        const session = schedule.json.sessions[0];
        await api(base, "/api/app/book", {
          method: "POST",
          initData: initDataFor(olena),
          body: { sessionId: session.id, format: "single" },
        });
      },
    );

    db.tables.practice_sessions[0].starts_at = soon.toISOString();
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const sessionId = db.tables.bookings[0].session_id;
        const warn = await api(base, "/api/app/cancel", {
          method: "POST",
          initData: initDataFor(olena),
          body: { sessionId, confirmLate: false },
        });
        assert.equal(warn.status, 409);
        assert.equal(warn.json.reason, "late_needs_confirm");
        assert.equal(db.tables.bookings[0].status, "booked");

        const confirmed = await api(base, "/api/app/cancel", {
          method: "POST",
          initData: initDataFor(olena),
          body: { sessionId, confirmLate: true },
        });
        assert.equal(confirmed.status, 200);
        assert.equal(confirmed.json.burnsVisit, true);
        assert.equal(db.tables.bookings[0].status, "cancelled");
      },
    );
  });

  it("returns subscription remainder, payment stub, and saves notification toggles", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true });
    registeredStudent(db);
    db.tables.subscriptions.push({
      id: "sub-1",
      student_id: "stu-1",
      status: "active",
      rules_kind: "v2",
      total_visits: 8,
      is_unlimited: false,
      starts_on: "2027-01-01",
      valid_until: "2027-01-29",
      used_visits_override: 2,
    });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const sub = await api(base, "/api/app/subscription", { initData: initDataFor(olena) });
        assert.equal(sub.status, 200);
        assert.equal(sub.json.subscription.remaining, 6);
        assert.equal(sub.json.subscription.validUntil, "2027-01-29");

        const pay = await api(base, "/api/app/payment", { initData: initDataFor(olena) });
        assert.equal(pay.status, 200);
        assert.equal(pay.json.packages.find((row) => row.id === "abon4")?.perPractice, 500);
        assert.equal(pay.json.packages.find((row) => row.id === "abon12")?.discountPct, 27);
        assert.equal(pay.json.singles.find((row) => row.id === "single")?.amount, 550);
        assert.match(pay.json.note, /повну суму/);
        assert.equal(pay.json.paymentConfigured, false);
        assert.deepEqual(pay.json.packages.find((row) => row.id === "abon4")?.paymentBanks, []);

        const home = await api(base, "/api/app/home", { initData: initDataFor(olena) });
        assert.equal(home.status, 200);
        assert.equal(typeof home.json.upcomingCount, "number");
        assert.match(home.json.privacyUrl, /\/privacy$/);
        assert.equal(home.json.rulesUrl, undefined);
        assert.equal(home.json.banner, undefined);

        const saved = await api(base, "/api/app/settings", {
          method: "PUT",
          initData: initDataFor(olena),
          body: { weeklyRequest: false, quietMode: true },
        });
        assert.equal(saved.status, 200);
        assert.equal(saved.json.settings.weeklyRequest, false);
        assert.equal(saved.json.settings.quietMode, true);
      },
    );
  });
});

describe("public privacy page", () => {
  it("serves the studio privacy policy at /privacy", async () => {
    const app = express();
    const { mountStudioLegalPages } = await import("./studio-legal.js");
    mountStudioLegalPages(app);
    const { mountPublicStatic } = await import("./public-static.js");
    const { fileURLToPath } = await import("node:url");
    const path = await import("node:path");
    mountPublicStatic(app, path.dirname(fileURLToPath(import.meta.url)));
    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/privacy`);
      assert.equal(res.status, 200);
      const html = await res.text();
      assert.match(html, /Політика конфіденційності/);
      assert.match(html, /Telegram/);
      assert.match(html, /Supabase/);
      assert.match(html, /телефон/);
    } finally {
      await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    }
  });
});

describe("CRM Mini App package payment", () => {
  it("returns bank links with the current full package price when recipient env is set", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true });
    registeredStudent(db);
    await withServer(
      {
        supabase: db,
        botToken: BOT_TOKEN,
        env: {
          NODE_ENV: "test",
          PAYMENT_RECIPIENT: "Тестовий отримувач",
          PAYMENT_IBAN: "UA453220010000000000000000000",
          PAYMENT_TAX_ID: "1234567890",
        },
        now: () => NOW,
      },
      async (base) => {
        const pay = await api(base, "/api/app/payment", { initData: initDataFor(olena) });
        assert.equal(pay.status, 200);
        assert.equal(pay.json.paymentConfigured, true);
        const four = pay.json.packages.find((row) => row.id === "abon4");
        assert.equal(four.paymentAmount, 2000);
        assert.equal(four.paymentPurpose, "Оплата: 4 практики");
        const mono = four.paymentBanks.find((bank) => bank.id === "monobank");
        assert.match(mono.iosUrl, /^mono:\/\/bank\.gov\.ua\/qr\//);
        assert.match(four.paymentQrUrl, /^https:\/\/bank\.gov\.ua\/qr\//);
      },
    );
  });
});

describe("CRM Mini App demo mode", () => {
  it("serves mock payloads for demo=1 outside production without initData", async () => {
    const db = createMemoryCrmDb();
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "test" }, now: () => NOW },
      async (base) => {
        const me = await api(base, "/api/app/me?demo=1");
        assert.equal(me.status, 200);
        assert.equal(me.json.demo, true);
        assert.equal(me.json.registered, true);
        const week = await api(base, "/api/app/week?demo=1");
        assert.ok(Array.isArray(week.json.bookings));
        const schedule = await api(base, "/api/app/schedule?demo=1");
        assert.ok(schedule.json.sessions.length >= 1);
        assert.equal(schedule.json.sessions.find((row) => row.directionSlug === "contemporary")?.intensity, 3);
        assert.equal(schedule.json.sessions.find((row) => row.directionSlug === "training")?.intensity, 2);
        assert.equal(schedule.json.sessions.find((row) => row.directionSlug === "mobilizing")?.intensity, 3);
        assert.equal(schedule.json.sessions.find((row) => row.directionSlug === "awakening")?.intensity, 1);
        assert.equal(schedule.json.sessions.find((row) => row.directionSlug === "gentle_flow")?.intensity, 1);
        assert.equal(week.json.bookings.find((row) => row.title === "Стретчинг")?.intensity, 1);
      },
    );
  });

  it("does not honour demo=1 in production", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true });
    await withServer(
      { supabase: db, botToken: BOT_TOKEN, env: { NODE_ENV: "production" }, now: () => NOW },
      async (base) => {
        const me = await api(base, "/api/app/me?demo=1");
        assert.equal(me.status, 401);
      },
    );
  });
});

describe("CRM Mini App rate limit", () => {
  it("returns 429 after too many requests from the same Telegram user", async () => {
    const db = createMemoryCrmDb();
    seedCatalog(db, { flagOn: true });
    registeredStudent(db);
    await withServer(
      {
        supabase: db,
        botToken: BOT_TOKEN,
        env: { NODE_ENV: "test" },
        now: () => NOW,
        rateLimit: { windowMs: 60_000, max: 3 },
      },
      async (base) => {
        const initData = initDataFor(olena);
        assert.equal((await api(base, "/api/app/me", { initData })).status, 200);
        assert.equal((await api(base, "/api/app/me", { initData })).status, 200);
        assert.equal((await api(base, "/api/app/me", { initData })).status, 200);
        const blocked = await api(base, "/api/app/me", { initData });
        assert.equal(blocked.status, 429);
      },
    );
  });
});
