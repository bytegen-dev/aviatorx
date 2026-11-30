import { NextResponse } from "next/server";
import { clusterApiUrl } from "@solana/web3.js";

/**
 * GET /api/network   the genesis hash (the identity) of the network the app's RPC endpoint is on.
 *
 * The browser can't always ask the RPC itself (some public endpoints refuse browser requests), so
 * lib/network.ts falls back to asking here. It is how the app knows it is really on devnet.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const endpoint = process.env.NEXT_PUBLIC_RPC_URL || clusterApiUrl("devnet");
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getGenesisHash" }),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const body = (await res.json()) as { result?: string };
    return NextResponse.json({ genesis: body.result ?? null });
  } catch {
    return NextResponse.json({ genesis: null });
  }
}
