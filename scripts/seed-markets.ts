/**
 * Seeds a handful of DEMO markets so the app has something to bet on.
 *
 * The flights below use a fictional airline prefix ("AX") on purpose: the
 * schedules are made up, so they must never be confused with real flights.
 * Departures are staggered from a few minutes to a few hours from now, which
 * lets you see both open markets and ones that have already taken off.
 *
 *   anchor run seed --provider.cluster devnet
 */
import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import { Aviatorx } from "../target/types/aviatorx";

// [flight, origin IATA, destination IATA, minutes until departure, flight duration in minutes]
const DEMO_FLIGHTS: [string, string, string, number, number][] = [
  ["AX101", "JFK", "LHR", 3, 420],
  ["AX202", "DXB", "SIN", 20, 460],
  ["AX303", "LAX", "HND", 45, 700],
  ["AX404", "CDG", "JFK", 90, 500],
  ["AX505", "SYD", "LAX", 150, 810],
  ["AX606", "LOS", "LHR", 240, 400],
];

// `--fast` (or SEED_FAST=1) squeezes the departures into the next few minutes. Handy for trying the
// whole flow locally: bet, watch the lock appear at departure, report the arrival, claim.
const FAST = process.argv.includes("--fast") || process.env.SEED_FAST === "1";
const FAST_DEPARTURES_MIN = [2, 3, 5, 8, 60, 120];

(async () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.aviatorx as Program<Aviatorx>;
  const now = Math.floor(Date.now() / 1000);

  for (const [i, [flight, origin, dest, defaultDepMin, durMin]] of DEMO_FLIGHTS.entries()) {
    const depMin = FAST ? FAST_DEPARTURES_MIN[i] ?? defaultDepMin : defaultDepMin;
    const dep = now + depMin * 60;
    const arr = dep + durMin * 60;
    const id = new BN(Date.now() + Math.floor(Math.random() * 1000));
    const sig = await program.methods
      .createMarket(id, flight, origin, dest, new BN(dep), new BN(arr))
      .accounts({ authority: provider.wallet.publicKey })
      .rpc();
    console.log(`${flight} ${origin}->${dest} departs in ${depMin}m  tx ${sig}`);
  }
  console.log("market authority (set NEXT_PUBLIC_MARKET_AUTHORITY to this):", provider.wallet.publicKey.toBase58());
})();
