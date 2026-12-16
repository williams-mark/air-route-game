// Company value: what the airline is worth as a going concern, estimated monthly, with a bridge from the previous estimate.
// Pure and deterministic. No share price: the player runs a private carrier and the game has no share count.
//
//   normalized earnings = trailing-year profit (annualised) + overdraft interest added back - lease-equivalent of owned aircraft
//   fuel adjustment     = half the change in today's annual fuel bill if it were bought at the trailing average price instead (labelled)
//   operating value     = multiple x (normalized earnings + fuel adjustment)
//   recovery top-up     = how far operating value + fleet value falls short of the fleet sold off after disposal costs (weak airlines)
//   equity value        = operating value + fleet value + recovery top-up + order deposits + cash   (debt is negative cash, counted once)
//
// Owned aircraft pay themselves a lease in the earnings, so owned and leased fleets earn on the same basis, and the owned aircraft
// are then added once at resale value. Leases are already in the costs and are not subtracted again.
import type { AircraftType, Day } from "@arg/contracts";
import { holdingOf, leasePaymentMonthlyUsd, saleValueUsd } from "../fleet/disposal";
import type { SimState } from "../state";
import { aircraftBookValueUsd, orderedAircraftValueUsd, overdraftInterestUsd, scheduledBalances } from "./credit";
import { fuelExposure } from "./exposure";
import { homeHubOf } from "../fleet/hubs";
import { fuelSeedOf, jetAPriceUsdPerGallon } from "./fuel";
import { dayToDate } from "../time/calendar";

export const VALUATION_PARAMS = {
  /** Operating value per dollar of normalized annual earnings. ASSUMPTION: tunable, near the low end of listed airline EV/EBIT. */
  multiple: 6,
  /** Trailing window for earnings, days. */
  windowDays: 365,
  /**
   * Share of the gap between today's fuel price and the trailing average assumed to persist. ASSUMPTION: half, so a spike or slump
   * moves the value without the weekly wobble swinging it month to month.
   */
  fuelPersistence: 0.5,
  /** Fewer days than this and the estimate is marked provisional. */
  minDays: 90,
  /** Share of resale value lost selling the fleet off (brokers, ferry flights, discounts). ASSUMPTION. */
  disposalCost: 0.1,
  /** Monthly points kept in state. */
  keepPoints: 36,
  /** Half-width of the range shown for a rival, as a share of the estimate. */
  rivalRange: 0.2,
} as const;

export interface ValuationPoint {
  day: Day;
  /** Days of snapshots behind the earnings figure; below VALUATION_PARAMS.minDays the estimate is provisional. */
  windowDays: number;
  /** Normalized operating earnings, USD a year (before the fuel adjustment). */
  earningsUsd: number;
  /** Labelled fuel adjustment, USD a year: the persistent part (VALUATION_PARAMS.fuelPersistence) of today's price against the trailing average, on today's burn. */
  fuelAdjustmentUsd: number;
  /** Lease-equivalent charged on owned aircraft, USD a year (already inside earningsUsd; shown for the explanation). */
  ownedLeaseEquivalentUsd: number;
  multiple: number;
  operatingValueUsd: number;
  /** Resale value of owned, delivered aircraft. */
  fleetValueUsd: number;
  /** Deposits paid on purchased aircraft not yet delivered. */
  depositsUsd: number;
  /** Lifts a weak airline's value to what its fleet would fetch; 0 for a healthy one. */
  recoveryTopUpUsd: number;
  cashUsd: number;
  equityUsd: number;
  /** Book equity: cash + depreciated value of owned aircraft + deposits. */
  bookEquityUsd: number;
}

export interface ValueParts {
  earningsUsd: number;
  fuelAdjustmentUsd: number;
  fleetValueUsd: number;
  depositsUsd: number;
  cashUsd: number;
  multiple?: number;
}

/** The value arithmetic on its own (also used for rivals and in the tests): operating value, recovery top-up and equity. */
export function valueFromParts(p: ValueParts): { operatingValueUsd: number; recoveryTopUpUsd: number; equityUsd: number } {
  const multiple = p.multiple ?? VALUATION_PARAMS.multiple;
  const operatingValueUsd = multiple * (p.earningsUsd + p.fuelAdjustmentUsd);
  const recovery = (1 - VALUATION_PARAMS.disposalCost) * p.fleetValueUsd;
  const recoveryTopUpUsd = Math.max(0, recovery - (operatingValueUsd + p.fleetValueUsd));
  return { operatingValueUsd, recoveryTopUpUsd, equityUsd: operatingValueUsd + p.fleetValueUsd + recoveryTopUpUsd + p.depositsUsd + p.cashUsd };
}

/** The airline's value today. */
export function companyValuation(state: SimState): ValuationPoint {
  const V = VALUATION_PARAMS;
  const day = state.world.day;
  const snaps = state.snapshots;
  const from = Math.max(0, snaps.length - V.windowDays);
  const window = snaps.slice(from);
  const n = window.length;
  let profit = 0;
  let interest = 0;
  for (let i = from; i < snaps.length; i++) {
    const s = snaps[i]!;
    profit += s.profit;
    // Interest is charged on the cash at the start of the day: the previous day's closing balance.
    const opening = i > 0 ? snaps[i - 1]!.cash : s.cash - s.profit;
    interest += overdraftInterestUsd(opening);
  }
  const annual = n > 0 ? 365 / n : 0;

  const types = new Map<string, AircraftType>(state.aircraftTypes.map((t) => [t.id, t]));
  let ownedLease = 0;
  let fleetValue = 0;
  let bookFleet = 0;
  for (const ac of state.world.fleet) {
    if (ac.status === "delivery" || holdingOf(state, ac) !== "purchase") continue;
    const t = types.get(ac.typeId);
    if (!t) continue;
    ownedLease += 12 * leasePaymentMonthlyUsd(state, ac, t);
    fleetValue += saleValueUsd(state, ac, t);
    bookFleet += aircraftBookValueUsd(t, ac.ageDays);
  }
  const earningsUsd = (profit + interest) * annual - ownedLease;

  // Fuel: today's burn at today's price, against the same burn at the average price over the earnings window.
  const fuel = fuelExposure(state, 1);
  const home = state.airports.find((a) => a.id === homeHubOf(state));
  const quote = (d: Day) => jetAPriceUsdPerGallon(d, home ?? "CA", fuelSeedOf(state));
  let fuelAdjustmentUsd = 0;
  if (n > 0 && fuel.weeklyUsd > 0) {
    const samples: number[] = [];
    for (let d = day - 1; d >= day - n; d -= 7) samples.push(quote(d));
    const avg = samples.reduce((s, x) => s + x, 0) / samples.length;
    fuelAdjustmentUsd = -V.fuelPersistence * fuel.weeklyUsd * 52 * (1 - avg / fuel.priceUsdPerGallon);
  }

  const depositsUsd = Math.max(0, orderedAircraftValueUsd(state) - scheduledBalances(state).reduce((s, b) => s + b.amountUsd, 0));
  const cashUsd = state.world.cash;
  const v = valueFromParts({ earningsUsd, fuelAdjustmentUsd, fleetValueUsd: fleetValue, depositsUsd, cashUsd });
  return {
    day, windowDays: n, earningsUsd, fuelAdjustmentUsd, ownedLeaseEquivalentUsd: ownedLease, multiple: V.multiple,
    operatingValueUsd: v.operatingValueUsd, fleetValueUsd: fleetValue, depositsUsd, recoveryTopUpUsd: v.recoveryTopUpUsd,
    cashUsd, equityUsd: v.equityUsd, bookEquityUsd: cashUsd + bookFleet + depositsUsd,
  };
}

export interface ValuationBridge {
  /** Change in normalized earnings, at the multiple. */
  operationsUsd: number;
  /** Change in the fuel adjustment, at the multiple. */
  fuelUsd: number;
  /** Aircraft bought, sold, delivered or aged, and deposits paid. */
  fleetUsd: number;
  /** Change in the recovery top-up. */
  recoveryUsd: number;
  cashUsd: number;
  /** The total; the parts above sum to it. */
  totalUsd: number;
}

/** What moved the value from `prev` to `next`. Parts sum to the change exactly (up to floating point). */
export function valuationBridge(prev: ValuationPoint, next: ValuationPoint): ValuationBridge {
  const operationsUsd = next.multiple * next.earningsUsd - prev.multiple * prev.earningsUsd;
  const fuelUsd = next.multiple * next.fuelAdjustmentUsd - prev.multiple * prev.fuelAdjustmentUsd;
  const fleetUsd = next.fleetValueUsd + next.depositsUsd - (prev.fleetValueUsd + prev.depositsUsd);
  const recoveryUsd = next.recoveryTopUpUsd - prev.recoveryTopUpUsd;
  const cashUsd = next.cashUsd - prev.cashUsd;
  return { operationsUsd, fuelUsd, fleetUsd, recoveryUsd, cashUsd, totalUsd: next.equityUsd - prev.equityUsd };
}

/** True on the first day of a calendar month: stepDay records a valuation point for the month just ended. */
export function isValuationDay(day: Day): boolean {
  return dayToDate(day).dayOfMonth === 1;
}

/** Append a point, keeping the last VALUATION_PARAMS.keepPoints. */
export function withValuation(state: SimState): SimState {
  const point = companyValuation(state);
  const prev = state.valuations ?? [];
  return { ...state, valuations: [...prev, point].slice(-VALUATION_PARAMS.keepPoints) };
}
