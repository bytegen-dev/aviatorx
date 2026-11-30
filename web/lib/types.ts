import type { PublicKey } from "@solana/web3.js";

/** A real aircraft currently in the air (from the adsb.lol / adsb.fi networks). */
export type LiveFlight = {
  id: string; // ICAO24 transponder address
  callsign: string; // e.g. "BAW117"
  country: string; // country of registration
  lat: number;
  lon: number;
  altitudeM: number | null;
  speedMs: number | null; // ground speed, m/s
  track: number | null; // heading in degrees clockwise from north
  vRateMs: number | null; // vertical rate, m/s
  fetchedAt: number; // ms, when this position was read
  registration?: string; // e.g. "G-EUPT" (reported by the ADS-B networks)
  aircraftType?: string; // ICAO type code, e.g. "A320" (reported by the ADS-B networks)
};

/** A betting market stored on-chain (see programs/aviatorx). Plain numbers for easy UI use. */
export type MarketView = {
  key: PublicKey;
  authority: PublicKey;
  flight: string;
  origin: string; // IATA code
  destination: string; // IATA code
  depTs: number; // scheduled departure, unix seconds
  arrTs: number; // scheduled arrival, unix seconds
  latePool: number; // lamports
  ontimePool: number; // lamports
  resolved: boolean;
  outcomeLate: boolean;
  actualArrTs: number;
};

export type PositionView = { lateStake: number; ontimeStake: number; claimed: boolean };

export type MarketRow = { market: MarketView; position: PositionView | null };

/**
 * open      = flight has not departed, betting is allowed
 * departed  = flight has taken off, betting is locked, waiting for the result
 * resolved  = arrival reported, winners can claim
 * cancelled = the authority cancelled it (flight cancelled or diverted, or no data): everyone gets a refund
 */
export type Phase = "open" | "departed" | "resolved" | "cancelled";

/** The program stores a cancelled market as resolved with no arrival time (a real arrival is always after departure). */
export const isCancelled = (m: MarketView) => m.resolved && m.actualArrTs === 0;

/** The fictional flights the keeper creates in demo mode have codes like AX101. */
export const isDemoFlight = (flight: string) => /^AX\d{3}$/.test(flight);

export const phaseOf = (m: MarketView, nowSec: number): Phase =>
  isCancelled(m) ? "cancelled" : m.resolved ? "resolved" : nowSec < m.depTs ? "open" : "departed";

/**
 * How a user's position on a resolved market ended up.
 *  won    = they backed the winning side
 *  lost   = they only backed the losing side
 *  refund = nobody backed the winning side, so everyone gets their stake back
 *  null   = market not resolved yet, or the user has no position
 */
export function resultFor(m: MarketView, pos: PositionView | null): "won" | "lost" | "refund" | null {
  if (!m.resolved || !pos || pos.lateStake + pos.ontimeStake === 0) return null;
  if (isCancelled(m)) return "refund"; // cancelled: everyone is refunded
  const winningPool = m.outcomeLate ? m.latePool : m.ontimePool;
  if (winningPool === 0) return "refund";
  const winningStake = m.outcomeLate ? pos.lateStake : pos.ontimeStake;
  return winningStake > 0 ? "won" : "lost";
}

/**
 * What a position pays out on a resolved market, in lamports (null if not resolved or no position).
 * Mirrors the program's `claim`: winners get stake / winning_pool x total_pool, a refund returns the
 * stake, and losers get nothing. BigInt keeps the multiplication exact.
 */
export function payoutFor(m: MarketView, pos: PositionView | null): number | null {
  const result = resultFor(m, pos);
  if (!result || !pos) return null;
  if (result === "refund") return pos.lateStake + pos.ontimeStake;
  if (result === "lost") return 0;
  const winningPool = m.outcomeLate ? m.latePool : m.ontimePool;
  const winningStake = m.outcomeLate ? pos.lateStake : pos.ontimeStake;
  const total = m.latePool + m.ontimePool;
  return Number((BigInt(winningStake) * BigInt(total)) / BigInt(winningPool));
}

/** When there are real flights, the leftover demo flights are hidden from the lists and the globe. */
export function preferReal<T extends { flight: string }>(items: T[]): T[] {
  return items.some((i) => !isDemoFlight(i.flight)) ? items.filter((i) => !isDemoFlight(i.flight)) : items;
}
