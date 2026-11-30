"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { WalletReadyState } from "@solana/wallet-adapter-base";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalContext } from "@solana/wallet-adapter-react-ui";
import { LuChevronRight, LuExternalLink, LuShieldCheck, LuX } from "react-icons/lu";
import { isLocalRpc } from "@/lib/devWallet";
import { useNetworkStatus, type NetworkStatus } from "@/lib/network";

/**
 * Our own "connect a wallet" dialog, replacing the library's stock one, plus the devnet-only rules.
 *
 * It plugs into the same context the wallet button already uses (WalletModalContext), so
 * `setVisible(true)` anywhere still opens it. Picking a wallet calls select(), and the wallet
 * provider (autoConnect) then does the connecting.
 *
 * Devnet only. A wallet can't tell a website which network it is set to, so we do what can be verified:
 *  - if the app itself isn't talking to devnet, wallets are disabled (and any connected one is disconnected);
 *  - a wallet that doesn't support Solana devnet is disconnected right after it connects, with a message;
 *  - the dialog tells people exactly how to put their wallet on devnet.
 */

// Where to get a wallet when none is detected in this browser.
const INSTALL: { name: string; url: string }[] = [
  { name: "Phantom", url: "https://phantom.app/download" },
  { name: "Solflare", url: "https://solflare.com/download" },
  { name: "Backpack", url: "https://backpack.app/downloads" },
];

export function ConnectModalProvider({ children }: { children: ReactNode }) {
  const [visible, setVisible] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const network = useNetworkStatus();
  const value = useMemo(() => ({ visible, setVisible }), [visible]);

  // Messages fade away on their own.
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 9000);
    return () => clearTimeout(t);
  }, [notice]);

  return (
    <WalletModalContext.Provider value={value}>
      {children}
      <NetworkGuard network={network} onReject={setNotice} />
      {visible && <ConnectModal onClose={() => setVisible(false)} network={network} />}
      {notice && (
        <div className="toast" role="alert">
          <span>{notice}</span>
          <button type="button" className="toast-close" onClick={() => setNotice(null)} aria-label="Dismiss">
            <LuX size={14} aria-hidden />
          </button>
        </div>
      )}
    </WalletModalContext.Provider>
  );
}

/** Disconnects a wallet that can't be used here, and says why. */
function NetworkGuard({ network, onReject }: { network: NetworkStatus; onReject: (message: string) => void }) {
  const { connection } = useConnection();
  const { wallet, connected, disconnect } = useWallet();

  useEffect(() => {
    if (!connected || !wallet) return;
    if (network === "wrong") {
      disconnect();
      onReject("This site isn't connected to Solana devnet, so wallets are switched off. Please try again later.");
      return;
    }
    if (isLocalRpc(connection.rpcEndpoint)) return; // the local test wallet, nothing to check
    // Wallet Standard wallets list the networks they support. Reject one that doesn't offer devnet.
    const standard: any = (wallet.adapter as any).wallet;
    const chains: string[] = standard?.accounts?.[0]?.chains ?? standard?.chains ?? [];
    if (chains.length > 0 && !chains.includes("solana:devnet")) {
      disconnect();
      onReject(`${wallet.adapter.name} doesn't support Solana devnet, so it can't be used here. Try Phantom or Solflare.`);
    }
  }, [connected, wallet, network, connection, disconnect, onReject]);

  return null;
}

function ConnectModal({ onClose, network }: { onClose: () => void; network: NetworkStatus }) {
  const { wallets, select } = useWallet();
  const dialog = useRef<HTMLDivElement>(null);
  const blocked = network === "wrong";

  // Wallets that are ready to use right now. The Mobile Wallet Adapter is only useful inside an Android
  // wallet browser, so it's hidden unless it's really there. The dev wallet only exists on a local chain.
  const detected = wallets.filter(
    (w) => w.readyState === WalletReadyState.Installed || (w.readyState === WalletReadyState.Loadable && w.adapter.name === "Local Dev Wallet")
  );

  // Esc closes, and focus moves into the dialog.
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

        {blocked ? (
          <div className="cm-empty">
            <strong>Wrong network</strong>
            <p>AviatorX only works on Solana devnet, but this site isn’t connected to devnet right now, so wallets are switched off.</p>
          </div>
        ) : (
          <>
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

            <p className="cm-hint">
              <strong>Set your wallet to Solana devnet first.</strong> In Phantom: Settings, Developer Settings, turn on Testnet Mode and pick Solana Devnet. Devnet SOL is free (faucet.solana.com).
            </p>
          </>
        )}

        <p className="cm-note">
          <LuShieldCheck size={14} aria-hidden /> AviatorX never sees your keys. You approve every transaction in your wallet.
        </p>
      </div>
    </div>
  );
}
