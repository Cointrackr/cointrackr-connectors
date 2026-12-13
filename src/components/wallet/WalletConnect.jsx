// path: src/components/wallet/WalletConnect.jsx
"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { useSession } from "next-auth/react";
import { useI18n } from "@/i18n";
import { addChainParams, chainMeta, CHAINS, fmtNative, getEthereum, nativeFromRows, normalizeChainId, switchChain } from "@/components/wallet/chains";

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
  // true when "balance" was read from the wallet on the current network (otherwise the scan value is shown)
  const [balanceDirect, setBalanceDirect] = useState(false);
  const chainRef = useRef("");
  const [tokenRows, setTokenRows] = useState([]);
  const [scanning, setScanning] = useState(false);

  const { name: chainName, explorer, label: explorerLabel, symbol: nativeSymbol } = useMemo(
    () => chainMeta(chainId),
    [chainId]
  );
  const explorerUrl = useMemo(() => (address ? `${explorer}/address/${address}` : explorer), [explorer, address]);

  useEffect(() => { setInstalled(!!getEthereum()); }, []);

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
  const inflightRef = useRef({ key: "", fresh: false, p: null });
  const lastOkRef = useRef({ key: "", t: 0 });
  const retryRef = useRef({ timer: null, n: 0 });
  const [scanError, setScanError] = useState(false);

  const MM_RESCAN_MS = 120_000;
  const MM_RETRY_MAX = 3;

  // This component is the ONLY place that reads the wallet. The result is stored in localStorage and
  // announced with "metamask:refresh-balances" / "metamask:assets-updated": the dashboard reuses it and
  // never makes a second scan. If the server refuses or fails (429, 401, 5xx, network), the last good
  // numbers stay on screen and in storage; nothing is replaced by an empty or partial result.
  // opts.fresh: skip the server's 60 s cache (used right after a network switch).
  const scrapeTokens = useCallback((addr, opts = {}) => {
    const fresh = !!opts.fresh;
    if (!addr) {
      scanGen.current += 1;
      clearTimeout(retryRef.current.timer);
      setTokenRows([]);
      setScanning(false);
      setScanError(false);
      return Promise.resolve();
    }
    const key = addr.toLowerCase();
    // The same address is already being read (and at least as fresh as asked): join that read.
    const cur = inflightRef.current;
    if (cur.p && cur.key === key && (cur.fresh || !fresh)) return cur.p;
    // (A second "fresh" request a moment after a finished one is answered by the server from its cache,
    // without being counted: "fresh" is ignored by the server for 3 s after a scan of the same address.)

    clearTimeout(retryRef.current.timer);
    if (!opts.retry) retryRef.current.n = 0;
    const gen = ++scanGen.current;
    setScanning(true);

    const p = (async () => {
      try {
        const res = await fetch(
          `/api/wallet/balances?address=${encodeURIComponent(addr)}${fresh ? "&fresh=1" : ""}`,
          {
            cache: "no-store",
            // a read that hangs must not block the next ones
            ...(typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
              ? { signal: AbortSignal.timeout(30_000) }
              : {}),
          }
        );
        if (!res.ok) {
          const err = new Error("scan failed");
          err.status = res.status;
          err.retryAfter = Number(res.headers.get("Retry-After")) || 0;
          throw err;
        }
        const data = await res.json();
        if (gen !== scanGen.current) return;
        const rows = Array.isArray(data?.rows) ? data.rows : [];
        // A network that did not answer: keep the previous complete read of this address, try again soon.
        if (data?.partial && lastOkRef.current.key === key) {
          const err = new Error("partial scan");
          err.status = 206;
          throw err;
        }
        setTokenRows(rows);
        setScanError(false);
        lastOkRef.current = { key, t: Date.now() };
        retryRef.current.n = 0;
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
        if (data?.partial) scheduleRetry(addr, 0);
      } catch (err) {
        if (gen !== scanGen.current) return;
        setScanError(true);
        // Rows on screen belong to another address: do not keep them.
        if (lastOkRef.current.key !== key) setTokenRows([]);
        const status = err?.status || 0;
        try {
          window.dispatchEvent(new CustomEvent("metamask:scan-failed", { detail: { status, network: !status } }));
        } catch {}
        if (status !== 401) scheduleRetry(addr, err?.retryAfter || 0);
      } finally {
        if (gen === scanGen.current) setScanning(false);
        if (inflightRef.current.p === p) inflightRef.current = { key: "", fresh: false, p: null };
      }
    })();
    inflightRef.current = { key, fresh, p };
    return p;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Try again a few times after a failed read (2nd, 3rd, 4th attempt), waiting what the server asked.
  function scheduleRetry(addr, retryAfterSec) {
    const r = retryRef.current;
    if (r.n >= MM_RETRY_MAX) return;
    r.n += 1;
    const wait = Math.min(60_000, Math.max(retryAfterSec * 1000, 4000 * r.n));
    clearTimeout(r.timer);
    r.timer = setTimeout(() => {
      if (sameAddr(addressRef.current, addr)) scrapeTokens(addr, { retry: true });
    }, wait);
  }

  useEffect(() => () => clearTimeout(retryRef.current.timer), []);

  // Live refresh while the page is open: every 2 minutes, and when the tab comes back to the front.
  useEffect(() => {
    if (!address) return;
    const tick = () => {
      if (document.visibilityState === "visible") scrapeTokens(addressRef.current);
    };
    const iv = setInterval(tick, MM_RESCAN_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastOkRef.current.t > 30_000) {
        scrapeTokens(addressRef.current);
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [address, scrapeTokens]);

  // The wallet is now on network "cid" (event from the extension, Switch button, or the safety poll):
  // show it, and read everything again right away (fresh, no click needed).
  const applyChain = useCallback((cid, opts = {}) => {
    const id = normalizeChainId(cid);
    if (id) {
      chainRef.current = id;
      setChainId(id);
    }
    const a = addressRef.current;
    let forced = false;
    try { forced = localStorage.getItem("metamask.forceDisconnected") === "true"; } catch {}
    if (a && !forced) scrapeTokens(a, { fresh: true });
  }, [scrapeTokens]);

  useEffect(() => {
    const ethereum = getEthereum();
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
        if (cid) {
          const id = normalizeChainId(cid);
          chainRef.current = id;
          setChainId(id);
        }
      } catch {}
    })();

    const onAccounts = (accs) => {
      const a = accs?.[0] || "";
      extAddressRef.current = a;
      // Another account: the numbers of the previous one must not stay on screen while the new one is read.
      if (addressRef.current && a && !sameAddr(addressRef.current, a)) {
        try {
          localStorage.removeItem("metamask.assets");
          localStorage.removeItem("metamask.assetsByChain");
          window.dispatchEvent(new Event("metamask:refresh-balances"));
        } catch {}
        setTokenRows([]);
      }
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
          scanGen.current += 1;
          setScanning(false);
          setTokenRows([]);
          window.dispatchEvent(new Event("metamask:disconnected"));
        }
        window.dispatchEvent(new Event("storage"));
      } catch {}
    };
    // Network changed in the MetaMask extension: read everything again right away (no click needed).
    const onChain = (cid) => applyChain(cid);

    ethereum.on?.("accountsChanged", onAccounts);
    ethereum.on?.("chainChanged", onChain);
    return () => {
      ethereum.removeListener?.("accountsChanged", onAccounts);
      ethereum.removeListener?.("chainChanged", onChain);
    };
  }, [scrapeTokens, applyChain]);

  // Safety net: if a "chainChanged" event is ever missed, the wallet's real network is read every 2 s
  // (a local call to the extension, no server) and the screen follows it.
  useEffect(() => {
    if (!address) return;
    const ethereum = getEthereum();
    if (!ethereum) return;
    let stopped = false;
    const iv = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const cid = normalizeChainId(await ethereum.request({ method: "eth_chainId" }));
        if (!stopped && cid && cid !== chainRef.current) applyChain(cid);
      } catch {}
    }, 2000);
    return () => { stopped = true; clearInterval(iv); };
  }, [address, applyChain]);

  /* ---- address saved on the CoinTrackr account (public address only, no signature) ---- */
  const clearLocalWallet = useCallback(() => {
    scanGen.current += 1;
    clearTimeout(retryRef.current.timer);
    setScanning(false);
    setAddress("");
    chainRef.current = "";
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

  // Balance of the current network: read from the wallet itself (eth_getBalance); if that fails,
  // the value of the last scan for this network is shown instead.
  const balGen = useRef(0);
  const refreshBalance = useCallback(async () => {
    const gen = ++balGen.current;
    const ethereum = getEthereum();
    if (!ethereum || !address) { setBalance("0"); setBalanceDirect(false); return; }
    try {
      const bal = await ethereum.request({ method: "eth_getBalance", params: [address, "latest"] });
      if (gen !== balGen.current) return;
      setBalance(hexToEth(bal));
      setBalanceDirect(true);
    } catch {
      if (gen === balGen.current) setBalanceDirect(false);
    }
  }, [address]);

  useEffect(() => {
    setBalanceDirect(false);
    refreshBalance();
  }, [refreshBalance, chainId, address]);
  const balanceShown = useMemo(() => {
    if (balanceDirect) return balance;
    const fromScan = nativeFromRows(tokenRows, chainId);
    return fromScan == null ? "0" : fmtNative(fromScan);
  }, [balanceDirect, balance, tokenRows, chainId]);

  const connect = useCallback(async () => {
    const ethereum = getEthereum();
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
        const cid = normalizeChainId(await ethereum.request({ method: "eth_chainId" }));
        chainRef.current = cid;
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
    scanGen.current += 1;
    clearTimeout(retryRef.current.timer);
    setScanning(false);
    setAccountAddressFlag("");
    setOpen(false);
    setAddress("");
    chainRef.current = "";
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
      const ethereum = getEthereum();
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
  // "", "switching", "waiting" (MetaMask asks for a click), "rejected", "pending", "failed"
  const [switchState, setSwitchState] = useState("");
  const switchOrAdd = useCallback(async () => {
    const ethereum = getEthereum();
    const conf = CHAINS[targetChain];
    if (!ethereum || !conf) { setSwitchState("failed"); return; }
    setSwitchState("switching");
    // MetaMask may be waiting for a click in its own window: tell the user after a few seconds.
    const waitTimer = setTimeout(() => setSwitchState((st) => (st === "switching" ? "waiting" : st)), 4000);
    const res = await switchChain(ethereum, conf, addChainParams(conf));
    clearTimeout(waitTimer);
    // The wallet's real network wins, whatever the request said.
    applyChain(res.chainId || (res.ok ? conf.chainId : chainRef.current));
    refreshBalance();
    setSwitchState(res.error || "");
  }, [targetChain, applyChain, refreshBalance]);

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
        balanceNative={balanceShown}
        switchState={switchState}
        tokenRows={tokenRows}
        scanning={scanning}
        scanError={scanError}
        onConnect={connect}
        onDisconnect={disconnect}
        onCopy={copy}
        onRefresh={() => address && scrapeTokens(address, { fresh: true })}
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
