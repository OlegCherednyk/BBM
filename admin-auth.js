/** ponytail: admin UI already has a Supabase session; the API must check the same allowlist on the server. */

const PROTECTED_PREFIXES = ["/api/admin", "/api/telegram"];

export function isProtectedApiPath(pathname) {
  const path = String(pathname || "");
  return PROTECTED_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function bearerTokenFromRequest(req) {
  const header = String(req?.headers?.authorization || req?.headers?.Authorization || "");
  const match = header.match(/^Bearer\s+(\S+)\s*$/i);
  return match ? match[1] : "";
}

/**
 * @param {import("@supabase/supabase-js").SupabaseClient | null} supabaseAdmin
 */
export function createRequireAdmin(supabaseAdmin) {
  return async function requireAdmin(req, res, next) {
    try {
      if (!supabaseAdmin) {
        return res.status(500).json({ ok: false, error: "Supabase admin client is not configured." });
      }

      const token = bearerTokenFromRequest(req);
      if (!token) {
        return res.status(401).json({ ok: false, error: "Потрібна авторизація." });
      }

      const { data, error } = await supabaseAdmin.auth.getUser(token);
      const user = data?.user;
      if (error || !user?.id) {
        return res.status(401).json({ ok: false, error: "Недійсний токен." });
      }

      const { data: allowRow, error: allowErr } = await supabaseAdmin
        .from("admin_allowlist")
        .select("user_id")
        .eq("user_id", user.id)
        .maybeSingle();

      if (allowErr) {
        console.error("admin_allowlist lookup failed:", allowErr.message);
        return res.status(500).json({ ok: false, error: "Не вдалося перевірити права адміністратора." });
      }
      if (!allowRow) {
        return res.status(403).json({ ok: false, error: "Немає прав адміністратора." });
      }

      req.adminUser = { id: user.id, email: user.email || null };
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
