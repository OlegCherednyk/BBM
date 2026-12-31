import { isCrmV2Enabled } from "./crm-feature-flag.js";

function unwrapSetting(value) {
  if (value && typeof value === "object" && !Array.isArray(value) && "value" in value) {
    return value.value;
  }
  return value;
}

export async function loadAppSettings(supabase) {
  if (!supabase) return {};
  const { data, error } = await supabase.from("app_settings").select("key, value");
  if (error) throw new Error(error.message);
  const settings = {};
  for (const row of data || []) {
    settings[row.key] = unwrapSetting(row.value);
  }
  return settings;
}

export async function readCrmFlag({ supabase, env = process.env } = {}) {
  let settings = {};
  try {
    settings = await loadAppSettings(supabase);
  } catch {
    settings = {};
  }
  return {
    enabled: isCrmV2Enabled({ env, settings }),
    settings,
  };
}

export function numericSetting(settings, key, fallback) {
  const raw = settings?.[key];
  const num = Number(raw);
  return Number.isFinite(num) ? num : fallback;
}

export function textSetting(settings, key, fallback = "") {
  const raw = settings?.[key];
  if (raw == null || raw === "") return fallback;
  return String(raw);
}
