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

function dropVsPrevious(per, previousPer) {
  if (!per || !previousPer) return null;
  const drop = Math.round((1 - per / previousPer) * 100);
  return drop > 0 ? drop : null;
}

export function buildAppPriceCatalog(priceRows, directions = []) {
  const picked = pickPublicPrices(priceRows);
  const single = money(picked.singleHour);
  const validity = DEFAULT_CRM_RULES.subscriptionDurationDays;
  const freeze = DEFAULT_CRM_RULES.freezeDaysStandard;
  const freezeUnlimited = DEFAULT_CRM_RULES.freezeDaysUnlimited;

  const singles = [
    picked.singleHour != null && {
      id: "single",
      title: "Практика 1 година",
      amount: picked.singleHour,
      included: "60 хвилин у студії.",
    },
    picked.contemporary != null && {
      id: "contemporary",
      title: "Сучасний танець",
      amount: picked.contemporary,
      included: "90 хвилин. В абонементі списує один візит.",
    },
    picked.online != null && {
      id: "online",
      title: "Онлайн-практика",
      amount: picked.online,
      included: "Якщо напрям дозволяє онлайн.",
    },
  ].filter(Boolean);

  const defs = [
    { id: "abon4", title: "4 практики", visits: 4, amount: picked.abon4, freezeDays: freeze },
    { id: "abon8", title: "8 практик", visits: 8, amount: picked.abon8, freezeDays: freeze },
    { id: "abon12", title: "12 практик", visits: 12, amount: picked.abon12, freezeDays: freeze },
    { id: "unlimited", title: "Безліміт", visits: null, amount: picked.unlimited, freezeDays: freezeUnlimited },
  ].filter((row) => row.amount != null);

  let previousPer = null;
  const packages = defs.map((row) => {
    const per = perPractice(row.amount, row.visits);
    const item = {
      id: row.id,
      title: row.title,
      amount: row.amount,
      visits: row.visits,
      perPractice: per,
      discountPct: discountPct(per, single),
      dropVsPreviousPct: dropVsPrevious(per, previousPer),
      bestValue: false,
      included: row.visits ? "" : `Скільки завгодно за ${validity} днів, заморозка ${row.freezeDays} днів.`,
    };
    if (per) previousPer = per;
    return item;
  });

  const finite = packages.filter((row) => row.perPractice != null);
  const best = finite.reduce((winner, row) => (!winner || row.perPractice < winner.perPractice ? row : winner), null);
  if (best) best.bestValue = true;

  return {
    singles,
    packages,
    directions: (directions || []).map((row) => row.name).filter(Boolean),
    terms: [
      `${validity} днів від першого візиту`,
      `Заморозка один раз: ${freeze} днів, безліміт ${freezeUnlimited}`,
      "Студія і онлайн",
    ],
    contemporaryNote: "Сучасний танець разово має окрему ціну. В абонементі списує один візит.",
    note: "Оплата поки що в студії.",
    validityDays: validity,
  };
}
