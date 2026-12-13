import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { runDays, startingScenario } from "../index";
import { previewRoutePatch } from "../route/liveModel";
import { ADVERSE_FUEL_SHOCK, fuelExposure } from "./exposure";
import { fuelIndexFactor, jetAPriceUsdPerGallon } from "./fuel";
import { fuelCostWeekly } from "./ledger";

describe("fuel exposure", () => {
  const s = runDays(startingScenario(airports, aircraftTypes, 2015), 21);
  const fx = fuelExposure(s);

  it("sums the route reports' own fuel lines, so it matches the P&L", () => {
    const sum = s.world.routes.reduce((t, r) => t + (s.routeReports[r.id] ? fuelCostWeekly(s.routeReports[r.id]!.evaluation) : 0), 0);
    expect(fx.weeklyUsd).toBeGreaterThan(0);
    expect(fx.weeklyUsd).toBeCloseTo(sum, 6);
    expect(fx.routes.reduce((t, r) => t + r.weeklyUsd, 0)).toBeCloseTo(sum, 6);
    for (let i = 1; i < fx.routes.length; i++) expect(fx.routes[i - 1]!.weeklyUsd).toBeGreaterThanOrEqual(fx.routes[i]!.weeklyUsd);
    expect(fx.shareOfRouteCosts).toBeGreaterThan(0.1);
    expect(fx.shareOfRouteCosts).toBeLessThan(0.6);
  });

  it("the adverse case takes exactly 20% of the fuel bill from route profit", () => {
    expect(fx.routeProfitWeekly - fx.adverseRouteProfitWeekly).toBeCloseTo(ADVERSE_FUEL_SHOCK * fx.weeklyUsd, 6);
  });

  it("quotes today's seeded price, with a 26-week trend that ends today and never looks ahead", () => {
    const home = airports.find((a) => a.id === "LAX")!;
    expect(fx.priceUsdPerGallon).toBeCloseTo(jetAPriceUsdPerGallon(s.world.day, home, s.world.seed), 12);
    expect(fx.trend).toHaveLength(26);
    expect(fx.trend[fx.trend.length - 1]!.day).toBe(s.world.day);
    expect(fx.trend.every((t) => t.day <= s.world.day)).toBe(true);
    // The world's seed moves the price off the sourced path.
    expect(fuelIndexFactor(s.world.seed, s.world.day)).not.toBe(1);
  });

  it("a route preview carries the same fuel figure as its live report", () => {
    const r = s.world.routes[0]!;
    const p = previewRoutePatch(s, r.id, {})!;
    expect(p.current.fuelCost).toBeCloseTo(fuelCostWeekly(s.routeReports[r.id]!.evaluation), 6);
    expect(p.proposed.fuelCost).toBeCloseTo(p.current.fuelCost, 6);
    const more = previewRoutePatch(s, r.id, { weeklyFrequency: r.weeklyFrequency + 7 })!;
    expect(more.proposed.fuelCost).toBeGreaterThan(p.current.fuelCost);
  });
});
