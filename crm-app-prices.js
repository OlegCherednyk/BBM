import { pickPublicPrices } from "./assets/js/public-prices.js";
import { DEFAULT_CRM_RULES } from "./crm-rules.js";

function money(amount) {
  return Number.isFinite(Number(amount)) ? Number(amount) : null;
}

function perPractice(amount, visits) {
  if (!visits) return null;
  return Math.round(Number(amount) / Number(visits));
}

function discountPct(per, single) {
  if (!per || !single) return null;
  return Math.round((1 - per / single) * 100);
}

function directionsLine(directions) {
  const names = (directions || []).map((row) => row.name).filter(Boolean);
  if (!names.length) return "Усі напрями студії.";
  return `Напрями: ${names.join(", ")}.`;
}

function onlineLine(directions) {
  const online = (directions || []).filter((row) => row.online_allowed).map((row) => row.name);
  if (!online.length) return "Онлайн лише там, де напрям це дозволяє.";
  return `Студія і онлайн, де дозволено: ${online.join(", ")}.`;
}

export function buildAppPriceCatalog(priceRows, directions = []) {
  const picked = pickPublicPrices(priceRows);
  const single = money(picked.singleHour);
  const validity = DEFAULT_CRM_RULES.subscriptionDurationDays;
  const freeze = DEFAULT_CRM_RULES.freezeDaysStandard;
  const freezeUnlimited = DEFAULT_CRM_RULES.freezeDaysUnlimited;
  const shared = "Студія і онлайн, де напрям це дозволяє.";

  const singles = [
    picked.singleHour != null && {
      id: "single",
      title: "Практика 1 година",
      amount: picked.singleHour,
      included: "Одне заняття в студії, 60 хвилин.",
    },
    picked.contemporary != null && {
      id: "contemporary",
      title: "Сучасний танець",
      amount: picked.contemporary,
      included: "Разове заняття 90 хвилин. В абонементі сучасний танець списує один візит.",
    },
    picked.online != null && {
      id: "online",
      title: "Онлайн-практика",
      amount: picked.online,
      included: "Одне онлайн-заняття, якщо напрям дозволяє онлайн.",
    },
  ].filter(Boolean);

  const defs = [
    { id: "abon4", title: "4 практики", visits: 4, amount: picked.abon4, freezeDays: freeze },
    { id: "abon8", title: "8 практик", visits: 8, amount: picked.abon8, freezeDays: freeze },
    { id: "abon12", title: "12 практик", visits: 12, amount: picked.abon12, freezeDays: freeze },
    { id: "unlimited", title: "Безліміт", visits: null, amount: picked.unlimited, freezeDays: freezeUnlimited },
  ].filter((row) => row.amount != null);

  let previous = single ? { perPractice: single, visits: 1, amount: single } : null;
  const packages = defs.map((row) => {
    const per = perPractice(row.amount, row.visits);
    const savingVsPrevious =
      previous && row.visits
        ? previous.perPractice * row.visits - row.amount
        : previous && !row.visits
          ? null
          : null;
    const item = {
      id: row.id,
      title: row.title,
      amount: row.amount,
      visits: row.visits,
      perPractice: per,
      discountPct: discountPct(per, single),
      savingVsPrevious: savingVsPrevious > 0 ? savingVsPrevious : null,
      bestValue: false,
      included: row.visits
        ? `${validity} днів від першого візиту. Заморозка один раз на ${row.freezeDays} днів. ${shared}`
        : `${validity} днів від першого візиту. Без обмеження візитів. Заморозка один раз на ${row.freezeDays} днів. ${shared}`,
    };
    if (row.visits) previous = { perPractice: per, visits: row.visits, amount: row.amount };
    return item;
  });

  const finite = packages.filter((row) => row.perPractice != null);
  const best = finite.reduce((winner, row) => (!winner || row.perPractice < winner.perPractice ? row : winner), null);
  if (best) best.bestValue = true;

  return {
    singles,
    packages,
    directionsNote: `${directionsLine(directions)} ${onlineLine(directions)}`,
    contemporaryNote: "Сучасний танець разово має окрему ціну. В абонементі він списує один візит, як інші напрями.",
    note: "Оплата поки що в студії.",
    validityDays: validity,
  };
}
