"use client";

import { useState } from "react";
import { airport } from "@/lib/airports";
import { airportPhotoQuery, useImage } from "@/lib/data";
import { clock, relative, sol } from "@/lib/format";
import { isCancelled, isDemoFlight, phaseOf, resultFor, type MarketRow } from "@/lib/types";
import { LuChevronLeft, LuCircleX, LuLock } from "react-icons/lu";
import Photo from "./Photo";

type Props = {
  row: MarketRow;
  now: number;
  connected: boolean;
  isAuthority: boolean;
  busy: boolean;
  onBack: () => void;
  onBet: (late: boolean, solAmount: number) => void;
  onResolve: (actualArrivalUnix: number) => void;
  onClaim: () => void;
};

const pad = (n: number) => String(n).padStart(2, "0");
/** Value for an <input type="datetime-local"> in the viewer's timezone. */
const toLocalInput = (unix: number) => {
  const d = new Date(unix * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Sidebar detail for a flight that has a betting market. */
export default function MarketDetail({ row, now, connected, isAuthority, busy, onBack, onBet, onResolve, onClaim }: Props) {
  const m = row.market;
  const phase = phaseOf(m, now);
  const [amount, setAmount] = useState("0.1");
  // The arrival time box follows the clock until the authority types their own value, so it's never stale.
  const [typedArrival, setTypedArrival] = useState<string | null>(null);
  const arrival = typedArrival ?? toLocalInput(Math.min(now, m.arrTs + 600));

  const o = airport(m.origin);
  const d = airport(m.destination);
  const depPhoto = useImage(o ? airportPhotoQuery(o.name, o.iata) : null);
  const arrPhoto = useImage(d ? airportPhotoQuery(d.name, d.iata) : null);
  const total = m.latePool + m.ontimePool;
  const latePct = total ? (m.latePool / total) * 100 : 50;
  const stake = row.position ? row.position.lateStake + row.position.ontimeStake : 0;
  // Winners claim their share. If nobody backed the winning side, everyone is refunded instead.
  const winningPool = m.outcomeLate ? m.latePool : m.ontimePool;
  const myWinningStake = row.position ? (m.outcomeLate ? row.position.lateStake : row.position.ontimeStake) : 0;
  const cancelled = isCancelled(m);
  const alreadyClaimed = !!row.position?.claimed;
  const canClaim = m.resolved && !alreadyClaimed && (winningPool === 0 || cancelled ? stake > 0 : myWinningStake > 0);
  const lostBet = resultFor(m, row.position) === "lost";
  const betAmount = Number(amount);
  const validAmount = Number.isFinite(betAmount) && betAmount > 0;

  const pill =
    phase === "open"
      ? "Betting open"
      : phase === "cancelled"
      ? "Cancelled"
      : phase === "resolved"
      ? lostBet
        ? "You lost"
        : `Landed ${m.outcomeLate ? "late" : "on time"}`
      : now < m.arrTs
      ? "In the air"
      : "Awaiting result";

  return (
    <section>
      <button className="back" onClick={onBack}>
        <LuChevronLeft size={16} aria-hidden /> All flights
      </button>

      <div className="row between" style={{ marginTop: 14 }}>
        <span className="row" style={{ gap: 10 }}>
          <span className="flight big">{m.flight}</span>
          {isDemoFlight(m.flight) && <span className="demo-tag">Demo</span>}
        </span>
        <span className={`pill${phase === "open" ? " pill-open" : ""}${lostBet ? " pill-lost" : ""}`}>{pill}</span>
      </div>
      <div className="routeline">
        <span>{m.origin}</span>
        <span className="routebar" />
        <span>{m.destination}</span>
      </div>
      <div className="dim small between row">
        <span>{o ? `${o.city}` : ""}</span>
        <span>{d ? `${d.city}` : ""}</span>
      </div>

      {/* Demo flights have no real aircraft, so only the airports get photos. */}
      {o && d && (
        <div className="photos2">
          <Photo image={depPhoto} tag={`Departure · ${o.iata}`} aspect="4 / 3" />
          <Photo image={arrPhoto} tag={`Arrival · ${d.iata}`} aspect="4 / 3" />
        </div>
      )}

      <dl className="timeline">
        <div className="kv">
          <dt>Scheduled departure</dt>
          <dd>
            {clock(m.depTs)} <span className="dim">· {relative(m.depTs, now)}</span>
          </dd>
        </div>
        <div className="kv">
          <dt>Scheduled arrival</dt>
          <dd>
            {clock(m.arrTs)} <span className="dim">· {relative(m.arrTs, now)}</span>
          </dd>
        </div>
        {m.resolved && !cancelled && (
          <div className="kv">
            <dt>Actual arrival</dt>
            <dd>{clock(m.actualArrTs)}</dd>
          </div>
        )}
      </dl>

      <div className="question">
        <div className="dim small">The question</div>
        <div className="q">Will it land after {clock(m.arrTs)}?</div>
        <div className="dim small">
          <b>LATE</b> = lands after its scheduled arrival. <b>ON TIME</b> = lands at or before it.
        </div>
      </div>

      <div className="bar">
        <div style={{ width: `${latePct}%` }} />
      </div>
      <div className="row between small">
        <span>LATE · {sol(m.latePool)} SOL</span>
        <span>ON TIME · {sol(m.ontimePool)} SOL</span>
      </div>
      {stake > 0 && (
        <div className="dim small" style={{ marginTop: 6 }}>
          Your bets: LATE {sol(row.position!.lateStake)} · ON TIME {sol(row.position!.ontimeStake)} SOL
        </div>
      )}

      {/* ---- betting area, changes with the phase ---- */}
      {phase === "open" && (
        <div className="betbox">
          {connected ? (
            <>
              <div className="row between">
                <span className="dim small">Bet size</span>
                <span className="row">
                  <input value={amount} onChange={(e) => setAmount(e.target.value)} size={6} inputMode="decimal" aria-label="Bet size in SOL" />
                  <span className="dim">SOL</span>
                </span>
              </div>
              <div className="row bets">
                <button disabled={busy || !validAmount} onClick={() => onBet(true, betAmount)}>Bet LATE</button>
                <button className="alt" disabled={busy || !validAmount} onClick={() => onBet(false, betAmount)}>Bet ON TIME</button>
              </div>
              <div className="dim small">Betting closes when the flight departs ({relative(m.depTs, now)}). Your wallet must be set to Solana devnet.</div>
            </>
          ) : (
            <div className="notice">Connect a wallet (top right) to place a bet. You can browse everything without one.</div>
          )}
        </div>
      )}

      {phase === "departed" && (
        <div className="betbox">
          <div className="locked">
            <LuLock size={22} />
            <div>
              <b>Betting is closed</b>
              <div className="dim small">
                This flight took off at {clock(m.depTs)}. Bets can only be placed before departure, and the program enforces it on-chain.
              </div>
            </div>
          </div>
          <div className="row bets">
            <button disabled aria-disabled title="Betting closed: flight has departed">
              <LuLock size={14} /> Bet LATE
            </button>
            <button className="alt" disabled aria-disabled title="Betting closed: flight has departed">
              <LuLock size={14} /> Bet ON TIME
            </button>
          </div>
        </div>
      )}

      {(phase === "resolved" || phase === "cancelled") && (
        <div className="betbox">
          <div className="locked result">
            <div>
              <b>{cancelled ? "Flight cancelled" : `Landed ${m.outcomeLate ? "LATE" : "ON TIME"}`}</b>
              <div className="dim small">
                {cancelled
                  ? "This market was cancelled (the flight did not complete as scheduled), so everyone can claim their full stake back."
                  : `Scheduled ${clock(m.arrTs)}, actual ${clock(m.actualArrTs)}. ${m.outcomeLate ? "LATE" : "ON TIME"} bettors split the pool.`}
              </div>
            </div>
          </div>
          {canClaim && (
            <button disabled={busy} onClick={onClaim} style={{ marginTop: 12 }}>
              {winningPool === 0 || cancelled ? "Claim refund" : "Claim winnings"}
            </button>
          )}
          {alreadyClaimed && <div className="dim small" style={{ marginTop: 10 }}>You already claimed.</div>}
          {lostBet && (
            <div className="lossbox" role="status">
              <LuCircleX size={22} aria-hidden />
              <div>
                <b>You lost {sol(stake)} SOL</b>
                <div className="small">
                  You bet {m.outcomeLate ? "ON TIME" : "LATE"}, but the flight landed {m.outcomeLate ? "LATE" : "ON TIME"}. Your stake went to the winners.
                </div>
              </div>
            </div>
          )}
          {stake === 0 && connected && <div className="dim small" style={{ marginTop: 10 }}>You didn’t bet on this flight.</div>}
        </div>
      )}

      {/* ---- resolver tools: only the market creator sees these ---- */}
      {isAuthority && phase === "departed" && (
        <div className="betbox admin">
          <div className="dim small">Market authority: report when the flight actually landed.</div>
          <div className="row" style={{ marginTop: 8 }}>
            <input type="datetime-local" value={arrival} onChange={(e) => setTypedArrival(e.target.value)} style={{ flex: 1 }} />
            <button disabled={busy} onClick={() => onResolve(Math.floor(new Date(arrival).getTime() / 1000))}>Report</button>
          </div>
        </div>
      )}
    </section>
  );
}
