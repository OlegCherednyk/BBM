import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DateTime } from "luxon";
import { parseStartParam } from "./crm-start-param.js";
import { normalizePhone, phonesMatch } from "./crm-phone.js";
import {
  freePlaces,
  listOccurrencePlan,
  kyivWeekday,
} from "./crm-sessions.js";
import {
  bookPractice,
  cancelPracticeBooking,
  defaultBookingFormat,
  describeSubscriptionForStudent,
} from "./crm-booking.js";
import { createMemoryCrmDb } from "./crm-memory-db.js";

const SLOT_MON_18 = {
  id: "slot-mon-flow",
  river_bank: "right",
  lesson_type_slug: "gentle_flow",
  day_of_week: 1,
  start_time: "18:00:00",
  duration_minutes: 60,
  effective_from: "2027-01-04",
  effective_until: null,
};

describe("parseStartParam", () => {
  it("stores utm/source payloads and extracts session ids", () => {
    assert.deepEqual(parseStartParam(""), { source: null, sessionId: null });
    assert.deepEqual(parseStartParam("instagram_ads"), {
      source: "instagram_ads",
      sessionId: null,
    });
    const sessionId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    assert.deepEqual(parseStartParam(`session_${sessionId}`), {
      source: `session_${sessionId}`,
      sessionId,
    });
  });
});

describe("phone matching", () => {
  it("treats local and international Ukrainian numbers as the same", () => {
    assert.equal(normalizePhone("+380 50 123 45 67"), "380501234567");
    assert.equal(phonesMatch("0501234567", "+380501234567"), true);
    assert.equal(phonesMatch("0501234567", "0500000000"), false);
  });
});

describe("session occurrence plan", () => {
  it("uses Sunday=0 like lesson_times and skips dates before effective_from", () => {
    const now = DateTime.fromISO("2027-01-03T10:00:00", { zone: "Europe/Kyiv" });
    assert.equal(kyivWeekday(now), 0);
    const plan = listOccurrencePlan({
      slots: [SLOT_MON_18],
      now,
      days: 14,
    });
    assert.equal(plan.length, 2);
    assert.equal(plan[0].startsAtKyiv.toISODate(), "2027-01-04");
    assert.equal(plan[1].startsAtKyiv.toISODate(), "2027-01-11");
  });

  it("does not emit occurrences that already started", () => {
    const now = DateTime.fromISO("2027-01-04T18:30:00", { zone: "Europe/Kyiv" });
    const plan = listOccurrencePlan({ slots: [SLOT_MON_18], now, days: 7 });
    assert.equal(plan.length, 0);
  });
});

describe("freePlaces", () => {
  it("counts online bookings as 0.5 toward capacity", () => {
    const left = freePlaces({
      capacity: 6,
      onlineWeight: 0.5,
      bookings: [
        { format: "subscription", status: "booked" },
        { format: "online", online: true, status: "booked" },
        { format: "single", status: "cancelled" },
      ],
    });
    assert.equal(left.occupancy, 1.5);
    assert.equal(left.free, 4.5);
  });
});

describe("defaultBookingFormat", () => {
  it("picks subscription when an active pass still has visits", () => {
    assert.equal(
      defaultBookingFormat({
        subscription: { status: "active", remaining: 3, isUnlimited: false, expired: false },
      }),
      "subscription",
    );
    assert.equal(
      defaultBookingFormat({
        subscription: { status: "active", remaining: 0, isUnlimited: false, expired: false },
      }),
      "single",
    );
    assert.equal(defaultBookingFormat({ subscription: null }), "single");
  });
});

describe("bookPractice / cancelPracticeBooking", () => {
  function seededDb() {
    const db = createMemoryCrmDb();
    db.tables.students.push({
      id: "stu-1",
      telegram_user_id: 111,
      display_name: "Олена",
      phone: "380501234567",
    });
    db.tables.students.push({
      id: "stu-2",
      telegram_user_id: 222,
      display_name: "Марія",
      phone: "380671111111",
    });
    db.tables.practice_sessions.push({
      id: "sess-1",
      starts_at: "2027-01-06T16:00:00.000Z",
      capacity: 6,
      status: "booking",
    });
    return db;
  }

  it("books through the atomic rpc and rejects a second booking by the same student", async () => {
    const db = seededDb();
    const first = await bookPractice({
      supabase: db,
      studentId: "stu-1",
      sessionId: "sess-1",
      format: "single",
      now: new Date("2027-01-04T10:00:00.000Z"),
    });
    assert.equal(first.ok, true);
    assert.equal(first.booking.payment_status, "unpaid");

    const again = await bookPractice({
      supabase: db,
      studentId: "stu-1",
      sessionId: "sess-1",
      format: "subscription",
      now: new Date("2027-01-04T10:00:00.000Z"),
    });
    assert.equal(again.ok, false);
    assert.equal(again.reason, "already_booked");
  });

  it("rejects a hall booking when occupancy is already at capacity", async () => {
    const db = seededDb();
    for (let i = 0; i < 6; i += 1) {
      db.tables.students.push({
        id: `extra-${i}`,
        telegram_user_id: 1000 + i,
        display_name: `S${i}`,
      });
      const booked = await bookPractice({
        supabase: db,
        studentId: `extra-${i}`,
        sessionId: "sess-1",
        format: "subscription",
        now: new Date("2027-01-04T10:00:00.000Z"),
      });
      assert.equal(booked.ok, true);
    }
    const overflow = await bookPractice({
      supabase: db,
      studentId: "stu-1",
      sessionId: "sess-1",
      format: "single",
      now: new Date("2027-01-04T10:00:00.000Z"),
    });
    assert.equal(overflow.ok, false);
    assert.equal(overflow.reason, "capacity");
  });

  it("lets two online bookings fill the last hall seat because each weighs 0.5", async () => {
    const db = seededDb();
    db.tables.practice_sessions[0].capacity = 1;
    const a = await bookPractice({
      supabase: db,
      studentId: "stu-1",
      sessionId: "sess-1",
      format: "online",
      now: new Date("2027-01-04T10:00:00.000Z"),
    });
    const b = await bookPractice({
      supabase: db,
      studentId: "stu-2",
      sessionId: "sess-1",
      format: "online",
      now: new Date("2027-01-04T10:00:00.000Z"),
    });
    assert.equal(a.ok, true);
    assert.equal(b.ok, true);
    const c = await bookPractice({
      supabase: db,
      studentId: "stu-1",
      sessionId: "sess-1",
      format: "single",
      now: new Date("2027-01-04T10:00:00.000Z"),
    });
    assert.equal(c.ok, false);
  });

  it("cancels in time without burning a visit and late with a burn after confirmation", async () => {
    const db = seededDb();
    await bookPractice({
      supabase: db,
      studentId: "stu-1",
      sessionId: "sess-1",
      format: "subscription",
      subscriptionId: "sub-1",
      now: new Date("2027-01-04T10:00:00.000Z"),
    });

    const early = await cancelPracticeBooking({
      supabase: db,
      studentId: "stu-1",
      sessionId: "sess-1",
      cancelledAt: new Date("2027-01-05T15:00:00.000Z"),
      confirmLate: false,
      cancelHours: 24,
    });
    assert.equal(early.ok, true);
    assert.equal(early.inTime, true);
    assert.equal(early.booking.burns_visit, false);

    await bookPractice({
      supabase: db,
      studentId: "stu-1",
      sessionId: "sess-1",
      format: "subscription",
      subscriptionId: "sub-1",
      now: new Date("2027-01-05T16:00:00.000Z"),
    });

    const warn = await cancelPracticeBooking({
      supabase: db,
      studentId: "stu-1",
      sessionId: "sess-1",
      cancelledAt: new Date("2027-01-06T10:00:00.000Z"),
      confirmLate: false,
      cancelHours: 24,
    });
    assert.equal(warn.ok, false);
    assert.equal(warn.reason, "late_needs_confirm");

    const late = await cancelPracticeBooking({
      supabase: db,
      studentId: "stu-1",
      sessionId: "sess-1",
      cancelledAt: new Date("2027-01-06T10:00:00.000Z"),
      confirmLate: true,
      cancelHours: 24,
    });
    assert.equal(late.ok, true);
    assert.equal(late.inTime, false);
    assert.equal(late.booking.burns_visit, true);
    assert.equal(late.booking.status, "cancelled");
  });
});

describe("describeSubscriptionForStudent", () => {
  it("shows remaining visits and expiry from the CRM rules module", () => {
    const text = describeSubscriptionForStudent({
      subscription: {
        rules_kind: "v2",
        total_visits: 8,
        is_unlimited: false,
        starts_on: "2027-01-07",
        valid_until: null,
        status: "active",
        freeze_days: 0,
      },
      planName: "Абонемент на 8 практик",
      bookings: [
        { status: "attended" },
        { status: "cancelled", burns_visit: true },
        { status: "booked" },
      ],
      today: "2027-01-10",
    });
    assert.match(text, /6 з 8/);
    assert.match(text, /04\.02\.2027|2027-02-04/);
    assert.match(text, /<b>Мій абонемент<\/b>/);
  });
});
