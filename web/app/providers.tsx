"use client";

import { Buffer } from "buffer";
import { useEffect, useMemo } from "react";
import { clusterApiUrl, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { ConnectionProvider, WalletProvider, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import { DevWalletAdapter, isLocalRpc } from "@/lib/devWallet";
import "@solana/wallet-adapter-react-ui/styles.css";

if (typeof window !== "undefined" && !(window as any).Buffer) {
  (window as any).Buffer = Buffer;
}

/** Local chain only: tops the dev wallet up with test SOL when it runs low, so you can bet right away. */
function DevFaucet() {
  const { connection } = useConnection();
  const { publicKey, wallet } = useWallet();

  useEffect(() => {
    if (!publicKey || wallet?.adapter.name !== "Local Dev Wallet") return;
    (async () => {
      try {
        if ((await connection.getBalance(publicKey)) >= LAMPORTS_PER_SOL) return;
        const sig = await connection.requestAirdrop(publicKey, 10 * LAMPORTS_PER_SOL);
        await connection.confirmTransaction(sig, "confirmed");
      } catch (e) {
        console.warn("Dev faucet airdrop failed. Is the local validator running?", e);
      }
    })();
  }, [connection, publicKey, wallet]);

  return null;
}

export default function Providers({ children }: { children: React.ReactNode }) {
  const endpoint = useMemo(() => process.env.NEXT_PUBLIC_RPC_URL || clusterApiUrl("devnet"), []);
  const local = isLocalRpc(endpoint);

  // Real wallets (Phantom, Solflare, Backpack...) are auto-detected through the Wallet Standard.
  // On a local test chain we also offer a built-in dev wallet. It never exists on devnet or mainnet.
  const wallets = useMemo(() => (local ? [new DevWalletAdapter(endpoint)] : []), [local, endpoint]);

  return (
    <ConnectionProvider endpoint={endpoint}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          {local && <DevFaucet />}
          {children}
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
