// These tests import the files exactly as the site runs them (same bytes as in src/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  evaluateRestrictions, fetchApiRestrictions, demoBaseFor, demoKeyWorks, getEncSecret, BinanceConfigError, RISKY_FLAGS,
} from "../src/lib/binanceKeyPolicy.js";
import { sealForAccount, openForAccount, saveAccountCredential, loadAccountCredential } from "../src/lib/binanceVault.js";
import { sealCredentials, openCredentials, appendClearBinanceCookies } from "../src/lib/binanceCookie.js";
import { BinanceConnectLimiter, hashApiKey } from "../src/lib/binanceConnectLimit.js";
import { stripBinanceSecrets, isBinanceNoSyncKey } from "../src/lib/binanceLegacyStorage.js";
import { isCrossSiteRequest, isJsonRequest } from "../src/lib/security/sameOrigin.js";
import { clientIp } from "../src/lib/security/clientIp.js";
import { getRateLimiter } from "../src/lib/security/rateLimit.js";
import { normalizeEvmAddress, cleanLabel, saveWallet, removeWallets, MAX_WALLETS_PER_USER } from "../src/lib/walletAddresses.js";
import { hexToUnits, SCAN_CHAINS } from "../src/lib/metamaskScan.js";
import { CHAINS } from "../src/components/wallet/chains.js";
import { submitBinanceKey, hasLegacyBinanceKeys, migrateLegacyBinanceKeys } from "../src/lib/binanceConnectClient.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(path.join(ROOT, rel), "utf8");
const SECRET = "x".repeat(40);
const KEY = "ABCDEFGHIJKLMNOP";
const SEC = "QRSTUVWXYZ012345";
const readOnly = { enableReading: true, enableWithdrawals: false, enableSpotAndMarginTrading: false, ipRestrict: true };

const CONNECTOR_FILES = read("SHA256SUMS").trim().split("\n").map((l) => l.slice(66));

// ---- Binance: only read-only keys ----
test("restrictions: a read-only key is accepted", () => {
  assert.deepEqual(evaluateRestrictions(readOnly), { ok: true });
});
test("restrictions: every risky flag is refused", () => {
  for (const f of RISKY_FLAGS) {
    const r = evaluateRestrictions({ ...readOnly, [f]: true });
    assert.equal(r.ok, false);
    assert.equal(r.code, "KEY_NOT_READ_ONLY");
    assert.ok(r.flags.includes(f));
  }
  assert.ok(RISKY_FLAGS.includes("enableWithdrawals") && RISKY_FLAGS.includes("enableInternalTransfer"));
});
test("restrictions: an unknown enable*/permits* flag set to true is refused", () => {
  assert.equal(evaluateRestrictions({ ...readOnly, enableSomethingNew: true }).code, "KEY_NOT_READ_ONLY");
  assert.equal(evaluateRestrictions({ ...readOnly, permitsSomethingNew: true }).code, "KEY_NOT_READ_ONLY");
  assert.equal(evaluateRestrictions({ ...readOnly, enableSomethingNew: false }).ok, true);
});
test("restrictions: missing or malformed answers are refused", () => {
  for (const bad of [null, undefined, [], "x", {}, { enableReading: true }, { ...readOnly, enableReading: "true" }]) {
    assert.equal(evaluateRestrictions(bad).code, "PERMISSIONS_UNVERIFIED");
  }
  assert.equal(evaluateRestrictions({ ...readOnly, enableReading: false }).code, "KEY_CANNOT_READ");
});
test("encryption secret: required, at least 32 characters, no default", () => {
  const before = process.env.BINANCE_ENC_SECRET;
  try {
    delete process.env.BINANCE_ENC_SECRET;
    assert.throws(() => getEncSecret(), BinanceConfigError);
    process.env.BINANCE_ENC_SECRET = "short";
    assert.throws(() => getEncSecret(), BinanceConfigError);
    process.env.BINANCE_ENC_SECRET = SECRET;
    assert.equal(getEncSecret(), SECRET);
  } finally {
    if (before === undefined) delete process.env.BINANCE_ENC_SECRET; else process.env.BINANCE_ENC_SECRET = before;
  }
});
test("demo host: only for the real host, or when set explicitly", () => {
  const before = process.env.BINANCE_DEMO_BASE;
  try {
    delete process.env.BINANCE_DEMO_BASE;
    assert.equal(demoBaseFor("https://api.binance.com"), "https://testnet.binance.vision");
    assert.equal(demoBaseFor("https://other.example"), null);
    process.env.BINANCE_DEMO_BASE = "https://demo.example/";
    assert.equal(demoBaseFor("https://other.example"), "https://demo.example");
  } finally {
    if (before === undefined) delete process.env.BINANCE_DEMO_BASE; else process.env.BINANCE_DEMO_BASE = before;
  }
});
test("a key that can trade is refused after ONE call and never reaches the demo host", async () => {
  const real = globalThis.fetch;
  const calls = [];
  try {
    globalThis.fetch = async (url) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ ...readOnly, enableSpotAndMarginTrading: true }), { status: 200 });
    };
    const r = await fetchApiRestrictions("https://api.binance.com", KEY, () => "sig");
    assert.equal(r.code, "KEY_NOT_READ_ONLY");
    assert.equal(calls.length, 1);
    assert.ok(calls[0].startsWith("https://api.binance.com/sapi/v1/account/apiRestrictions?"));
  } finally { globalThis.fetch = real; }
});
test("an unknown key answers KEY_INVALID, and only then can the demo host be tried", async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ code: -2015 }), { status: 401 });
    assert.equal((await fetchApiRestrictions("https://api.binance.com", KEY, () => "sig")).code, "KEY_INVALID");
    globalThis.fetch = async (url) => {
      assert.ok(String(url).startsWith("https://testnet.binance.vision/api/v3/account?"));
      return new Response(JSON.stringify({ balances: [] }), { status: 200 });
    };
    assert.equal(await demoKeyWorks("https://testnet.binance.vision", KEY, () => "sig"), true);
    assert.equal(await demoKeyWorks(null, KEY, () => "sig"), false);
  } finally { globalThis.fetch = real; }
});

// ---- Key storage ----
test("vault: round trip, demo flag, bound to the account, tamper-proof, no plain text", () => {
  const s = sealForAccount({ apiKey: KEY, apiSecret: SEC }, "user-1", SECRET);
  assert.deepEqual(openForAccount(s, "user-1", SECRET), { ok: true, apiKey: KEY, apiSecret: SEC });
  assert.equal(openForAccount(s, "user-2", SECRET).ok, false);
  assert.equal(openForAccount(s, "user-1", "y".repeat(40)).ok, false);
  assert.equal(openForAccount(s.slice(0, -2) + "AA", "user-1", SECRET).ok, false);
  assert.equal(openForAccount(sealForAccount({ apiKey: KEY, apiSecret: SEC, demo: true }, "user-1", SECRET), "user-1", SECRET).demo, true);
  assert.ok(!s.includes(KEY) && !s.includes(SEC));
});
test("vault: what is written to the database is the sealed string only", async () => {
  const rows = new Map();
  const prisma = { binanceCredential: {
    upsert: async ({ where, create }) => void rows.set(where.userId, create),
    findUnique: async ({ where }) => rows.get(where.userId) || null,
  } };
  await saveAccountCredential(prisma, "u", { apiKey: KEY, apiSecret: SEC }, SECRET);
  const row = rows.get("u");
  assert.deepEqual(Object.keys(row).sort(), ["keyVersion", "lastVerifiedAt", "sealed", "userId"]);
  assert.ok(!JSON.stringify(row).includes(KEY) && !JSON.stringify(row).includes(SEC));
  assert.equal((await loadAccountCredential(prisma, "u", SECRET)).apiKey, KEY);
});
test("cookie: bound to the account, expires after 30 days, cleared on sign-out", () => {
  const t = sealCredentials({ apiKey: KEY, apiSecret: SEC, userId: "u1", iat: 1000 }, SECRET);
  assert.equal(openCredentials(t, SECRET, { userId: "u1", now: 2000 }).ok, true);
  assert.equal(openCredentials(t, SECRET, { userId: "u2", now: 2000 }).reason, "wrong_user");
  assert.equal(openCredentials(t, SECRET, { userId: "u1", now: 1000 + 31 * 24 * 3600 * 1000 }).reason, "expired");
  const h = new Headers();
  appendClearBinanceCookies(h);
  const cookies = h.getSetCookie();
  assert.ok(cookies.length >= 3 && cookies.every((c) => /Max-Age=0/.test(c) && /HttpOnly/.test(c)));
});
test("legacy plain-text keys are never synced to the server", () => {
  assert.deepEqual(stripBinanceSecrets({ a: 1, "binance.apiKey": KEY, "binance.apiSecret": SEC }), { a: 1 });
  assert.equal(isBinanceNoSyncKey("binance.apiSecret"), true);
});
test("connect limit: 10 per key and per account, the 11th is refused, raw key never stored", async () => {
  let now = 0;
  const lim = new BinanceConnectLimiter({ salt: SECRET, filePath: path.join(ROOT, "test", ".tmp-limit.json"), now: () => now });
  const h = hashApiKey(KEY, SECRET);
  try {
    for (let i = 0; i < 10; i++) assert.equal((await lim.consume(h, "u")).ok, true);
    assert.equal((await lim.consume(h, "u")).ok, false);
    assert.equal((await lim.consume(hashApiKey("OTHERKEY12345", SECRET), "u")).ok, false);
    now += 24 * 3600 * 1000 + 1;
    assert.equal((await lim.consume(h, "u")).ok, true);
    assert.ok((await lim.storedKeys()).every((k) => !k.includes(KEY)));
  } finally {
    const { rm } = await import("node:fs/promises");
    await rm(path.join(ROOT, "test", ".tmp-limit.json"), { force: true });
  }
});

// ---- Route guards ----
test("same-origin helpers", () => {
  const req = (h) => new Request("https://app.example/x", { method: "POST", headers: h });
  assert.equal(isCrossSiteRequest(req({ "sec-fetch-site": "cross-site" })), true);
  assert.equal(isCrossSiteRequest(req({ origin: "https://evil.example", host: "app.example" })), true);
  assert.equal(isCrossSiteRequest(req({ origin: "null" })), true);
  assert.equal(isCrossSiteRequest(req({ "sec-fetch-site": "same-origin" })), false);
  assert.equal(isJsonRequest(req({ "content-type": "application/json; charset=utf-8" })), true);
  assert.equal(isJsonRequest(req({ "content-type": "text/plain" })), false);
});
test("clientIp: X-Real-IP first, then the LAST forwarded entry", () => {
  assert.equal(clientIp(new Request("https://a", { headers: { "x-real-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.9, 2.2.2.2" } })), "1.1.1.1");
  assert.equal(clientIp(new Request("https://a", { headers: { "x-forwarded-for": "9.9.9.9, 2.2.2.2" } })), "2.2.2.2");
  assert.equal(clientIp({ headers: {} }), "unknown");
});
test("rate limiter", () => {
  let t = 0;
  const l = getRateLimiter("t", { limit: 2, windowMs: 1000, now: () => t, fresh: true });
  assert.equal(l.consume("a").ok, true); assert.equal(l.consume("a").ok, true);
  assert.equal(l.consume("a").ok, false); assert.equal(l.consume("b").ok, true);
  t = 1001; assert.equal(l.consume("a").ok, true);
});

// ---- Wallets: public addresses only ----
test("wallet addresses: checksum, label cleaning, limit of 10, remove", async () => {
  assert.equal(normalizeEvmAddress("0x" + "ab".repeat(20)).startsWith("0x"), true);
  assert.equal(normalizeEvmAddress("0x123"), null);
  assert.equal(cleanLabel("  my\u202e wallet\n"), "my wallet");
  const rows = new Map();
  const k = (u, a) => `${u}:${a}`;
  const prisma = { walletAddress: {
    findUnique: async ({ where }) => rows.get(k(where.userId_address.userId, where.userId_address.address)) || null,
    count: async () => rows.size,
    upsert: async ({ where, create }) => { const w = { ...create }; rows.set(k(where.userId_address.userId, where.userId_address.address), w); return w; },
    deleteMany: async () => { const n = rows.size; rows.clear(); return { count: n }; },
  } };
  for (let i = 0; i < MAX_WALLETS_PER_USER; i++) {
    assert.equal((await saveWallet(prisma, "u", { address: "0x" + String(i).padStart(40, "1") })).ok, true);
  }
  assert.equal((await saveWallet(prisma, "u", { address: "0x" + "9".repeat(40) })).code, "TOO_MANY_WALLETS");
  assert.equal((await saveWallet(prisma, "u", { address: "nope" })).code, "INVALID_ADDRESS");
  assert.equal((await removeWallets(prisma, "u")).removed, MAX_WALLETS_PER_USER);
});
test("balance scan helpers and chains: mainnets only, https only", () => {
  assert.equal(hexToUnits("0xde0b6b3a7640000"), 1);
  for (const c of SCAN_CHAINS) assert.ok(c.rpc.startsWith("https://"));
  for (const c of Object.values(CHAINS)) {
    assert.ok(c.rpcUrls.every((u) => u.startsWith("https://")));
    assert.ok(!/test|sepolia|goerli|holesky/i.test(c.chainName));
  }
});

// ---- Guards on the source itself ----
test("no file can sign, send a transaction, withdraw, trade or transfer", () => {
  const forbidden = [
    /personal_sign/, /eth_sign\b/, /signTypedData/, /eth_sendTransaction/, /eth_sendRawTransaction/, /signMessage/, /wallet_sendCalls/,
    /\/sapi\/v1\/capital\/withdraw/, /\/sapi\/v1\/asset\/transfer/, /\/api\/v3\/order/, /\/sapi\/v1\/margin\//, /\/fapi\//,
  ];
  for (const f of CONNECTOR_FILES) {
    const src = read(f);
    for (const re of forbidden) assert.ok(!re.test(src), `${f} matches ${re}`);
  }
});
test("MetaMask: only these wallet methods are called", () => {
  const allowed = new Set(["eth_accounts", "eth_chainId", "eth_getBalance", "eth_requestAccounts", "wallet_revokePermissions", "wallet_switchEthereumChain", "wallet_addEthereumChain"]);
  const used = new Set();
  for (const f of CONNECTOR_FILES) for (const m of read(f).matchAll(/method:\s*"((?:eth|wallet|personal)_[A-Za-z0-9_]+)"/g)) used.add(m[1]);
  assert.ok(used.size > 0);
  for (const m of used) assert.ok(allowed.has(m), `unexpected wallet method ${m}`);
});
test("Binance: the only hosts are api.binance.com and testnet.binance.vision", () => {
  for (const f of CONNECTOR_FILES) {
    for (const m of read(f).matchAll(/https?:\/\/[a-z0-9.-]*binance[a-z0-9.-]*/gi)) {
      assert.ok(["https://api.binance.com", "https://testnet.binance.vision", "https://bsc-dataseed.binance.org"].includes(m[0]), `${f}: ${m[0]}`);
    }
  }
});

// ---- Browser side: where the key typed by the user goes ----
function fakeBrowser(store = {}) {
  const calls = [];
  const ls = {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: (k) => { delete store[k]; },
  };
  globalThis.window = {};
  globalThis.localStorage = ls;
  globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  return { calls, store };
}
function fakeFetch(calls, answer) {
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (answer instanceof Error) throw answer;
    return { ok: answer.ok, status: answer.status, json: async () => answer.body };
  };
}
function cleanBrowser() {
  delete globalThis.window; delete globalThis.localStorage; delete globalThis.sessionStorage; delete globalThis.fetch;
}
test("client: the key typed in the form is sent once, only to /api/binance-connect, and never kept", async () => {
  const { calls, store } = fakeBrowser();
  fakeFetch(calls, { ok: true, status: 200, body: { connected: true } });
  try {
    const r = await submitBinanceKey(KEY, SEC);
    assert.deepEqual(r, { ok: true, status: 200, data: { connected: true } });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/api/binance-connect");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.credentials, "include");
    assert.deepEqual(JSON.parse(calls[0].init.body), { apiKey: KEY, apiSecret: SEC });
    assert.deepEqual(store, {}, "nothing is written to the browser storage");
    assert.ok(!JSON.stringify(r).includes(SEC) && !JSON.stringify(r).includes(KEY));
  } finally { cleanBrowser(); }
});
test("client: a refusal or a network error is reported without throwing and without the key", async () => {
  const { calls } = fakeBrowser();
  try {
    fakeFetch(calls, { ok: false, status: 400, body: { code: "KEY_NOT_READ_ONLY", error: "x" } });
    const refused = await submitBinanceKey(KEY, SEC);
    assert.equal(refused.ok, false);
    assert.equal(refused.data.code, "KEY_NOT_READ_ONLY");
    fakeFetch(calls, new TypeError("Failed to fetch"));
    const net = await submitBinanceKey(KEY, SEC);
    assert.deepEqual(net, { ok: false, status: 0, data: {}, networkError: "Failed to fetch" });
    assert.ok(!JSON.stringify(net).includes(SEC));
  } finally { cleanBrowser(); }
});
test("client: an old browser key is moved to the account then wiped; kept if it could not be sent", async () => {
  const { calls, store } = fakeBrowser({ "binance.apiKey": KEY, "binance.apiSecret": SEC, "other": "1" });
  try {
    assert.equal(hasLegacyBinanceKeys(), true);
    fakeFetch(calls, new TypeError("offline"));
    assert.equal(await migrateLegacyBinanceKeys(), null);
    assert.equal(store["binance.apiKey"], KEY, "kept for a later try");
    fakeFetch(calls, { ok: true, status: 200, body: {} });
    assert.equal(await migrateLegacyBinanceKeys(), true);
    assert.equal(calls.at(-1).url, "/api/binance-connect");
    assert.deepEqual(JSON.parse(calls.at(-1).init.body), { apiKey: KEY, apiSecret: SEC });
    assert.deepEqual(store, { other: "1" }, "browser copy wiped");
    assert.equal(hasLegacyBinanceKeys(), false);
    assert.equal(await migrateLegacyBinanceKeys(), false, "nothing to move");
    store["binance.apiKey"] = KEY; store["binance.apiSecret"] = SEC;
    fakeFetch(calls, { ok: false, status: 400, body: {} });
    assert.equal(await migrateLegacyBinanceKeys(), false);
    assert.deepEqual(store, { other: "1" }, "wiped even when refused");
  } finally { cleanBrowser(); }
});
test("client: in the published files, the only code that sends the key is binanceConnectClient.js", () => {
  const senders = CONNECTOR_FILES.filter((f) => /fetch\(\s*["']\/api\/binance-connect["']/.test(read(f)));
  assert.deepEqual(senders, ["src/lib/binanceConnectClient.js"]);
  assert.match(read("src/components/wallet/BinanceConnectModal.jsx"), /submitBinanceKey\(apiKey, apiSecret\)/);
});

// ---- Published hashes ----
test("SHA256SUMS matches the files, and lists exactly the files /api/version reports", () => {
  const listed = read("src/lib/versionInfo.js");
  const inCode = [...listed.matchAll(/^  "(src\/[^"]+)",$/gm)].map((m) => m[1]);
  assert.deepEqual(inCode, CONNECTOR_FILES);
  for (const file of [...CONNECTOR_FILES]) {
    const line = read("SHA256SUMS").split("\n").find((l) => l.endsWith("  " + file));
    assert.equal(createHash("sha256").update(readFileSync(path.join(ROOT, file))).digest("hex"), line.slice(0, 64), file);
  }
  for (const l of read("SHA256SUMS.version-endpoint").trim().split("\n")) {
    assert.equal(createHash("sha256").update(readFileSync(path.join(ROOT, l.slice(66)))).digest("hex"), l.slice(0, 64));
  }
});
