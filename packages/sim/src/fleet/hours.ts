import type { Id } from "@arg/contracts";
import type { SimState } from "../state";
import { homeHubOf } from "./hubs";
import { hubOfAircraft, weeklyCapacityHours } from "./scheduler";

/** Block hours one type at one base flies a week under today's schedule, against what its aircraft could fly (integration #49). */
export interface FleetHoursRow { typeId: Id; base: Id; aircraft: number; usedHours: number; availableHours: number }

/** Block hours per round trip on a route as last scheduled, or null when nothing flew. */
export function routeHoursPerTrip(state: SimState, routeId: Id): number | null {
  const s = state.routeReports[routeId]?.scheduling;
  return s && s.scheduledFrequency > 0 ? s.blockHoursPerWeek / s.scheduledFrequency : null;
}

/**
 * Hours used and available per aircraft type and base, from the latest route reports (the schedule the sim flew, substitutions
 * included). Aircraft in delivery or storage are left out; one in a check counts as available, since the check is temporary.
 * Rows sorted by utilisation, highest first.
 */
export function fleetHoursByTypeBase(state: SimState): FleetHoursRow[] {
  const used = new Map<Id, number>();
  for (const r of state.world.routes) {
    const s = state.routeReports[r.id]?.scheduling;
    const per = routeHoursPerTrip(state, r.id);
    if (!s?.roundTripsByAircraft || per === null) continue;
    for (const [ac, n] of Object.entries(s.roundTripsByAircraft)) used.set(ac, (used.get(ac) ?? 0) + n * per);
  }
  const types = new Map(state.aircraftTypes.map((t) => [t.id, t] as const));
  const home = homeHubOf(state);
  const rows = new Map<string, FleetHoursRow>();
  for (const ac of state.world.fleet) {
    if (ac.status === "delivery" || ac.status === "stored") continue;
    const t = types.get(ac.typeId);
    if (!t) continue;
    const base = hubOfAircraft(ac, home);
    const key = `${ac.typeId}|${base}`;
    const row = rows.get(key) ?? { typeId: ac.typeId, base, aircraft: 0, usedHours: 0, availableHours: 0 };
    row.aircraft++;
    row.usedHours += used.get(ac.id) ?? 0;
    row.availableHours += weeklyCapacityHours(t);
    rows.set(key, row);
  }
  const share = (r: FleetHoursRow) => (r.availableHours > 0 ? r.usedHours / r.availableHours : 0);
  return [...rows.values()].sort((a, b) => share(b) - share(a) || (a.typeId < b.typeId ? -1 : 1) || (a.base < b.base ? -1 : 1));
}
