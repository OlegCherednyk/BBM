function lessonSlug(row) {
  return String(row?.lesson_types?.slug || "").trim().toLowerCase();
}

function amountOf(row) {
  const amount = Number(row?.amount_uah);
  return Number.isFinite(amount) ? amount : null;
}

function comparePriceRows(a, b) {
  const slugCmp = lessonSlug(a).localeCompare(lessonSlug(b));
  if (slugCmp) return slugCmp;
  const kindCmp = String(a?.price_kind || "").localeCompare(String(b?.price_kind || ""));
  if (kindCmp) return kindCmp;
  const visitsA = a?.visits_count == null || a?.visits_count === "" ? Number.POSITIVE_INFINITY : Number(a.visits_count);
  const visitsB = b?.visits_count == null || b?.visits_count === "" ? Number.POSITIVE_INFINITY : Number(b.visits_count);
  if (visitsA !== visitsB) return visitsA - visitsB;
  return (amountOf(a) ?? 0) - (amountOf(b) ?? 0);
}

function firstAmount(rows, predicate) {
  const match = rows.find(predicate);
  return match ? amountOf(match) : undefined;
}

/** Pick homepage prices without depending on Supabase row order. */
export function pickPublicPrices(rows) {
  const sorted = [...(rows || [])].sort(comparePriceRows);
  return {
    singleHour: firstAmount(sorted, (row) => row.price_kind === "single" && lessonSlug(row) === "training"),
    contemporary: firstAmount(sorted, (row) => row.price_kind === "single" && lessonSlug(row) === "contemporary"),
    online: firstAmount(sorted, (row) => row.price_kind === "online"),
    abon4: firstAmount(sorted, (row) => row.price_kind === "abon" && Number(row.visits_count) === 4),
    abon8: firstAmount(sorted, (row) => row.price_kind === "abon" && Number(row.visits_count) === 8),
    abon12: firstAmount(sorted, (row) => row.price_kind === "abon" && Number(row.visits_count) === 12),
    unlimited: firstAmount(
      sorted,
      (row) => row.price_kind === "abon" && (row.visits_count == null || row.visits_count === ""),
    ),
  };
}
