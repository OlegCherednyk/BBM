import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import express from "express";
import { createRequireAdmin, isProtectedApiPath } from "./admin-auth.js";
import { isPublicStaticPath, mountPublicStatic } from "./public-static.js";
import { fileURLToPath } from "node:url";
import path from "node:path";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

function mockSupabase({ usersByToken = {}, allowlistedIds = [] } = {}) {
  const allowed = new Set(allowlistedIds);
  return {
    auth: {
      async getUser(token) {
        const user = usersByToken[token];
        if (!user) return { data: { user: null }, error: { message: "invalid token" } };
        return { data: { user }, error: null };
      },
    },
    from(table) {
      assert.equal(table, "admin_allowlist");
      const filters = {};
      const builder = {
        select() {
          return builder;
        },
        eq(column, value) {
          filters[column] = value;
          return builder;
        },
        async maybeSingle() {
          const userId = filters.user_id;
          if (userId && allowed.has(userId)) return { data: { user_id: userId }, error: null };
          return { data: null, error: null };
        },
      };
      return builder;
    },
  };
}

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

function adminApp(supabaseAdmin) {
  const app = express();
  app.use(express.json());
  const requireAdmin = createRequireAdmin(supabaseAdmin);
  app.use("/api/admin", requireAdmin);
  app.use("/api/telegram", requireAdmin);
  app.get("/api/admin/students", (_req, res) => res.json({ ok: true, rows: [] }));
  app.get("/api/telegram/health", (_req, res) => res.json({ ok: true }));
  app.get("/api/public-config", (_req, res) => res.json({ ok: true }));
  app.post("/api/signup", (_req, res) => res.json({ ok: true }));
  return app;
}

describe("protected vs public API paths", () => {
  it("treats admin and telegram control routes as protected", () => {
    assert.equal(isProtectedApiPath("/api/admin/students"), true);
    assert.equal(isProtectedApiPath("/api/telegram/health"), true);
    assert.equal(isProtectedApiPath("/api/telegram/teachers/vote"), true);
  });

  it("leaves site signup, payments, visits and public config open", () => {
    assert.equal(isProtectedApiPath("/api/signup"), false);
    assert.equal(isProtectedApiPath("/api/public-config"), false);
    assert.equal(isProtectedApiPath("/api/wayforpay/service"), false);
    assert.equal(isProtectedApiPath("/api/open-day"), false);
    assert.equal(isProtectedApiPath("/api/open-day/pay"), false);
    assert.equal(isProtectedApiPath("/api/open-day/seats"), false);
    assert.equal(isProtectedApiPath("/api/open-day/visit"), false);
    assert.equal(isProtectedApiPath("/api/open-day/payment-status"), false);
    assert.equal(isProtectedApiPath("/api/home/visit"), false);
  });
});

describe("admin API auth", () => {
  it("returns 401 when the admin request has no token", async () => {
    const app = adminApp(mockSupabase());
    await withServer(app, async (base) => {
      const res = await fetch(`${base}/api/admin/students`);
      assert.equal(res.status, 401);
      const body = await res.json();
      assert.equal(body.ok, false);
    });
  });

  it("returns 401 when the bearer token is not a valid Supabase user", async () => {
    const app = adminApp(mockSupabase());
    await withServer(app, async (base) => {
      const res = await fetch(`${base}/api/admin/students`, {
        headers: { Authorization: "Bearer not-a-real-token" },
      });
      assert.equal(res.status, 401);
    });
  });

  it("returns 403 when the user is not in admin_allowlist", async () => {
    const app = adminApp(
      mockSupabase({
        usersByToken: { "user-token": { id: "user-1", email: "a@example.com" } },
        allowlistedIds: [],
      }),
    );
    await withServer(app, async (base) => {
      const res = await fetch(`${base}/api/admin/students`, {
        headers: { Authorization: "Bearer user-token" },
      });
      assert.equal(res.status, 403);
      const body = await res.json();
      assert.equal(body.ok, false);
    });
  });

  it("lets an allowlisted admin through", async () => {
    const app = adminApp(
      mockSupabase({
        usersByToken: { "admin-token": { id: "admin-1", email: "admin@example.com" } },
        allowlistedIds: ["admin-1"],
      }),
    );
    await withServer(app, async (base) => {
      const res = await fetch(`${base}/api/admin/students`, {
        headers: { Authorization: "Bearer admin-token" },
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
    });
  });

  it("protects telegram control routes the same way", async () => {
    const app = adminApp(mockSupabase());
    await withServer(app, async (base) => {
      const res = await fetch(`${base}/api/telegram/health`);
      assert.equal(res.status, 401);
    });
  });

  it("does not require a token for public signup or public-config", async () => {
    const app = adminApp(mockSupabase());
    await withServer(app, async (base) => {
      const config = await fetch(`${base}/api/public-config`);
      const signup = await fetch(`${base}/api/signup`, { method: "POST" });
      assert.equal(config.status, 200);
      assert.equal(signup.status, 200);
    });
  });
});

describe("public static allowlist", () => {
  it("allows live site pages and assets", () => {
    for (const p of [
      "/",
      "/index.html",
      "/logo_bbm_circle.png",
      "/assets/css/styles.css",
      "/assets/js/script.js",
      "/admin/",
      "/admin/index.html",
      "/admin/students.html",
      "/open-day/",
      "/open-day/landing.html",
      "/subscription-utils.js",
    ]) {
      assert.equal(isPublicStaticPath(p), true, p);
    }
  });

  it("blocks server code, SQL, package files, docs and tests", () => {
    for (const p of [
      "/server.js",
      "/students-api.js",
      "/package.json",
      "/package-lock.json",
      "/supabase/add_students_table.sql",
      "/scripts/lesson-discount-check.js",
      "/docs/superpowers/specs/2026-05-09-students-subscriptions-design.md",
      "/admin-auth.test.js",
      "/.env",
      "/.git/config",
      "/.cursor/skills/bbm-project/SKILL.md",
      "/.cursor/skills/SOURCES.md",
    ]) {
      assert.equal(isPublicStaticPath(p), false, p);
    }
  });
});

describe("static file serving", () => {
  it("serves the homepage and hides server files", async () => {
    const app = express();
    mountPublicStatic(app, rootDir);
    await withServer(app, async (base) => {
      const home = await fetch(`${base}/`);
      const admin = await fetch(`${base}/admin/`);
      const openDay = await fetch(`${base}/open-day/`);
      const css = await fetch(`${base}/assets/css/styles.css`);
      const logo = await fetch(`${base}/logo_bbm_circle.png`);
      const utils = await fetch(`${base}/subscription-utils.js`);
      const serverJs = await fetch(`${base}/server.js`);
      const sql = await fetch(`${base}/supabase/add_students_table.sql`);
      const pkg = await fetch(`${base}/package.json`);
      const cursorSkill = await fetch(`${base}/.cursor/skills/bbm-project/SKILL.md`);
      const cursorSources = await fetch(`${base}/.cursor/skills/SOURCES.md`);

      assert.equal(home.status, 200);
      assert.equal(admin.status, 200);
      assert.equal(openDay.status, 200);
      assert.equal(css.status, 200);
      assert.equal(logo.status, 200);
      assert.equal(utils.status, 200);
      assert.equal(serverJs.status, 404);
      assert.equal(sql.status, 404);
      assert.equal(pkg.status, 404);
      assert.equal(cursorSkill.status, 404);
      assert.equal(cursorSources.status, 404);

      const homeText = await home.text();
      assert.match(homeText, /mozok\.tilo\.ruh/);
      const leaked = await serverJs.text();
      assert.equal(leaked.includes("SUPABASE_SERVICE_ROLE_KEY"), false);
    });
  });
});

describe("admin frontend sends the session token", () => {
  it("attaches Authorization on admin API helpers and raw admin fetches", () => {
    const adminJs = readFileSync(new URL("./assets/js/admin.js", import.meta.url), "utf8");
    const studentsJs = readFileSync(new URL("./assets/js/admin-students.js", import.meta.url), "utf8");
    const subsJs = readFileSync(new URL("./assets/js/admin-subscriptions.js", import.meta.url), "utf8");
    const apiJs = readFileSync(new URL("./assets/js/admin-api.js", import.meta.url), "utf8");

    assert.match(apiJs, /Authorization/);
    assert.match(apiJs, /Bearer/);
    assert.match(apiJs, /getSession/);
    assert.match(apiJs, /401/);
    assert.match(apiJs, /403/);
    assert.match(adminJs, /admin-api\.js/);
    assert.match(studentsJs, /admin-api\.js/);
    assert.match(subsJs, /admin-api\.js/);
    assert.equal(adminJs.includes('fetch("/api/admin/'), false);
    assert.equal(adminJs.includes("fetch(`/api/admin/"), false);
    assert.equal(adminJs.includes('fetch("/api/telegram/'), false);
  });
});

describe("server wiring", () => {
  it("protects admin routes, restricts static files, and registers student routes before the error handler", () => {
    const server = readFileSync(new URL("./server.js", import.meta.url), "utf8");
    assert.equal(server.includes('express.static(".")'), false);
    assert.match(server, /createRequireAdmin/);
    assert.match(server, /mountPublicStatic/);
    assert.match(server, /app\.use\("\/api\/admin"/);
    assert.match(server, /app\.use\("\/api\/telegram"/);

    const studentsAt = server.indexOf("registerStudentRoutes(app, supabaseAdmin)");
    const errorHandlerAt = server.indexOf("app.use((err, req, res, next)");
    assert.ok(studentsAt > -1 && errorHandlerAt > -1);
    assert.ok(studentsAt < errorHandlerAt, "registerStudentRoutes must run before the error handler");
  });
});
