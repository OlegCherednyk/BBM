import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const migrationsDir = new URL("./supabase/migrations/", import.meta.url);

function readMigrations() {
  const files = readdirSync(migrationsDir)
    .filter((name) => name.endsWith(".sql"))
    .sort();
  return files.map((name) => ({
    name,
    sql: readFileSync(join(migrationsDir.pathname, name), "utf8"),
  }));
}

describe("CRM stage-1 migrations", () => {
  it("stores timestamped SQL files under supabase/migrations", () => {
    const files = readMigrations();
    assert.ok(files.length >= 4);
    for (const file of files) {
      assert.match(file.name, /^\d{14}_.+\.sql$/);
    }
  });

  it("enables admin-only RLS on teachers, lessons, smm_prices and places_prices", () => {
    const sql = readMigrations()
      .map((file) => file.sql)
      .join("\n");
    for (const table of ["teachers", "lessons", "smm_prices", "places_prices"]) {
      assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, "i"));
      assert.match(sql, new RegExp(`on public\\.${table}`, "i"));
    }
    assert.match(sql, /\(select auth\.uid\(\)\)/);
    assert.match(sql, /admin_allowlist/);
    assert.match(sql, /revoke all on table public\.teachers from anon/i);
    assert.match(sql, /revoke all on table public\.lessons from anon/i);
    assert.match(sql, /revoke all on table public\.smm_prices from anon/i);
    assert.match(sql, /revoke all on table public\.places_prices from anon/i);
    assert.match(sql, /grant select, insert, update, delete on table public\.teachers to authenticated/i);
  });

  it("seeds settings, six directions, 2027 schedule, v2 plans and the 40B address fix", () => {
    const sql = readMigrations()
      .map((file) => file.sql)
      .join("\n");
    assert.match(sql, /create table if not exists public\.app_settings/i);
    assert.match(sql, /crm_v2_enabled/);
    assert.match(sql, /'crm_v2_enabled',\s*'false'/);
    assert.match(sql, /Дбайливий flow/);
    assert.match(sql, /Стретчинг/);
    assert.match(sql, /Пробуджуюча руханка/);
    assert.match(sql, /Мобілізуюча практика/);
    assert.match(sql, /crm_schedule_slots/);
    assert.match(sql, /2027-01-04/);
    assert.match(sql, /subscription_plans/);
    assert.match(sql, /2000/);
    assert.match(sql, /3600/);
    assert.match(sql, /4800/);
    assert.match(sql, /6000/);
    assert.match(sql, /rules_kind/);
    assert.match(sql, /practice_sessions/);
    assert.match(sql, /create table if not exists public\.bookings/i);
    assert.match(sql, /40Б/);
    assert.match(sql, /40Д/);
    assert.doesNotMatch(sql, /drop table public\.subscriptions/i);
    assert.doesNotMatch(sql, /delete from public\.subscriptions/i);
    assert.doesNotMatch(sql, /delete from public\.lesson_times/i);
    assert.doesNotMatch(sql, /delete from public\.lessons/i);
  });

  it("puts the new public prices live without a 2027-01-04 price gate", () => {
    const sql = readMigrations()
      .map((file) => file.sql)
      .join("\n");
    assert.match(sql, /drop constraint if exists lesson_types_slug_check/i);
    assert.match(sql, /gentle_flow/);
    assert.match(sql, /update public\.prices/i);
    assert.match(sql, /amount_uah = 550/);
    assert.match(sql, /amount_uah = 650/);
    assert.match(sql, /visits_count = 4/);
    assert.match(sql, /amount_uah = 2000/);
    assert.match(sql, /2000/);
    assert.match(sql, /3600/);
    assert.match(sql, /4800/);
    assert.match(sql, /6000/);
    assert.match(sql, /'online'/);
    assert.match(sql, /300/);
    assert.doesNotMatch(sql, /prices_effective_from/);
    assert.doesNotMatch(sql, /20270104/);
    const plans = readMigrations().find((file) => file.name.includes("crm_subscriptions_v2"));
    assert.ok(plans);
    assert.doesNotMatch(plans.sql, /2027-01-04/);
  });

  it("adds student-bot columns, payment stub status and atomic booking functions", () => {
    const sql = readMigrations()
      .map((file) => file.sql)
      .join("\n");
    assert.match(sql, /alter table public\.students add column if not exists source/i);
    assert.match(sql, /student_preferences/);
    assert.match(sql, /bot_deliveries/);
    assert.match(sql, /payment_status/);
    assert.match(sql, /crm_book_practice/);
    assert.match(sql, /crm_cancel_booking/);
    assert.match(sql, /for update/i);
    assert.match(sql, /p_online_weight/);
  });

  it("seeds crm_v2_testers as an empty jsonb array if the setting is missing", () => {
    const files = readMigrations();
    const testers = files.find((file) => file.name.includes("crm_v2_testers"));
    assert.ok(testers, "expected a crm_v2_testers migration file");
    assert.match(testers.sql, /crm_v2_testers/);
    assert.match(testers.sql, /'\[\]'::jsonb/);
    assert.match(testers.sql, /on conflict \(key\) do nothing/i);
  });
});
