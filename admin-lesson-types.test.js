import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import express from "express";
import { createRequireAdmin } from "./admin-auth.js";
import { createMemoryCrmDb } from "./crm-memory-db.js";
import { parseLessonTypeIntensity, registerAdminLessonTypeRoutes } from "./admin-lesson-types.js";

function mockAdminDb() {
  const db = createMemoryCrmDb();
  db.tables.lesson_types.push(
    { id: "lt-flow", slug: "gentle_flow", name: "Дбайливий flow", duration_minutes: 60, intensity: 1, sort_order: 30 },
    { id: "lt-train", slug: "training", name: "Тренаж", duration_minutes: 60, intensity: 2, sort_order: 20 },
    { id: "lt-cont", slug: "contemporary", name: "Сучасний танець", duration_minutes: 90, intensity: 3, sort_order: 10 },
  );
  db.tables.admin_allowlist = [{ user_id: "admin-1" }];
  return {
    auth: {
      async getUser(token) {
        if (token === "admin-token") return { data: { user: { id: "admin-1", email: "admin@example.com" } }, error: null };
        return { data: { user: null }, error: { message: "invalid token" } };
      },
    },
    from(table) {
      if (table === "admin_allowlist") {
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
            const row = db.tables.admin_allowlist.find((item) => item.user_id === filters.user_id);
            return { data: row || null, error: null };
          },
        };
        return builder;
      }
      return db.from(table);
    },
    tables: db.tables,
  };
}

async function withServer(supabaseAdmin, fn) {
  const app = express();
  app.use(express.json());
  app.use("/api/admin", createRequireAdmin(supabaseAdmin));
  registerAdminLessonTypeRoutes(app, supabaseAdmin);
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
  }
}

describe("lesson type intensity parsing", () => {
  it("accepts only integers 1, 2 and 3", () => {
    assert.equal(parseLessonTypeIntensity(1), 1);
    assert.equal(parseLessonTypeIntensity("2"), 2);
    assert.equal(parseLessonTypeIntensity(3), 3);
    assert.equal(parseLessonTypeIntensity(0), null);
    assert.equal(parseLessonTypeIntensity(4), null);
    assert.equal(parseLessonTypeIntensity(1.5), null);
    assert.equal(parseLessonTypeIntensity("nope"), null);
    assert.equal(parseLessonTypeIntensity(null), null);
  });
});

describe("admin lesson type intensity API", () => {
  it("rejects unauthenticated intensity updates", async () => {
    const db = mockAdminDb();
    await withServer(db, async (base) => {
      const res = await fetch(`${base}/api/admin/lesson-types/lt-flow`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ intensity: 2 }),
      });
      assert.equal(res.status, 401);
      assert.equal(db.tables.lesson_types.find((row) => row.id === "lt-flow").intensity, 1);
    });
  });

  it("rejects intensity outside 1..3", async () => {
    const db = mockAdminDb();
    await withServer(db, async (base) => {
      const res = await fetch(`${base}/api/admin/lesson-types/lt-flow`, {
        method: "PATCH",
        headers: { Authorization: "Bearer admin-token", "Content-Type": "application/json" },
        body: JSON.stringify({ intensity: 9 }),
      });
      assert.equal(res.status, 400);
      const body = await res.json();
      assert.equal(body.ok, false);
      assert.equal(db.tables.lesson_types.find((row) => row.id === "lt-flow").intensity, 1);
    });
  });

  it("saves a valid intensity for an allowlisted admin", async () => {
    const db = mockAdminDb();
    await withServer(db, async (base) => {
      const res = await fetch(`${base}/api/admin/lesson-types/lt-flow`, {
        method: "PATCH",
        headers: { Authorization: "Bearer admin-token", "Content-Type": "application/json" },
        body: JSON.stringify({ intensity: 3 }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.lessonType.intensity, 3);
      assert.equal(db.tables.lesson_types.find((row) => row.id === "lt-flow").intensity, 3);
    });
  });
});

describe("admin lesson types picker markup", () => {
  it("renders a keyboard radiogroup of three difficulty circles", () => {
    const adminJs = readFileSync(new URL("./assets/js/admin.js", import.meta.url), "utf8");
    const adminCss = readFileSync(new URL("./assets/css/admin.css", import.meta.url), "utf8");
    const page = readFileSync(new URL("./admin/lesson-types.html", import.meta.url), "utf8");
    assert.match(adminJs, /role="radiogroup"/);
    assert.match(adminJs, /role="radio"/);
    assert.match(adminJs, /Складність \$\{/);
    assert.match(adminJs, /\/api\/admin\/lesson-types\//);
    assert.match(adminJs, /fetchAdminJson/);
    assert.match(adminCss, /\.admin-intensity/);
    assert.match(adminCss, /#cdaa8e/i);
    assert.match(adminCss, /#70872c/i);
    assert.match(adminCss, /#351d13/i);
    assert.match(page, /складність/i);
  });
});
