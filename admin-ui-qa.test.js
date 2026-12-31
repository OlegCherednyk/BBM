import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { describe, it } from "node:test";
import express from "express";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { isPublicStaticPath, mountPublicStatic } from "./public-static.js";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const PREVIEW_PAGES = [
  "/admin/_events-preview.html",
  "/admin/_stats-payout-preview.html",
  "/admin/_stats-range-preview.html",
  "/admin/_stats-views-preview.html",
];

async function withServer(app, fn) {
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

describe("admin preview mocks are not public", () => {
  it("does not keep the static preview HTML files in the repo", () => {
    for (const urlPath of PREVIEW_PAGES) {
      const filePath = path.join(rootDir, urlPath);
      assert.equal(existsSync(filePath), false, urlPath);
    }
  });

  it("returns 404 for the old preview URLs", async () => {
    const app = express();
    mountPublicStatic(app, rootDir);
    await withServer(app, async (base) => {
      for (const urlPath of PREVIEW_PAGES) {
        assert.equal(isPublicStaticPath(urlPath), true, `${urlPath} is still under /admin`);
        const res = await fetch(`${base}${urlPath}`);
        assert.equal(res.status, 404, urlPath);
      }
    });
  });
});

describe("admin nav includes lesson types", () => {
  it("lists lesson-types.html in the grouped admin navigation", () => {
    const nav = readFileSync(new URL("./assets/js/admin-nav.js", import.meta.url), "utf8");
    assert.match(nav, /lesson-types\.html/);
    assert.match(nav, /Типи занять/);
    assert.match(nav, /id: "lesson-types"/);
  });
});

describe("admin supabase client and logout", () => {
  it("creates the browser client in one shared admin module", () => {
    const files = [
      "./assets/js/admin.js",
      "./assets/js/admin-api.js",
      "./assets/js/admin-students.js",
      "./assets/js/admin-subscriptions.js",
      "./assets/js/admin-events.js",
    ];
    const sources = Object.fromEntries(
      files.map((file) => [file, readFileSync(new URL(file, import.meta.url), "utf8")]),
    );
    assert.match(sources["./assets/js/admin-api.js"], /export async function getAdminSupabase/);
    assert.equal(sources["./assets/js/admin-api.js"].includes("createClient("), true);
    for (const file of files.filter((f) => f !== "./assets/js/admin-api.js")) {
      assert.equal(sources[file].includes("createClient("), false, file);
      assert.match(sources[file], /getAdminSupabase/);
    }
  });

  it("signs out only the current browser session", () => {
    const adminJs = readFileSync(new URL("./assets/js/admin.js", import.meta.url), "utf8");
    assert.match(adminJs, /signOut\(\s*\{\s*scope:\s*["']local["']\s*\}/);
    assert.equal(adminJs.includes("scope: \"global\""), false);
    assert.equal(adminJs.includes("scope: 'global'"), false);
  });
});

describe("public calendar month change", () => {
  it("resets the selected day when the visible month changes", () => {
    const script = readFileSync(new URL("./assets/js/script.js", import.meta.url), "utf8");
    assert.match(script, /function syncSelectedDayToView/);
    assert.match(script, /calPrev\.addEventListener\("click"[\s\S]*syncSelectedDayToView/);
    assert.match(script, /calNext\.addEventListener\("click"[\s\S]*syncSelectedDayToView/);
  });
});

function parseCssColor(value) {
  const hex = String(value).trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const raw = hex[1].length === 3 ? hex[1].split("").map((ch) => ch + ch).join("") : hex[1];
    return {
      r: parseInt(raw.slice(0, 2), 16),
      g: parseInt(raw.slice(2, 4), 16),
      b: parseInt(raw.slice(4, 6), 16),
      a: 1,
    };
  }
  const rgb = String(value)
    .trim()
    .match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  if (!rgb) throw new Error(`Unsupported color: ${value}`);
  return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]), a: rgb[4] == null ? 1 : Number(rgb[4]) };
}

function composite(fg, bg) {
  const a = fg.a;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

function relLum({ r, g, b }) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(fg, bg) {
  const a = relLum(fg);
  const b = relLum(bg);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

function cssBlock(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{([^}]+)\\}`));
  assert.ok(match, `missing ${selector}`);
  return match[1];
}

function cssProp(block, prop) {
  const match = block.match(new RegExp(`${prop}\\s*:\\s*([^;]+);`));
  assert.ok(match, `missing ${prop}`);
  return match[1].trim();
}

describe("public calendar contrast and mobile back-to-top", () => {
  const css = readFileSync(new URL("./assets/css/styles.css", import.meta.url), "utf8");

  it("keeps calendar text at WCAG AA on a solid dark background", () => {
    const cal = cssBlock(css, ".hero-cal");
    const bg = parseCssColor(cssProp(cal, "background"));
    assert.equal(bg.a, 1, "calendar background must be opaque");

    const checks = [
      [".hero-cal__weekdays", 4.5],
      [".hero-cal__day", 4.5],
      [".hero-cal__detail-date", 4.5],
      [".hero-cal__day--muted", 3],
    ];
    for (const [selector, min] of checks) {
      const fg = composite(parseCssColor(cssProp(cssBlock(css, selector), "color")), bg);
      const ratio = contrastRatio(fg, bg);
      assert.ok(ratio >= min, `${selector} contrast ${ratio.toFixed(2)} < ${min}`);
    }
  });

  it("keeps the mobile back-to-top button clear of pricing cards", () => {
    assert.match(css, /@media \(max-width: 700px\) \{[\s\S]*\.section\.pricing[\s\S]*padding-right:/);
    assert.match(css, /@media \(max-width: 700px\) \{[\s\S]*\.scroll-top[\s\S]*right:\s*8px/);
  });
});
