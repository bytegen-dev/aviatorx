"use client";

import { useState } from "react";
import { clock, sol } from "@/lib/format";
import { payoutFor, phaseOf, resultFor, type MarketRow } from "@/lib/types";
import { marketId } from "./Globe";
import RouteCodes from "./RouteCodes";

type Props = {
  rows: MarketRow[];
  now: number;
  connected: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
};

const SHOWN = 5;
const signed = (lamports: number) => `${lamports >= 0 ? "+" : "-"}${sol(Math.abs(lamports))} SOL`;

/**
 * "Your bets": every position the connected wallet holds, read straight from the chain
 * (the Position accounts, see lib/data.ts), newest flight first. Only shows once a wallet is connected.
 */
export default function BetHistory({ rows, now, connected, selectedId, onSelect }: Props) {
  const [all, setAll] = useState(false);
  if (!connected) return null;

  const mine = rows
    .filter((r) => r.position && r.position.lateStake + r.position.ontimeStake > 0)
    .sort((a, b) => b.market.depTs - a.market.depTs);

  // Net result over the bets that have finished (wins are profit, losses are the stake).
  const net = mine.reduce((sum, r) => {
    const payout = payoutFor(r.market, r.position);
    return payout == null ? sum : sum + payout - (r.position!.lateStake + r.position!.ontimeStake);
  }, 0);
  const settled = mine.some((r) => resultFor(r.market, r.position));

  return (
    <section>
      <div className="row between">
        <h2>Your bets{mine.length > 0 ? ` · ${mine.length}` : ""}</h2>
        {settled && <span className={`small net${net < 0 ? " loss-text" : ""}`}>Net {signed(net)}</span>}
      </div>

      {mine.length === 0 && <p className="dim small">No bets yet. Pick a flight that hasn’t departed and place one.</p>}

      {(all ? mine : mine.slice(0, SHOWN)).map((r) => {
        const m = r.market;
        const pos = r.position!;
        const stake = pos.lateStake + pos.ontimeStake;
        const phase = phaseOf(m, now);
        const result = resultFor(m, pos);
        const payout = payoutFor(m, pos);
        const id = marketId(m);

        let outcome: string;
        let tone = "";
        if (result === "won") {
          outcome = `Won ${signed(payout! - stake)}`;
          tone = " won";
        } else if (result === "lost") {
          outcome = `Lost ${signed(-stake)}`;
          tone = " lost";
        } else if (result === "refund") {
          outcome = "Refunded";
        } else if (phase === "open") {
          outcome = "Open";
        } else {
          outcome = "In the air";
        }

        const claimable = (result === "won" || result === "refund") && !pos.claimed;
        return (
          <button key={id} className={`item${selectedId === id ? " selected" : ""}${result === "lost" ? " lost" : ""}`} onClick={() => onSelect(id)}>
            <div className="row between">
              <span className="flight">{m.flight}</span>
              <span className="route">
                <RouteCodes from={m.origin} to={m.destination} />
              </span>
            </div>
            <div className="row between small">
              <span className="dim">
                {pos.lateStake > 0 && `LATE ${sol(pos.lateStake)}`}
                {pos.lateStake > 0 && pos.ontimeStake > 0 && " · "}
                {pos.ontimeStake > 0 && `ON TIME ${sol(pos.ontimeStake)}`} SOL · {clock(m.depTs)}
              </span>
              <span className={`outcome${tone}`}>
                {outcome}
                {claimable && " · claim"}
                {result && pos.claimed && result !== "lost" && " · claimed"}
              </span>
            </div>
          </button>
        );
      })}

      {mine.length > SHOWN && (
        <button type="button" className="linkbtn" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${mine.length}`}
        </button>
      )}
    </section>
  );
}
