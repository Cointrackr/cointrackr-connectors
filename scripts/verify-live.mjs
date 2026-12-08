#!/usr/bin/env node
// Compares what a CoinTrackr site reports at /api/version with SHA256SUMS of this repository.
//   node scripts/verify-live.mjs                      -> https://cointrackr.com
//   node scripts/verify-live.mjs https://example.org  -> another site
// Exit code 0 only if all 18 connector files report exactly the hashes published here.
// Exit code 1: the site answered but at least one file differs (expected / actual hashes are printed).
// Exit code 2: the site could not be read (network error, HTTP error, answer that is not the version page).
//
// What this does and does not prove: see "What the daily check proves, and what it does not" in the README.
// In short, it compares the hashes that the site DECLARES for the source files on its server with the files
// published here. It cannot see the compiled code that runs, nor the code the site does not declare.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const site = (process.argv[2] || "https://cointrackr.com").replace(/\/+$/, "");
const attempts = Math.max(1, Number(process.env.VERIFY_ATTEMPTS) || 3);
const retryDelayMs = Number(process.env.VERIFY_RETRY_DELAY_MS ?? 20000);
const timeoutMs = Number(process.env.VERIFY_TIMEOUT_MS) || 20000;

const published = new Map(
  readFileSync(path.join(root, "SHA256SUMS"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => [l.slice(66).trim(), l.slice(0, 64)])
);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A short outage or a deploy in progress must not raise a false alarm: try a few times before giving up.
async function readVersionPage() {
  let lastError = "";
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(`${site}/api/version`, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        lastError = `${site}/api/version answered HTTP ${res.status}`;
      } else {
        const body = await res.json().catch(() => null);
        if (body && typeof body === "object" && body.files && typeof body.files === "object") return body;
        lastError = `${site}/api/version did not return the expected JSON (no "files" list)`;
      }
    } catch (e) {
      lastError = `${site}/api/version could not be read: ${e?.name === "TimeoutError" ? `no answer after ${timeoutMs / 1000}s` : e?.cause?.code || e?.message || e}`;
    }
    if (i < attempts) {
      console.error(`attempt ${i}/${attempts} failed (${lastError}); retrying in ${retryDelayMs / 1000}s`);
      await sleep(retryDelayMs);
    }
  }
  console.error(lastError);
  return null;
}

const live = await readVersionPage();
if (!live) process.exit(2);

console.log(`site:    ${site}`);
console.log(`commit:  ${live.commit ?? "(not reported)"}`);
console.log(`built:   ${live.builtAt ?? "(not reported)"}`);

let bad = 0;
for (const [file, hash] of published) {
  const got = live.files[file];
  const ok = got === hash;
  if (!ok) bad++;
  console.log(`${ok ? "OK      " : "DIFFERENT"} ${file}`);
  if (!ok) {
    console.log(`          expected (published here): ${hash}`);
    console.log(`          actual   (reported by site): ${got ?? "(file not reported)"}`);
  }
}
for (const [file, got] of Object.entries(live.files)) {
  if (!published.has(file)) {
    bad++;
    console.log(`UNKNOWN  ${file} (reported by the site, not published here)`);
    console.log(`          expected (published here): (none)`);
    console.log(`          actual   (reported by site): ${got ?? "(null)"}`);
  }
}
console.log(bad ? `\n${bad} difference(s): this site does NOT run exactly this release.` : "\nAll connector files match this release.");
process.exit(bad ? 1 : 0);
