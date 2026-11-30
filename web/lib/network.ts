"use client";

import { useEffect, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { isLocalRpc } from "@/lib/devWallet";

/** The genesis hash identifies a Solana network. This one is devnet's. */
export const DEVNET_GENESIS = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG";

/**
 * checking = still asking the RPC (or it couldn't be reached), ok = devnet (or a local test chain), wrong = another network.
 *
 * This checks the network the APP talks to. A wallet never tells a website which network it is set to, so
 * that part is handled with clear instructions in the connect dialog, and by always sending transactions
 * through this devnet connection.
 */
export type NetworkStatus = "checking" | "ok" | "wrong";

const asked = new Map<string, Promise<string>>();

export function useNetworkStatus(): NetworkStatus {
  const { connection } = useConnection();
  const [status, setStatus] = useState<NetworkStatus>("checking");

  useEffect(() => {
    let alive = true;
    const endpoint = connection.rpcEndpoint;
    if (isLocalRpc(endpoint)) {
      setStatus("ok"); // a local test chain is fine
      return;
    }
    // An obvious mainnet address is rejected straight away.
    if (/mainnet/i.test(endpoint) && !/devnet|testnet/i.test(endpoint)) {
      setStatus("wrong");
      return;
    }
    // Otherwise check the network's identity: ask the RPC from the browser, and if it refuses browser
    // requests, ask through our own server instead.
    let genesis = asked.get(endpoint);
    if (!genesis) {
      genesis = connection
        .getGenesisHash()
        .catch(() => fetch("/api/network").then((r) => r.json()).then((j: { genesis: string | null }) => { if (!j.genesis) throw new Error("unknown"); return j.genesis; }));
      asked.set(endpoint, genesis);
      genesis.catch(() => asked.delete(endpoint)); // try again next time
    }
    genesis
      .then((g) => alive && setStatus(g === DEVNET_GENESIS ? "ok" : "wrong"))
      .catch(() => alive && setStatus("checking")); // couldn't tell right now: don't block
    return () => {
      alive = false;
    };
  }, [connection]);

  return status;
}
