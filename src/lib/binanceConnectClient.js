// Browser side of the Binance connection: the ONLY place where the API key and secret typed by the
// user (or found in an old browser copy) are sent to the server. They go to POST /api/binance-connect
// (src/app/api/binance-connect/route.js) and nowhere else; nothing is kept here.
// The page components (e.g. Block1.jsx) never receive the key: they only receive the server's answer.
import { peekLegacyBinanceKeys, wipeLegacyBinanceKeys } from "@/lib/binanceLegacyStorage";

async function postCredentials(credentials) {
  return fetch("/api/binance-connect", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ apiKey: credentials.apiKey, apiSecret: credentials.apiSecret }),
    credentials: "include",
  });
}

// Sends the key typed in the connect form. Never throws.
// Returns { ok, status, data } (data = the server's JSON answer, never the key), or
// { ok: false, networkError } when the request could not be sent.
export async function submitBinanceKey(apiKey, apiSecret) {
  let res;
  try {
    res = await postCredentials({ apiKey, apiSecret });
  } catch (e) {
    return { ok: false, status: 0, data: {}, networkError: String(e?.message || "") };
  }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// True when an older version of the site left a plain-text key in this browser.
export function hasLegacyBinanceKeys() {
  return !!peekLegacyBinanceKeys();
}

// Moves an old plain-text key from this browser to the account (same request as the form), then wipes the
// browser copy. Returns true when the server accepted it, false when it refused it, and null when the request
// could not be sent (the browser copy is then kept for a later try). Nothing to migrate: false.
export async function migrateLegacyBinanceKeys() {
  const legacy = peekLegacyBinanceKeys();
  if (!legacy) return false;
  let res;
  try {
    res = await postCredentials(legacy);
  } catch {
    return null;
  }
  wipeLegacyBinanceKeys();
  return res.ok;
}
