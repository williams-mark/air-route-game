import type { SimState } from "../state";
import { marketKey } from "./engine";
import { VALUATION_PARAMS, valueFromParts } from "../finance/valuation";
import type { RivalAirline, RivalMarketCarrier, RivalMarketReport, RivalNewsItem } from "./types";

/** Stable pseudo-random in [0,1) from a string (fare bands must not flicker between calls). */
function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

const round5 = (x: number) => Math.max(5, Math.round(x / 5) * 5);

/**
 * Fog-of-war view of the rivals for the UI: per market, who flies it, weekly seats, aircraft type and an estimated fare band.
 * No finances, no cash, no fleet size, no plans. The band is the true fare +/- 7-13%, offset by a stable per-(rival, market)
 * error of up to +/-4%, rounded to 5 USD. Pass `playerOnly` to restrict to markets the player flies.
 */
export function rivalReports(state: Pick<SimState, "rivals" | "world">, opts: { playerOnly?: boolean } = {}): RivalMarketReport[] {
  const rivals = state.rivals;
  if (!rivals) return [];
  const playerKeys = new Set(state.world.routes.map((r) => marketKey(r.origin, r.destination)));
  const byMarket = new Map<string, RivalMarketReport>();
  for (const air of rivals.airlines) {
    if (air.status !== "active") continue;
    for (const rt of air.routes) {
      const key = marketKey(rt.origin, rt.destination);
      if (opts.playerOnly && !playerKeys.has(key)) continue;
      let rep = byMarket.get(key);
      if (!rep) {
        const [o, d] = key.split("-") as [string, string];
        rep = { origin: o, destination: d, carriers: [], totalWeeklySeats: 0, playerFlies: playerKeys.has(key) };
        byMarket.set(key, rep);
      }
      const h = hash01(`${air.id}:${key}`);
      const centre = rt.fare * (0.96 + 0.08 * h);
      const half = 0.07 + 0.06 * hash01(`w:${air.id}:${key}`);
      const seats = rt.frequency * rt.seatsPerFlight;
      const c: RivalMarketCarrier = {
        rivalId: air.id, name: air.name, archetype: air.archetype, weeklyFrequency: rt.frequency, weeklySeats: seats, typeId: rt.typeId,
        fareBand: { low: round5(centre * (1 - half)), high: round5(centre * (1 + half)) },
      };
      rep.carriers.push(c);
      rep.totalWeeklySeats += seats;
    }
  }
  return [...byMarket.values()].sort((x, y) => (x.origin + x.destination < y.origin + y.destination ? -1 : 1));
}

/** Recent rival news for decision cards (newest last); `sinceDay` filters, `playerOnly` keeps player-market items. */
export function rivalNews(state: Pick<SimState, "rivals">, opts: { sinceDay?: number; playerOnly?: boolean } = {}): RivalNewsItem[] {
  return (state.rivals?.news ?? []).filter((n) => n.day >= (opts.sinceDay ?? -Infinity) && (!opts.playerOnly || n.playerMarket || n.kind === "bankrupt" || n.kind === "launch"));
}

export interface RivalIndustrySummary {
  active: number;
  bankrupt: number;
  aircraft: number;
  routes: number;
  /** Debug/test only. */
  totalCash: number;
}

/** Aggregate for tests and debugging. Not part of the player-facing fog-of-war view. */
export function rivalIndustry(state: Pick<SimState, "rivals">): RivalIndustrySummary {
  const out: RivalIndustrySummary = { active: 0, bankrupt: 0, aircraft: 0, routes: 0, totalCash: 0 };
  for (const a of state.rivals?.airlines ?? []) {
    if (a.status === "bankrupt") { out.bankrupt++; continue; }
    if (a.status !== "active") continue; // acquired by the player: its fleet and routes are the player's now
    out.active++;
    out.aircraft += a.fleet.length;
    out.routes += a.routes.length;
    out.totalCash += a.cash;
  }
  return out;
}

/** Fog-of-war company value of a rival: a range, a margin band and a cash band. Never the exact figures. */
export interface RivalValueReport {
  rivalId: string;
  /** Estimated equity value range, USD (rounded to $1M); the centre carries a stable per-airline error of up to +/-10%. */
  valueLow: number;
  valueHigh: number;
  /** Operating margin over the last year, as a band. */
  marginBand: string;
  /** Cash position, as a band. */
  cashBand: string;
  /** Routes flown now. */
  activeRoutes: number;
  /**
   * Earnings trend against the field, an outside read: the change in the last 13 weeks' profit over the 13 before (as a share of
   * the value estimate, at the valuation multiple, annualised), less the median airline's change, so the season cancels out.
   * Null under 26 weeks of history.
   */
  trend: "rising" | "steady" | "falling" | null;
}

/** Beyond this share of its value estimate, ahead of or behind the field's median change, an airline reads as rising or falling. */
export const RIVAL_TREND_THRESHOLD = 0.1;

/** The 13-week earnings change as a share of the value estimate (see `RivalValueReport.trend`); null under 26 weeks. */
export function rivalTrendRatio(profit52: readonly number[], valueUsd: number): number | null {
  if (profit52.length < 26) return null;
  const sum = (a: readonly number[]) => a.reduce((t, x) => t + x, 0);
  const change = VALUATION_PARAMS.multiple * 4 * (sum(profit52.slice(-13)) - sum(profit52.slice(-26, -13)));
  return change / Math.max(Math.abs(valueUsd), 1e6);
}

/** Classify a ratio against the field's median ratio. */
export function rivalTrend(ratio: number | null, fieldMedian: number): RivalValueReport["trend"] {
  if (ratio === null) return null;
  const d = ratio - fieldMedian;
  return d > RIVAL_TREND_THRESHOLD ? "rising" : d < -RIVAL_TREND_THRESHOLD ? "falling" : "steady";
}

export function marginBand(margin: number | null): string {
  if (margin === null) return "No revenue";
  if (margin < -0.1) return "Loss over 10%";
  if (margin < 0) return "Loss 0–10%";
  if (margin < 0.05) return "0–5%";
  if (margin < 0.1) return "5–10%";
  return "Over 10%";
}

export function cashBand(cash: number): string {
  if (cash < 0) return "Overdrawn";
  if (cash < 10e6) return "Under $10M";
  if (cash < 50e6) return "$10M–$50M";
  if (cash < 100e6) return "$50M–$100M";
  if (cash < 200e6) return "$100M–$200M";
  if (cash < 500e6) return "$200M–$500M";
  return "Over $500M";
}

/** A rival's profit over the last year, annualised from the weeks it has (true figure: sim-internal, never shown). */
export function rivalAnnualProfitUsd(air: RivalAirline): number {
  const weeks = air.profit52.length;
  return weeks > 0 ? (air.profit52.reduce((s, x) => s + x, 0) / weeks) * 52 : 0;
}

/** A rival's equity value on the player's model, without the fog (deals price from this; the UI shows only `rivalValueReports`). */
export function rivalModelValueUsd(air: RivalAirline): number {
  return valueFromParts({ earningsUsd: rivalAnnualProfitUsd(air), fuelAdjustmentUsd: 0, fleetValueUsd: 0, depositsUsd: 0, cashUsd: air.cash }).equityUsd;
}

/**
 * Rival company values on the same model as the player's (finance/valuation.ts valueFromParts): a year of weekly profit
 * (leases already inside it; rivals own no aircraft), annualised, at the multiple, plus cash. Active airlines only.
 */
export function rivalValueReports(state: Pick<SimState, "rivals">): RivalValueReport[] {
  const out: RivalValueReport[] = [];
  const active = (state.rivals?.airlines ?? []).filter((air) => air.status === "active");
  const values = new Map(active.map((air) => [air.id, rivalModelValueUsd(air)]));
  const ratios = new Map(active.map((air) => [air.id, air.routes.length > 0 ? rivalTrendRatio(air.profit52, values.get(air.id)!) : null]));
  const known = [...ratios.values()].filter((r): r is number => r !== null).sort((a, b) => a - b);
  const median = known.length === 0 ? 0 : known.length % 2 ? known[(known.length - 1) / 2]! : (known[known.length / 2 - 1]! + known[known.length / 2]!) / 2;
  for (const air of active) {
    const weeks = air.profit52.length;
    const annualProfit = rivalAnnualProfitUsd(air);
    const weeklyRevenue = air.routes.reduce((s, r) => s + r.revenue, 0);
    const v = values.get(air.id)!;
    const centre = v * (0.9 + 0.2 * hash01(`value:${air.id}`));
    const half = Math.abs(centre) * VALUATION_PARAMS.rivalRange;
    const m1 = (x: number) => Math.round(x / 1e6) * 1e6;
    out.push({
      rivalId: air.id, valueLow: m1(centre - half), valueHigh: m1(centre + half),
      marginBand: marginBand(weeklyRevenue > 0 && weeks > 0 ? annualProfit / (52 * weeklyRevenue) : null),
      cashBand: cashBand(air.cash), activeRoutes: air.routes.length, trend: rivalTrend(ratios.get(air.id) ?? null, median),
    });
  }
  return out;
}
