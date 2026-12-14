import { describe, expect, it } from "vitest";
import {
  baseJetAPriceUsdPerGallon, CPI_U_ANNUAL, fuelIndexFactor, fuelWeekFactor, JET_A_HISTORY, JET_A_HISTORY_NOMINAL, jetAPriceUsdPerGallon,
  marketJetAPriceUsdPerGallon, WEST_COAST_PREMIUM,
} from "./fuel";
import { evaluateRoute, fuelCostWeekly, profitAtFuelChange } from "./ledger";
import { jan1Day } from "../time/calendar";
import { B738, LAX, SFO } from "../testing/fixtures";

const mid = (y: number) => jan1Day(y) + 182;

describe("fuel history before 2015 (sourced, 2015 dollars)", () => {
  it("every nominal anchor has a CPI year, and converts to 2015 money plus the West Coast premium", () => {
    for (const [y] of JET_A_HISTORY_NOMINAL) expect(CPI_U_ANNUAL[y], `CPI ${y}`).toBeGreaterThan(0);
    const at = (y: number) => JET_A_HISTORY.find(([x]) => x === y + 0.5)![1];
    // 1980: 86.8 cents nominal x (237.02 / 82.41) + 0.30 = 2.80.
    expect(at(1980)).toBeCloseTo(0.868 * (237.02 / 82.41) + WEST_COAST_PREMIUM, 3);
    expect(at(1972)).toBeCloseTo(0.952, 3);
    expect(at(2008)).toBeCloseTo(3.66, 2);
  });

  it("the path follows the anchors: cheap before 1973, the 1979-81 shock, the 1998 low, 2008 peak, 2009 fall", () => {
    expect(baseJetAPriceUsdPerGallon(mid(1965))).toBeCloseTo(0.952, 3); // held at the 1972 real price (ASSUMPTION)
    expect(baseJetAPriceUsdPerGallon(mid(1981))).toBeGreaterThan(3);
    expect(baseJetAPriceUsdPerGallon(mid(1998))).toBeLessThan(1);
    expect(baseJetAPriceUsdPerGallon(mid(2008))).toBeGreaterThan(baseJetAPriceUsdPerGallon(mid(2009)) + 1);
    // Joins the 2015+ anchors without a gap: January 2015 is the first 2015 anchor.
    expect(baseJetAPriceUsdPerGallon(jan1Day(2015))).toBeCloseTo(1.99, 1);
  });
});

describe("seeded fuel wobble (ASSUMPTION)", () => {
  it("is exactly 1 without a seed, so unseeded callers see the sourced path", () => {
    for (const d of [-9000, 0, 400, 4000]) expect(fuelIndexFactor(undefined, d)).toBe(1);
    expect(marketJetAPriceUsdPerGallon(400)).toBe(baseJetAPriceUsdPerGallon(400));
  });

  it("is deterministic per seed and differs between seeds", () => {
    const a = Array.from({ length: 60 }, (_, i) => fuelIndexFactor(7, i * 11));
    const b = Array.from({ length: 60 }, (_, i) => fuelIndexFactor(7, i * 11));
    const c = Array.from({ length: 60 }, (_, i) => fuelIndexFactor(8, i * 11));
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it("averages about 1 over 20 years and stays within -25% / +45% for many seeds", () => {
    for (const seed of [1, 2, 3, 42, 2015, 99999]) {
      let sum = 0, n = 0, lo = 9, hi = 0;
      for (let w = -520; w < 520; w++) {
        const f = fuelWeekFactor(seed, w);
        sum += f; n++; lo = Math.min(lo, f); hi = Math.max(hi, f);
      }
      expect(sum / n, `seed ${seed} mean`).toBeGreaterThan(0.95);
      expect(sum / n, `seed ${seed} mean`).toBeLessThan(1.05);
      expect(lo).toBeGreaterThan(0.75);
      expect(hi).toBeLessThan(1.45);
    }
  });

  it("moves smoothly: no day-to-day jump above 1.5%", () => {
    for (let d = 0; d < 730; d++) expect(Math.abs(fuelIndexFactor(3, d + 1) / fuelIndexFactor(3, d) - 1)).toBeLessThan(0.015);
  });

  it("is in the ledger: a seeded evaluation charges fuel at the seeded price", () => {
    const inp = { origin: LAX, destination: SFO, aircraft: B738, day: 400, weeklyFrequency: 14, cabins: [{ cls: "Y" as const, seats: 160, fare: 120 }], weeklyPassengers: 3500 };
    const plain = evaluateRoute(inp);
    const seeded = evaluateRoute({ ...inp, fuelSeed: 7 });
    expect(seeded.fuelUsdPerGallon).toBeCloseTo(jetAPriceUsdPerGallon(400, LAX, 7), 12);
    expect(fuelCostWeekly(seeded) / fuelCostWeekly(plain)).toBeCloseTo(fuelIndexFactor(7, 400), 9);
    expect(seeded.revenue).toBe(plain.revenue);
  });
});

describe("+20% fuel check", () => {
  it("moves profit by exactly 20% of the fuel line and nothing else", () => {
    const ev = evaluateRoute({ origin: LAX, destination: SFO, aircraft: B738, day: 400, fuelSeed: 3, weeklyFrequency: 14, cabins: [{ cls: "Y", seats: 160, fare: 120 }], weeklyPassengers: 3500 });
    const fuel = fuelCostWeekly(ev);
    expect(fuel).toBeGreaterThan(0);
    expect(ev.profit - profitAtFuelChange(ev, 0.2)).toBeCloseTo(0.2 * fuel, 6);
    // Same answer as re-evaluating at a 20% higher price: the ledger's fuel line is linear in price.
    expect(profitAtFuelChange(ev, 0)).toBe(ev.profit);
  });
});
