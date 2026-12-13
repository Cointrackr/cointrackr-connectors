// Chain presets and number formatting shared by WalletConnect (logic) and WalletModal (lazy-loaded UI).
// Mainnets only (no testnet: a testnet balance must never be shown as real coins). RPCs proposed to
// MetaMask on "add network" are the chain's official endpoint or the same publicnode hosts as the
// balance scan (src/lib/metamaskScan.js), never a third-party RPC that would log the address.

export const CHAINS = {
  "0x1": { chainId:"0x1", chainName:"Ethereum Mainnet", nativeCurrency:{ name:"Ether", symbol:"ETH", decimals:18 }, rpcUrls:["https://ethereum.publicnode.com"], blockExplorerUrls:["https://etherscan.io"], explorerLabel:"Etherscan" },
  "0x89": { chainId:"0x89", chainName:"Polygon", nativeCurrency:{ name:"MATIC", symbol:"MATIC", decimals:18 }, rpcUrls:["https://polygon-bor.publicnode.com"], blockExplorerUrls:["https://polygonscan.com"], explorerLabel:"Polygonscan" },
  "0x38": { chainId:"0x38", chainName:"BNB Smart Chain", nativeCurrency:{ name:"BNB", symbol:"BNB", decimals:18 }, rpcUrls:["https://bsc-dataseed.binance.org"], blockExplorerUrls:["https://bscscan.com"], explorerLabel:"BscScan" },
  "0xa4b1": { chainId:"0xa4b1", chainName:"Arbitrum One", nativeCurrency:{ name:"Ether", symbol:"ETH", decimals:18 }, rpcUrls:["https://arb1.arbitrum.io/rpc"], blockExplorerUrls:["https://arbiscan.io"], explorerLabel:"Arbiscan" },
  "0xa": { chainId:"0xa", chainName:"Optimism", nativeCurrency:{ name:"Ether", symbol:"ETH", decimals:18 }, rpcUrls:["https://mainnet.optimism.io"], blockExplorerUrls:["https://optimistic.etherscan.io"], explorerLabel:"Etherscan" },
  "0x2105": { chainId:"0x2105", chainName:"Base", nativeCurrency:{ name:"Ether", symbol:"ETH", decimals:18 }, rpcUrls:["https://mainnet.base.org"], blockExplorerUrls:["https://basescan.org"], explorerLabel:"BaseScan" },
  "0xa86a": { chainId:"0xa86a", chainName:"Avalanche C-Chain", nativeCurrency:{ name:"AVAX", symbol:"AVAX", decimals:18 }, rpcUrls:["https://api.avax.network/ext/bc/C/rpc"], blockExplorerUrls:["https://snowtrace.io"], explorerLabel:"Snowtrace" },
};

// Fields accepted by wallet_addEthereumChain (EIP-3085); explorerLabel is ours.
export function addChainParams(c) {
  const { chainId, chainName, nativeCurrency, rpcUrls, blockExplorerUrls } = c;
  return { chainId, chainName, nativeCurrency, rpcUrls, blockExplorerUrls };
}

export const chainMeta = (chainId) => {
  const id = String(chainId || "").toLowerCase();
  const c = CHAINS[id];
  if (c) {
    return {
      name: c.chainName.replace(/ Mainnet$/, ""),
      explorer: c.blockExplorerUrls[0],
      label: c.explorerLabel,
      symbol: c.nativeCurrency?.symbol || "ETH",
    };
  }
  return { name: `Chain ${chainId || "?"}`, explorer: "https://etherscan.io", label: "Explorer", symbol: "ETH" };
};

export function fmtAmt(n) {
  const x = Number(n) || 0;
  if (x === 0) return "0";
  if (x >= 1000) return x.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (x >= 1) return x.toLocaleString(undefined, { maximumFractionDigits: 4 });
  return x.toLocaleString(undefined, { maximumFractionDigits: 6 });
}

/* ---------------- network switch helpers (pure, tested with a fake provider) ---------------- */

// "0x1", "0X1", 1, "1" -> "0x1". Anything unusable -> "".
export function normalizeChainId(cid) {
  if (typeof cid === "number" && Number.isFinite(cid)) return "0x" + cid.toString(16);
  const s = String(cid ?? "").trim().toLowerCase();
  if (/^0x[0-9a-f]+$/.test(s)) return "0x" + s.slice(2).replace(/^0+(?=.)/, "");
  if (/^[0-9]+$/.test(s)) return "0x" + Number(s).toString(16);
  return "";
}

// The MetaMask provider, also when other wallet extensions share window.ethereum (providers list).
export function getEthereum() {
  if (typeof window === "undefined") return null;
  const w = window.ethereum;
  if (!w) return null;
  if (Array.isArray(w.providers)) {
    const mm = w.providers.find((p) => p && p.isMetaMask && !p.isBraveWallet);
    if (mm) return mm;
  }
  return w;
}

// Native coin amount of the scan for one network (null when the scan has no such row).
export function nativeFromRows(rows, chainId) {
  const id = normalizeChainId(chainId);
  if (!id || !Array.isArray(rows)) return null;
  const row = rows.find((r) => normalizeChainId(r?.chainId) === id && !r?.contract);
  return row ? Number(row.amount) || 0 : null;
}

export function fmtNative(n) {
  const x = Number(n);
  if (!Number.isFinite(x) || x <= 0) return "0";
  return x.toFixed(6).replace(/\.?0+$/, "") || "0";
}

// Switch the wallet to conf.chainId (adding the network first when MetaMask does not know it).
// The truth is read back from the provider (eth_chainId), never assumed from the request.
// -> { ok, chainId, error }  error: "" | "rejected" | "pending" | "failed"
export async function switchChain(ethereum, conf, addParams) {
  const target = normalizeChainId(conf?.chainId);
  const classify = (err) => {
    const code = err?.code ?? err?.data?.originalError?.code;
    if (code === 4001 || /user rejected|user denied|rejected the request/i.test(String(err?.message || ""))) return "rejected";
    if (code === -32002 || /already pending|already processing/i.test(String(err?.message || ""))) return "pending";
    return "failed";
  };
  let error = "";
  try {
    await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: conf.chainId }] });
  } catch (err) {
    const code = err?.code ?? err?.data?.originalError?.code;
    if (code === 4902 || /unrecognized chain/i.test(String(err?.message || ""))) {
      try {
        await ethereum.request({ method: "wallet_addEthereumChain", params: [addParams] });
      } catch (err2) {
        error = classify(err2);
      }
    } else {
      error = classify(err);
    }
  }
  let current = "";
  try {
    current = normalizeChainId(await ethereum.request({ method: "eth_chainId" }));
  } catch {}
  if (!error && current && current !== target) error = "failed";
  return { ok: !error && (!current || current === target), chainId: current || "", error };
}
