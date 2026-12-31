import express from "express";
import path from "node:path";

/** ponytail: live pages still need root logos and the shared subscription helper the admin modules import. */
const PUBLIC_ROOT_FILES = new Set([
  "index.html",
  "logo_bbm_circle.png",
  "logo_bbm.PNG",
  "subscription-utils.js",
]);

const PUBLIC_DIR_ROOTS = ["/assets", "/admin", "/open-day", "/app"];
const BLOCKED_EXTENSIONS = new Set([".md", ".sql", ".env", ".map"]);

function normalizeUrlPath(urlPath) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(urlPath || "/"));
  } catch {
    return "";
  }
  if (!decoded.startsWith("/")) decoded = `/${decoded}`;
  if (decoded.includes("\0") || decoded.includes("\\")) return "";
  const normalized = path.posix.normalize(decoded);
  if (!normalized.startsWith("/") || normalized.includes("..")) return "";
  return normalized;
}

export function isPublicStaticPath(urlPath) {
  const normalized = normalizeUrlPath(urlPath);
  if (!normalized) return false;
  if (normalized === "/" || normalized === "/index.html") return true;
  if (normalized === "/privacy" || normalized === "/privacy.html") return true;

  const parts = normalized.split("/").filter(Boolean);
  /** ponytail: any dot segment stays private, including /.cursor skills and git metadata. */
  if (parts.some((part) => part.startsWith("."))) return false;

  if (parts.length === 1 && PUBLIC_ROOT_FILES.has(parts[0])) return true;

  const underPublicDir = PUBLIC_DIR_ROOTS.some(
    (root) => normalized === root || normalized.startsWith(`${root}/`),
  );
  if (!underPublicDir) return false;

  const ext = path.posix.extname(normalized).toLowerCase();
  if (BLOCKED_EXTENSIONS.has(ext)) return false;
  return true;
}

export function mountPublicStatic(app, rootDir) {
  app.use((req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    if (String(req.path || "").startsWith("/api/")) return next();
    if (!isPublicStaticPath(req.path)) {
      return res.status(404).type("text/plain").send("Not found");
    }
    return next();
  });

  app.use(
    express.static(rootDir, {
      index: ["index.html"],
      dotfiles: "deny",
      fallthrough: true,
    }),
  );
}
