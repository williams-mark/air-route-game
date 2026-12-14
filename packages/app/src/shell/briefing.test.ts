import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { modelRouteReports, runDays, startingScenario } from "@arg/sim";
import { briefingOf } from "./briefing";

describe("first-run briefing", () => {
  const state = startingScenario(airports, aircraftTypes, 2015);
  const b = briefingOf(state);

  it("is the sim's own first week, and leaves the game untouched", () => {
    const before = JSON.stringify(state);
    const again = briefingOf(state);
    expect(JSON.stringify(state)).toBe(before);
    expect(again).toEqual(b);
    expect(b.cashAfter).toBe(runDays(state, 7).world.cash);
    expect(b.profit).toBeCloseTo(b.revenue - b.costs, 2);
  });

  it("names the weakest starting route", () => {
    expect(b.routes).toBe(state.world.routes.length);
    expect(b.weakest).not.toBeNull();
    expect(state.world.routes.some((r) => r.id === b.weakest!.id)).toBe(true);
  });

  it("splits the week into routes and company costs that add up, and gives the weakest route at the inspector's rate", () => {
    expect(b.routesProfit + b.companyCosts).toBeCloseTo(b.profit, 2);
    expect(b.weakest!.profit).toBe(modelRouteReports(state)[b.weakest!.id]!.evaluation.profit);
  });

  it("gives today's rate for the routes on the Routes list's basis, beside the simulated week", () => {
    const today = modelRouteReports(state);
    const sum = state.world.routes.reduce((t, r) => t + (state.routeReports[r.id] ?? today[r.id])!.evaluation.profit, 0);
    expect(b.routesToday).toBeCloseTo(sum, 6);
  });
});
