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
