import type { AircraftType, Airport } from "@arg/contracts";
import { canFlyRoute, distanceKm, isOverwaterRoute, runwayRequiredM, USABLE_RANGE_FRACTION } from "@arg/data";
import { canOrderNew, COMMAND_PARAMS, LEDGER_PARAMS, defaultLayout, layoutSeats, maxRouteKm, RECENT_OUT_OF_PRODUCTION_YEARS } from "@arg/sim";

export type Availability = "future" | "current" | "ended";

/** Production state of a type in a sim year. */
export function availabilityOf(t: Pick<AircraftType, "introYear" | "endYear">, year: number): Availability {
  if (year < t.introYear) return "future";
  if (t.endYear !== null && year > t.endYear) return "ended";
  return "current";
}
export const AVAIL_LABEL: Record<Availability, string> = { future: "Not yet in production", current: "In production", ended: "Out of production" };

/** Typical seats = the sim's default cabin for the type. */
export const typicalSeats = (t: AircraftType): number => layoutSeats(defaultLayout(t));

/** Why a type cannot be ordered in `year`, or null if it can (mirrors the sim's orderAircraft rules). */
export function orderBlock(t: AircraftType, year: number): string | null {
  if (canOrderNew(t, year, COMMAND_PARAMS.orderLeadYears)) return null;
  if (t.endYear !== null && t.endYear + RECENT_OUT_OF_PRODUCTION_YEARS < year) return `Out of production since ${t.endYear}; buy used via Offers`;
  return `Orders open in ${t.introYear - COMMAND_PARAMS.orderLeadYears} (enters service ${t.introYear})`;
}

/**
 * Longest sector a type can be given in the game, in km: nominal range less the fuel reserve, with the routing extension, and the
 * planning rule that only 85% of nominal range is usable. This is what route creation enforces, so it is lower than the nominal figure.
 */
export const usableRangeKm = (t: Pick<AircraftType, "rangeKm">): number =>
  Math.floor(Math.min(maxRouteKm(t as AircraftType), t.rangeKm * USABLE_RANGE_FRACTION));

/** One line explaining nominal versus usable range, for tooltips and notes. */
export function rangeNote(t: Pick<AircraftType, "rangeKm">): string {
  return `Nominal range ${t.rangeKm.toLocaleString()} km is the published figure. Usable is about ${usableRangeKm(t).toLocaleString()} km: ` +
    `the game plans on ${Math.round(USABLE_RANGE_FRACTION * 100)}% of nominal for payload and weather, and the sim holds back ${LEDGER_PARAMS.reserveKm} km of fuel ` +
    `for alternates and holding and flies ${Math.round((LEDGER_PARAMS.routeExtension - 1) * 100)}% beyond the great-circle distance.`;
}

/**
 * Why a type cannot fly a-b in `year`, or null. Uses canFlyRoute; the reason text is derived from range/runway.
 * `owned`: the airline already has this type, so the production date no longer matters (it gates orders, not flying).
 */
export function routeBlock(t: AircraftType, a: Airport, b: Airport, year: number, owned = false): string | null {
  if (!canFlyRoute(t, a, b)) {
    const km = distanceKm(a, b);
    if (km > usableRangeKm(t)) return `Range too short: route is ${Math.round(km).toLocaleString()} km, usable range ${usableRangeKm(t).toLocaleString()} km (nominal ${t.rangeKm.toLocaleString()} km)`;
    const need = Math.ceil(runwayRequiredM(t, km));
    const short = [a, b].filter((x) => x.runwayM < need);
    if (short.length > 0) return `Runway too short: needs about ${need.toLocaleString()} m on this sector; ${short.map((x) => `${x.id} has ${x.runwayM.toLocaleString()} m`).join(", ")}`;
    if (isOverwaterRoute(a, b)) return "Overwater: too far from a diversion airport for this type";
    return "Cannot fly this route";
  }
  if (owned) return null;
  const av = availabilityOf(t, year);
  if (av === "future") return `Not built until ${t.introYear}`;
  return null;
}

/** Filter helper for the picker: drops types whose block reason is non-null when `hideBlocked`. */
export function filterTypes(types: readonly AircraftType[], block: ((t: AircraftType) => string | null) | undefined, hideBlocked: boolean): AircraftType[] {
  return !block || !hideBlocked ? [...types] : types.filter((t) => block(t) === null);
}
