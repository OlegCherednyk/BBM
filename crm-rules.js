/** Pure CRM v2 domain rules. Current polls, visits and payouts do not import this module. */

export const DEFAULT_CRM_RULES = {
  onlineWeight: 0.5,
  cancelHours: 24,
  subscriptionDurationDays: 28,
  freezeDaysStandard: 7,
  freezeDaysUnlimited: 12,
  pricesEffectiveFrom: "2027-01-04",
  rightBank: { capacity: 6, minParticipants: 2 },
  leftBank: { capacity: 8, minParticipants: 3 },
};

const OCCUPYING_STATUSES = new Set(["booked", "attended"]);

function asDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date: ${value}`);
  }
  return date;
}

function addDaysIso(isoDate, days) {
  const [year, month, day] = String(isoDate).split("-").map(Number);
  const utc = Date.UTC(year, month - 1, day + Number(days));
  return new Date(utc).toISOString().slice(0, 10);
}

function bookingOccupiesSeat(booking) {
  const status = booking?.status || "booked";
  return OCCUPYING_STATUSES.has(status);
}

function isOnlineBooking(booking) {
  return booking?.online === true || booking?.format === "online";
}

export function occupancyWeight(booking, onlineWeight = DEFAULT_CRM_RULES.onlineWeight) {
  return isOnlineBooking(booking) ? Number(onlineWeight) : 1;
}

export function currentOccupancy(bookings, onlineWeight = DEFAULT_CRM_RULES.onlineWeight) {
  return (bookings || [])
    .filter(bookingOccupiesSeat)
    .reduce((sum, booking) => sum + occupancyWeight(booking, onlineWeight), 0);
}

export function canAcceptBooking({
  bookings = [],
  format = "subscription",
  online = false,
  capacity,
  onlineWeight = DEFAULT_CRM_RULES.onlineWeight,
}) {
  const occupancy = currentOccupancy(bookings, onlineWeight);
  const next = occupancy + occupancyWeight({ format, online }, onlineWeight);
  if (next > Number(capacity)) {
    return { ok: false, reason: "capacity", occupancy, next };
  }
  return { ok: true, occupancy, next };
}

export function isMinimumReached({
  inStudio,
  online,
  minParticipants,
  onlineWeight = DEFAULT_CRM_RULES.onlineWeight,
}) {
  const hall = Math.max(0, Number(inStudio) || 0);
  if (hall < 1) return false;
  const weighted = hall + Math.max(0, Number(online) || 0) * Number(onlineWeight);
  return weighted >= Number(minParticipants);
}

export function evaluateCancellation({
  startsAt,
  cancelledAt,
  cancelHours = DEFAULT_CRM_RULES.cancelHours,
  cancelledBy = "student",
}) {
  if (cancelledBy === "studio" || cancelledBy === "minimum") {
    return { inTime: true, burnsVisit: false, status: "cancelled" };
  }
  const remainingMs = asDate(startsAt).getTime() - asDate(cancelledAt).getTime();
  const inTime = remainingMs > Number(cancelHours) * 60 * 60 * 1000;
  return {
    inTime,
    burnsVisit: !inTime,
    status: "cancelled",
  };
}

export function usesLegacySubscriptionRules(subscription) {
  return !subscription || subscription.rulesKind !== "v2";
}

export function startSubscriptionOnFirstVisit(subscription, visitDate) {
  if (usesLegacySubscriptionRules(subscription)) {
    return { ...subscription };
  }
  if (subscription.startsOn) {
    return { ...subscription };
  }
  const durationDays = Number(subscription.durationDays) || DEFAULT_CRM_RULES.subscriptionDurationDays;
  const freezeDays = Math.max(0, Number(subscription.freezeDays) || 0);
  return {
    ...subscription,
    startsOn: visitDate,
    endsOn: addDaysIso(visitDate, durationDays + freezeDays),
  };
}

export function isSubscriptionExpired(subscription, onDate) {
  if (usesLegacySubscriptionRules(subscription)) {
    const until = subscription?.validUntil || subscription?.endsOn;
    if (!until) return false;
    return String(onDate) > String(until);
  }
  if (!subscription?.startsOn || !subscription?.endsOn) return false;
  return String(onDate) >= String(subscription.endsOn);
}

function bookingBurnsVisit(booking) {
  if (!booking) return false;
  if (booking.status === "attended") return true;
  if (booking.status === "cancelled" && booking.burnsVisit) return true;
  return false;
}

export function remainingSubscriptionVisits(subscription, bookings = []) {
  if (subscription?.isUnlimited || subscription?.visitsCount == null) return null;
  const usedFromBookings = (bookings || []).filter(bookingBurnsVisit).length;
  const used = Math.max(Number(subscription.usedVisits) || 0, usedFromBookings);
  return Math.max(0, Number(subscription.visitsCount) - used);
}

export function applySubscriptionDeduction(subscription, booking) {
  if (!bookingBurnsVisit(booking)) {
    return { ...subscription, usedVisits: Number(subscription.usedVisits) || 0 };
  }
  return {
    ...subscription,
    usedVisits: (Number(subscription.usedVisits) || 0) + 1,
  };
}

export function applyFreeze(subscription, { freezeStartsOn, freezeDays, maxFreezeDays }) {
  if (subscription?.freezeUsed) {
    return { ok: false, reason: "already_used", subscription };
  }
  const days = Number(freezeDays);
  const maxDays = Number(maxFreezeDays);
  if (!Number.isFinite(days) || days < 1 || days > maxDays) {
    return { ok: false, reason: "too_long", subscription };
  }
  if (!subscription?.endsOn) {
    return { ok: false, reason: "not_started", subscription };
  }
  return {
    ok: true,
    subscription: {
      ...subscription,
      freezeUsed: true,
      freezeStartsOn,
      freezeDays: days,
      endsOn: addDaysIso(subscription.endsOn, days),
    },
  };
}
