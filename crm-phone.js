/** ponytail: compare phones by digits so +380 and 0xx forms still match the same student. */

export function normalizePhone(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10 && digits.startsWith("0")) return `38${digits}`;
  if (digits.length === 11 && digits.startsWith("80")) return `3${digits}`;
  return digits;
}

export function phonesMatch(left, right) {
  const a = normalizePhone(left);
  const b = normalizePhone(right);
  return Boolean(a) && a === b;
}
