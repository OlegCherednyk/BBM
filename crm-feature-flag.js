function truthyFlag(value) {
  if (value === true) return true;
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes" || normalized === "on";
}

/**
 * CRM v2 stays off unless env CRM_V2_ENABLED or settings.crm_v2_enabled is explicitly true.
 * When the flag is off, private student handlers stay silent and group polls keep working as today.
 */
export function isCrmV2Enabled({ env = process.env, settings = {} } = {}) {
  if (truthyFlag(env?.CRM_V2_ENABLED)) return true;
  if (truthyFlag(settings?.crm_v2_enabled)) return true;
  return false;
}
