const NBU_QR_PREFIX = "https://bank.gov.ua/qr/";

const BANKS = [
  { id: "monobank", name: "monobank", androidPackage: "com.ftband.mono", iosScheme: "mono" },
  { id: "privat24", name: "Privat24", androidPackage: "ua.privatbank.ap24", iosScheme: "privat24" },
  { id: "sense", name: "Sense Bank", androidPackage: "ua.alfabank.mobile.android", iosScheme: "alfabank" },
  { id: "pumb", name: "PUMB", androidPackage: "com.fuib.android.spot.online", iosScheme: "pumb-online.app" },
  { id: "abank", name: "A-Bank", androidPackage: "ua.com.abank", iosScheme: "abank24" },
  { id: "izibank", name: "izibank", androidPackage: "ua.izibank.app", iosScheme: "izibank" },
  { id: "otp", name: "OTP Bank", androidPackage: "ua.otpbank.android", iosScheme: "otpbank" },
  { id: "ukrgasbank", name: "Ukrgasbank", androidPackage: "com.ugb.app", iosScheme: "ugb" },
  { id: "vostok", name: "Банк Восток", androidPackage: "com.vostok.bv", iosScheme: "vostok" },
  { id: "globus", name: "Глобус Банк", androidPackage: "com.t18.bone.personal.globus", iosScheme: "globus" },
  { id: "creditdnepr", name: "Кредит Дніпро", androidPackage: "com.creditdnepr.mb", iosScheme: "creditdnepr" },
  { id: "raiffeisen", name: "Райффайзен", androidPackage: "ua.raiffeisen.myraif", iosScheme: "myraif" },
  { id: "oschadbank", name: "Ощадбанк", androidPackage: "ua.oschadbank.online24", iosScheme: "oschadbank" },
  { id: "ukrsibbank", name: "Укрсиббанк", androidPackage: "com.ukrsibbank.uso.android", iosScheme: "com.ukrsibbank.ukrsibonline.new" },
];

export function paymentPurpose(item) {
  return `Оплата: ${String(item?.title || "").trim()}`.slice(0, 140);
}

export function paymentBanks() {
  return BANKS.map(({ id, name }) => ({ id, name }));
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

export function nbuPaymentToken(paymentUrl) {
  const raw = String(paymentUrl || "");
  if (!raw.startsWith(NBU_QR_PREFIX)) return null;
  const token = raw.slice(NBU_QR_PREFIX.length).trim();
  return token || null;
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

export function buildBankPaymentUrl({ platform, bankId, paymentUrl }) {
  const token = nbuPaymentToken(paymentUrl);
  const bank = BANKS.find((row) => row.id === bankId);
  if (!token || !bank) return null;
  const encoded = encodeURIComponent(token);
  if (platform === "android") {
    return `intent://bank.gov.ua/qr/${encoded}#Intent;scheme=https;package=${bank.androidPackage};end`;
  }
  if (platform === "ios") {
    return `${bank.iosScheme}://bank.gov.ua/qr/${encoded}`;
  }
  return null;
}

export function decodeBankPaymentUrl(url) {
  const match = /bank\.gov\.ua\/qr\/([^?#]+)/.exec(String(url || ""));
  if (!match) return null;
  return decodeNbuPaymentUrl(`${NBU_QR_PREFIX}${decodeURIComponent(match[1])}`);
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
      paymentQrUrl: paymentUrl,
      paymentRecipient: recipient?.recipient || null,
      paymentIban: recipient?.iban || null,
      paymentTaxId: recipient?.taxId || null,
      paymentBanks: paymentUrl
        ? BANKS.map((bank) => ({
            id: bank.id,
            name: bank.name,
            iosUrl: buildBankPaymentUrl({ platform: "ios", bankId: bank.id, paymentUrl }),
            androidUrl: buildBankPaymentUrl({ platform: "android", bankId: bank.id, paymentUrl }),
          }))
        : [],
    };
  };
  return {
    ...catalog,
    singles: (catalog.singles || []).map(paint),
    packages: (catalog.packages || []).map(paint),
    paymentConfigured: Boolean(recipient),
  };
}
