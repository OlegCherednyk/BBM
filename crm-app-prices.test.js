import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildAppPriceCatalog } from "./crm-app-prices.js";

const rows = [
  { price_kind: "single", visits_count: 1, amount_uah: 550, lesson_types: { slug: "training" } },
  { price_kind: "single", visits_count: 1, amount_uah: 650, lesson_types: { slug: "contemporary" } },
  { price_kind: "online", visits_count: 1, amount_uah: 300, lesson_types: { slug: "training" } },
  { price_kind: "abon", visits_count: 4, amount_uah: 2000, lesson_types: { slug: "training" } },
  { price_kind: "abon", visits_count: 8, amount_uah: 3600, lesson_types: { slug: "training" } },
  { price_kind: "abon", visits_count: 12, amount_uah: 4800, lesson_types: { slug: "training" } },
  { price_kind: "abon", visits_count: null, amount_uah: 6000, lesson_types: { slug: "training" } },
];

const directions = [
  { slug: "training", name: "Тренаж", online_allowed: true },
  { slug: "contemporary", name: "Сучасний танець", online_allowed: false },
];

describe("buildAppPriceCatalog", () => {
  it("computes per-practice price, discount, and savings from the price rows", () => {
    const catalog = buildAppPriceCatalog(rows, directions);
    const four = catalog.packages.find((row) => row.id === "abon4");
    const eight = catalog.packages.find((row) => row.id === "abon8");
    const twelve = catalog.packages.find((row) => row.id === "abon12");
    assert.equal(four.perPractice, 500);
    assert.equal(four.discountPct, 9);
    assert.equal(four.dropVsPreviousPct, null);
    assert.equal(eight.perPractice, 450);
    assert.equal(eight.discountPct, 18);
    assert.equal(eight.dropVsPreviousPct, 10);
    assert.equal(twelve.perPractice, 400);
    assert.equal(twelve.discountPct, 27);
    assert.equal(twelve.dropVsPreviousPct, 11);
    assert.equal(twelve.bestValue, true);
    assert.equal(eight.bestValue, false);
    assert.equal(catalog.singles.find((row) => row.id === "contemporary").amount, 650);
    assert.match(catalog.packages.find((row) => row.id === "unlimited").included, /12/);
    assert.equal(catalog.packages.find((row) => row.id === "abon4").included, "");
    assert.deepEqual(catalog.directions, ["Тренаж", "Сучасний танець"]);
    assert.match(catalog.terms.join(" "), /28/);
    assert.match(catalog.note, /студії/);
  });
});
