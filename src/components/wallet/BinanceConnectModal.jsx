// path: src/components/wallet/BinanceConnectModal.jsx
"use client";

import React from "react";
import { Clipboard, ShieldCheck, Link as LinkIcon, X } from "lucide-react";
import { useI18n } from "@/i18n";
import { submitBinanceKey } from "@/lib/binanceConnectClient";

function guideHref(lang, slug) {
  if (lang === "FR") return `/fr/${slug}`;
  if (lang === "ZH-CN") return `/zh-hans/${slug}`;
  if (lang === "ZH-TW") return `/zh-hant/${slug}`;
  return `/${slug}`;
}

function Backdrop({ children, onClose }) {
  return (
    <div
      className="fixed inset-0 z-[70] flex items-start md:items-center justify-center pt-16 sm:pt-20 md:pt-24"
      aria-modal="true"
      role="dialog"
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      {children}
    </div>
  );
}

export default function BinanceConnectModal({ onClose, onConnect, error }) {
  const { t, lang } = useI18n();
  const [apiKey, setApiKey] = React.useState("");
  const [apiSecret, setApiSecret] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  async function submit() {
    if (!apiKey || !apiSecret || submitting) return;
    setSubmitting(true);
    try {
      // The key goes straight from this form to the server (public file binanceConnectClient.js).
      // The parent only gets the server's answer.
      const result = await submitBinanceKey(apiKey, apiSecret);
      await onConnect(result);
      onClose();
    } catch {
      // The error message is shown through the `error` prop; keep the dialog open.
    } finally {
      setSubmitting(false);
    }
  }

  const pasteTo = async (setter) => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setter(text.trim());
    } catch {}
  };

  return (
    <Backdrop onClose={onClose}>
      <div
        className="relative w-[92%] max-w-xl rounded-2xl shadow-2xl overflow-hidden
                   bg-gradient-to-b from-white/90 to-white/80 text-slate-900
                   dark:from-[#0f172a]/90 dark:to-[#111b3a]/85 dark:text-white
                   border border-white/40 dark:border-white/10"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-black/5 dark:border-white/10">
          <div className="flex items-center gap-3">
            <img src="/wallet/binance.png" alt="Binance" width={28} height={28} />
            <h3 className="text-lg font-semibold">{t("binance.modalTitle")}</h3>
          </div>
          <button
            aria-label={t("common.close")}
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {/* Inputs */}
          <div className="space-y-3">
            <label className="text-xs uppercase tracking-wide opacity-60">
              {t("binance.apiKey")}
            </label>
            <div className="flex items-center gap-2 p-2 rounded-xl bg-black/5 dark:bg-white/10">
              <input
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={t("binance.pasteKeyPh")}
                className="flex-1 bg-transparent outline-none text-sm"
                // Not a login field: browsers and password managers must not fill an e-mail here.
                type="text"
                id="ct-bnc-field-a"
                name="ct-bnc-field-a"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                inputMode="text"
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                data-form-type="other"
              />
              <button
                type="button"
                onClick={() => pasteTo(setApiKey)}
                className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600"
              >
                <Clipboard size={14} /> {t("binance.paste")}
              </button>
            </div>

            <label className="text-xs uppercase tracking-wide opacity-60">
              {t("binance.apiSecret")}
            </label>
            <div className="flex items-center gap-2 p-2 rounded-xl bg-black/5 dark:bg-white/10">
              <input
                value={apiSecret}
                onChange={(e) => setApiSecret(e.target.value)}
                placeholder={t("binance.pasteSecretPh")}
                className="flex-1 bg-transparent outline-none text-sm"
                type="password"
                id="ct-bnc-field-b"
                name="ct-bnc-field-b"
                // "new-password": Chrome ignores "off" on password fields and would fill the saved site password.
                autoComplete="new-password"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                data-bwignore="true"
                data-form-type="other"
              />
              <button
                type="button"
                onClick={() => pasteTo(setApiSecret)}
                className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600"
              >
                <Clipboard size={14} /> {t("binance.paste")}
              </button>
            </div>

            {error ? <div className="text-rose-500 text-sm">{error}</div> : null}
          </div>

          {/* Steps */}
          <div className="rounded-xl p-3 bg-white/70 dark:bg-white/5 border border-black/5 dark:border-white/10">
            <div className="flex items-center gap-2 mb-2">
              <LinkIcon size={16} />
              <h4 className="text-sm font-semibold">{t("binance.howToTitle")}</h4>
            </div>
            <ol className="list-decimal pl-5 text-sm opacity-80 space-y-1.5">
              <li>{t("binance.step1")}</li>
              <li>{t("binance.step2")}</li>
              <li>{t("binance.step3")}</li>
              <li>{t("binance.step4")}</li>
              <li>{t("binance.step5")}</li>
              <li>{t("binance.step6")}</li>
            </ol>
            <p className="mt-2 mb-0">
              <a
                href={guideHref(lang, "binance-portfolio-tracker")}
                target="_blank"
                rel="noopener"
                className="text-[12px] underline opacity-80 hover:opacity-100"
              >
                {t("connect.moreDetails")}
              </a>
            </p>
          </div>

          {/* Security */}
          <div className="rounded-xl p-3 bg-white/70 dark:bg-white/5 border border-black/5 dark:border-white/10">
            <div className="flex items-center gap-2 mb-2">
              <ShieldCheck size={16} />
              <h4 className="text-sm font-semibold">{t("binance.securityTitle")}</h4>
            </div>
            <ul className="list-disc pl-5 text-xs opacity-80 space-y-1">
              <li>
                <b>{t("binance.sec1Label")}</b> {t("binance.sec1")}
              </li>
              <li>
                <b>{t("binance.sec2Label")}</b> {t("binance.sec2")}
              </li>
              <li>
                <b>{t("binance.sec3Label")}</b> {t("binance.sec3")}
              </li>
            </ul>
          </div>

          {/* Actions */}
          <div className="flex flex-col sm:flex-row gap-3">
            <button
              type="button"
              onClick={submit}
              disabled={!apiKey || !apiSecret || submitting}
              className={`inline-flex items-center justify-center rounded-xl px-5 py-3 text-white font-semibold
                ${(!apiKey || !apiSecret || submitting)
                  ? "bg-slate-400 cursor-not-allowed"
                  : "bg-emerald-600 hover:bg-emerald-700"}`}
            >
              {submitting ? t("binance.connecting") : t("binance.connect")}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-xl px-4 py-2.5 bg-slate-900 hover:bg-black text-white font-semibold dark:bg-white dark:text-slate-900"
            >
              {t("common.cancel")}
            </button>
          </div>

          <p className="text-[11px] opacity-60">{t("binance.footerNote")}</p>
        </div>
      </div>
    </Backdrop>
  );
}
