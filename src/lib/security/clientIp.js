// Client IP behind our nginx. nginx sets X-Real-IP to $remote_addr (cannot be forged by
// the client) and *appends* the peer to X-Forwarded-For, so the first XFF entry is
// whatever the client sent. Order: X-Real-IP, then the LAST X-Forwarded-For entry.
// Works with a Fetch Headers object and with a plain object (NextAuth authorize(req)).
function headerOf(req, name) {
  const h = req?.headers;
  if (!h) return "";
  try {
    if (typeof h.get === "function") return String(h.get(name) || "");
    const v = h[name] ?? h[name.toLowerCase()];
    return Array.isArray(v) ? String(v[v.length - 1] || "") : String(v || "");
  } catch {
    return "";
  }
}

export function clientIp(req) {
  const real = headerOf(req, "x-real-ip").trim();
  if (real) return real.slice(0, 64);
  const xff = headerOf(req, "x-forwarded-for").split(",").map((s) => s.trim()).filter(Boolean);
  if (xff.length) return xff[xff.length - 1].slice(0, 64);
  return "unknown";
}
