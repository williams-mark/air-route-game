import { describe, expect, it } from "vitest";
import { AIRPORTS, HNL, LAX, OGG, SAN, SFO } from "../testing/fixtures";
import { baseWeeklyDemand, DEFAULT_MARKET_PARAMS, marketOnDay, pairMarket, SEGMENTS, seasonality, segmentShares } from "./market";

// The multi-airport metro split divides a metro-to-metro volume among airports. These fixtures are single airports, so the
// calibration below evaluates the whole-metro (combined statistical area) volume: metros off, metro populations as in DEFAULT_METROS.
const WHOLE = { ...DEFAULT_MARKET_PARAMS, metros: null };
const LA_METRO = { ...LAX, metroPopulation: 17_750_000 };
const SF_METRO = { ...SFO, metroPopulation: 6_630_000 };

describe("market calibration", () => {
  it("prints and bounds the calibration targets", () => {
    const sfo = baseWeeklyDemand(LA_METRO, SF_METRO, WHOLE);
    const hnl = baseWeeklyDemand(LA_METRO, HNL, WHOLE);
    console.log(`CALIBRATION LAX-SFO ${Math.round(sfo)}/wk one-way, LAX-HNL ${Math.round(hnl)}/wk one-way`);
    for (let i = 0; i < AIRPORTS.length; i++)
      for (let j = i + 1; j < AIRPORTS.length; j++) {
        const m = pairMarket(AIRPORTS[i]!, AIRPORTS[j]!);
        console.log(`  ${m.origin}-${m.destination} ${Math.round(m.distanceKm)} km ${Math.round(m.baseWeekly)}/wk`);
      }
    expect(sfo).toBeGreaterThan(25_000); // fixtures are approximate (tourism 0.45/0.5)
    expect(sfo).toBeLessThan(50_000);
    expect(hnl).toBeGreaterThan(8_000);
    expect(hnl).toBeLessThan(14_000);
  });

  it("small pairs are much smaller than the big ones", () => {
    const small = baseWeeklyDemand(SAN, OGG, WHOLE);
    expect(small).toBeLessThan(baseWeeklyDemand(LA_METRO, HNL, WHOLE) / 3);
    expect(small).toBeLessThan(baseWeeklyDemand(LA_METRO, SF_METRO, WHOLE) / 8);
  });

  it("is symmetric and positive", () => {
    expect(baseWeeklyDemand(LAX, SFO)).toBeCloseTo(baseWeeklyDemand(SFO, LAX), 9);
    for (const a of AIRPORTS) for (const b of AIRPORTS) if (a !== b) expect(baseWeeklyDemand(a, b)).toBeGreaterThan(0);
  });

  it("distance decays demand for equal-size pairs; population grows it", () => {
    expect(baseWeeklyDemand(SFO, SAN)).toBeGreaterThan(0);
    expect(baseWeeklyDemand(LAX, OGG)).toBeLessThan(baseWeeklyDemand(LAX, HNL));
  });
});

describe("segments", () => {
  it("shares sum to 1; business is bigger on LAX-SFO, leisure on LAX-HNL", () => {
    const a = segmentShares(LAX, SFO);
    const b = segmentShares(LAX, HNL);
    expect(SEGMENTS.reduce((s, g) => s + a[g], 0)).toBeCloseTo(1, 9);
    expect(SEGMENTS.reduce((s, g) => s + b[g], 0)).toBeCloseTo(1, 9);
    expect(a.business).toBeGreaterThan(b.business * 2);
    expect(b.leisure).toBeGreaterThan(a.leisure);
    expect(b.leisure).toBeGreaterThan(0.5);
  });
});

describe("seasonality", () => {
  const JUL15 = 195, SEP25 = 267, DEC20 = 353, FEB10 = 40;
  it("Hawaii peaks in summer and December and troughs in autumn", () => {
    const jul = marketOnDay(LAX, HNL, JUL15).weekly;
    const dec = marketOnDay(LAX, HNL, DEC20).weekly;
    const sep = marketOnDay(LAX, HNL, SEP25).weekly;
    const feb = marketOnDay(LAX, HNL, FEB10).weekly;
    expect(jul).toBeGreaterThan(sep * 1.3);
    expect(dec).toBeGreaterThan(sep * 1.3);
    expect(jul).toBeGreaterThan(feb);
  });
  it("is smooth day to day and averages to ~1 over a year", () => {
    let prev = seasonality(0, "leisure", LAX, HNL);
    let sum = 0;
    for (let d = 0; d < 365; d++) {
      const v = seasonality(d, "leisure", LAX, HNL);
      expect(Math.abs(v - prev)).toBeLessThan(0.03);
      prev = v;
      sum += v;
    }
    expect(sum / 365).toBeGreaterThan(0.97);
    expect(sum / 365).toBeLessThan(1.03);
  });
  it("business dips in summer on a mainland pair", () => {
    expect(seasonality(JUL15, "business", LAX, SFO)).toBeLessThan(seasonality(FEB10, "business", LAX, SFO));
  });
});

describe("domestic income floor (owner, 12 Dec 2026: South America and Africa opened blank)", () => {
  const ap = async () => new Map((await import("@arg/data")).airports.map((a) => [a.id, a]));
  it("lifts the big middle-income domestic trunks and leaves US and European pairs alone", async () => {
    const A = await ap();
    const d = (x: string, y: string, p = DEFAULT_MARKET_PARAMS) => baseWeeklyDemand(A.get(x)!, A.get(y)!, p);
    const noFloor = { ...DEFAULT_MARKET_PARAMS, domesticIncomeFloor: undefined };
    for (const [x, y] of [["GRU", "GIG"], ["DEL", "BOM"], ["JNB", "CPT"], ["BOG", "MDE"]] as const) {
      expect(d(x, y), `${x}-${y}`).toBeGreaterThan(3000);
      expect(d(x, y) / d(x, y, noFloor), `${x}-${y}`).toBeGreaterThan(2.5);
    }
    for (const [x, y] of [["LAX", "SFO"], ["MAD", "BCN"], ["LAX", "MEX"], ["GRU", "LIS"]] as const) expect(d(x, y), `${x}-${y}`).toBeCloseTo(d(x, y, noFloor), 6);
  });
});
