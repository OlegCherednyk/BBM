import { DateTime } from "luxon";
import { buildAppPriceCatalog } from "./crm-app-prices.js";
import { attachPackagePayments, readPaymentRecipient } from "./crm-nbu-payment.js";

const KYIV = "Europe/Kyiv";

function isoAt(now, plusDays, hour, minute = 0) {
  return DateTime.fromJSDate(now instanceof Date ? now : new Date(now), { zone: KYIV })
    .plus({ days: plusDays })
    .set({ hour, minute, second: 0, millisecond: 0 })
    .toUTC()
    .toISO();
}

export function demoStudentPayload({ registered = true } = {}) {
  if (!registered) {
    return {
      ok: true,
      demo: true,
      registered: false,
      telegram: { firstName: "Олена", username: "olena" },
      botUrl: "https://t.me/MozokTiloRuh_bot",
    };
  }
  return {
    ok: true,
    demo: true,
    registered: true,
    telegram: { firstName: "Олена", username: "olena" },
    student: { displayName: "Олена Коваль", phone: "380501234567" },
    botUrl: "https://t.me/MozokTiloRuh_bot",
  };
}

export function demoSchedule(now = new Date()) {
  const sessions = [
    {
      id: "demo-flow-mon",
      startsAt: isoAt(now, 1, 18),
      bank: "right",
      directionSlug: "gentle_flow",
      directionName: "Дбайливий flow",
      teacherName: "Віка",
      durationMinutes: 60,
      priceUah: 550,
      placeName: "Правий берег · Кирилівська",
      address: "вул. Кирилівська, 40Б, Київ",
      free: 3,
      capacity: 6,
      onlineAllowed: false,
      formats: ["subscription", "single"],
      alreadyBooked: true,
    },
    {
      id: "demo-stretch-tue",
      startsAt: isoAt(now, 2, 19),
      bank: "left",
      directionSlug: "stretching",
      directionName: "Стретчинг",
      teacherName: "Даринка",
      durationMinutes: 60,
      priceUah: 550,
      placeName: "Лівий берег",
      address: "вул. Мішуги, 10, Київ",
      free: 5,
      capacity: 8,
      onlineAllowed: true,
      formats: ["subscription", "single", "online"],
      alreadyBooked: false,
    },
    {
      id: "demo-awake-wed",
      startsAt: isoAt(now, 3, 9),
      bank: "right",
      directionSlug: "awakening",
      directionName: "Пробуджуюча руханка",
      teacherName: "Віка",
      durationMinutes: 60,
      priceUah: 550,
      placeName: "Правий берег · Кирилівська",
      address: "вул. Кирилівська, 40Б, Київ",
      free: 2,
      capacity: 6,
      onlineAllowed: true,
      formats: ["subscription", "single", "online"],
      alreadyBooked: false,
    },
    {
      id: "demo-mobil-thu",
      startsAt: isoAt(now, 4, 18, 30),
      bank: "left",
      directionSlug: "mobilizing",
      directionName: "Мобілізуюча практика",
      teacherName: "Даринка",
      durationMinutes: 60,
      priceUah: 550,
      placeName: "Лівий берег",
      address: "вул. Мішуги, 10, Київ",
      free: 0,
      capacity: 8,
      onlineAllowed: true,
      formats: ["subscription", "single", "online"],
      alreadyBooked: false,
    },
    {
      id: "demo-flow-next",
      startsAt: isoAt(now, 8, 18),
      bank: "right",
      directionSlug: "gentle_flow",
      directionName: "Дбайливий flow",
      teacherName: "Віка",
      durationMinutes: 60,
      priceUah: 550,
      placeName: "Правий берег · Кирилівська",
      address: "вул. Кирилівська, 40Б, Київ",
      free: 4,
      capacity: 6,
      onlineAllowed: false,
      formats: ["subscription", "single"],
      alreadyBooked: false,
    },
    {
      id: "demo-training-tue",
      startsAt: isoAt(now, 2, 18),
      bank: "left",
      directionSlug: "training",
      directionName: "Тренаж",
      teacherName: "Віка",
      durationMinutes: 60,
      priceUah: 550,
      placeName: "Лівий берег",
      address: "вул. Мішуги, 10, Київ",
      free: 4,
      capacity: 8,
      onlineAllowed: true,
      formats: ["subscription", "single", "online"],
      alreadyBooked: false,
    },
    {
      id: "demo-contemporary-tue",
      startsAt: isoAt(now, 2, 20, 15),
      bank: "left",
      directionSlug: "contemporary",
      directionName: "Сучасний танець",
      teacherName: "Даринка",
      durationMinutes: 90,
      priceUah: 650,
      placeName: "Лівий берег",
      address: "вул. Мішуги, 10, Київ",
      free: 4,
      capacity: 8,
      onlineAllowed: false,
      formats: ["subscription", "single"],
      alreadyBooked: false,
    },
    {
      id: "demo-training-wed",
      startsAt: isoAt(now, 3, 10, 15),
      bank: "right",
      directionSlug: "training",
      directionName: "Тренаж",
      teacherName: "Віка",
      durationMinutes: 60,
      priceUah: 550,
      placeName: "Правий берег · Кирилівська",
      address: "вул. Кирилівська, 40Б, Київ",
      free: 5,
      capacity: 6,
      onlineAllowed: true,
      formats: ["subscription", "single", "online"],
      alreadyBooked: false,
    },
    {
      id: "demo-soon",
      startsAt: DateTime.fromJSDate(now instanceof Date ? now : new Date(now), { zone: KYIV })
        .plus({ hours: 8 })
        .toUTC()
        .toISO(),
      bank: "left",
      directionSlug: "stretching",
      directionName: "Стретчинг",
      teacherName: "Даринка",
      durationMinutes: 60,
      priceUah: 550,
      placeName: "Лівий берег",
      address: "вул. Мішуги, 10, Київ",
      free: 4,
      capacity: 8,
      onlineAllowed: true,
      formats: ["subscription", "single", "online"],
      alreadyBooked: true,
    },
  ];
  const intensityBySlug = {
    gentle_flow: 1,
    stretching: 1,
    awakening: 1,
    mobilizing: 3,
    training: 2,
    contemporary: 3,
  };
  for (const session of sessions) {
    session.intensity = intensityBySlug[session.directionSlug] ?? null;
  }
  return {
    ok: true,
    demo: true,
    days: 14,
    directions: [
      { slug: "gentle_flow", name: "Дбайливий flow" },
      { slug: "stretching", name: "Стретчинг" },
      { slug: "awakening", name: "Пробуджуюча руханка" },
      { slug: "mobilizing", name: "Мобілізуюча практика" },
      { slug: "contemporary", name: "Сучасний танець" },
      { slug: "training", name: "Тренаж" },
    ],
    sessions,
  };
}

export function demoWeek(now = new Date()) {
  const schedule = demoSchedule(now);
  const booked = schedule.sessions.filter((row) => row.alreadyBooked);
  return {
    ok: true,
    demo: true,
    cancelHours: 24,
    bookings: booked.map((session) => ({
      sessionId: session.id,
      format: session.id === "demo-soon" ? "single" : "subscription",
      paymentStatus: session.id === "demo-soon" ? "unpaid" : "not_required",
      startsAt: session.startsAt,
      title: session.directionName,
      bank: session.bank,
      placeName: session.placeName,
      intensity: session.intensity ?? null,
      lateCancel: session.id === "demo-soon",
    })),
  };
}

export function demoSubscription() {
  return {
    ok: true,
    demo: true,
    subscription: {
      title: "Абонемент 8",
      remaining: 6,
      total: 8,
      unlimited: false,
      validUntil: "2027-01-29",
      startsOn: "2027-01-01",
      expired: false,
      status: "active",
    },
  };
}

export function demoPayment(env = process.env) {
  const priceRows = [
    { price_kind: "single", visits_count: 1, amount_uah: 550, lesson_types: { slug: "training" } },
    { price_kind: "single", visits_count: 1, amount_uah: 650, lesson_types: { slug: "contemporary" } },
    { price_kind: "online", visits_count: 1, amount_uah: 300, lesson_types: { slug: "training" } },
    { price_kind: "abon", visits_count: 4, amount_uah: 2000, lesson_types: { slug: "training" } },
    { price_kind: "abon", visits_count: 8, amount_uah: 3600, lesson_types: { slug: "training" } },
    { price_kind: "abon", visits_count: 12, amount_uah: 4800, lesson_types: { slug: "training" } },
    { price_kind: "abon", visits_count: null, amount_uah: 6000, lesson_types: { slug: "training" } },
  ];
  const directions = [
    { slug: "gentle_flow", name: "Дбайливий flow", online_allowed: false },
    { slug: "stretching", name: "Стретчинг", online_allowed: true },
    { slug: "awakening", name: "Пробуджуюча руханка", online_allowed: true },
    { slug: "mobilizing", name: "Мобілізуюча практика", online_allowed: true },
    { slug: "training", name: "Тренаж", online_allowed: true },
    { slug: "contemporary", name: "Сучасний танець", online_allowed: false },
  ];
  return {
    ok: true,
    demo: true,
    stub: false,
    ...attachPackagePayments(buildAppPriceCatalog(priceRows, directions), readPaymentRecipient(env)),
  };
}

export function demoSettings() {
  return {
    ok: true,
    demo: true,
    settings: {
      weeklyRequest: true,
      quietMode: false,
      banks: ["right", "left"],
    },
  };
}

export function handleDemoApi(req, now = new Date(), env = process.env) {
  const path = String(req.originalUrl || req.url || req.path || "")
    .split("?")[0]
    .replace(/\/$/, "") || "/";
  const registered = String(req.query.registered || "1") !== "0";
  if (path === "/api/app/me") return demoStudentPayload({ registered });
  if (path === "/api/app/home") {
    const week = demoWeek(now);
    return {
      ok: true,
      demo: true,
      upcomingCount: week.bookings.length,
      privacyUrl: "https://mozok-tilo-ruh.kyiv.ua/privacy",
    };
  }
  if (path === "/api/app/week") return demoWeek(now);
  if (path === "/api/app/schedule") {
    const payload = demoSchedule(now);
    const bank = String(req.query.bank || "").trim();
    const direction = String(req.query.direction || "").trim();
    payload.sessions = payload.sessions.filter((row) => {
      if (bank && bank !== "all" && row.bank !== bank) return false;
      if (direction && direction !== "all" && row.directionSlug !== direction) return false;
      return true;
    });
    return payload;
  }
  if (path === "/api/app/subscription") return demoSubscription();
  if (path === "/api/app/payment") return demoPayment(env);
  if (path === "/api/app/settings") return demoSettings();
  if (path === "/api/app/register" || path === "/api/app/book" || path === "/api/app/cancel") {
    return { ok: true, demo: true };
  }
  return { ok: false, reason: "not_found" };
}
