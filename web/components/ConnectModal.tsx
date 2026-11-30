"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useWallet } from "@solana/wallet-adapter-react";
import { WalletModalContext } from "@solana/wallet-adapter-react-ui";
import { LuChevronRight, LuExternalLink, LuShieldCheck, LuX } from "react-icons/lu";

/**
 * Our own "connect a wallet" dialog, replacing the library's stock one.
 *
 * It plugs into the same context the wallet button already uses (WalletModalContext), so
 * `setVisible(true)` anywhere still opens it. Picking a wallet calls select(), and the wallet
 * provider (autoConnect) then does the connecting.
 */

// Where to get a wallet when none is detected in this browser.
const INSTALL: { name: string; url: string }[] = [
  { name: "Phantom", url: "https://phantom.app/download" },
  { name: "Solflare", url: "https://solflare.com/download" },
  { name: "Backpack", url: "https://backpack.app/downloads" },
];

export function ConnectModalProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const value = useMemo(() => ({ visible, setVisible }), [visible]);
  return (
    <WalletModalContext.Provider value={value}>
      {children}
      {visible && <ConnectModal onClose={() => setVisible(false)} />}
    </WalletModalContext.Provider>
  );
}

function ConnectModal({ onClose }: { onClose: () => void }) {
  const { wallets, select } = useWallet();
  const dialog = useRef<HTMLDivElement>(null);

  // Wallets that are ready to use right now. The Mobile Wallet Adapter is only useful inside an Android
  // wallet browser, so it's hidden unless it's really there. The dev wallet only exists on a local chain.
  const detected = wallets.filter(
    (w) => w.readyState === WalletReadyState.Installed || (w.readyState === WalletReadyState.Loadable && w.adapter.name === "Local Dev Wallet")
  );

  // Esc closes, focus moves into the dialog, and the page behind doesn't scroll.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    dialog.current?.querySelector<HTMLElement>("button.cm-wallet, a.cm-wallet, button.cm-close")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="cm-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="cm" role="dialog" aria-modal="true" aria-labelledby="cm-title" ref={dialog}>
        <div className="cm-head">
          <h2 id="cm-title">Connect a wallet</h2>
          <button type="button" className="cm-close" onClick={onClose} aria-label="Close">
            <LuX size={18} aria-hidden />
          </button>
        </div>
        <p className="cm-sub">Choose a Solana wallet to place bets. You can browse every flight without one.</p>

        {detected.length > 0 ? (
          <ul className="cm-list">
            {detected.map((w) => (
              <li key={w.adapter.name}>
                <button
                  type="button"
                  className="cm-wallet"
                  onClick={() => {
                    select(w.adapter.name);
                    onClose();
                  }}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={w.adapter.icon} alt="" width={30} height={30} />
                  <span className="cm-name">{w.adapter.name}</span>
                  <span className="cm-tag">{w.adapter.name === "Local Dev Wallet" ? "Local test chain" : "Detected"}</span>
                  <LuChevronRight size={18} className="cm-go" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="cm-empty">
            <strong>No Solana wallet found in this browser.</strong>
            <p>Install one of these, then reload this page. On a phone, open this page inside your wallet app’s browser.</p>
            <ul className="cm-list">
              {INSTALL.map((w) => (
                <li key={w.name}>
                  <a className="cm-wallet" href={w.url} target="_blank" rel="noopener noreferrer">
                    <span className="cm-avatar" aria-hidden>
                      {w.name[0]}
                    </span>
                    <span className="cm-name">{w.name}</span>
                    <span className="cm-tag">Install</span>
                    <LuExternalLink size={16} className="cm-go" aria-hidden />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="cm-note">
          <LuShieldCheck size={14} aria-hidden /> AviatorX never sees your keys. You approve every transaction in your wallet.
        </p>
      </div>
    </div>
  );
}
