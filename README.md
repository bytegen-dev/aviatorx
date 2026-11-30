# AviatorX

**A flight prediction market on Solana, on a 3D globe.**

The whole idea is one question per flight:

> **Will this flight land _after_ its scheduled arrival time?**

You bet SOL on **LATE** or **ON TIME**. If you're right, you split the pool with the other winners. That's it.

- You can browse everything **without connecting a wallet**.
- You can only bet **before the flight departs**. Once a plane takes off, betting is locked, and the Solana program enforces that on-chain, not just the UI.
- Real aircraft fly on the globe. Hover a plane for its details, click it to open it in the sidebar.

> **Experimental.** Runs on Solana devnet with test SOL. Unaudited, so don't use it with real funds.

**Deployed on devnet:** program [`CjT42MZzbistQRYPxtfzibvNqx9bSgz6qC2QBxRhQUyJ`](https://explorer.solana.com/address/CjT42MZzbistQRYPxtfzibvNqx9bSgz6qC2QBxRhQUyJ?cluster=devnet). The demo flights are created with `scripts/seed-markets.ts` (see below).

---

## How it works

```
 ┌────────────┐  hover / click  ┌────────────────────┐
 │ 3D globe   │ ◄─────────────► │ Sidebar            │
 │ (three.js) │                 │ list · detail · bet│
 └─────┬──────┘                 └─────────┬──────────┘
       │ real planes                      │ place_bet / resolve / claim
       ▼                                  ▼
 /api/flights ── adsb.lol / adsb.fi      Anchor program (Rust)
 /api/route-info ── adsbdb            Market + Position accounts (PDAs)
```

### The Solana program (`programs/aviatorx`)

| Instruction | Who | What it does |
|---|---|---|
| `create_market` | market authority | Opens a market for one flight: flight code, origin, destination, **scheduled departure** and **scheduled arrival**. |
| `place_bet` | anyone | Bets SOL on LATE or ON TIME. **Rejected once the scheduled departure has passed.** |
| `resolve` | market authority | Reports the *actual* arrival time. The program compares it with the scheduled time and decides the winner itself (late = actual > scheduled). |
| `cancel_market` | market authority | Cancels a market that can't be settled (flight cancelled or diverted, or no reliable data). Everyone can then claim their full stake back. |
| `claim` | bettors | Winners get `stake / winning_pool × total_pool`. If nobody backed the winning side, everyone gets their stake back. |

Accounts, both PDAs:

- `Market` — seeds `["market", authority, market_id]`. It also holds the escrowed SOL.
- `Position` — seeds `["position", market, user]`. One per user per market.

It's a *parimutuel* pool: no AMM, no order book, no token accounts. Payout math uses `u128` intermediates and checked arithmetic.

### Where the flight data comes from

| Data | Source | Notes |
|---|---|---|
| Moving planes on the globe (positions, altitude, speed, heading, type) | [adsb.lol](https://adsb.lol), with [adsb.fi](https://adsb.fi) as a backup (community ADS-B networks) | Free, no key, no daily quota, and they work from cloud hosts such as Vercel. Fetched server-side in `app/api/flights` by asking about ~16 busy areas of the world, merged, cached for a few minutes, and trimmed to ~120 airliners. Hover or click a plane for its details. |
| Where a live flight is going | [adsbdb](https://www.adsbdb.com) | Free, no key. Looked up when you select a plane (`app/api/route-info`). It maps a callsign to its *usual* route, and airlines reuse callsigns, so the UI only shows the route if the plane is plausibly on it. |
| Aircraft and airport photos | [Wikipedia](https://www.wikipedia.org) | Airport photos are the lead image of the airport's article. The aircraft photo is a *representative* photo of the aircraft type (from adsbdb's type lookup), not necessarily that exact plane, and is labelled that way. Every photo links back to its source. For a photo of the exact airframe, set `PLANESPOTTERS_CONTACT` (see `web/.env.example`) to enable [Planespotters](https://www.planespotters.net/photo/api), which requires your own contact URL or email. It's off by default. |
| Flights you can bet on | [AeroDataBox](https://rapidapi.com/aedbx-aedbx/api/aerodatabox) (real schedules and arrivals), through the keeper | The keeper lists real upcoming flights and creates an on-chain market for each, with the real scheduled departure and arrival. Needs a free RapidAPI key (`AERODATABOX_API_KEY`). Without one it makes fictional "AX" demo flights instead, tagged **Demo** in the app. |

**How real flights are settled.** The keeper makes one AeroDataBox call per pass at most, because the free plan is small (400 units a month, 2 per call). One airport's departures list covers both jobs: it lists upcoming flights to create markets for, and it carries the actual arrival times of flights that have landed. A flight counts as landed once it has a runway time, and the arrival reported to the program is the revised (gate) arrival time, which is how airlines measure it. If a flight is cancelled or diverted, or there is no data 6 hours after it should have landed, the keeper cancels the market and everyone claims a full refund. The keeper is a single trusted resolver; see the limitations below.

### Known limitations (deliberate, this is experimental)

- **Trusted resolver.** The market authority reports the arrival time. A production version would use an oracle (Switchboard, Pyth), a multisig, or a dispute window against flight data.
- The authority can also bet in its own markets.
- No fees.
- **Devnet only.** The app checks that it is talking to Solana devnet (it spots mainnet addresses straight away, and otherwise verifies the network's genesis hash) and switches wallets and betting off if not. It also disconnects a wallet that doesn't support devnet. A website cannot read which network a wallet is set to, so the connect dialog tells people to put their wallet on devnet; transactions are always built against the devnet connection regardless.
- Rounding dust from integer division stays in the market account.
- Market flights on the globe move by *schedule*, not by real tracking.
- **Keys.** Any keypair used while building this is a throwaway devnet key. For a real launch, generate fresh keys (never reuse one that was ever on a dev machine or in an AI-assisted session), use a hardware wallet or multisig as the program's upgrade authority, and get an audit first.

---

## Run it

You need: Rust, the [Solana CLI](https://solana.com/docs/intro/installation), [Anchor 0.31](https://www.anchor-lang.com/docs/installation), Node 20+.

### 1. Program: build and test

```bash
anchor build
anchor test          # starts a local validator and runs tests/aviatorx.ts
```

### 2. Deploy to devnet and seed demo markets

```bash
solana config set --url devnet
solana airdrop 2
anchor deploy --provider.cluster devnet
anchor run seed --provider.cluster devnet     # creates the demo AX flights
```

If the program ID changes, run `anchor keys sync`, rebuild, and copy `target/idl/aviatorx.json` to `web/lib/aviatorx.json`.

The seed script prints your wallet address: that's the **market authority**. Put it in `web/.env.local` as `NEXT_PUBLIC_MARKET_AUTHORITY` to only show your markets.

### 3. Web app

```bash
cd web
cp .env.example .env.local   # optional
npm install --legacy-peer-deps
npm run dev                  # http://localhost:3000
```

Use a Solana wallet (Phantom, Solflare…) set to **devnet** and get free devnet SOL from `solana airdrop` or a faucet.

> `--legacy-peer-deps` avoids a slow peer-dependency resolution in npm. `@solana/web3.js` is pinned to 1.x because Anchor needs it.

**To try the full flow:** the seed script creates flights departing in 3 minutes up to 4 hours. Bet on an open one, wait for departure to watch the UI lock, then connect as the market authority, report the arrival time, and claim.

### Keep the demo alive (the keeper)

Flights depart and betting closes, so something has to create new markets and settle them when flights land. `scripts/keeper.ts` does both. With `AERODATABOX_API_KEY` set it uses **real flights** (see above); without one it falls back to fictional demo flights with simulated arrivals (or force that with `--demo`). It uses a **throwaway devnet key** that becomes the *market authority* (it creates the markets and is the only one who can resolve them):

```bash
solana-keygen new --no-bip39-passphrase -o ~/.config/solana/aviatorx-keeper.json   # throwaway, devnet only
solana airdrop 2 --url devnet --keypair ~/.config/solana/aviatorx-keeper.json

export ANCHOR_PROVIDER_URL=https://api.devnet.solana.com
export ANCHOR_WALLET=$HOME/.config/solana/aviatorx-keeper.json
yarn keeper            # one pass: resolve landed flights, create new ones
yarn keeper --watch    # keep running, one pass a minute
yarn keeper --dry-run  # look up real flights but send no transactions, just print what it would do
yarn keeper --fast     # demo flights, whole lifecycle in about 4 minutes, handy for trying things out
```

Each pass it:
1. **Resolves** flights that have landed by reporting a *simulated* arrival time: the scheduled arrival plus a fixed offset per flight (some early, some late). The program then decides LATE or ON TIME by comparing it with the schedule, exactly as it would with real data.
2. **Creates** new demo flights until at least six are open for betting.

It refuses to run on mainnet. Set `NEXT_PUBLIC_MARKET_AUTHORITY` in `web/.env.local` to the keeper's public key, so the app only shows the keeper's markets. It needs no build step (it reads the committed IDL in `web/lib/aviatorx.json`), so it's easy to run on a schedule. For example, a GitHub Actions workflow with the keeper's key stored as the repository secret `KEEPER_KEYPAIR` (the keypair JSON):

```yaml
name: keeper
on:
  schedule: [{ cron: "*/15 * * * *" }]
  workflow_dispatch:
jobs:
  keeper:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: yarn install --frozen-lockfile
      - run: echo "$KEEPER_KEYPAIR" > /tmp/keeper.json
        env: { KEEPER_KEYPAIR: "${{ secrets.KEEPER_KEYPAIR }}" }
      - run: yarn keeper
        env:
          ANCHOR_PROVIDER_URL: https://api.devnet.solana.com
          ANCHOR_WALLET: /tmp/keeper.json
```

### Try it on a local test chain (no devnet SOL needed)

You can exercise the whole flow (bet, lock at departure, report arrival, claim) on a throwaway local chain:

```bash
anchor build
solana-test-validator --reset --bpf-program CjT42MZzbistQRYPxtfzibvNqx9bSgz6qC2QBxRhQUyJ target/deploy/aviatorx.so

# in a second terminal: create a throwaway key, fund it, and seed markets that depart within minutes
solana-keygen new --no-bip39-passphrase -o /tmp/local-authority.json
solana airdrop 20 --url http://127.0.0.1:8899 --keypair /tmp/local-authority.json
ANCHOR_PROVIDER_URL=http://127.0.0.1:8899 ANCHOR_WALLET=/tmp/local-authority.json \
  yarn run ts-node scripts/seed-markets.ts --fast

# in a third: run the web app against the local chain
cd web && NEXT_PUBLIC_RPC_URL=http://127.0.0.1:8899 npm run dev
```

When the RPC endpoint is `localhost`, the wallet picker also offers a **Local Dev Wallet**. It creates a throwaway key in your browser's localStorage and tops it up from the local faucet. It refuses to run against any non-local endpoint, so it can never exist on devnet or mainnet. To act as the market authority in the UI (to use "Report"), put the seeding key's secret-key array in localStorage under `aviatorx.devWallet`. Only ever use throwaway keys for this.

### Using your own globe image

The default globe is drawn from real country outlines ([world-atlas](https://github.com/topojson/world-atlas)) in black and white. To use your own image instead, drop an equirectangular (2:1) image into `web/public/` and set `NEXT_PUBLIC_GLOBE_TEXTURE=/your-file.jpg` in `web/.env.local`.

### Replacing the logo

The top-left logo is `web/public/logo.svg`, and the browser tab icon is `web/app/icon.svg`. Replace those files to change them; size and position are in `.logo-badge` in `web/app/globals.css`.

---

## Project layout

```
programs/aviatorx/src/lib.rs   the whole Solana program (start reading here)
tests/aviatorx.ts              program tests (late/on-time, locks, refunds)
scripts/seed-markets.ts        creates the demo markets
scripts/keeper.ts              keeps the demo alive: resolves landed flights, creates new ones
web/
  app/page.tsx                 puts the globe, sidebar and wallet together
  app/api/flights/             moving planes (adsb.lol / adsb.fi) proxy + cache
  app/api/route-info/          route lookup (adsbdb) proxy + cache
  app/api/images/              aircraft and airport photos (Wikipedia, optional Planespotters)
  components/Globe.tsx         3D globe, planes, hover/click
  components/FlightList.tsx    sidebar list
  components/MarketDetail.tsx  bet / locked / result / claim views
  components/LiveDetail.tsx    view-only detail for live aircraft
  lib/data.ts                  reads markets from chain, polls live flights
  lib/devWallet.ts             local-chain-only test wallet (never exists on devnet or mainnet)
```

## License

[MIT](LICENSE)

## Stack

Anchor 0.31 (Rust) · Next.js · react-three-fiber / three.js · Solana wallet adapter · adsb.lol · AeroDataBox · adsbdb
