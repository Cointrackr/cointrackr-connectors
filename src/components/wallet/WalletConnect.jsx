// path: src/components/wallet/WalletConnect.jsx
"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useI18n } from "@/i18n";
import { addChainParams, chainMeta, CHAINS } from "@/components/wallet/chains";

// The modal UI is only downloaded the first time it is opened. The MetaMask connection logic
// (account sync, localStorage flags, events) stays here and still runs at page load.
const WalletModal = dynamic(() => import("@/components/wallet/WalletModal"), { ssr: false });

/* ----------------------------- helpers ----------------------------- */
const short = (addr) => (addr ? `${addr.slice(0, 6)}…${addr.slice(-4)}` : "");

const hexToEth = (hex) => {
  try {
    const wei = BigInt(hex);
    const ETH_DECIMALS = 10n ** 18n;
    const intPart = wei / ETH_DECIMALS;
    const fracPart = Number(wei % ETH_DECIMALS) / 1e18;
    const n = Number(intPart) + fracPart;
    return n.toFixed(6).replace(/\.?0+$/, "");
  } catch {
    return "0";
  }
};


// Public address saved on the CoinTrackr account (read by Block1 for the holdings scan).
const ACCOUNT_ADDR_KEY = "metamask.accountAddress";
const setAccountAddressFlag = (addr) => {
  try {
    if (addr) localStorage.setItem(ACCOUNT_ADDR_KEY, addr);
    else localStorage.removeItem(ACCOUNT_ADDR_KEY);
    window.dispatchEvent(new Event("metamask:account-address"));
  } catch {}
};
const sameAddr = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/* ----------------------------- main component --------------------------- */
export default function WalletConnect({
  variant = "desktop",
  open: openProp,
  onOpenChange,
  renderTrigger = true,
}) {
  const { t } = useI18n();
  const { status: authStatus } = useSession();
  const isControlled = typeof openProp === "boolean";
  const [openUncontrolled, setOpenUncontrolled] = useState(false);
  const open = isControlled ? openProp : openUncontrolled;
  const setOpen = useCallback(
    (v) => {
      if (isControlled) onOpenChange?.(v);
      else setOpenUncontrolled(v);
    },
    [isControlled, onOpenChange]
  );

  const [installed, setInstalled] = useState(false);
  const [address, setAddress] = useState("");
  const [chainId, setChainId] = useState("");
  const [balance, setBalance] = useState("0");
  const [tokenRows, setTokenRows] = useState([]);
  const [scanning, setScanning] = useState(false);

  const { name: chainName, explorer, label: explorerLabel, symbol: nativeSymbol } = useMemo(
    () => chainMeta(chainId),
    [chainId]
  );
  const explorerUrl = useMemo(() => (address ? `${explorer}/address/${address}` : explorer), [explorer, address]);

  useEffect(() => { setInstalled(typeof window !== "undefined" && !!window.ethereum); }, []);

  useEffect(() => {
    if (isControlled) return;
    const handler = () => setOpen(true);
    window.addEventListener("open-wallet", handler);
    return () => window.removeEventListener("open-wallet", handler);
  }, [isControlled, setOpen]);

  // Address given by the MetaMask extension in this browser ("" when none).
  const extAddressRef = useRef("");
  const addressRef = useRef("");
  useEffect(() => { addressRef.current = address; }, [address]);
  // Last address already saved on the account during this visit (avoids repeated POSTs).
  const savedRef = useRef("");

  // Only the latest scan may update the screen (a slow answer for a previous account must not win).
  const scanGen = useRef(0);
  const scrapeTokens = useCallback(async (addr) => {
    const gen = ++scanGen.current;
    if (!addr) {
      setTokenRows([]);
      return;
    }
    setScanning(true);
    try {
      const res = await fetch(`/api/wallet/balances?address=${encodeURIComponent(addr)}`, {
        cache: "no-store",
      });
      if (!res.ok) throw new Error("scan failed");
      const data = await res.json();
      if (gen !== scanGen.current) return;
      const rows = Array.isArray(data?.rows) ? data.rows : [];
      setTokenRows(rows);
      try {
        if (Array.isArray(data?.aggregated)) {
          localStorage.setItem(
            "metamask.assets",
            JSON.stringify(
              data.aggregated.map((a) => ({
                asset: a.symbol,
                symbol: a.symbol,
                name: a.name || a.symbol,
                cgId: a.cgId,
                total: a.amount,
                holdings: a.amount,
              }))
            )
          );
          localStorage.setItem("metamask.assetsByChain", JSON.stringify(rows));
          window.dispatchEvent(new Event("metamask:assets-updated"));
          window.dispatchEvent(new Event("metamask:refresh-balances"));
        }
      } catch {}
    } catch {
      if (gen === scanGen.current) setTokenRows([]);
    } finally {
      if (gen === scanGen.current) setScanning(false);
    }
  }, []);

  useEffect(() => {
    const ethereum = typeof window !== "undefined" ? window.ethereum : null;
    if (!ethereum) return;

    (async () => {
      try {
        const [accs, cid] = await Promise.all([
          ethereum.request?.({ method: "eth_accounts" }),
          ethereum.request?.({ method: "eth_chainId" }),
        ]);
        if (accs?.[0] && localStorage.getItem("metamask.forceDisconnected") !== "true") {
          extAddressRef.current = accs[0];
          setAddress(accs[0]);
          try {
            localStorage.setItem("metamask.connected", "true");
            window.dispatchEvent(new Event("storage"));
            window.dispatchEvent(new Event("metamask:connected"));
          } catch {}
          scrapeTokens(accs[0]);
        }
        if (cid) setChainId(cid);
      } catch {}
    })();

    const onAccounts = (accs) => {
      const a = accs?.[0] || "";
      extAddressRef.current = a;
      setAddress(a);
      try {
        if (a && localStorage.getItem("metamask.forceDisconnected") !== "true") {
          localStorage.setItem("metamask.connected", "true");
          window.dispatchEvent(new Event("metamask:connected"));
          scrapeTokens(a);
        } else {
          localStorage.removeItem("metamask.connected");
          localStorage.removeItem("metamask.assets");
          localStorage.removeItem("metamask.assetsByChain");
          setTokenRows([]);
          window.dispatchEvent(new Event("metamask:disconnected"));
        }
        window.dispatchEvent(new Event("storage"));
      } catch {}
    };
    const onChain = (cid) => setChainId(cid);

    ethereum.on?.("accountsChanged", onAccounts);
    ethereum.on?.("chainChanged", onChain);
    return () => {
      ethereum.removeListener?.("accountsChanged", onAccounts);
      ethereum.removeListener?.("chainChanged", onChain);
    };
  }, [scrapeTokens]);

  /* ---- address saved on the CoinTrackr account (public address only, no signature) ---- */
  const clearLocalWallet = useCallback(() => {
    setAddress("");
    setChainId("");
    setBalance("0");
    setTokenRows([]);
    try {
      localStorage.removeItem("metamask.connected");
      localStorage.removeItem("metamask.assets");
      localStorage.removeItem("metamask.assetsByChain");
      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new Event("metamask:disconnected"));
      window.dispatchEvent(new CustomEvent("metamask:set-connected", { detail: { connected: false } }));
    } catch {}
  }, []);

  // Signed in + an address connected in this browser -> keep it on the account.
  useEffect(() => {
    if (authStatus !== "authenticated" || !address || sameAddr(savedRef.current, address)) return;
    const addr = address;
    savedRef.current = addr;
    (async () => {
      try {
        const res = await fetch("/api/user/wallets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ address: addr, chain: "evm" }),
        });
        if (!res.ok) throw new Error("not saved");
        if (sameAddr(addressRef.current, addr)) setAccountAddressFlag(addr);
      } catch {
        if (sameAddr(savedRef.current, addr)) savedRef.current = "";
      }
    })();
  }, [authStatus, address]);

  // On sign-in: show the address saved on the account, even without MetaMask in this browser.
  // Signed out: forget it here (only a wallet connected in this browser's MetaMask stays).
  useEffect(() => {
    if (authStatus === "unauthenticated") {
      savedRef.current = "";
      let had = "";
      try { had = localStorage.getItem(ACCOUNT_ADDR_KEY) || ""; } catch {}
      if (had) {
        setAccountAddressFlag("");
        if (!extAddressRef.current) clearLocalWallet();
      }
      return;
    }
    if (authStatus !== "authenticated") return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/user/wallets", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const saved = Array.isArray(data?.wallets) ? data.wallets[0]?.address || "" : "";
        if (cancelled) return;
        if (!saved) {
          // Removed on another device: drop it here too, unless MetaMask is connected in this browser.
          let had = "";
          try { had = localStorage.getItem(ACCOUNT_ADDR_KEY) || ""; } catch {}
          if (had) {
            setAccountAddressFlag("");
            if (!extAddressRef.current && sameAddr(addressRef.current, had)) clearLocalWallet();
          }
          return;
        }
        if (extAddressRef.current) return; // this browser's MetaMask wins (and gets saved above)
        savedRef.current = saved;
        setAccountAddressFlag(saved);
        if (!sameAddr(addressRef.current, saved)) {
          setAddress(saved);
          try {
            localStorage.removeItem("metamask.forceDisconnected");
            localStorage.setItem("metamask.connected", "true");
            window.dispatchEvent(new Event("storage"));
            window.dispatchEvent(new Event("metamask:connected"));
          } catch {}
          scrapeTokens(saved);
        }
      } catch {}
    })();
    return () => { cancelled = true; };
  }, [authStatus, scrapeTokens, clearLocalWallet]);

  const refreshBalance = useCallback(async () => {
    const ethereum = typeof window !== "undefined" ? window.ethereum : null;
    if (!ethereum || !address) { setBalance("0"); return; }
    try {
      const bal = await ethereum.request({ method: "eth_getBalance", params: [address, "latest"] });
      setBalance(hexToEth(bal));
    } catch { setBalance("0"); }
  }, [address]);

  useEffect(() => { refreshBalance(); }, [refreshBalance, chainId, address]);

  const connect = useCallback(async () => {
    const ethereum = typeof window !== "undefined" ? window.ethereum : null;
    if (!ethereum) { setOpen(true); return; }
    try {
      const accs = await ethereum.request({ method: "eth_requestAccounts" });
      if (accs && accs[0]) {
        extAddressRef.current = accs[0];
        setAddress(accs[0]);
        try {
          localStorage.removeItem("metamask.forceDisconnected");
          localStorage.setItem("metamask.connected", "true");
          window.dispatchEvent(new Event("storage"));
          window.dispatchEvent(new Event("metamask:connected"));
        } catch {}
        const cid = await ethereum.request({ method: "eth_chainId" });
        setChainId(cid);
        // Start multi-chain scrape, then close modal so user isn't stuck
        scrapeTokens(accs[0]);
        setOpen(false);
      }
    } catch {}
  }, [setOpen, scrapeTokens]);

  const disconnect = useCallback(() => {
    // Also forget the address saved on the account (all devices).
    if (authStatus === "authenticated") {
      fetch("/api/user/wallets", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }).catch(() => {});
    }
    savedRef.current = "";
    extAddressRef.current = "";
    setAccountAddressFlag("");
    setOpen(false);
    setAddress("");
    setChainId("");
    setBalance("0");
    setTokenRows([]);
    try {
      localStorage.setItem("metamask.forceDisconnected", "true");
      localStorage.removeItem("metamask.connected");
      localStorage.removeItem("metamask.assets");
      localStorage.removeItem("metamask.assetsByChain");
      window.dispatchEvent(new Event("storage"));
      window.dispatchEvent(new Event("metamask:disconnected"));
      window.dispatchEvent(new CustomEvent("metamask:set-connected", { detail: { connected: false } }));
    } catch {}
    try {
      const ethereum = typeof window !== "undefined" ? window.ethereum : null;
      ethereum?.request?.({ method: "wallet_revokePermissions", params: [{ eth_accounts: {} }] }).catch(() => {});
    } catch {}
  }, [setOpen, authStatus]);

  const copy = useCallback(async () => {
    if (!address) return;
    try { await navigator.clipboard.writeText(address); } catch {}
  }, [address]);

  // Mount the (lazy) modal the first time it is opened, then keep it mounted.
  const [modalMounted, setModalMounted] = useState(false);
  useEffect(() => { if (open) setModalMounted(true); }, [open]);

  const connected = !!address;
  const addressShort = useMemo(() => short(address), [address]);

  const [targetChain, setTargetChain] = useState("0x1");
  const switchOrAdd = useCallback(async () => {
    const ethereum = typeof window !== "undefined" ? window.ethereum : null;
    const conf = CHAINS[targetChain];
    if (!ethereum || !conf) return;
    try {
      await ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: conf.chainId }] });
      setChainId(conf.chainId);
    } catch (err) {
      if (err && (err.code === 4902 || err?.message?.includes("Unrecognized chain ID"))) {
        try {
          await ethereum.request({ method: "wallet_addEthereumChain", params: [addChainParams(conf)] });
          setChainId(conf.chainId);
        } catch {}
      }
    }
  }, [targetChain]);

  const TriggerButton = (
    <button
      onClick={() => { if (connected) setOpen(true); else installed ? setOpen(true) : connect(); }}
      className={variant === "mobile"
        ? "flex flex-col items-center py-2 flex-1 hover:bg-[#2a3355] transition"
        : "relative inline-flex items-center gap-3 rounded-xl px-3.5 py-2.5 bg-slate-900/80 hover:bg-slate-900 text-white dark:bg-[#101936] dark:hover:bg-[#0b1328] border border-white/10 transition shadow-md"}
      aria-haspopup="dialog"
      aria-expanded={open ? "true" : "false"}
    >
      <img src="/wallet/metamask.webp" alt="MetaMask" className={variant === "mobile" ? "w-7 h-7" : "w-5 h-5 rounded"} />
      {variant === "mobile" ? (
        <span className="text-[10px] mt-1 leading-tight text-center max-w-[4.5rem] truncate">{t("nav.wallet")}</span>
      ) : connected ? (
        <>
          <span className="text-sm font-semibold">{addressShort}</span>
          <span className="text-[11px] px-2 py-0.5 rounded-md bg-emerald-600/90">{chainName}</span>
        </>
      ) : (
        <span className="text-sm font-semibold">{t("wallet.connect")}</span>
      )}
      {!installed && variant !== "mobile" && (
        <span className="absolute -top-2 -right-2 rounded-full bg-indigo-600 text-[10px] px-1.5 py-0.5">{t("wallet.install")}</span>
      )}
    </button>
  );

  return (
    <>
      {renderTrigger ? TriggerButton : null}
      {modalMounted ? (
      <WalletModal
        open={open}
        onClose={() => setOpen(false)}
        installed={installed}
        address={address}
        chainName={chainName}
        nativeSymbol={nativeSymbol}
        balanceNative={balance}
        tokenRows={tokenRows}
        scanning={scanning}
        onConnect={connect}
        onDisconnect={disconnect}
        onCopy={copy}
        onRefresh={() => address && scrapeTokens(address)}
        explorerUrl={explorerUrl}
        explorerLabel={explorerLabel}
        targetChain={targetChain}
        setTargetChain={setTargetChain}
        onSwitchOrAdd={switchOrAdd}
      />
      ) : null}
    </>
  );
}
