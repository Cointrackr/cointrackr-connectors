// Small in-memory sliding-window rate limiter (one Node process per site, so this is
// enough; counters reset on restart). Bounded: never keeps more than maxKeys buckets.
const G = globalThis;
if (!G.__CT_RATE_LIMITERS__) G.__CT_RATE_LIMITERS__ = new Map();

export function getRateLimiter(name, { limit, windowMs, maxKeys = 20000, now = () => Date.now(), fresh = false }) {
  const id = `${name}:${limit}:${windowMs}`;
  const existing = G.__CT_RATE_LIMITERS__.get(id);
  if (existing && !fresh) return existing;
  const buckets = new Map(); // key -> number[] (timestamps, oldest first)

  function prune(t) {
    for (const [k, arr] of buckets) {
      const keep = arr.filter((x) => t - x < windowMs);
      if (keep.length) buckets.set(k, keep);
      else buckets.delete(k);
    }
  }

  const limiter = {
    // Records one hit when allowed. Returns { ok, remaining, retryAfterMs }.
    consume(key) {
      const t = now();
      const k = String(key || "unknown");
      const arr = (buckets.get(k) || []).filter((x) => t - x < windowMs);
      if (arr.length >= limit) {
        buckets.set(k, arr);
        return { ok: false, remaining: 0, retryAfterMs: Math.max(1, windowMs - (t - arr[0])) };
      }
      arr.push(t);
      buckets.delete(k);
      buckets.set(k, arr);
      if (buckets.size > maxKeys) {
        prune(t);
        while (buckets.size > maxKeys) buckets.delete(buckets.keys().next().value);
      }
      return { ok: true, remaining: limit - arr.length, retryAfterMs: 0 };
    },
    reset() { buckets.clear(); },
    size() { return buckets.size; },
  };
  if (!fresh) G.__CT_RATE_LIMITERS__.set(id, limiter);
  return limiter;
}

export function retryAfterSeconds(ms) {
  return String(Math.max(1, Math.ceil((ms || 0) / 1000)));
}
