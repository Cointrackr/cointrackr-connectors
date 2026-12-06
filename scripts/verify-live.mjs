#!/usr/bin/env node
// Compares what a CoinTrackr site reports at /api/version with SHA256SUMS of this repository.
//   node scripts/verify-live.mjs                      -> https://cointrackr.com
//   node scripts/verify-live.mjs https://example.org  -> another site
// Exit code 0 only if all 18 connector files report exactly the hashes published here.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const site = (process.argv[2] || "https://cointrackr.com").replace(/\/+$/, "");

const published = new Map(
  readFileSync(path.join(root, "SHA256SUMS"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => [l.slice(66).trim(), l.slice(0, 64)])
);

const res = await fetch(`${site}/api/version`, { headers: { accept: "application/json" } });
if (!res.ok) {
  console.error(`${site}/api/version answered HTTP ${res.status}`);
  process.exit(2);
}
const live = await res.json();
console.log(`site:    ${site}`);
console.log(`commit:  ${live.commit ?? "(not reported)"}`);
console.log(`built:   ${live.builtAt ?? "(not reported)"}`);

let bad = 0;
for (const [file, hash] of published) {
  const got = live.files?.[file];
  const ok = got === hash;
  if (!ok) bad++;
  console.log(`${ok ? "OK      " : "DIFFERENT"} ${file}`);
}
for (const file of Object.keys(live.files || {})) {
  if (!published.has(file)) {
    bad++;
    console.log(`UNKNOWN  ${file} (reported by the site, not published here)`);
  }
}
console.log(bad ? `\n${bad} difference(s): this site does NOT run exactly this release.` : "\nAll connector files match this release.");
process.exit(bad ? 1 : 0);
