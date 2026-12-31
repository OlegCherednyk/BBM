import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_CRM_RULES,
  occupancyWeight,
  canAcceptBooking,
  isMinimumReached,
  evaluateCancellation,
  startSubscriptionOnFirstVisit,
  isSubscriptionExpired,
  remainingSubscriptionVisits,
  applySubscriptionDeduction,
  applyFreeze,
  usesLegacySubscriptionRules,
} from "./crm-rules.js";

const RIGHT = { capacity: 6, minParticipants: 2, onlineWeight: 0.5 };
const LEFT = { capacity: 8, minParticipants: 3, onlineWeight: 0.5 };

describe("occupancyWeight", () => {
  it("counts a hall booking as 1 and an online booking as 0.5", () => {
    assert.equal(occupancyWeight({ format: "subscription", online: false }), 1);
    assert.equal(occupancyWeight({ format: "online", online: true }), 0.5);
    assert.equal(occupancyWeight({ format: "single", online: true }, 0.5), 0.5);
  });
});

describe("canAcceptBooking", () => {
  it("accepts a hall booking while occupancy is below capacity", () => {
    const result = canAcceptBooking({
      bookings: [{ format: "subscription" }, { format: "single" }],
      format: "subscription",
      ...RIGHT,
    });
    assert.equal(result.ok, true);
    assert.equal(result.occupancy, 2);
  });

  it("counts online as 0.5 toward the right-bank capacity of 6", () => {
    const bookings = [
      { format: "subscription" },
      { format: "subscription" },
      { format: "subscription" },
      { format: "subscription" },
      { format: "subscription" },
      { format: "online", online: true },
      { format: "online", online: true },
    ];
    const full = canAcceptBooking({ bookings, format: "online", online: true, ...RIGHT });
    assert.equal(full.ok, false);
    assert.equal(full.reason, "capacity");
    assert.equal(full.occupancy, 6);

    const onlineStillFits = canAcceptBooking({
      bookings: bookings.slice(0, 5).concat([{ format: "online", online: true }]),
      format: "online",
      online: true,
      ...RIGHT,
    });
    assert.equal(onlineStillFits.ok, true);
    assert.equal(onlineStillFits.occupancy, 5.5);

    const hallDoesNotFit = canAcceptBooking({
      bookings: bookings.slice(0, 5).concat([{ format: "online", online: true }]),
      format: "subscription",
      ...RIGHT,
    });
    assert.equal(hallDoesNotFit.ok, false);
    assert.equal(hallDoesNotFit.reason, "capacity");
  });

  it("ignores cancelled, waitlist and no-show rows when checking capacity", () => {
    const result = canAcceptBooking({
      bookings: [
        { format: "subscription", status: "cancelled" },
        { format: "subscription", status: "waitlist" },
        { format: "subscription", status: "no_show" },
        { format: "subscription", status: "booked" },
      ],
      format: "single",
      ...RIGHT,
    });
    assert.equal(result.ok, true);
    assert.equal(result.occupancy, 1);
  });

  it("uses left-bank capacity of 8", () => {
    const bookings = Array.from({ length: 8 }, () => ({ format: "subscription" }));
    const result = canAcceptBooking({ bookings, format: "subscription", ...LEFT });
    assert.equal(result.ok, false);
    assert.equal(result.reason, "capacity");
  });
});

describe("isMinimumReached", () => {
  it("matches the spec examples for the right bank minimum of 2", () => {
    assert.equal(
      isMinimumReached({ inStudio: 1, online: 2, minParticipants: 2, onlineWeight: 0.5 }),
      true,
    );
    assert.equal(
      isMinimumReached({ inStudio: 1, online: 1, minParticipants: 2, onlineWeight: 0.5 }),
      false,
    );
    assert.equal(
      isMinimumReached({ inStudio: 0, online: 4, minParticipants: 2, onlineWeight: 0.5 }),
      false,
    );
  });

  it("requires at least one person in the hall even if online weight meets the minimum", () => {
    assert.equal(
      isMinimumReached({ inStudio: 0, online: 6, minParticipants: 3, onlineWeight: 0.5 }),
      false,
    );
  });

  it("uses the left-bank minimum of 3", () => {
    assert.equal(
      isMinimumReached({ inStudio: 2, online: 2, minParticipants: 3, onlineWeight: 0.5 }),
      true,
    );
    assert.equal(
      isMinimumReached({ inStudio: 2, online: 1, minParticipants: 3, onlineWeight: 0.5 }),
      false,
    );
  });
});

describe("evaluateCancellation", () => {
  const startsAt = "2027-01-06T16:00:00.000Z"; // 18:00 Kyiv

  it("does not burn a visit when cancelled more than 24 hours before start", () => {
    const result = evaluateCancellation({
      startsAt,
      cancelledAt: "2027-01-05T15:59:59.000Z",
      cancelHours: 24,
    });
    assert.equal(result.inTime, true);
    assert.equal(result.burnsVisit, false);
    assert.equal(result.status, "cancelled");
  });

  it("burns a visit when cancelled exactly at the 24 hour boundary or later", () => {
    const atBoundary = evaluateCancellation({
      startsAt,
      cancelledAt: "2027-01-05T16:00:00.000Z",
      cancelHours: 24,
    });
    assert.equal(atBoundary.inTime, false);
    assert.equal(atBoundary.burnsVisit, true);

    const late = evaluateCancellation({
      startsAt,
      cancelledAt: "2027-01-06T10:00:00.000Z",
      cancelHours: 24,
    });
    assert.equal(late.inTime, false);
    assert.equal(late.burnsVisit, true);
  });

  it("does not burn a visit when the studio cancels or the minimum is missed", () => {
    const studio = evaluateCancellation({
      startsAt,
      cancelledAt: "2027-01-06T12:00:00.000Z",
      cancelHours: 24,
      cancelledBy: "studio",
    });
    assert.equal(studio.burnsVisit, false);

    const underMin = evaluateCancellation({
      startsAt,
      cancelledAt: "2027-01-06T00:00:00.000Z",
      cancelHours: 24,
      cancelledBy: "minimum",
    });
    assert.equal(underMin.burnsVisit, false);
  });
});

describe("v2 subscription lifecycle", () => {
  const purchased = {
    rulesKind: "v2",
    visitsCount: 8,
    durationDays: 28,
    isUnlimited: false,
    startsOn: null,
    endsOn: null,
    freezeUsed: false,
    freezeDays: 0,
  };

  it("starts on the first attended visit and lasts 28 days", () => {
    const started = startSubscriptionOnFirstVisit(purchased, "2027-01-07");
    assert.equal(started.startsOn, "2027-01-07");
    assert.equal(started.endsOn, "2027-02-04");
    const again = startSubscriptionOnFirstVisit(started, "2027-01-10");
    assert.equal(again.startsOn, "2027-01-07");
    assert.equal(again.endsOn, "2027-02-04");
  });

  it("is not expired before the first visit", () => {
    assert.equal(isSubscriptionExpired(purchased, "2027-03-01"), false);
  });

  it("expires on the end date after 28 days", () => {
    const started = startSubscriptionOnFirstVisit(purchased, "2027-01-07");
    assert.equal(isSubscriptionExpired(started, "2027-02-03"), false);
    assert.equal(isSubscriptionExpired(started, "2027-02-04"), true);
  });

  it("deducts only attended visits and late cancellations", () => {
    const started = startSubscriptionOnFirstVisit(purchased, "2027-01-07");
    const remaining = remainingSubscriptionVisits(started, [
      { status: "attended" },
      { status: "cancelled", burnsVisit: true },
      { status: "cancelled", burnsVisit: false },
      { status: "booked" },
      { status: "no_show" },
    ]);
    assert.equal(remaining, 6);

    const afterAttend = applySubscriptionDeduction(started, { status: "attended" });
    assert.equal(afterAttend.usedVisits, 1);
    const afterLate = applySubscriptionDeduction(afterAttend, {
      status: "cancelled",
      burnsVisit: true,
    });
    assert.equal(afterLate.usedVisits, 2);
    const afterEarly = applySubscriptionDeduction(afterLate, {
      status: "cancelled",
      burnsVisit: false,
    });
    assert.equal(afterEarly.usedVisits, 2);
  });

  it("does not decrement remaining visits for unlimited plans", () => {
    const unlimited = startSubscriptionOnFirstVisit(
      { ...purchased, visitsCount: null, isUnlimited: true },
      "2027-01-07",
    );
    assert.equal(remainingSubscriptionVisits(unlimited, [{ status: "attended" }]), null);
  });
});

describe("applyFreeze", () => {
  const started = startSubscriptionOnFirstVisit(
    {
      rulesKind: "v2",
      visitsCount: 4,
      durationDays: 28,
      isUnlimited: false,
      startsOn: null,
      endsOn: null,
      freezeUsed: false,
      freezeDays: 0,
    },
    "2027-01-07",
  );

  it("extends the end date by the freeze length and marks freeze as used", () => {
    const frozen = applyFreeze(started, {
      freezeStartsOn: "2027-01-14",
      freezeDays: 7,
      maxFreezeDays: 7,
    });
    assert.equal(frozen.ok, true);
    assert.equal(frozen.subscription.freezeUsed, true);
    assert.equal(frozen.subscription.freezeDays, 7);
    assert.equal(frozen.subscription.endsOn, "2027-02-11");
  });

  it("allows up to 12 freeze days for unlimited plans", () => {
    const unlimited = startSubscriptionOnFirstVisit(
      { ...started, visitsCount: null, isUnlimited: true, freezeUsed: false, freezeDays: 0 },
      "2027-01-07",
    );
    const frozen = applyFreeze(unlimited, {
      freezeStartsOn: "2027-01-20",
      freezeDays: 12,
      maxFreezeDays: 12,
    });
    assert.equal(frozen.ok, true);
    assert.equal(frozen.subscription.endsOn, "2027-02-16");
  });

  it("rejects a second freeze and a freeze longer than the plan maximum", () => {
    const first = applyFreeze(started, {
      freezeStartsOn: "2027-01-14",
      freezeDays: 3,
      maxFreezeDays: 7,
    });
    const second = applyFreeze(first.subscription, {
      freezeStartsOn: "2027-01-21",
      freezeDays: 2,
      maxFreezeDays: 7,
    });
    assert.equal(second.ok, false);
    assert.equal(second.reason, "already_used");

    const tooLong = applyFreeze(started, {
      freezeStartsOn: "2027-01-14",
      freezeDays: 8,
      maxFreezeDays: 7,
    });
    assert.equal(tooLong.ok, false);
    assert.equal(tooLong.reason, "too_long");
  });
});

describe("legacy subscriptions", () => {
  it("keeps old subscriptions on legacy rules", () => {
    assert.equal(usesLegacySubscriptionRules({ rulesKind: "legacy" }), true);
    assert.equal(usesLegacySubscriptionRules({}), true);
    assert.equal(usesLegacySubscriptionRules({ rulesKind: "v2" }), false);
  });

  it("does not rewrite a legacy subscription start or expiry through v2 helpers", () => {
    const legacy = {
      rulesKind: "legacy",
      visitsCount: 8,
      startsOn: null,
      endsOn: "2026-12-01",
      validUntil: "2026-12-01",
    };
    const started = startSubscriptionOnFirstVisit(legacy, "2027-01-07");
    assert.equal(started.startsOn, null);
    assert.equal(started.endsOn, "2026-12-01");
    assert.equal(isSubscriptionExpired(legacy, "2026-12-02"), true);
    assert.equal(isSubscriptionExpired(legacy, "2026-11-30"), false);
  });
});

describe("DEFAULT_CRM_RULES", () => {
  it("matches the spec numbers", () => {
    assert.equal(DEFAULT_CRM_RULES.onlineWeight, 0.5);
    assert.equal(DEFAULT_CRM_RULES.cancelHours, 24);
    assert.equal(DEFAULT_CRM_RULES.subscriptionDurationDays, 28);
    assert.equal(DEFAULT_CRM_RULES.rightBank.capacity, 6);
    assert.equal(DEFAULT_CRM_RULES.rightBank.minParticipants, 2);
    assert.equal(DEFAULT_CRM_RULES.leftBank.capacity, 8);
    assert.equal(DEFAULT_CRM_RULES.leftBank.minParticipants, 3);
    assert.equal(DEFAULT_CRM_RULES.freezeDaysStandard, 7);
    assert.equal(DEFAULT_CRM_RULES.freezeDaysUnlimited, 12);
    assert.equal(DEFAULT_CRM_RULES.pricesEffectiveFrom, "2027-01-04");
  });
});
