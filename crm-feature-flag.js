function truthyFlag(value) {
  if (value === true) return true;
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes" || normalized === "on";
}

/**
 * CRM v2 stays off unless env CRM_V2_ENABLED or settings.crm_v2_enabled is explicitly true.
 * Current group polls, visits and payouts ignore this flag until a later PR wires the new flow.
 */
export function isCrmV2Enabled({ env = process.env, settings = {} } = {}) {
  if (truthyFlag(env?.CRM_V2_ENABLED)) return true;
  if (truthyFlag(settings?.crm_v2_enabled)) return true;
  return false;
}
