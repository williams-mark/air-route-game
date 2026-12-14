import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { makeSave, parseSave, runDays, startingScenario, type SimState } from "../index";
import { FUEL_REVIEW_COOLDOWN_DAYS, FUEL_SHOCK_RISE, fuelShockRise, stepRivals } from "./index";
import { jan1Day } from "../time/calendar";

/** First week-aligned day on or after `from` when the seeded fuel price is in a shock. */
function shockDay(seed: number, from: number): number {
  for (let d = Math.ceil(from / 7) * 7; d < from + 3000; d += 7) if (fuelShockRise(d, seed) >= FUEL_SHOCK_RISE) return d;
  throw new Error("no shock found");
}

describe("rival fuel-shock reviews", () => {
  const s0: SimState = runDays(startingScenario(airports, aircraftTypes, 2015, { rivalField: "world" }), 14);
  const seed = s0.world.seed;
  const calm = s0.world.day - (s0.world.day % 7);

  it("the 2022 spike is a shock on the sourced path; early 2015 is not", () => {
    expect(fuelShockRise(calm, seed)).toBeLessThan(FUEL_SHOCK_RISE);
    const d = shockDay(seed, jan1Day(2021) + 300);
    expect(d).toBeLessThan(jan1Day(2022) + 200);
  });

  it("calm fuel: nobody holds a fuel review", () => {
    const s = stepRivals(s0, calm);
    expect(s.rivals!.airlines.some((a) => a.fuelReviewUntil !== undefined)).toBe(false);
  });

  it("a shock brings every active airline's review forward once, and the cooldown holds", () => {
    const d = shockDay(seed, jan1Day(2021) + 300);
    const s1 = stepRivals(s0, d);
    const active = s1.rivals!.airlines.filter((a) => a.status === "active");
    const reviewed = active.filter((a) => a.fuelReviewUntil === d + FUEL_REVIEW_COOLDOWN_DAYS);
    // Everyone except the airlines whose own decision week it was.
    expect(reviewed.length).toBeGreaterThan(active.length * 0.8);
    for (const a of active) if (a.lastDecisionDay !== d) expect(a.fuelReviewUntil).toBe(d + FUEL_REVIEW_COOLDOWN_DAYS);
    // A week later the shock may persist, but nobody reviews again inside the cooldown.
    const s2 = stepRivals(s1, d + 7);
    for (const a of s2.rivals!.airlines) {
      const before = s1.rivals!.airlines.find((x) => x.id === a.id)?.fuelReviewUntil;
      if (before !== undefined) expect(a.fuelReviewUntil).toBe(before);
    }
  });

  it("cuts made in the review say why, and the review date survives a save", () => {
    const d = shockDay(seed, jan1Day(2021) + 300);
    const s1 = stepRivals(s0, d);
    const fresh = s1.rivals!.news.filter((n) => n.day === d);
    const why = fresh.filter((n) => n.text.includes("as fuel climbs"));
    expect(why.length).toBeGreaterThan(0);
    for (const n of why) expect(n.text).toMatch(/cuts|withdraws|cutting back/);
    const back = parseSave(JSON.stringify(makeSave(s1, { appVersion: "t", savedAt: "x" })));
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.save.state.rivals!.airlines.map((a) => a.fuelReviewUntil)).toEqual(s1.rivals!.airlines.map((a) => a.fuelReviewUntil));
  });
});
