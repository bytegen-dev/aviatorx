"use client";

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
  return <BaseWalletMultiButton labels={LABELS} />;
}
