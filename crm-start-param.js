/** Parse Telegram /start payload: utm/source string or session_<uuid>. */

const SESSION_RE =
  /^session_([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i;

export function parseStartParam(raw) {
  const value = String(raw || "").trim();
  if (!value) return { source: null, sessionId: null };
  const session = value.match(SESSION_RE);
  if (session) return { source: value, sessionId: session[1].toLowerCase() };
  return { source: value.slice(0, 128), sessionId: null };
}
