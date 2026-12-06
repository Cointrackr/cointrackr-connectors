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
