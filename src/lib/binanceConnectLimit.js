// Limits POST /api/binance-connect to 10 attempts per rolling 24 hours,
// per API key (stored as a SHA-256 hash salted with BINANCE_ENC_SECRET — the
// key itself is never written) and per logged-in account. In-process cache
// plus a small JSON file, so a restart does not reset the counters.
// Delete the file to reset (staging only): it is re-read on every check.

import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";

export const BINANCE_CONNECT_LIMIT = 10;
export const BINANCE_CONNECT_WINDOW_MS = 24 * 60 * 60 * 1000;

const DEFAULT_FILE = path.join(process.cwd(), "data", "binance-connect-attempts.json");

export function hashApiKey(apiKey, salt) {
  const s = typeof salt === "string" ? salt : "";
  if (s.length < 16) throw new Error("missing salt");
  if (typeof apiKey !== "string" || !apiKey) throw new Error("missing key");
  return createHash("sha256").update(s, "utf8").update("\0").update(apiKey, "utf8").digest("hex");
}

function keyBucket(hash) { return "k:" + hash; }
function userBucket(userId) { return "u:" + userId; }

function pruneList(arr, now, windowMs) {
  return (arr || []).filter((t) => Number.isFinite(t) && now - t < windowMs);
}

export class BinanceConnectLimiter {
  constructor({ filePath, salt, limit = BINANCE_CONNECT_LIMIT, windowMs = BINANCE_CONNECT_WINDOW_MS, now } = {}) {
    if (typeof salt !== "string" || salt.length < 16) throw new Error("missing salt");
    this.filePath = filePath || process.env.BINANCE_CONNECT_LIMIT_FILE || DEFAULT_FILE;
    this.salt = salt;
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now || (() => Date.now());
    this._data = { v: 1, attempts: {} };
    this._mtime = -1;
    this._chain = Promise.resolve();
  }

  hashKey(apiKey) {
    return hashApiKey(apiKey, this.salt);
  }

  // Serialized so concurrent POSTs cannot all sneak under the limit.
  run(fn) {
    const next = this._chain.then(fn, fn);
    this._chain = next.catch(() => {});
    return next;
  }

  async _load() {
    let st = null;
    try { st = await fs.stat(this.filePath); } catch { st = null; }
    if (!st) {
      this._data = { v: 1, attempts: {} };
      this._mtime = -1;
      return;
    }
    if (st.mtimeMs === this._mtime) return;
    try {
      const raw = JSON.parse(await fs.readFile(this.filePath, "utf8"));
      const attempts = raw && typeof raw.attempts === "object" && !Array.isArray(raw.attempts) ? raw.attempts : {};
      this._data = { v: 1, attempts };
      this._mtime = st.mtimeMs;
    } catch {
      this._data = { v: 1, attempts: {} };
      this._mtime = st.mtimeMs;
    }
  }

  async _save() {
    const now = this.now();
    const pruned = {};
    for (const [k, arr] of Object.entries(this._data.attempts)) {
      const keep = pruneList(arr, now, this.windowMs);
      if (keep.length) pruned[k] = keep;
    }
    this._data = { v: 1, attempts: pruned };
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const tmp = this.filePath + ".tmp";
    await fs.writeFile(tmp, JSON.stringify(this._data), { mode: 0o600 });
    await fs.rename(tmp, this.filePath);
    try { await fs.chmod(this.filePath, 0o600); } catch {}
    try { this._mtime = (await fs.stat(this.filePath)).mtimeMs; } catch { this._mtime = Date.now(); }
  }

  _buckets(keyHash, userId) {
    const ids = [];
    if (keyHash) ids.push(keyBucket(keyHash));
    if (userId) ids.push(userBucket(userId));
    return ids;
  }

  _status(keyHash, userId) {
    const now = this.now();
    let used = 0;
    let oldest = now;
    for (const id of this._buckets(keyHash, userId)) {
      const arr = pruneList(this._data.attempts[id], now, this.windowMs);
      if (arr.length > used) {
        used = arr.length;
        oldest = arr[0];
      }
    }
    const retryAfterMs = used >= this.limit ? Math.max(0, this.windowMs - (now - oldest)) : 0;
    return { ok: used < this.limit, used, retryAfterMs };
  }

  async inspect(keyHash, userId) {
    return this.run(async () => {
      await this._load();
      return this._status(keyHash, userId);
    });
  }

  // Returns { ok: true } or { ok: false, retryAfterMs }. Records one attempt when ok.
  async consume(keyHash, userId) {
    return this.run(async () => {
      await this._load();
      const before = this._status(keyHash, userId);
      if (!before.ok) return before;
      const now = this.now();
      for (const id of this._buckets(keyHash, userId)) {
        this._data.attempts[id] = pruneList(this._data.attempts[id], now, this.windowMs).concat(now);
      }
      await this._save();
      return { ok: true, used: before.used + 1, retryAfterMs: 0 };
    });
  }

  // For tests: raw stored keys (must never include a raw API key).
  async storedKeys() {
    return this.run(async () => {
      await this._load();
      return Object.keys(this._data.attempts);
    });
  }
}

const singletons = new Map();
export function getConnectLimiter(salt, opts = {}) {
  const filePath = opts.filePath || process.env.BINANCE_CONNECT_LIMIT_FILE || DEFAULT_FILE;
  const id = filePath + "\0" + salt;
  if (!opts.fresh && singletons.has(id)) return singletons.get(id);
  const lim = new BinanceConnectLimiter({ salt, filePath, ...opts });
  if (!opts.fresh) singletons.set(id, lim);
  return lim;
}
