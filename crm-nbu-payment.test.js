import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAppPriceCatalog } from "./crm-app-prices.js";
import {
  attachPackagePayments,
  buildBankPaymentUrl,
  buildNbuPaymentUrl,
  decodeBankPaymentUrl,
  decodeNbuPaymentUrl,
  paymentBanks,
  paymentPurpose,
  readPaymentRecipient,
} from "./crm-nbu-payment.js";

const recipient = {
  recipient: "Тестовий отримувач",
  iban: "UA453220010000000000000000000",
  taxId: "1234567890",
};

const rows = [
  { price_kind: "single", visits_count: 1, amount_uah: 550, lesson_types: { slug: "training" } },
  { price_kind: "single", visits_count: 1, amount_uah: 650, lesson_types: { slug: "contemporary" } },
  { price_kind: "online", visits_count: 1, amount_uah: 300, lesson_types: { slug: "training" } },
  { price_kind: "abon", visits_count: 4, amount_uah: 2000, lesson_types: { slug: "training" } },
  { price_kind: "abon", visits_count: 8, amount_uah: 3600, lesson_types: { slug: "training" } },
  { price_kind: "abon", visits_count: 12, amount_uah: 4800, lesson_types: { slug: "training" } },
  { price_kind: "abon", visits_count: null, amount_uah: 6000, lesson_types: { slug: "training" } },
];

describe("NBU payment links", () => {
  it("encodes and decodes amount and purpose", () => {
    const url = buildNbuPaymentUrl({
      ...recipient,
      amount: 550,
      purpose: "Оплата: Практика 1 година",
    });
    const decoded = decodeNbuPaymentUrl(url);
    assert.equal(decoded.amount, 550);
    assert.equal(decoded.purpose, "Оплата: Практика 1 година");
    assert.equal(decoded.recipient, recipient.recipient);
    assert.equal(decoded.iban, recipient.iban);
  });

  it("builds a separate full-price payment for every package", () => {
    const catalog = attachPackagePayments(buildAppPriceCatalog(rows, []), recipient);
    const items = [...catalog.singles, ...catalog.packages];
    assert.equal(items.length, 7);
    for (const item of items) {
      const decoded = decodeNbuPaymentUrl(item.paymentUrl);
      assert.equal(item.paymentAmount, item.amount);
      assert.equal(decoded.amount, item.amount);
      if (item.perPractice != null) assert.notEqual(decoded.amount, item.perPractice);
      assert.equal(decoded.purpose, paymentPurpose(item));
      assert.match(decoded.purpose, new RegExp(item.title));
    }
    const four = items.find((row) => row.id === "abon4");
    assert.equal(four.amount, 2000);
    assert.equal(four.perPractice, 500);
    assert.equal(decodeNbuPaymentUrl(four.paymentUrl).amount, 2000);
  });

  it("follows the current catalog price instead of a hard-coded sum", () => {
    const changed = rows.map((row) =>
      row.price_kind === "abon" && row.visits_count === 4 ? { ...row, amount_uah: 2100 } : row,
    );
    const catalog = attachPackagePayments(buildAppPriceCatalog(changed, []), recipient);
    const four = catalog.packages.find((row) => row.id === "abon4");
    assert.equal(decodeNbuPaymentUrl(four.paymentUrl).amount, 2100);
  });

  it("reads recipient details only from environment configuration", () => {
    assert.equal(readPaymentRecipient({}), null);
    assert.deepEqual(
      readPaymentRecipient({
        PAYMENT_RECIPIENT: recipient.recipient,
        PAYMENT_IBAN: recipient.iban,
        PAYMENT_TAX_ID: recipient.taxId,
      }),
      recipient,
    );
  });

  it("builds bank app links that carry the same full amount and purpose", () => {
    const catalog = attachPackagePayments(buildAppPriceCatalog(rows, []), recipient);
    const items = [...catalog.singles, ...catalog.packages];
    const banks = paymentBanks();
    assert.ok(banks.some((bank) => bank.id === "monobank" && bank.name === "monobank"));
    assert.ok(banks.some((bank) => bank.id === "privat24" && bank.name === "Privat24"));
    assert.ok(banks.some((bank) => bank.id === "sense" && bank.name === "Sense Bank"));
    for (const item of items) {
      assert.equal(item.paymentRecipient, recipient.recipient);
      assert.equal(item.paymentIban, recipient.iban);
      assert.equal(item.paymentTaxId, recipient.taxId);
      assert.equal(item.paymentQrUrl, item.paymentUrl);
      assert.equal(item.paymentBanks.length, banks.length);
      for (const bank of item.paymentBanks) {
        for (const platform of ["ios", "android"]) {
          const decoded = decodeBankPaymentUrl(bank[`${platform}Url`]);
          assert.equal(decoded.amount, item.amount);
          assert.equal(decoded.purpose, paymentPurpose(item));
          assert.equal(decoded.iban, recipient.iban);
          if (item.perPractice != null) assert.notEqual(decoded.amount, item.perPractice);
        }
      }
    }
    const four = items.find((row) => row.id === "abon4");
    const mono = four.paymentBanks.find((bank) => bank.id === "monobank");
    assert.match(mono.iosUrl, /^mono:\/\/bank\.gov\.ua\/qr\//);
    assert.match(mono.androidUrl, /package=com\.ftband\.mono/);
    assert.equal(decodeBankPaymentUrl(mono.iosUrl).amount, 2000);
    assert.equal(
      decodeBankPaymentUrl(
        buildBankPaymentUrl({ platform: "ios", bankId: "privat24", paymentUrl: four.paymentUrl }),
      ).purpose,
      "Оплата: 4 практики",
    );
  });
});
