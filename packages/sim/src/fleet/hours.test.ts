import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { fleetHoursByTypeBase, forwardCash, routeHoursPerTrip, runDays, startingScenario, weeklyCapacityHours } from "../index";

describe("integration plan helpers", () => {
  const s = runDays(startingScenario(airports, aircraftTypes, 2015), 14);

  it("fleet hours by type and base add up to the routes' scheduled hours and the fleet's capacity", () => {
    const rows = fleetHoursByTypeBase(s);
    const used = rows.reduce((n, r) => n + r.usedHours, 0);
    const routeHours = s.world.routes.reduce((n, r) => n + (s.routeReports[r.id]?.scheduling?.blockHoursPerWeek ?? 0), 0);
    expect(used).toBeCloseTo(routeHours, 6);
    const flying = s.world.fleet.filter((a) => a.status !== "delivery" && a.status !== "stored");
    expect(rows.reduce((n, r) => n + r.aircraft, 0)).toBe(flying.length);
    const cap = flying.reduce((n, a) => n + weeklyCapacityHours(s.aircraftTypes.find((t) => t.id === a.typeId)!), 0);
    expect(rows.reduce((n, r) => n + r.availableHours, 0)).toBeCloseTo(cap, 6);
    for (const r of rows) expect(r.usedHours).toBeLessThanOrEqual(r.availableHours + 1e-6);
  });

  it("hours per round trip are the route's weekly hours over its flown frequency", () => {
    const r = s.world.routes[0]!;
    const sch = s.routeReports[r.id]!.scheduling!;
    expect(routeHoursPerTrip(s, r.id)).toBeCloseTo(sch.blockHoursPerWeek / sch.scheduledFrequency, 9);
    expect(routeHoursPerTrip(s, "nope")).toBeNull();
  });

  it("forward cash replays the sim on a copy", () => {
    const before = s.world.cash;
    const path = forwardCash(s, 10);
    expect(path).toHaveLength(10);
    expect(path[9]!.cashUsd).toBe(runDays(s, 10).world.cash);
    expect(path[0]!.day).toBe(s.world.day + 1);
    expect(s.world.cash).toBe(before);
  });
});
