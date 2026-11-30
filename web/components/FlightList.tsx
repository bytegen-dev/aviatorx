"use client";

import { LuLock } from "react-icons/lu";
import { clock, relative, sol } from "@/lib/format";
import { isDemoFlight, phaseOf, preferReal, resultFor, type MarketRow } from "@/lib/types";
import BetHistory from "./BetHistory";
import { marketId } from "./Globe";
import RouteCodes from "./RouteCodes";
import { ListSkeleton } from "./Skeleton";

type Props = {
  rows: MarketRow[];
  connected: boolean;
  now: number;
  selectedId: string | null;
  onSelect: (id: string) => void;
  chainLoaded: boolean;
  chainError: string | null;
};

/**
 * The sidebar's default view. Always visible, wallet or not:
 *  0. your bets (once a wallet is connected)
 *  1. flights still open for betting
 *  2. flights that already departed (betting is locked)
 */
export default function FlightList({ rows, connected, now, selectedId, onSelect, chainLoaded, chainError }: Props) {
  // Real flights take over the lists; leftover demo flights are hidden (your own bets on them stay in "Your bets").
  const shown = preferReal(rows.map((r) => ({ ...r, flight: r.market.flight })));
  const open = shown.filter((r) => phaseOf(r.market, now) === "open");
  const closed = shown.filter((r) => phaseOf(r.market, now) !== "open").sort((a, b) => b.market.depTs - a.market.depTs);

  const marketItem = (r: MarketRow) => {
    const m = r.market;
    const phase = phaseOf(m, now);
    const id = marketId(m);
    const lost = resultFor(m, r.position) === "lost";
    const status =
      phase === "open"
        ? `Departs ${clock(m.depTs)} · ${relative(m.depTs, now)}`
        : phase === "cancelled"
        ? "Cancelled · refunds open"
        : phase === "resolved"
        ? `Landed ${m.outcomeLate ? "LATE" : "ON TIME"}${lost ? " · you lost" : ""}`
        : now < m.arrTs
        ? `In the air · lands ${clock(m.arrTs)}`
        : "Awaiting result";
    return (
      <button key={id} className={`item${selectedId === id ? " selected" : ""}${lost ? " lost" : ""}`} onClick={() => onSelect(id)}>
        <div className="row between">
          <span className="row" style={{ gap: 8 }}>
            <span className="flight">{m.flight}</span>
            {isDemoFlight(m.flight) && <span className="demo-tag">Demo</span>}
          </span>
          <span className="route">
            <RouteCodes from={m.origin} to={m.destination} />
          </span>
        </div>
        <div className="row between dim small">
          <span className={`row${lost ? " loss-text" : ""}`} style={{ gap: 6 }}>
            {phase === "open" ? <span className="dot-open" /> : <LuLock size={13} className="lockico" />}
            {status}
          </span>
          <span>
            {sol(m.latePool)} late · {sol(m.ontimePool)} on time
          </span>
        </div>
      </button>
    );
  };

  return (
    <>
      <BetHistory rows={rows} now={now} connected={connected} selectedId={selectedId} onSelect={onSelect} />

      <section>
        <h2>Open for bets</h2>
        <p className="help">
          Bet on whether a flight lands <b>after</b> its scheduled arrival. Betting closes when the flight departs.
        </p>
        {!chainLoaded && <ListSkeleton rows={3} />}
        {chainLoaded && chainError && <p className="dim small">Couldn’t read markets from Solana ({chainError.slice(0, 80)}).</p>}
        {chainLoaded && !chainError && open.length === 0 && (
          <p className="dim small">
            No flights are open for betting right now. New flights are added through the day, so check back soon.
            {process.env.NODE_ENV !== "production" && " (Developers: run the keeper to create markets, see the README.)"}
          </p>
        )}
        {open.map(marketItem)}
      </section>

      {closed.length > 0 && (
        <section>
          <h2>Departed · betting closed</h2>
          {closed.map(marketItem)}
        </section>
      )}
    </>
  );
}
