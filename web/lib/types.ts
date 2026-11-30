import type { PublicKey } from "@solana/web3.js";

/** A real aircraft currently in the air (from OpenSky). */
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
 */
export type Phase = "open" | "departed" | "resolved";

export const phaseOf = (m: MarketView, nowSec: number): Phase =>
  m.resolved ? "resolved" : nowSec < m.depTs ? "open" : "departed";
