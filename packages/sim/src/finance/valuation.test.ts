import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import {
  applyCommand, companyValuation, defaultLayout, deliveryBalanceUsd, makeSave, parseSave, runDays, startingScenario, valuationBridge,
  valueFromParts, VALUATION_PARAMS, type SimState, type ValuationPoint,
} from "../index";
import { rivalTrend, rivalTrendRatio, rivalValueReports } from "../rivals";
import { jan1Day } from "../time/calendar";

const type = (id: string) => aircraftTypes.find((t) => t.id === id)!;

describe("company value", () => {
  it("reproduces the proposal's worked example, and the bridge puts the fuel move on fuel", () => {
    // 5x multiple, $50M normalized earnings, $30M cash and $80M debt (cash is -$50M net).
    const before = valueFromParts({ earningsUsd: 50e6, fuelAdjustmentUsd: 0, fleetValueUsd: 0, depositsUsd: 0, cashUsd: -50e6, multiple: 5 });
    expect(before.operatingValueUsd).toBe(250e6);
    expect(before.equityUsd).toBe(200e6);
    // Persistently higher fuel takes normalized earnings to $42M: equity falls $40M, all of it fuel.
    const after = valueFromParts({ earningsUsd: 50e6, fuelAdjustmentUsd: -8e6, fleetValueUsd: 0, depositsUsd: 0, cashUsd: -50e6, multiple: 5 });
    expect(after.equityUsd).toBe(160e6);
    const point = (fuel: number, v: typeof before): ValuationPoint => ({
      day: 0, windowDays: 365, earningsUsd: 50e6, fuelAdjustmentUsd: fuel, ownedLeaseEquivalentUsd: 0, multiple: 5, operatingValueUsd: v.operatingValueUsd,
      fleetValueUsd: 0, depositsUsd: 0, recoveryTopUpUsd: v.recoveryTopUpUsd, cashUsd: -50e6, equityUsd: v.equityUsd, bookEquityUsd: -50e6,
    });
    const b = valuationBridge(point(0, before), point(-8e6, after));
    expect(b).toEqual({ operationsUsd: 0, fuelUsd: -40e6, fleetUsd: 0, recoveryUsd: 0, cashUsd: 0, totalUsd: -40e6 });
  });

  it("a loss-making airline is worth at least its fleet after disposal costs, plus cash", () => {
    const v = valueFromParts({ earningsUsd: -20e6, fuelAdjustmentUsd: 0, fleetValueUsd: 100e6, depositsUsd: 0, cashUsd: 5e6 });
    expect(v.equityUsd).toBeCloseTo((1 - VALUATION_PARAMS.disposalCost) * 100e6 + 5e6, 2);
    expect(v.recoveryTopUpUsd).toBeGreaterThan(0);
    const healthy = valueFromParts({ earningsUsd: 20e6, fuelAdjustmentUsd: 0, fleetValueUsd: 100e6, depositsUsd: 0, cashUsd: 5e6 });
    expect(healthy.recoveryTopUpUsd).toBe(0);
  });

  const played = runDays(startingScenario(airports, aircraftTypes, 2015), 130);

  it("records one point a month, and each month's bridge sums to the change", () => {
    const pts = played.valuations ?? [];
    expect(pts.length).toBe(4); // 1 Feb, 1 Mar, 1 Apr, 1 May
    for (const p of pts) expect([jan1Day(2015) + 31, jan1Day(2015) + 59, jan1Day(2015) + 90, jan1Day(2015) + 120]).toContain(p.day);
    for (let i = 1; i < pts.length; i++) {
      const b = valuationBridge(pts[i - 1]!, pts[i]!);
      expect(b.operationsUsd + b.fuelUsd + b.fleetUsd + b.recoveryUsd + b.cashUsd).toBeCloseTo(b.totalUsd, 2);
    }
    for (const p of pts) {
      expect(Number.isFinite(p.equityUsd)).toBe(true);
      expect(p.equityUsd).toBeCloseTo(p.operatingValueUsd + p.fleetValueUsd + p.recoveryTopUpUsd + p.depositsUsd + p.cashUsd, 2);
    }
  });

  it("values an owned aircraft about like a leased one: the gap is well inside the price paid", () => {
    const base = startingScenario(airports, aircraftTypes, 2015);
    const add = (financing: "purchase" | "lease"): { s: SimState; price: number } => {
      const r = applyCommand(base, { kind: "orderAircraft", typeId: "A320", count: 1, layout: defaultLayout(type("A320")), financing });
      if (!r.result.ok) throw new Error(r.result.message);
      const id = r.result.aircraftIds[0]!;
      const order = r.state.orders.at(-1)!;
      // Deliver now, and pay the purchase balance the delivery would have taken.
      const paid = financing === "purchase" ? deliveryBalanceUsd(order) : 0;
      const s: SimState = {
        ...r.state,
        world: { ...r.state.world, cash: r.state.world.cash - paid, fleet: r.state.world.fleet.map((a) => (a.id === id ? { ...a, status: "active" as const } : a)) },
        fleetMeta: { ...r.state.fleetMeta, [id]: { ...r.state.fleetMeta[id]!, deliveryDay: null } },
      };
      return { s: runDays(s, 120), price: order.unitPriceUsd };
    };
    const owned = add("purchase");
    const leased = add("lease");
    const vo = companyValuation(owned.s);
    const vl = companyValuation(leased.s);
    expect(vo.fleetValueUsd).toBeGreaterThan(0);
    expect(vo.ownedLeaseEquivalentUsd).toBeGreaterThan(0);
    expect(vl.fleetValueUsd).toBe(0);
    expect(Math.abs(vo.equityUsd - vl.equityUsd)).toBeLessThan(0.25 * owned.price);
  });

  it("survives a save, and a reloaded run values the same as a straight one", () => {
    const straight = runDays(played, 40);
    const back = parseSave(JSON.stringify(makeSave(played, { appVersion: "t", savedAt: "x" })));
    expect(back.ok).toBe(true);
    const resumed = runDays((back as { ok: true; save: { state: SimState } }).save.state, 40);
    expect(JSON.stringify(resumed.valuations)).toBe(JSON.stringify(straight.valuations));
  });

  it("shows rivals as ranges and bands that contain the model's figure", () => {
    const s = runDays(startingScenario(airports, aircraftTypes, 2015, { rivalField: "world" }), 120);
    const reps = rivalValueReports(s);
    expect(reps.length).toBeGreaterThan(10);
    for (const r of reps) {
      expect(r.valueHigh).toBeGreaterThanOrEqual(r.valueLow);
      expect(r.marginBand.length).toBeGreaterThan(0);
      expect(r.cashBand.length).toBeGreaterThan(0);
    }
    for (const air of s.rivals!.airlines.filter((a) => a.status === "active")) {
      const r = reps.find((x) => x.rivalId === air.id)!;
      const annual = (air.profit52.reduce((a, x) => a + x, 0) / Math.max(1, air.profit52.length)) * 52;
      const v = valueFromParts({ earningsUsd: annual, fuelAdjustmentUsd: 0, fleetValueUsd: 0, depositsUsd: 0, cashUsd: air.cash }).equityUsd;
      if (v > 5e6) { expect(v).toBeGreaterThanOrEqual(r.valueLow - 1e6); expect(v).toBeLessThanOrEqual(r.valueHigh + 1e6); }
    }
  });
});

describe("rival earnings trend", () => {
  const flat = (n: number, v: number) => Array.from({ length: n }, () => v);
  it("needs 26 weeks and reads the last 13 against the 13 before, scaled to the value estimate", () => {
    expect(rivalTrendRatio(flat(25, 1e6), 100e6)).toBeNull();
    expect(rivalTrendRatio(flat(30, 1e6), 100e6)).toBe(0);
    // +$0.25M a week for 13 weeks = +$13M a year at x6 = +$78M against a $100M estimate.
    expect(rivalTrendRatio([...flat(17, 1e6), ...flat(13, 1.25e6)], 100e6)).toBeCloseTo(0.78, 9);
  });

  it("is judged against the field's median change, so a season that lifts everyone reads as steady", () => {
    expect(rivalTrend(0.4, 0.38)).toBe("steady"); // a summer quarter: the whole field is up
    expect(rivalTrend(0.55, 0.38)).toBe("rising");
    expect(rivalTrend(0.2, 0.38)).toBe("falling");
    expect(rivalTrend(null, 0)).toBeNull();
  });

  it("gives a spread across a played field rather than one verdict for everyone", () => {
    let s = startingScenario(airports, aircraftTypes, 2015, { rivalField: "world" });
    s = runDays(s, 210); // late July: the raw quarter-on-quarter change is up for nearly every airline
    const t = rivalValueReports(s).map((r) => r.trend).filter((x) => x !== null);
    expect(t.length).toBeGreaterThan(20);
    expect(t.filter((x) => x === "steady").length).toBeGreaterThan(t.length / 2);
    expect(t.filter((x) => x === "rising").length).toBeLessThan(t.length / 2);
  }, 60000);
});
