import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { pickPublicPrices } from "./assets/js/public-prices.js";

const rows = [
  { price_kind: "abon", visits_count: 8, amount_uah: 3600, lesson_types: { slug: "training" } },
  { price_kind: "single", visits_count: 1, amount_uah: 650, lesson_types: { slug: "contemporary" } },
  { price_kind: "abon", visits_count: 4, amount_uah: 2000, lesson_types: { slug: "contemporary" } },
  { price_kind: "online", visits_count: 1, amount_uah: 300, lesson_types: { slug: "training" } },
  { price_kind: "abon", visits_count: null, amount_uah: 6000, lesson_types: { slug: "training" } },
  { price_kind: "single", visits_count: 1, amount_uah: 550, lesson_types: { slug: "training" } },
  { price_kind: "abon", visits_count: 12, amount_uah: 4800, lesson_types: { slug: "contemporary" } },
  { price_kind: "abon", visits_count: 4, amount_uah: 2000, lesson_types: { slug: "training" } },
];

describe("pickPublicPrices", () => {
  it("returns the spec amounts regardless of input order", () => {
    const expected = {
      singleHour: 550,
      contemporary: 650,
      online: 300,
      abon4: 2000,
      abon8: 3600,
      abon12: 4800,
      unlimited: 6000,
    };
    assert.deepEqual(pickPublicPrices(rows), expected);
    assert.deepEqual(pickPublicPrices([...rows].reverse()), expected);
  });

  it("picks the contemporary slug first when shared package amounts still differ", () => {
    const mixed = [
      { price_kind: "abon", visits_count: 4, amount_uah: 1600, lesson_types: { slug: "training" } },
      { price_kind: "abon", visits_count: 4, amount_uah: 2000, lesson_types: { slug: "contemporary" } },
    ];
    assert.equal(pickPublicPrices(mixed).abon4, 2000);
    assert.equal(pickPublicPrices([...mixed].reverse()).abon4, 2000);
  });
});
