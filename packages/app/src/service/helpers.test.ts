import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { applyCommand, runDays, startingScenario, type SimState } from "@arg/sim";
import { cardRows, eraChoices, loungeRows, loyaltyColumns, loyaltyReach, loyaltySteps } from "./helpers";

const game = (): SimState => runDays(startingScenario(airports, aircraftTypes, 3, { startYear: 2015 }), 7);
const apply = (s: SimState, cmd: Parameters<typeof applyCommand>[1]) => {
  const r = applyCommand(s, cmd);
  expect(r.result.ok).toBe(true);
  return r.state;
};

describe("service page helpers", () => {
  it("lock options by era and say from when", () => {
    const e = eraChoices(1985);
    expect(e.ife.find((c) => c.value === "seatback")?.locked).toBe("From 1988");
    expect(e.wifi.find((c) => c.value === "paid")?.locked).toBe("From 2008");
    expect(e.loyalty.find((c) => c.value === "basic")?.locked).toBeNull();
    expect(eraChoices(1990).cards).toBeNull();
    expect(e.cards).toMatch(/1987/);
  });

  it("lists card rows: locked without a programme, offers with one, the deal once signed", () => {
    let s = game();
    expect(cardRows(s).every((r) => r.state === "locked")).toBe(true);
    s = apply(s, { kind: "setLoyalty", tier: "basic" });
    const rows = cardRows(s);
    expect(rows.map((r) => r.state)).toEqual(["offers", "offers", "offers"]);
    const first = rows[0]!;
    if (first.state !== "offers") throw new Error("expected offers");
    s = apply(s, { kind: "signCardDeal", product: first.product, bank: first.offers[0]!.bank });
    expect(cardRows(s)[0]).toMatchObject({ state: "deal", deal: { bank: first.offers[0]!.bank } });
  });

  it("lists the hubs for lounges", () => {
    const s = apply(game(), { kind: "setLounge", airportId: "LAX", open: true });
    expect(loungeRows(s)).toContainEqual({ id: "LAX", open: true });
  });

  it("compares the loyalty tiers on today's network, and blocks closing while a card deal runs", () => {
    let s = game();
    const t0 = performance.now();
    const cols = loyaltyColumns(s);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(3000);
    expect(cols.map((c) => c.tier)).toEqual(["none", "basic", "elite"]);
    expect(cols[0]).toMatchObject({ current: true, switching: null, cost30: 0 });
    expect(cols[0]!.preview.weekly.passengers).toBe(0);
    expect(cols[2]!.preview.weekly.passengers).toBeGreaterThan(cols[1]!.preview.weekly.passengers);
    expect(cols[2]!.cost30).toBeGreaterThan(cols[1]!.cost30);
    expect(cols[1]!.example).toMatch(/^[A-Z]{3}-[A-Z]{3}$/);
    // Tier over tier: Miles over None is Miles' own column (None is current); elite over Miles is the difference of the two.
    const steps = loyaltySteps(cols);
    expect(steps[0]).toBeNull();
    expect(steps[1]).toMatchObject({ from: "none" });
    expect(steps[1]!.profit30).toBeCloseTo(cols[1]!.preview.profit30, 6);
    expect(steps[2]!.from).toBe("basic");
    expect(steps[2]!.profit30).toBeCloseTo(cols[2]!.preview.profit30 - cols[1]!.preview.profit30, 6);
    expect(steps[2]!.passengers).toBeCloseTo(cols[2]!.preview.weekly.passengers - cols[1]!.preview.weekly.passengers, 6);
    s = apply(s, { kind: "setLoyalty", tier: "basic" });
    const row = cardRows(s)[0]!;
    if (row.state !== "offers") throw new Error("expected offers");
    s = apply(s, { kind: "signCardDeal", product: row.product, bank: row.offers[0]!.bank });
    const after = loyaltyColumns(s);
    expect(after[0]!.locked).toBe("End card deals first");
    expect(after[2]!.switching).toMatch(/rises 25%/);
    // The programme's cost in the comparison is the same line the daily step books.
    const booked = runDays(s, 1).amenities!.ledger!.at(-1)!.loyalty;
    expect(after[1]!.preview.dailyLoyalty.current / booked).toBeCloseTo(1, 2);
  });

  it("states who responds in the model's terms: hub routes several times as much, scaled by network size", () => {
    const r = loyaltyReach(5);
    expect(r.hubTimes.basic).toBeGreaterThan(2);
    expect(r.hubTimes.elite).toBeGreaterThan(r.hubTimes.basic);
    expect(r.strength).toBeCloseTo(0.3, 9); // 5 of 25 routes is under the floor
    expect(loyaltyReach(15).strength).toBeCloseTo(0.6, 9);
    expect(loyaltyReach(60).strength).toBe(1);
  });
});
