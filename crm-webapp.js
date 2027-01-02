import express from "express";
import { validateLaunchToken, validateTelegramInitData } from "./crm-webapp-auth.js";
import { isStudentAppEnabled } from "./crm-webapp-bot.js";
import { handleDemoApi } from "./crm-webapp-demo.js";
import {
  bookPractice,
  cancelHoursFromSettings,
  cancelPracticeBooking,
  onlineWeightFromSettings,
  paymentStubText,
  remainingForSubscription,
} from "./crm-booking.js";
import { buildAppPriceCatalog } from "./crm-app-prices.js";
import { attachPackagePayments, readPaymentRecipient } from "./crm-nbu-payment.js";
import { listUpcomingSessions } from "./crm-sessions.js";
import { readCrmFlag } from "./crm-settings.js";
import {
  findStudentByTelegram,
  isRegisteredStudent,
  loadActiveSubscription,
  loadPreferences,
  registerOrLinkStudent,
  savePreferences,
} from "./crm-student-store.js";

const DEFAULT_RATE = { windowMs: 60_000, max: 60 };

export function isCrmAppDemoAllowed(env = process.env) {
  const nodeEnv = String(env?.NODE_ENV || "").trim().toLowerCase();
  if (nodeEnv !== "production") return true;
  const flag = String(env?.CRM_APP_DEMO || "")
    .trim()
    .toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes" || flag === "on";
}

function truthyQuery(value) {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes";
}

function createRateLimiter({ windowMs, max }) {
  const hits = new Map();
  return function allow(key) {
    const now = Date.now();
    const next = (hits.get(key) || []).filter((stamp) => now - stamp < windowMs);
    if (next.length >= max) {
      hits.set(key, next);
      return false;
    }
    next.push(now);
    hits.set(key, next);
    return true;
  };
}

function bankFromSession(session) {
  if (session.slot?.river_bank === "left" || session.slot?.river_bank === "right") {
    return session.slot.river_bank;
  }
  const raw = `${session.place?.river_bank || ""} ${session.place?.name || ""}`.toLowerCase();
  if (raw.includes("лів") || raw.includes("left")) return "left";
  return "right";
}

function publicStudent(student) {
  if (!student) return null;
  return {
    displayName: student.display_name,
    phone: student.phone,
  };
}

function allowedFormats(session, subscriptionInfo) {
  const formats = [];
  if (
    subscriptionInfo?.subscription &&
    (subscriptionInfo.unlimited || Number(subscriptionInfo.remaining) > 0) &&
    !subscriptionInfo.expired
  ) {
    formats.push("subscription");
  }
  formats.push("single");
  if (session.lessonType?.online_allowed) formats.push("online");
  return formats;
}

function intensityOf(lessonType) {
  const value = Number(lessonType?.intensity);
  if (!Number.isInteger(value) || value < 1 || value > 3) return null;
  return value;
}

function mapSession(session, { bookedIds, subscriptionInfo }) {
  const durationMinutes = Number(session.slot?.duration_minutes || session.lessonType?.duration_minutes || 60);
  return {
    id: session.id,
    startsAt: session.starts_at,
    durationMinutes,
    bank: bankFromSession(session),
    directionSlug: session.lessonType?.slug || session.slot?.lesson_type_slug || "",
    directionName: session.lessonType?.name || "Практика",
    teacherName: session.teacher?.name || "",
    priceUah: Number(session.lessonType?.single_price_uah) || (session.lessonType?.slug === "contemporary" ? 650 : 550),
    intensity: intensityOf(session.lessonType),
    placeName: session.place?.name || "",
    address: session.place?.address || "",
    free: session.free,
    capacity: session.capacity,
    onlineAllowed: Boolean(session.lessonType?.online_allowed),
    formats: allowedFormats(session, subscriptionInfo),
    alreadyBooked: bookedIds.has(session.id),
  };
}

async function loadStudentBookings(supabase, studentId) {
  const { data, error } = await supabase.from("bookings").select("*").eq("student_id", studentId);
  if (error) throw new Error(error.message);
  return data || [];
}

async function subscriptionInfoFor(supabase, studentId) {
  const subscription = await loadActiveSubscription(supabase, studentId);
  const bookings = await loadStudentBookings(supabase, studentId);
  const info = remainingForSubscription(subscription, bookings);
  let planName = null;
  if (subscription?.plan_id) {
    const plan = await supabase
      .from("subscription_plans")
      .select("*")
      .eq("id", subscription.plan_id)
      .maybeSingle();
    planName = plan.data?.name || null;
  }
  return { subscription, bookings, planName, ...info };
}

export function createCrmWebApp({
  supabase,
  botToken = "",
  env = process.env,
  now = () => new Date(),
  siteUrl = "https://mozok-tilo-ruh.kyiv.ua",
  rateLimit = DEFAULT_RATE,
  maxAgeSec = 86_400,
} = {}) {
  const router = express.Router();
  const allow = createRateLimiter({
    windowMs: rateLimit.windowMs ?? DEFAULT_RATE.windowMs,
    max: rateLimit.max ?? DEFAULT_RATE.max,
  });

  router.use("/api/app", async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    const demoRequested = truthyQuery(req.query.demo);
    if (demoRequested && isCrmAppDemoAllowed(env)) {
      const payload = handleDemoApi(req, now(), env);
      const status = payload.ok === false ? 404 : 200;
      return res.status(status).json(payload);
    }

    const initData =
      req.get("X-Telegram-Init-Data") ||
      req.get("Authorization")?.replace(/^tma\s+/i, "") ||
      "";
    const launchToken =
      req.get("X-App-Launch-Token") ||
      String(req.query.launch || "").trim() ||
      "";
    const auth = initData
      ? validateTelegramInitData(initData, botToken, {
          nowMs: now().getTime(),
          maxAgeSec,
        })
      : validateLaunchToken(launchToken, botToken, { nowMs: now().getTime() });
    if (!auth.ok) {
      return res.status(401).json({ ok: false, reason: auth.reason || "unauthorized" });
    }

    if (!allow(`tg:${auth.user.id}`)) {
      return res.status(429).json({ ok: false, reason: "rate_limited" });
    }

    const enabled = await isStudentAppEnabled({ supabase, env, user: auth.user });
    if (!enabled) {
      return res.status(403).json({ ok: false, reason: "gated" });
    }

    req.crmApp = { user: auth.user };
    return next();
  });

  async function requireStudent(req, res) {
    const student = await findStudentByTelegram(supabase, req.crmApp.user.id);
    if (!isRegisteredStudent(student)) {
      res.status(409).json({
        ok: false,
        reason: "unregistered",
        registered: false,
        telegram: {
          firstName: req.crmApp.user.first_name,
          username: req.crmApp.user.username,
        },
        botUrl: "https://t.me/MozokTiloRuh_bot",
      });
      return null;
    }
    return student;
  }

  router.get("/api/app/me", async (req, res) => {
    try {
      const student = await findStudentByTelegram(supabase, req.crmApp.user.id);
      const registered = isRegisteredStudent(student);
      res.json({
        ok: true,
        registered,
        telegram: {
          firstName: req.crmApp.user.first_name,
          username: req.crmApp.user.username,
        },
        student: registered ? publicStudent(student) : null,
        botUrl: "https://t.me/MozokTiloRuh_bot",
        siteUrl,
      });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  router.post("/api/app/register", async (req, res) => {
    try {
      const displayName = String(req.body?.displayName || req.body?.name || "").trim();
      const phone = String(req.body?.phone || "").trim();
      if (!displayName || !phone) {
        return res.status(400).json({ ok: false, reason: "name_and_phone_required" });
      }
      const student = await registerOrLinkStudent({
        supabase,
        telegramUserId: req.crmApp.user.id,
        telegramUsername: req.crmApp.user.username || null,
        displayName,
        phone,
        source: "mini_app",
      });
      res.json({
        ok: true,
        registered: isRegisteredStudent(student),
        student: publicStudent(student),
      });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  router.get("/api/app/home", async (req, res) => {
    try {
      const student = await requireStudent(req, res);
      if (!student) return;
      const bookings = await loadStudentBookings(supabase, student.id);
      const upcomingCount = bookings.filter((row) => row.status === "booked").length;
      res.json({
        ok: true,
        upcomingCount,
        privacyUrl: `${siteUrl}/privacy`,
      });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  router.get("/api/app/week", async (req, res) => {
    try {
      const student = await requireStudent(req, res);
      if (!student) return;
      const flag = await readCrmFlag({ supabase, env });
      const bookings = (await loadStudentBookings(supabase, student.id)).filter(
        (row) => row.status === "booked",
      );
      const sessions = await listUpcomingSessions({
        supabase,
        now: now(),
        days: 14,
        onlineWeight: onlineWeightFromSettings(flag.settings),
      });
      const byId = new Map(sessions.map((row) => [row.id, row]));
      const cancelHours = cancelHoursFromSettings(flag.settings);
      const mine = bookings
        .map((booking) => {
          const session = byId.get(booking.session_id);
          if (!session) return null;
          const starts = new Date(session.starts_at).getTime();
          const lateCancel = starts - now().getTime() <= cancelHours * 60 * 60 * 1000;
          return {
            sessionId: session.id,
            format: booking.format,
            paymentStatus: booking.payment_status || "unpaid",
            startsAt: session.starts_at,
            title: session.lessonType?.name || "Практика",
            bank: bankFromSession(session),
            placeName: session.place?.name || "",
            intensity: intensityOf(session.lessonType),
            lateCancel,
          };
        })
        .filter(Boolean)
        .sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)));
      res.json({ ok: true, cancelHours, bookings: mine });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  router.get("/api/app/schedule", async (req, res) => {
    try {
      const student = await requireStudent(req, res);
      if (!student) return;
      const flag = await readCrmFlag({ supabase, env });
      const sessions = await listUpcomingSessions({
        supabase,
        now: now(),
        days: 14,
        onlineWeight: onlineWeightFromSettings(flag.settings),
      });
      const bookings = await loadStudentBookings(supabase, student.id);
      const bookedIds = new Set(
        bookings.filter((row) => row.status === "booked").map((row) => row.session_id),
      );
      const sub = await subscriptionInfoFor(supabase, student.id);
      const bank = String(req.query.bank || "").trim();
      const direction = String(req.query.direction || "").trim();
      const mapped = sessions
        .map((session) => mapSession(session, { bookedIds, subscriptionInfo: sub }))
        .filter((row) => {
          if (bank && bank !== "all" && row.bank !== bank) return false;
          if (direction && direction !== "all" && row.directionSlug !== direction) return false;
          return true;
        });
      const directions = [];
      const seen = new Set();
      for (const session of sessions) {
        const slug = session.lessonType?.slug;
        if (!slug || seen.has(slug)) continue;
        seen.add(slug);
        directions.push({ slug, name: session.lessonType?.name || slug });
      }
      res.json({ ok: true, days: 14, directions, sessions: mapped });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  router.post("/api/app/book", async (req, res) => {
    try {
      const student = await requireStudent(req, res);
      if (!student) return;
      const sessionId = String(req.body?.sessionId || "").trim();
      const format = String(req.body?.format || "").trim();
      if (!sessionId || !["subscription", "single", "online"].includes(format)) {
        return res.status(400).json({ ok: false, reason: "bad_request" });
      }
      const flag = await readCrmFlag({ supabase, env });
      const sessions = await listUpcomingSessions({
        supabase,
        now: now(),
        days: 14,
        onlineWeight: onlineWeightFromSettings(flag.settings),
      });
      const session = sessions.find((row) => row.id === sessionId);
      if (!session) return res.status(404).json({ ok: false, reason: "session_not_found" });
      const sub = await subscriptionInfoFor(supabase, student.id);
      const formats = allowedFormats(session, sub);
      if (!formats.includes(format)) {
        return res.status(409).json({ ok: false, reason: "format" });
      }
      const result = await bookPractice({
        supabase,
        studentId: student.id,
        sessionId,
        format,
        subscriptionId: format === "subscription" ? sub.subscription?.id || null : null,
        onlineWeight: onlineWeightFromSettings(flag.settings),
        now: now(),
      });
      if (!result.ok) {
        return res.status(409).json({ ok: false, reason: result.reason || "rejected" });
      }
      res.json({
        ok: true,
        booking: {
          sessionId,
          format,
          paymentStatus: result.booking?.payment_status || null,
        },
        paymentHint: format === "subscription" ? null : paymentStubText(),
      });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  router.post("/api/app/cancel", async (req, res) => {
    try {
      const student = await requireStudent(req, res);
      if (!student) return;
      const sessionId = String(req.body?.sessionId || "").trim();
      if (!sessionId) return res.status(400).json({ ok: false, reason: "bad_request" });
      const flag = await readCrmFlag({ supabase, env });
      const result = await cancelPracticeBooking({
        supabase,
        studentId: student.id,
        sessionId,
        cancelledAt: now(),
        confirmLate: Boolean(req.body?.confirmLate),
        cancelHours: cancelHoursFromSettings(flag.settings),
      });
      if (!result.ok && result.reason === "late_needs_confirm") {
        return res.status(409).json({
          ok: false,
          reason: "late_needs_confirm",
          burnsVisit: true,
          message: "До практики менше доби, вона спишеться. Підтвердити скасування?",
        });
      }
      if (!result.ok) {
        return res.status(409).json({ ok: false, reason: result.reason || "rejected" });
      }
      res.json({
        ok: true,
        inTime: result.inTime,
        burnsVisit: result.burnsVisit,
      });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  router.get("/api/app/subscription", async (req, res) => {
    try {
      const student = await requireStudent(req, res);
      if (!student) return;
      const info = await subscriptionInfoFor(supabase, student.id);
      if (!info.subscription) {
        return res.json({
          ok: true,
          subscription: null,
          message: "Активного абонемента зараз немає. Можна записатися разово або онлайн.",
        });
      }
      const mapped = info.mapped || {};
      res.json({
        ok: true,
        subscription: {
          title: info.planName || (info.unlimited ? "Безлімітний абонемент" : "Абонемент"),
          remaining: info.remaining,
          total: mapped.visitsCount ?? info.subscription.total_visits ?? null,
          unlimited: Boolean(info.unlimited),
          validUntil: mapped.endsOn || info.subscription.valid_until || mapped.validUntil || null,
          startsOn: mapped.startsOn || info.subscription.starts_on || null,
          expired: Boolean(info.expired),
          status: info.subscription.status,
        },
      });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  router.get("/api/app/payment", async (req, res) => {
    try {
      const student = await requireStudent(req, res);
      if (!student) return;
      const [pricesRes, typesRes] = await Promise.all([
        supabase.from("prices").select("price_kind, visits_count, amount_uah, lesson_type_id, lesson_types(slug)"),
        supabase.from("lesson_types").select("id, slug, name, online_allowed"),
      ]);
      if (pricesRes.error) throw new Error(pricesRes.error.message);
      if (typesRes.error) throw new Error(typesRes.error.message);
      const typesById = new Map((typesRes.data || []).map((row) => [row.id, row]));
      const priceRows = (pricesRes.data || []).map((row) => ({
        ...row,
        lesson_types: row.lesson_types || typesById.get(row.lesson_type_id) || null,
      }));
      res.json({
        ok: true,
        stub: false,
        ...attachPackagePayments(buildAppPriceCatalog(priceRows, typesRes.data || []), readPaymentRecipient(env)),
      });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  router.get("/api/app/settings", async (req, res) => {
    try {
      const student = await requireStudent(req, res);
      if (!student) return;
      const prefs = await loadPreferences(supabase, student.id);
      res.json({
        ok: true,
        settings: {
          weeklyRequest: prefs.weekly_request !== false,
          quietMode: Boolean(prefs.quiet_mode),
          banks: prefs.banks || ["right", "left"],
        },
      });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  router.put("/api/app/settings", async (req, res) => {
    try {
      const student = await requireStudent(req, res);
      if (!student) return;
      const patch = {};
      if (typeof req.body?.weeklyRequest === "boolean") {
        patch.weekly_request = req.body.weeklyRequest;
      }
      if (typeof req.body?.quietMode === "boolean") {
        patch.quiet_mode = req.body.quietMode;
      }
      if (Array.isArray(req.body?.banks)) {
        patch.banks = req.body.banks.filter((bank) => bank === "left" || bank === "right");
      }
      const prefs = await savePreferences(supabase, student.id, patch);
      res.json({
        ok: true,
        settings: {
          weeklyRequest: prefs.weekly_request !== false,
          quietMode: Boolean(prefs.quiet_mode),
          banks: prefs.banks || ["right", "left"],
        },
      });
    } catch (error) {
      res.status(500).json({ ok: false, reason: "server", error: error.message });
    }
  });

  return router;
}

export function appShellHeaders() {
  return {
    "Content-Security-Policy": [
      "default-src 'self'",
      "script-src 'self' https://telegram.org",
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self'",
      "img-src 'self' data:",
      "connect-src 'self'",
      "frame-ancestors https://web.telegram.org https://telegram.org https://*.telegram.org",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; "),
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
  };
}

export function registerCrmWebApp(app, deps) {
  app.use(createCrmWebApp(deps));
  const sendApp = (req, res) => {
    const headers = appShellHeaders();
    for (const [key, value] of Object.entries(headers)) res.set(key, value);
    res.set("Cache-Control", "no-store");
    res.sendFile(new URL("./app/index.html", import.meta.url).pathname);
  };
  app.get(["/app", "/app/"], sendApp);
}
