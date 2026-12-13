/**
 * Multi-chain MetaMask balance scrape (native + common ERC-20s).
 * Runs via public JSON-RPC — no wallet chain switch required.
 */

export function hexToUnits(hex, decimals = 18) {
  try {
    const wei = BigInt(hex);
    const base = 10n ** BigInt(decimals);
    const intPart = wei / base;
    const fracPart = Number(wei % base) / Number(base);
    return Number(intPart) + fracPart;
  } catch {
    return 0;
  }
}

function padAddress(addr) {
  return String(addr || "")
    .replace(/^0x/i, "")
    .toLowerCase()
    .padStart(64, "0");
}

/** ERC-20 balanceOf(address) */
function balanceOfData(holder) {
  return `0x70a08231${padAddress(holder)}`;
}

export const SCAN_CHAINS = [
  {
    chainId: "0x1",
    name: "Ethereum",
    rpc: "https://ethereum.publicnode.com",
    native: { symbol: "ETH", cgId: "ethereum", decimals: 18, name: "Ethereum" },
    tokens: [
      {
        symbol: "USDT",
        cgId: "tether",
        name: "Tether",
        address: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
        decimals: 6,
      },
      {
        symbol: "USDC",
        cgId: "usd-coin",
        name: "USD Coin",
        address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
        decimals: 6,
      },
    ],
  },
  {
    chainId: "0x38",
    name: "BNB Smart Chain",
    rpc: "https://bsc-dataseed.binance.org",
    native: { symbol: "BNB", cgId: "binancecoin", decimals: 18, name: "BNB" },
    tokens: [
      {
        symbol: "USDT",
        cgId: "tether",
        name: "Tether",
        address: "0x55d398326f99059fF775485246999027B3197955",
        decimals: 18,
      },
      {
        symbol: "USDC",
        cgId: "usd-coin",
        name: "USD Coin",
        address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
        decimals: 18,
      },
    ],
  },
  {
    chainId: "0x89",
    name: "Polygon",
    rpc: "https://polygon-bor.publicnode.com",
    native: { symbol: "MATIC", cgId: "matic-network", decimals: 18, name: "Polygon" },
    tokens: [
      {
        symbol: "USDT",
        cgId: "tether",
        name: "Tether",
        address: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
        decimals: 6,
      },
      {
        symbol: "USDC",
        cgId: "usd-coin",
        name: "USD Coin",
        address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
        decimals: 6,
      },
    ],
  },
  {
    chainId: "0xa4b1",
    name: "Arbitrum One",
    rpc: "https://arbitrum-one.publicnode.com",
    native: { symbol: "ETH", cgId: "ethereum", decimals: 18, name: "Ethereum" },
    tokens: [
      {
        symbol: "USDT",
        cgId: "tether",
        name: "Tether",
        address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
        decimals: 6,
      },
      {
        symbol: "USDC",
        cgId: "usd-coin",
        name: "USD Coin",
        address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
        decimals: 6,
      },
    ],
  },
  {
    chainId: "0x2105",
    name: "Base",
    rpc: "https://base.publicnode.com",
    native: { symbol: "ETH", cgId: "ethereum", decimals: 18, name: "Ethereum" },
    tokens: [
      {
        symbol: "USDC",
        cgId: "usd-coin",
        name: "USD Coin",
        address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        decimals: 6,
      },
    ],
  },
  {
    chainId: "0xa",
    name: "Optimism",
    rpc: "https://optimism.publicnode.com",
    native: { symbol: "ETH", cgId: "ethereum", decimals: 18, name: "Ethereum" },
    tokens: [
      {
        symbol: "USDT",
        cgId: "tether",
        name: "Tether",
        address: "0x94b008aA00579c1307B0EF2c499aD98a8ce58e58",
        decimals: 6,
      },
      {
        symbol: "USDC",
        cgId: "usd-coin",
        name: "USD Coin",
        address: "0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85",
        decimals: 6,
      },
    ],
  },
];

async function rpcCallOnce(rpcUrl, method, params, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: ctrl.signal,
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
    const json = await res.json();
    if (json.error) throw new Error(json.error.message || "RPC error");
    return json.result;
  } finally {
    clearTimeout(timer);
  }
}

// One retry: public RPC nodes sometimes drop a request, and a missing answer must not look like an empty balance.
async function rpcCall(rpcUrl, method, params, timeoutMs = 8000) {
  try {
    return await rpcCallOnce(rpcUrl, method, params, timeoutMs);
  } catch {
    await new Promise((r) => setTimeout(r, 300));
    return rpcCallOnce(rpcUrl, method, params, timeoutMs);
  }
}

// Reads the native coin and every token of one network at the same time.
// "failed" is true when at least one call got no answer (the rows are then incomplete).
async function scanChain(chain, address) {
  const out = [];
  let failed = false;

  const nativeJob = (async () => {
    try {
      const nativeHex = await rpcCall(chain.rpc, "eth_getBalance", [address, "latest"]);
      const nativeAmt = hexToUnits(nativeHex, chain.native.decimals);
      if (nativeAmt > 1e-12) {
        out.push({
          chainId: chain.chainId,
          chain: chain.name,
          symbol: chain.native.symbol,
          name: chain.native.name,
          cgId: chain.native.cgId,
          amount: nativeAmt,
          contract: null,
        });
      }
    } catch {
      failed = true;
    }
  })();

  const tokenJobs = (chain.tokens || []).map(async (tok) => {
    try {
      const hex = await rpcCall(chain.rpc, "eth_call", [
        { to: tok.address, data: balanceOfData(address) },
        "latest",
      ]);
      const amt = hexToUnits(hex, tok.decimals);
      if (amt > 1e-12) {
        out.push({
          chainId: chain.chainId,
          chain: chain.name,
          symbol: tok.symbol,
          name: tok.name || tok.symbol,
          cgId: tok.cgId,
          amount: amt,
          contract: tok.address,
        });
      }
    } catch {
      failed = true;
    }
  });

  await Promise.all([nativeJob, ...tokenJobs]);
  // stable order: native first, then the tokens in the order of the list
  const order = (r) => (r.contract ? 1 + (chain.tokens || []).findIndex((t) => t.address === r.contract) : 0);
  out.sort((x, y) => order(x) - order(y));
  return { rows: out, failed, chainId: chain.chainId };
}

/** Aggregate holdings by cgId (sum across chains). */
export function aggregateByCgId(rows) {
  const map = new Map();
  for (const r of rows || []) {
    const cgId = r.cgId;
    if (!cgId) continue;
    const amt = Number(r.amount) || 0;
    if (!(amt > 0)) continue;
    if (map.has(cgId)) {
      const prev = map.get(cgId);
      prev.amount += amt;
      prev.holdings = prev.amount;
      prev.total = prev.amount;
      if (!prev.chains.includes(r.chain)) prev.chains.push(r.chain);
    } else {
      map.set(cgId, {
        cgId,
        symbol: r.symbol,
        name: r.name || r.symbol,
        asset: r.symbol,
        amount: amt,
        holdings: amt,
        total: amt,
        chains: r.chain ? [r.chain] : [],
        platform: "metamask",
      });
    }
  }
  return Array.from(map.values());
}

/**
 * Scrape native + known tokens across all configured chains in parallel.
 * @param {string} address wallet address
 * @returns {Promise<{ rows: object[], aggregated: object[], failedChains: string[] }>}
 */
export async function scanWalletBalances(address) {
  const addr = String(address || "").trim();
  if (!/^0x[a-fA-F0-9]{40}$/.test(addr)) {
    return { rows: [], aggregated: [], failedChains: [] };
  }
  const parts = await Promise.all(SCAN_CHAINS.map((c) => scanChain(c, addr)));
  const rows = parts.flatMap((p) => p.rows);
  const failedChains = parts.filter((p) => p.failed).map((p) => p.chainId);
  return { rows, aggregated: aggregateByCgId(rows), failedChains };
}
