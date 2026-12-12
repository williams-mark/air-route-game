import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { modelRouteReports, startingScenario } from "@arg/sim";
import { summarizeReport } from "./useRoutes";

describe("route summaries share one profit basis", () => {
  const state = startingScenario(airports, aircraftTypes, 2015);
  const model = modelRouteReports(state);

  it("a route without a daily report is summarised from the live model and marked preliminary", () => {
    const r = state.world.routes[0]!;
    const s = summarizeReport(r, model[r.id]!, true);
    expect(s.preliminary).toBe(true);
    expect(s.fromSim).toBe(true);
    expect(s.weeklyProfit).toBe(model[r.id]!.evaluation.profit);
    expect(s.afterOwnership).toBe(model[r.id]!.notionalFleet);
  });

  it("a reported route is not preliminary", () => {
    const r = state.world.routes[0]!;
    expect(summarizeReport(r, model[r.id]!).preliminary).toBeUndefined();
  });
});
