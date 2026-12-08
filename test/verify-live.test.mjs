// verify-live.mjs against a local fake /api/version page (nothing leaves the machine).
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";

const published = Object.fromEntries(
  readFileSync(new URL("../SHA256SUMS", import.meta.url), "utf8")
    .split("\n").filter(Boolean).map((l) => [l.slice(66).trim(), l.slice(0, 64)])
);

async function run(respond) {
  const server = http.createServer(respond);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}`;
  const r = await new Promise((resolve) => {
    const p = spawn(process.execPath, [new URL("../scripts/verify-live.mjs", import.meta.url).pathname, url], {
      env: { ...process.env, VERIFY_ATTEMPTS: "2", VERIFY_RETRY_DELAY_MS: "10", VERIFY_TIMEOUT_MS: "3000" },
    });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out, err }));
  });
  server.close();
  return r;
}
const json = (obj, status = 200) => (req, res) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };

test("every published hash reported: exit 0", async () => {
  const r = await run(json({ commit: "abc", builtAt: "2026-01-01T00:00:00Z", files: published }));
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /All connector files match/);
});

test("one different hash: exit 1, expected and actual are printed for that file", async () => {
  const file = Object.keys(published)[0];
  const r = await run(json({ files: { ...published, [file]: "0".repeat(64) } }));
  assert.equal(r.code, 1);
  assert.match(r.out, new RegExp(`DIFFERENT ${file.replace(/[/.]/g, "\\$&")}`));
  assert.ok(r.out.includes(`expected (published here): ${published[file]}`));
  assert.ok(r.out.includes(`actual   (reported by site): ${"0".repeat(64)}`));
});

test("a file missing from the page, and an unknown extra file: exit 1", async () => {
  const [first, ...rest] = Object.keys(published);
  const files = Object.fromEntries(rest.map((f) => [f, published[f]]));
  files["src/extra.js"] = "1".repeat(64);
  const r = await run(json({ files }));
  assert.equal(r.code, 1);
  assert.match(r.out, /\(file not reported\)/);
  assert.match(r.out, /UNKNOWN  src\/extra\.js/);
  assert.ok(r.out.includes(first));
});

test("site error or a page that is not the version page: exit 2", async () => {
  assert.equal((await run(json({ error: "x" }, 500))).code, 2);
  assert.equal((await run(json({ hello: "world" }))).code, 2);
  assert.equal((await run((req, res) => { res.writeHead(200); res.end("<html>"); })).code, 2);
});
