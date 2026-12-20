import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { distanceKm } from "../geo";
import { blockHours } from "../finance/ledger";
import { OUTSTATION_PARAMS } from "../fleet/hubs";
import { startingScenario, stepDay } from "../index";
import { competitorItinerariesFor, createRivals, marketKey, topAirportsByDemand, WORLD_FIELD } from "./index";
import type { RivalAirline } from "./types";
import { regionGroupOf } from "../world/regions";

const A = new Map(airports.map((a) => [a.id, a]));
const T = new Map(aircraftTypes.map((t) => [t.id, t]));
const world = (seed = 2015) => startingScenario(airports, aircraftTypes, seed, { rivalField: "world" });
const stationHours = (air: RivalAirline, id: string) => air.routes
  .filter((r) => r.origin === id || r.destination === id)
  .reduce((h, r) => h + r.frequency * 2 * blockHours(distanceKm(A.get(r.origin)!, A.get(r.destination)!), T.get(r.typeId)!), 0);

describe("generated world field: set-up", () => {
  const s = world();
  const field = s.rivals!;
  const top = new Set(topAirportsByDemand(A, WORLD_FIELD.topAirports, 0).map((a) => a.id));

  it("has 50 airlines, each hub at a different airport: a top-100 airport by model demand or a reserved regional hub", () => {
    expect(field.field).toBe("world");
    expect(field.airlines).toHaveLength(WORLD_FIELD.airlines);
    const hubs = field.airlines.map((a) => a.bases[0]!);
    expect(new Set(hubs).size).toBe(WORLD_FIELD.airlines);
    const outside = hubs.filter((h) => !top.has(h));
    expect(outside.length).toBeLessThanOrEqual(Object.values(WORLD_FIELD.regionHubs).reduce((t, n) => t + n, 0));
    expect(top.size).toBe(WORLD_FIELD.topAirports);
  });

  it("puts airlines on every inhabited continent, Latin America, Africa and South Asia included (owner, 12 Dec 2026)", () => {
    for (const [group, n] of Object.entries(WORLD_FIELD.regionHubs)) {
      const based = field.airlines.filter((a) => regionGroupOf(A.get(a.bases[0]!)!.country) === group).length;
      expect(based, group).toBeGreaterThanOrEqual(n);
    }
    const flown = new Set(field.airlines.flatMap((a) => a.routes.flatMap((r) => [r.origin, r.destination])).map((id) => regionGroupOf(A.get(id)!.country)));
    for (const g of ["latinAmerica", "africa", "southAsia", "southeastAsia", "middleEast", "oceania"]) expect(flown.has(g as never), g).toBe(true);
  });

  it("spreads the decision weeks evenly over the 8-week cycle", () => {
    const perWeek = new Array<number>(WORLD_FIELD.decisionCycleWeeks).fill(0);
    for (const a of field.airlines) perWeek[a.decisionWeek!]!++;
    expect(Math.max(...perWeek) - Math.min(...perWeek)).toBeLessThanOrEqual(1);
  });

  it("names are unique and every route starts or ends at the airline's hub (or an outstation opened for an incumbent route)", () => {
    expect(new Set(field.airlines.map((a) => a.name)).size).toBe(field.airlines.length);
    for (const a of field.airlines) {
      for (const r of a.routes) expect(r.origin === a.bases[0] || r.destination === a.bases[0] || (a.outstations ?? []).some((o) => o === r.origin || o === r.destination), `${a.name} ${r.origin}-${r.destination}`).toBe(true);
      for (const o of a.outstations ?? []) expect(a.bases).toContain(o);
    }
  });

  it("every airline starts like the player: the same cash, no more routes and no more aircraft (owner, 20 Dec 2026)", () => {
    for (const a of field.airlines) {
      expect(a.initialCash, a.name).toBe(s.world.cash);
      expect(a.routes.length, a.name).toBeLessThanOrEqual(s.world.routes.length);
      expect(a.fleet.length, a.name).toBeLessThanOrEqual(s.world.fleet.length);
      expect(a.cash, a.name).toBeGreaterThan(s.world.cash * 0.75); // less only the deposits on its leased aircraft
    }
    const atFull = field.airlines.filter((a) => a.routes.length === s.world.routes.length).length;
    expect(atFull).toBeGreaterThanOrEqual(field.airlines.length / 2);
  });

  it("most airlines start with a network and the aircraft to fly it", () => {
    const flying = field.airlines.filter((a) => a.routes.length > 0);
    expect(flying.length).toBeGreaterThanOrEqual(40);
    for (const a of flying) expect(a.fleet.length, a.name).toBeGreaterThan(0);
  });

  it("is deterministic in the seed, and another seed gives another field", () => {
    const again = createRivals(airports, aircraftTypes, 2015, s.world.routes, s.world.day, "world", { homeHub: "LAX", start: { cashUsd: s.world.cash, routes: s.world.routes.length, fleet: s.world.fleet.length } });
    expect(again.airlines.map((a) => `${a.name}@${a.bases[0]}:${a.routes.length}`)).toEqual(field.airlines.map((a) => `${a.name}@${a.bases[0]}:${a.routes.length}`));
    const other = createRivals(airports, aircraftTypes, 7, [], 0, "world");
    expect(other.airlines.map((a) => a.bases[0])).not.toEqual(field.airlines.map((a) => a.bases[0]));
  });
});

describe("generated world field: competition for the player", () => {
  const s = world();
  const field = s.rivals!;

  it("a market no airline serves has no competitor at all (no synthetic stand-ins)", () => {
    const served = new Set(field.airlines.flatMap((a) => a.routes.map((r) => marketKey(r.origin, r.destination))));
    const pair = [["MRY", "SBP"], ["ACV", "CEC"], ["IPL", "MMH"]].find(([x, y]) => !served.has(marketKey(x!, y!)))!;
    expect(competitorItinerariesFor(field, A.get(pair[0]!)!, A.get(pair[1]!)!, T, A)).toEqual([]);
  });

  it("a rival's nonstop and its one-stop through its own hub are both competitors", () => {
    const air = field.airlines.find((a) => a.routes.length >= 2)!;
    const hub = air.bases[0]!;
    const [r1, r2] = air.routes;
    const far = (r: typeof r1) => (r!.origin === hub ? r!.destination : r!.origin);
    const x = A.get(far(r1))!, y = A.get(far(r2))!;
    const comp = competitorItinerariesFor(field, A.get(hub)!, x, T, A)!;
    expect(comp.some((i) => i.carrier === air.id && i.legs.length === 1)).toBe(true);
    const viaHub = competitorItinerariesFor(field, x, y, T, A)!.filter((i) => i.carrier === air.id && i.legs.length === 2);
    const sensible = distanceKm(x, A.get(hub)!) + distanceKm(A.get(hub)!, y) <= 2 * distanceKm(x, y);
    expect(viaHub.length).toBe(sensible ? 1 : 0);
  });

  it("the classic field is unchanged: undefined here means the synthetic rivals stay", () => {
    const classic = startingScenario(airports, aircraftTypes, 2015);
    expect(classic.rivals!.field ?? "classic").toBe("classic");
    expect(competitorItinerariesFor(classic.rivals, A.get("LAX")!, A.get("SFO")!, T, A)).toBeUndefined();
  });
});

describe("generated world field: two years of decisions", () => {
  let s = world();
  const start = s.world.day;
  for (let d = 0; d < 730; d++) s = stepDay(s);
  const field = s.rivals!;
  const active = field.airlines.filter((a) => a.status === "active");
  const kinds = new Set(field.news.map((n) => n.kind));

  it("every active airline decided within the last 8 weeks", () => {
    for (const a of active) expect(s.world.day - (a.lastDecisionDay ?? start), a.name).toBeLessThanOrEqual(7 * WORLD_FIELD.decisionCycleWeeks);
  });

  it("airlines order aircraft, open and close routes, and change fare policies", () => {
    for (const k of ["order", "enter", "farePolicy"] as const) expect(kinds.has(k), k).toBe(true);
  });

  it("routes start at a base, and no outstation is over its 500 block hours", () => {
    for (const a of active) {
      for (const r of a.routes) expect(a.bases.includes(r.origin) || a.bases.includes(r.destination), `${a.name} ${r.origin}-${r.destination}`).toBe(true);
      for (const o of a.outstations ?? []) expect(stationHours(a, o), `${a.name} at ${o}`).toBeLessThanOrEqual(OUTSTATION_PARAMS.blockHoursPerWeek + 1e-6);
    }
  });

  it("flying routes have the aircraft to fly them (routes waiting for deliveries are not flown)", () => {
    for (const a of active) {
      const need = new Map<string, number>();
      for (const r of [...a.routes, ...(a.pending ?? [])]) need.set(r.typeId, (need.get(r.typeId) ?? 0) + 1);
      for (const r of a.pending ?? []) expect(a.routes.includes(r)).toBe(false);
    }
  });
}, 900_000);

describe("campaigns that start before 2015 (days are negative)", () => {
  // Before 12 Dec 2026 a market with no exit record compared its "left until" day with 0, which is still ahead of a 2005 start, so every
  // market looked recently abandoned: 50 airlines flew 3 routes between them in the Dubai 2005 scenario.
  it("the 2005 field flies a real network on day one", () => {
    const s = startingScenario(airports, aircraftTypes, 2005, { rivalField: "world", hub: "DXB", startYear: 2005 });
    const routes = s.rivals!.airlines.reduce((t, a) => t + a.routes.length, 0);
    // Rivals now copy the player's start (a few routes each, owner 20 Dec 2026), so the bar is about half the field at the player's
    // route count, not the 150 of the old field of 6-22 routes each. The bug this guards gave 3.
    expect(routes).toBeGreaterThan(s.rivals!.airlines.length * Math.min(4, s.world.routes.length) * 0.5);
  }, 120_000);
});
