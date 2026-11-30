"use client";

import { useEffect, useState } from "react";
import { BaseWalletMultiButton } from "@solana/wallet-adapter-react-ui";

// The stock WalletMultiButton hard-codes "Select Wallet", so we use the base button with our own words.
const LABELS = {
  "change-wallet": "Change wallet",
  connecting: "Connecting…",
  "copy-address": "Copy address",
  copied: "Copied",
  disconnect: "Disconnect",
  "has-wallet": "Connect wallet",
  "no-wallet": "Connect wallet",
} as const;

export default function WalletButton() {
  // A remembered wallet only exists in the browser (localStorage), so the real button would render
  // differently on the server and cause a hydration error. Until the page has loaded we show an
  // identical-looking placeholder, then swap in the real button.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  if (!mounted) {
    return (
      <div className="wallet-adapter-dropdown">
        <button className="wallet-adapter-button wallet-adapter-button-trigger" type="button" tabIndex={-1}>
          Connect wallet
        </button>
      </div>
    );
  }
  return <BaseWalletMultiButton labels={LABELS} />;
}
