import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import type { Aircraft, Route } from "@arg/contracts";
import { applyCommand, COMMAND_PARAMS } from "../commands";
import { blockHoursPerFrequency, flownBlockHours, hubBlockHours, hubFlownHours, homeHubOf, isOwnedHub, ownedHubsOf, routeHourSummary, typeBlockHours } from "./hubs";
import { assign, weeklyCapacityHours } from "./scheduler";
import { blockHours } from "../finance/ledger";
import { distanceKm } from "../geo";
import { makeSave, parseSave, stringifySave } from "../serialize";
import { startingScenario } from "../scenario";
import type { SimState } from "../state";

const A = new Map(airports.map((a) => [a.id, a]));
const T = new Map(aircraftTypes.map((t) => [t.id, t]));
const sc = (seed = 7) => startingScenario(airports, aircraftTypes, seed);
const route = (id: string, o: string, d: string, freq: number, typeId: string): Route => ({ id, origin: o, destination: d, weeklyFrequency: freq, fares: { Y: 150 }, typeId });
const ac = (id: string, typeId: string, hubId?: string): Aircraft => ({
  id, typeId, tailNumber: `N${id}`, layout: { sections: [{ cls: "Y", rows: 20, seatsAcross: 6, pitchIn: 31 }] }, status: "active", ageDays: 100,
  hoursSinceCheck: { A: 0, B: 0, C: 0, D: 0 }, ...(hubId === undefined ? {} : { hubId }),
});

describe("block-hour math", () => {
  it("a round trip costs two one-way block hours per weekly frequency", () => {
    const t = T.get("B737-800")!;
    const km = distanceKm(A.get("LAX")!, A.get("SEA")!);
    expect(blockHoursPerFrequency(route("x", "LAX", "SFO", 1, "B737-800"), t, km)).toBeCloseTo(2 * blockHours(km, t), 9);
  });

  it("a hub's pool is its active aircraft of the type times the scheduler's weekly hours, less what routes already need", () => {
    const base = sc();
    const home = homeHubOf(base);
    expect(home).toBe("LAX");
    const pool = hubBlockHours(base, "LAX", "B737-800");
    const count = base.world.fleet.filter((x) => x.typeId === "B737-800" && x.status === "active").length;
    expect(pool.available).toBeCloseTo(count * weeklyCapacityHours(T.get("B737-800")!), 9);
    expect(pool.free).toBeCloseTo(pool.available - pool.used, 9);
    expect(hubBlockHours(base, "JFK", "B737-800").available).toBe(0);
  });

  it("routeHourSummary reports the needed hours of the proposed frequency against the origin hub", () => {
    const base = sc();
    const s = routeHourSummary(base, "LAX", "SEA", "B737-800", 5);
    const km = distanceKm(A.get("LAX")!, A.get("SEA")!);
    expect(s.needed).toBeCloseTo(5 * blockHoursPerFrequency({ origin: "LAX", destination: "SEA" }, T.get("B737-800")!, km), 9);
    expect(s.free).toBeCloseTo(s.available - s.used, 9);
  });
});

describe("typeBlockHours", () => {
  it("sums a type over all hubs by default and over one hub when given", () => {
    const base = sc();
    const all = typeBlockHours(base, "B737-800");
    const lax = typeBlockHours(base, "B737-800", "LAX");
    expect(lax.available).toBeCloseTo(hubBlockHours(base, "LAX", "B737-800").available, 9);
    expect(all.available).toBeGreaterThanOrEqual(lax.available);
    expect(all.free).toBeCloseTo(all.available - all.used, 9);
  });

  it("a hub with no aircraft of the type has no available hours", () => {
    expect(typeBlockHours(sc(), "B737-800", "JFK").available).toBe(0);
  });
});

describe("hub isolation in the scheduler", () => {
  const types = T;
  it("an aircraft based at another hub does not fly a LAX route; the route is under-supplied", () => {
    const r = [route("r1", "LAX", "SFO", 3, "B737-800")];
    const jfk = assign(r, [ac("a1", "B737-800", "JFK")], { airports: A, types, homeHub: "LAX" });
    expect(jfk.routes.r1!.scheduledFrequency).toBe(0);
    expect(jfk.routes.r1!.underSupplied).toBe(3);
    expect(jfk.aircraft.a1!.blockHoursPerWeek).toBe(0);
  });

  it("an aircraft without a hubId is based at the home hub and flies the route", () => {
    const r = [route("r1", "LAX", "SFO", 3, "B737-800")];
    const home = assign(r, [ac("a1", "B737-800")], { airports: A, types, homeHub: "LAX" });
    expect(home.routes.r1!.scheduledFrequency).toBe(3);
    const other = assign(r, [ac("a1", "B737-800")], { airports: A, types, homeHub: "JFK" });
    expect(other.routes.r1!.scheduledFrequency).toBe(0);
  });

  it("a hub-based aircraft flies a route that touches its hub from either end", () => {
    const r = [route("r1", "SFO", "LAX", 2, "B737-800")];
    const res = assign(r, [ac("a1", "B737-800", "LAX")], { airports: A, types, homeHub: "LAX" });
    expect(res.routes.r1!.scheduledFrequency).toBe(2);
  });
});

describe("openRoute block-hour check", () => {
  it("refuses a frequency the origin hub cannot fly, with insufficient_block_hours and the needed and free hours", () => {
    const base = sc();
    const r = applyCommand(base, { kind: "openRoute", route: { origin: "LAX", destination: "SEA", weeklyFrequency: 140, fares: { Y: 150 }, typeId: "B737-800" } }).result;
    expect(r).toMatchObject({ ok: false, error: "insufficient_block_hours" });
    if (r.ok === false) {
      expect(r.message).toMatch(/needs \d+\.\d block hours a week from LAX/);
      expect(r.message).toMatch(/\d+\.\d are free there/);
    }
  });

  it("accepts a frequency within the free hours, and leaves the state unchanged when refused", () => {
    const base = sc();
    const ok = applyCommand(base, { kind: "openRoute", route: { origin: "LAX", destination: "SEA", weeklyFrequency: 1, fares: { Y: 150 }, typeId: "B737-800" } }).result;
    expect(ok.ok).toBe(true);
    const before = JSON.stringify(base.world.routes);
    applyCommand(base, { kind: "openRoute", route: { origin: "LAX", destination: "SEA", weeklyFrequency: 140, fares: { Y: 150 }, typeId: "B737-800" } });
    expect(JSON.stringify(base.world.routes)).toBe(before);
  });

  it("does not count the route being edited against the pool", () => {
    const base = sc();
    const opened = applyCommand(base, { kind: "openRoute", route: { origin: "LAX", destination: "SEA", weeklyFrequency: 1, fares: { Y: 150 }, typeId: "B737-800" } });
    const id = opened.result.ok ? opened.result.routeId : "";
    const pool = hubBlockHours(opened.state, "LAX", "B737-800", id);
    const full = Math.floor(pool.free / blockHoursPerFrequency({ origin: "LAX", destination: "SEA" }, T.get("B737-800")!, distanceKm(A.get("LAX")!, A.get("SEA")!)));
    const r = applyCommand(opened.state, { kind: "updateRoute", id, patch: { weeklyFrequency: full } }).result;
    expect(r.ok).toBe(true);
  });
});

describe("unlockHub", () => {
  it("only the starting airport is a hub at the start", () => {
    const base = sc();
    expect(ownedHubsOf(base)).toEqual(["LAX"]);
    expect(isOwnedHub(base, "SFO")).toBe(false);
  });

  it("charges the unlock cost, adds the hub and records the payment in the cash log", () => {
    const base = sc();
    const r = applyCommand(base, { kind: "unlockHub", airportId: "SFO" });
    expect(r.result).toMatchObject({ ok: true, kind: "unlockHub", airportId: "SFO", costUsd: COMMAND_PARAMS.hubUnlockUsd });
    expect(COMMAND_PARAMS.hubUnlockUsd).toBe(50_000_000);
    expect(r.state.world.cash).toBe(base.world.cash - 50_000_000);
    expect(ownedHubsOf(r.state)).toEqual(["LAX", "SFO"]);
    expect(r.state.world.cashLog).toEqual([{ day: base.world.day, amountUsd: -50_000_000, text: expect.stringContaining("SFO") }]);
    expect(base.world.ownedHubs).toEqual(["LAX"]); // input state untouched
  });

  it("refuses with already_hub for an owned hub, and insufficient_cash without the money; state unchanged", () => {
    const base = sc();
    expect(applyCommand(base, { kind: "unlockHub", airportId: "LAX" }).result).toMatchObject({ ok: false, error: "already_hub" });
    const poor: SimState = { ...base, world: { ...base.world, cash: 49_000_000 } };
    const r = applyCommand(poor, { kind: "unlockHub", airportId: "SFO" });
    expect(r.result).toMatchObject({ ok: false, error: "insufficient_cash" });
    expect(r.state).toBe(poor);
  });

  it("refuses an unknown airport", () => {
    expect(applyCommand(sc(), { kind: "unlockHub", airportId: "ZZZ" }).result).toMatchObject({ ok: false, error: "unknown_airport" });
  });

  it("an old save with no ownedHubs keeps the hubs it already uses (fleet bases and terminals)", () => {
    const base = sc();
    const old: SimState = {
      ...base,
      world: { ...base.world, ownedHubs: undefined, fleet: [ac("x", "B737-800", "JFK")], hubTerminals: { ORD: "T1" } },
    };
    expect(ownedHubsOf(old)).toEqual(["JFK", "LAX", "ORD"]);
  });
});

describe("hub-only aircraft assignment", () => {
  it("an order delivers to the home hub by default, and to a chosen owned hub", () => {
    const base = sc();
    const r = applyCommand(base, { kind: "orderAircraft", typeId: "B737-800", count: 1, layout: { sections: [] } });
    expect(r.result.ok).toBe(true);
    const id = r.result.ok ? r.result.aircraftIds[0]! : "";
    expect(r.state.world.fleet.find((x) => x.id === id)!.hubId).toBe("LAX");
    const unlocked = applyCommand(base, { kind: "unlockHub", airportId: "SFO" }).state;
    const o = applyCommand(unlocked, { kind: "orderAircraft", typeId: "B737-800", count: 1, layout: { sections: [] }, deliveryHubId: "SFO" });
    expect(o.result.ok).toBe(true);
    const id2 = o.result.ok ? o.result.aircraftIds[0]! : "";
    expect(o.state.world.fleet.find((x) => x.id === id2)!.hubId).toBe("SFO");
  });

  it("an order to a hub the player does not own is refused with not_a_hub and changes nothing", () => {
    const base = sc();
    const r = applyCommand(base, { kind: "orderAircraft", typeId: "B737-800", count: 1, layout: { sections: [] }, deliveryHubId: "SFO" });
    expect(r.result).toMatchObject({ ok: false, error: "not_a_hub" });
    expect(r.state).toBe(base);
  });
});

describe("setAircraftHub", () => {
  it("moves an active aircraft to an owned hub", () => {
    const base = applyCommand(sc(), { kind: "unlockHub", airportId: "SFO" }).state;
    const id = base.world.fleet[0]!.id;
    const r = applyCommand(base, { kind: "setAircraftHub", aircraftId: id, hubId: "SFO" });
    expect(r.result).toMatchObject({ ok: true, aircraftId: id, hubId: "SFO" });
    expect(r.state.world.fleet.find((x) => x.id === id)!.hubId).toBe("SFO");
  });

  it("refuses an airport that is not an owned hub with not_a_hub, and leaves the fleet unchanged", () => {
    const base = sc();
    const id = base.world.fleet[0]!.id;
    const r = applyCommand(base, { kind: "setAircraftHub", aircraftId: id, hubId: "SFO" });
    expect(r.result).toMatchObject({ ok: false, error: "not_a_hub" });
    expect(r.state).toBe(base);
  });

  it("rejects unknown aircraft, non-active aircraft and unknown hubs", () => {
    const base = sc();
    const id = base.world.fleet[0]!.id;
    expect(applyCommand(base, { kind: "setAircraftHub", aircraftId: "nope", hubId: "SFO" }).result).toMatchObject({ ok: false, error: "unknown_aircraft" });
    expect(applyCommand(base, { kind: "setAircraftHub", aircraftId: id, hubId: "ZZZ" }).result).toMatchObject({ ok: false, error: "unknown_airport" });
    const stored: SimState = { ...base, world: { ...base.world, fleet: base.world.fleet.map((x) => (x.id === id ? { ...x, status: "stored" as const } : x)) } };
    expect(applyCommand(stored, { kind: "setAircraftHub", aircraftId: id, hubId: "SFO" }).result).toMatchObject({ ok: false, error: "aircraft_unavailable" });
  });
});

describe("delivery hub of aircraft on order", () => {
  it("an aircraft on order can be sent to another hub before delivery", () => {
    const base = applyCommand(sc(), { kind: "unlockHub", airportId: "SFO" }).state;
    const typeId = base.world.fleet[0]!.typeId;
    const ordered = applyCommand({ ...base, world: { ...base.world, cash: 1e10 } }, { kind: "orderAircraft", typeId, count: 2, layout: { sections: [] } });
    if (!ordered.result.ok || ordered.result.kind !== "orderAircraft") throw new Error("order failed");
    const id = ordered.result.aircraftIds[0]!;
    const r = applyCommand(ordered.state, { kind: "setAircraftHub", aircraftId: id, hubId: "SFO" });
    expect(r.result).toMatchObject({ ok: true, hubId: "SFO" });
    const ac = r.state.world.fleet.find((x) => x.id === id)!;
    expect(ac).toMatchObject({ status: "delivery", hubId: "SFO" });
  });
});

describe("migration of saves without hubs", () => {
  it("an old save's aircraft are assigned to the home hub on load; the save version is unchanged", () => {
    const base = sc();
    const old: SimState = {
      ...base,
      world: { ...base.world, fleet: base.world.fleet.map(({ hubId: _h, ...rest }) => rest), homeHub: undefined },
      baseAirport: "LAX",
    };
    expect(old.world.fleet.every((x) => x.hubId === undefined)).toBe(true);
    const parsed = parseSave(stringifySave(makeSave(old, { appVersion: "t", savedAt: "x" })));
    if (!parsed.ok) throw new Error("load failed");
    expect(parsed.save.version).toBe(2);
    expect(parsed.save.state.world.fleet.every((x) => x.hubId === "LAX")).toBe(true);
  });

  it("a save from a non-LAX start keeps its home hub for aircraft without hubId", () => {
    const base = startingScenario(airports, aircraftTypes, 7, { hub: "SFO" });
    const noHub: SimState = { ...base, world: { ...base.world, fleet: base.world.fleet.map(({ hubId: _h, ...rest }) => rest), homeHub: undefined }, baseAirport: "SFO" };
    const parsed = parseSave(stringifySave(makeSave(noHub, { appVersion: "t", savedAt: "x" })));
    if (!parsed.ok) throw new Error("load failed");
    expect(parsed.save.state.world.fleet.every((x) => x.hubId === "SFO")).toBe(true);
  });
});


describe("block hours: planned and flown agree across type and category pools", () => {
  it("counts a type's flying on category routes as committed, and reports flown hours from the schedule", async () => {
    const { runDays } = await import("../index");
    const { categoryBlockHours, routeCategoryOf } = await import("../planner/categories");
    let s0 = startingScenario(airports, aircraftTypes, 2015, { categories: true });
    const cat = Object.keys(s0.planner?.categories ?? {}).find((id) => {
      const r = applyCommand(s0, { kind: "setRouteCategory", routeId: s0.world.routes[0]!.id, categoryId: id });
      return r.result.ok;
    })!;
    s0 = applyCommand(s0, { kind: "setRouteCategory", routeId: s0.world.routes[0]!.id, categoryId: cat }).state;
    const s = runDays(s0, 2);
    const home = homeHubOf(s);
    const catRoutes = s.world.routes.filter((r) => routeCategoryOf(s.planner, r.id));
    expect(catRoutes.length).toBeGreaterThan(0);
    const typeIds = [...new Set(s.world.fleet.filter((a) => a.status === "active").map((a) => a.typeId))];
    let flownAll = 0, flownOnCats = 0;
    for (const t of typeIds) {
      const h = hubBlockHours(s, home, t);
      const onCats = flownBlockHours(s, (ac) => ac.typeId === t, (rid) => !!routeCategoryOf(s.planner, rid));
      // Planned type routes plus the type's category flying.
      expect(h.used).toBeGreaterThanOrEqual(onCats - 1e-9);
      flownAll += hubFlownHours(s, home, t);
      flownOnCats += onCats;
    }
    expect(flownAll).toBeGreaterThan(0);
    // Every flown hour shows up in the reports' schedules.
    const scheduled = Object.values(s.routeReports).reduce((t, r) => t + (r.scheduling?.blockHoursPerWeek ?? 0), 0);
    expect(flownAll).toBeCloseTo(scheduled, 0);
    expect(flownOnCats).toBeGreaterThan(0);
    for (const id of Object.keys(s.planner?.categories ?? {})) {
      const c = categoryBlockHours(s, id, home);
      expect(c.used).toBeLessThanOrEqual(c.available + 1e-6 + flownAll);
    }
  });
});
