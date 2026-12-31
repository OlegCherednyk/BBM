import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isCrmV2Enabled } from "./crm-feature-flag.js";

describe("isCrmV2Enabled", () => {
  it("defaults to off when env and settings are empty", () => {
    assert.equal(isCrmV2Enabled({}), false);
    assert.equal(isCrmV2Enabled({ env: {}, settings: {} }), false);
  });

  it("stays off for explicit false values", () => {
    assert.equal(isCrmV2Enabled({ env: { CRM_V2_ENABLED: "false" } }), false);
    assert.equal(isCrmV2Enabled({ env: { CRM_V2_ENABLED: "0" } }), false);
    assert.equal(isCrmV2Enabled({ settings: { crm_v2_enabled: false } }), false);
  });

  it("turns on only when env or settings explicitly enable it", () => {
    assert.equal(isCrmV2Enabled({ env: { CRM_V2_ENABLED: "true" } }), true);
    assert.equal(isCrmV2Enabled({ env: { CRM_V2_ENABLED: "1" } }), true);
    assert.equal(isCrmV2Enabled({ settings: { crm_v2_enabled: true } }), true);
    assert.equal(isCrmV2Enabled({ settings: { crm_v2_enabled: "true" } }), true);
  });
});

describe("production wiring stays flag-gated", () => {
  it("registers the student bot behind the CRM flag and leaves current visit accounting untouched", () => {
    const serverJs = readFileSync(new URL("./server.js", import.meta.url), "utf8");
    const studentsApi = readFileSync(new URL("./students-api.js", import.meta.url), "utf8");
    const studentBot = readFileSync(new URL("./crm-student-bot.js", import.meta.url), "utf8");
    assert.equal(serverJs.includes("registerCrmStudentBot"), true);
    assert.equal(serverJs.includes("startCrmStudentCron"), true);
    assert.equal(studentBot.includes("readCrmFlag"), true);
    assert.equal(studentsApi.includes("crm-rules.js"), false);
    assert.equal(studentsApi.includes("crm-booking.js"), false);
  });
});
