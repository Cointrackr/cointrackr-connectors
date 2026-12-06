// Refuse state-changing requests sent from another site (login CSRF, forced logout).
// Browsers send Sec-Fetch-Site; older ones send Origin. Requests without either
// (curl, server-to-server) are not browser CSRF and are let through.
export function isCrossSiteRequest(req) {
  const h = req?.headers;
  if (!h?.get) return false;
  const sfs = (h.get("sec-fetch-site") || "").toLowerCase();
  if (sfs && sfs !== "same-origin" && sfs !== "none") return true;
  const origin = h.get("origin");
  if (origin && origin !== "null") {
    const host = (h.get("x-forwarded-host") || h.get("host") || "").split(",")[0].trim().toLowerCase();
    try {
      if (new URL(origin).host.toLowerCase() !== host) return true;
    } catch {
      return true;
    }
  } else if (origin === "null") {
    return true;
  }
  return false;
}

export function isJsonRequest(req) {
  const ct = (req?.headers?.get?.("content-type") || "").toLowerCase();
  return ct.split(";")[0].trim() === "application/json";
}
