// Public proof of version: which commit is online and the sha256 of the Binance / MetaMask
// connector files as they are on disk in the deployed tree. The same files, byte for byte, are
// published in the connectors repository (deployed/ + SHA256SUMS), so anyone can compare.
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const CONNECTOR_FILES = [
  "src/app/api/binance-connect/route.js",
  "src/app/api/binance-disconnect/route.js",
  "src/lib/binanceVault.js",
  "src/lib/binanceKeyPolicy.js",
  "src/lib/binanceCookie.js",
  "src/lib/binanceConnectLimit.js",
  "src/lib/binanceLegacyStorage.js",
  "src/lib/binanceConnectClient.js",
  "src/components/wallet/BinanceConnectModal.jsx",
  "src/app/api/user/wallets/route.js",
  "src/app/api/wallet/balances/route.js",
  "src/lib/walletAddresses.js",
  "src/lib/metamaskScan.js",
  "src/components/wallet/WalletConnect.jsx",
  "src/components/wallet/chains.js",
  "src/lib/security/sameOrigin.js",
  "src/lib/security/rateLimit.js",
  "src/lib/security/clientIp.js",
];

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function sha256(file) {
  try {
    return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  } catch {
    return null;
  }
}

let cached = null;

export function getVersionInfo() {
  if (cached) return cached;
  const root = process.cwd();
  // build-info.json is written by the deploy script (commit of the deployed tree, build time).
  const info = readJson(path.join(root, "build-info.json")) || {};
  let buildId = null;
  try {
    buildId = fs.readFileSync(path.join(root, ".next", "BUILD_ID"), "utf8").trim();
  } catch {}
  const files = {};
  for (const rel of CONNECTOR_FILES) files[rel] = sha256(path.join(root, rel));
  cached = {
    commit: typeof info.commit === "string" ? info.commit.slice(0, 12) : null,
    builtAt: typeof info.builtAt === "string" ? info.builtAt : null,
    buildId,
    files,
  };
  return cached;
}
