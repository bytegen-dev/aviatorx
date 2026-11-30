/**
 * Keeper: keeps the devnet demo alive.
 *
 * The demo flights are fictional (codes start with "AX"), so nothing in the real world can tell the
 * program when they "landed". This script plays that part. Each pass it:
 *
 *   1. RESOLVES flights that have landed. It reports a *simulated* arrival time: the scheduled arrival
 *      plus a deterministic offset (some flights early, some late). The program then decides LATE or
 *      ON TIME by comparing it with the schedule, exactly as it would with real data.
 *   2. CREATES new demo flights, so there are always a few open for betting.
 *
 * Usage (devnet or a local chain only):
 *
 *   ANCHOR_PROVIDER_URL=https://api.devnet.solana.com ANCHOR_WALLET=<keeper-keypair.json> \
 *     yarn keeper              one pass
 *     yarn keeper --watch      keep running, one pass a minute
 *     yarn keeper --fast       whole lifecycle in about 4 minutes (for trying it out), combine with --watch
 *
 * The wallet becomes the *market authority*: it creates the markets and is the only one who can
 * resolve them. Use a throwaway devnet keypair for this, never a wallet that holds real funds.
 * Point the web app at it with NEXT_PUBLIC_MARKET_AUTHORITY=<that wallet's public key>.
 */
import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import * as fs from "fs";
import * as path from "path";

const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d"; // refuse to run here

const FAST = process.argv.includes("--fast") || process.env.KEEPER_FAST === "1";
const WATCH = process.argv.includes("--watch");

const TARGET_OPEN = FAST ? 4 : 6; // keep at least this many flights open for betting
const FIRST_DEPARTURE_MIN = FAST ? 1 : 5; // earliest departure for a newly created flight
const GAP_MIN = FAST ? [1, 2] : [20, 40]; // spacing between departures (min, max minutes)
const DELAY_MIN = FAST ? [-1, 2] : [-25, 35]; // simulated arrival vs schedule (early .. late), minutes
const SAFETY_SEC = 5; // don't resolve until the arrival is this far in the past (clock skew)
const WATCH_EVERY_MS = 60_000;

// [origin, destination, flight time in minutes]. Airports must exist in web/lib/airports.ts.
const ROUTES: [string, string, number][] = [
  ["JFK", "LHR", 420],
  ["DXB", "SIN", 460],
  ["LAX", "HND", 700],
  ["CDG", "JFK", 500],
  ["SYD", "LAX", 810],
  ["LOS", "LHR", 400],
  ["SFO", "FRA", 650],
  ["GRU", "JNB", 600],
  ["DEL", "DXB", 220],
  ["FRA", "JFK", 520],
];

const between = ([lo, hi]: number[]) => lo + Math.floor(Math.random() * (hi - lo + 1));
const now = () => Math.floor(Date.now() / 1000);
const log = (msg: string) => console.log(`${new Date().toLocaleTimeString()}  ${msg}`);

// `program` is loosely typed on purpose: this script reads the committed IDL, so it needs no build step.
async function pass(program: any, authority: anchor.web3.PublicKey) {
  const ac = program.account as any;
  // Only this keeper's own markets.
  const markets: { publicKey: anchor.web3.PublicKey; account: any }[] = await ac.market.all([
    { memcmp: { offset: 8, bytes: authority.toBase58() } },
  ]);

  // 1) Resolve flights that have "landed".
  let resolved = 0;
  for (const { publicKey, account: m } of markets) {
    if (m.resolved) continue;
    const dep = m.depTs.toNumber();
    const arr = m.arrTs.toNumber();
    // Deterministic per market: the same flight always lands the same amount early or late.
    const range = DELAY_MIN[1] - DELAY_MIN[0] + 1;
    const delayMin = DELAY_MIN[0] + m.marketId.mod(new BN(range)).toNumber();
    const actual = Math.max(dep + 60, arr + delayMin * 60);
    if (now() < actual + SAFETY_SEC) continue;
    try {
      await program.methods.resolve(new BN(actual)).accounts({ market: publicKey, authority } as any).rpc();
      resolved++;
      log(`resolved ${m.flight} ${m.origin}-${m.destination}: landed ${delayMin >= 0 ? `${delayMin}m late` : `${-delayMin}m early`}  ${delayMin > 0 ? "LATE" : "ON TIME"}`);
    } catch (e: any) {
      log(`could not resolve ${m.flight}: ${String(e.message ?? e).split("\n")[0]}`);
    }
  }

  // 2) Create new flights until enough are open.
  const open = markets.filter(({ account: m }) => !m.resolved && m.depTs.toNumber() > now() + 30);
  const usedCodes = new Set(markets.filter(({ account: m }) => !m.resolved).map(({ account: m }) => m.flight as string));
  let cursor = Math.max(now() + FIRST_DEPARTURE_MIN * 60, ...open.map(({ account: m }) => m.depTs.toNumber() + between(GAP_MIN) * 60));
  let created = 0;
  while (open.length + created < TARGET_OPEN) {
    const n = markets.length + created; // 0, 1, 2, ... so codes and routes go in order
    const [from, to, minutes] = ROUTES[n % ROUTES.length];
    let code = "";
    for (let k = 0; k < 900 && !code; k++) {
      const candidate = `AX${100 + ((n + k) % 900)}`;
      if (!usedCodes.has(candidate)) code = candidate;
    }
    usedCodes.add(code);
    const dep = cursor;
    const arr = dep + (FAST ? between([3, 5]) : minutes) * 60;
    try {
      await program.methods
        .createMarket(new BN(Date.now() + n), code, from, to, new BN(dep), new BN(arr))
        .accounts({ authority } as any)
        .rpc();
      created++;
      log(`created ${code} ${from}-${to}, departs ${new Date(dep * 1000).toLocaleTimeString()}`);
    } catch (e: any) {
      log(`could not create ${code}: ${String(e.message ?? e).split("\n")[0]}`);
      break;
    }
    cursor += between(GAP_MIN) * 60;
  }

  const stillOpen = open.length + created;
  log(`pass done: ${resolved} resolved, ${created} created, ${stillOpen} open for betting, ${markets.length + created} markets in total`);
}

(async () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  // The IDL (the program's interface) is committed with the web app, so no `anchor build` is needed to run the keeper.
  const idl = JSON.parse(fs.readFileSync(path.join(__dirname, "../web/lib/aviatorx.json"), "utf8"));
  const program = new Program(idl, provider);
  const authority = provider.wallet.publicKey;

  // Safety: this is a demo tool. Never run it against mainnet.
  const genesis = await provider.connection.getGenesisHash();
  if (genesis === MAINNET_GENESIS) {
    console.error("Refusing to run on mainnet. The keeper is for devnet and local chains only.");
    process.exit(1);
  }

  const balance = await provider.connection.getBalance(authority);
  log(`keeper wallet ${authority.toBase58()}  balance ${(balance / 1e9).toFixed(3)} SOL${FAST ? "  [fast mode]" : ""}`);
  if (balance < 0.05e9) log("warning: balance is low, creating markets needs a little SOL for rent");

  await pass(program, authority);
  if (!WATCH) return;
  log(`watching, one pass every ${WATCH_EVERY_MS / 1000}s (Ctrl+C to stop)`);
  for (;;) {
    await new Promise((r) => setTimeout(r, WATCH_EVERY_MS));
    try {
      await pass(program, authority);
    } catch (e: any) {
      log(`pass failed, will retry: ${String(e.message ?? e).split("\n")[0]}`);
    }
  }
})();
