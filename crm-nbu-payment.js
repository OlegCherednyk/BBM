const NBU_QR_PREFIX = "https://bank.gov.ua/qr/";

export function paymentPurpose(item) {
  return `Оплата: ${String(item?.title || "").trim()}`.slice(0, 140);
}

export function readPaymentRecipient(env = process.env) {
  const recipient = String(env?.PAYMENT_RECIPIENT || "").trim();
  const iban = String(env?.PAYMENT_IBAN || "")
    .replace(/\s+/g, "")
    .toUpperCase();
  const taxId = String(env?.PAYMENT_TAX_ID || "").replace(/\s+/g, "");
  if (!recipient || !isValidUaIban(iban) || !/^\d{8}$|^\d{10}$/.test(taxId)) return null;
  return { recipient, iban, taxId };
}

export function isValidUaIban(iban) {
  if (!/^UA\d{27}$/.test(iban)) return false;
  const rearranged = `${iban.slice(4)}${iban.slice(0, 4)}`;
  const numeric = rearranged.replace(/[A-Z]/g, (char) => String(char.charCodeAt(0) - 55));
  let remainder = 0;
  for (const digit of numeric) remainder = (remainder * 10 + Number(digit)) % 97;
  return remainder === 1;
}

export function formatNbuAmount(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) return null;
  const rounded = Math.round(value * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return `UAH${text}`;
}

export function buildNbuPaymentUrl({ recipient, iban, taxId, amount, purpose }) {
  const amountField = formatNbuAmount(amount);
  const cleanPurpose = String(purpose || "").trim();
  if (!recipient || !isValidUaIban(iban) || !taxId || !amountField || !cleanPurpose) return null;
  const payload = [
    "BCD",
    "002",
    "1",
    "UCT",
    "",
    recipient,
    iban,
    amountField,
    taxId,
    "",
    "",
    cleanPurpose,
    "",
  ].join("\n");
  return `${NBU_QR_PREFIX}${Buffer.from(payload, "utf8").toString("base64url")}`;
}

export function decodeNbuPaymentUrl(url) {
  const raw = String(url || "");
  if (!raw.startsWith(NBU_QR_PREFIX)) return null;
  const payload = Buffer.from(raw.slice(NBU_QR_PREFIX.length), "base64url").toString("utf8");
  const lines = payload.split("\n");
  if (lines.length < 13 || lines[0] !== "BCD") return null;
  const amountMatch = /^UAH(\d+(?:\.\d{1,2})?)$/.exec(lines[7] || "");
  return {
    version: lines[1],
    encoding: lines[2],
    recipient: lines[5],
    iban: lines[6],
    amount: amountMatch ? Number(amountMatch[1]) : null,
    taxId: lines[8],
    purpose: lines[11],
  };
}

export function attachPackagePayments(catalog, recipient) {
  const paint = (row) => {
    const purpose = paymentPurpose(row);
    const paymentUrl = recipient
      ? buildNbuPaymentUrl({
          recipient: recipient.recipient,
          iban: recipient.iban,
          taxId: recipient.taxId,
          amount: row.amount,
          purpose,
        })
      : null;
    return {
      ...row,
      paymentAmount: row.amount,
      paymentPurpose: purpose,
      paymentUrl,
    };
  };
  return {
    ...catalog,
    singles: (catalog.singles || []).map(paint),
    packages: (catalog.packages || []).map(paint),
    paymentConfigured: Boolean(recipient),
  };
}
