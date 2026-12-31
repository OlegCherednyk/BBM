import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1?bundle";
import { getSupabaseConfig } from "./runtime-supabase-config.js";

/** @type {Promise<import("@supabase/supabase-js").SupabaseClient | null> | null} */
let clientPromise = null;

async function getBrowserClient() {
  if (!clientPromise) {
    clientPromise = getSupabaseConfig().then(({ url, anonKey }) => {
      if (!url || !anonKey) return null;
      return createClient(url, anonKey);
    });
  }
  return clientPromise;
}

/** Shared browser client so admin pages do not spawn extra GoTrueClient instances. */
export async function getAdminSupabase() {
  return getBrowserClient();
}

export async function getAdminAccessToken() {
  const supabase = await getBrowserClient();
  if (!supabase) return "";
  const { data } = await supabase.auth.getSession();
  return data?.session?.access_token || "";
}

function isAdminLoginPage() {
  const path = String(globalThis.location?.pathname || "");
  return /\/admin\/?$/.test(path) || /\/admin\/index\.html$/.test(path);
}

export function redirectToAdminLogin() {
  if (!globalThis.location || isAdminLoginPage()) return;
  globalThis.location.href = "./index.html";
}

export async function adminAuthHeaders(extra = {}) {
  const headers = new Headers(extra);
  const token = await getAdminAccessToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return headers;
}

export async function adminFetch(input, opts = {}) {
  const headers = await adminAuthHeaders(opts.headers || {});
  const res = await fetch(input, { ...opts, headers });
  if (res.status === 401 || res.status === 403) {
    redirectToAdminLogin();
  }
  return res;
}
