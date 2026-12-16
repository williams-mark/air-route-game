import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { fuelExposure, fuelSeedOf, fuelShockFactor, makeSave, marketJetAPriceUsdPerGallon, parseSave, runDays, startingScenario } from "../index";

describe("authored fuel shocks (scenarios)", () => {
  it("leave a game without shocks on the plain seed, so every existing world prices exactly as before", () => {
    const s = startingScenario(airports, aircraftTypes, 2015);
    expect(fuelSeedOf(s)).toBe(s.world.seed);
    expect(s.params.fuelShocks).toBeUndefined();
  });

  it("raise the price from their day and unwind it week by week", () => {
    const shocks = [{ day: 100, size: 0.3 }];
    expect(fuelShockFactor(shocks, 99)).toBe(1);
    expect(fuelShockFactor(shocks, 100)).toBeCloseTo(1.3, 12);
    expect(fuelShockFactor(shocks, 100 + 52 * 7)).toBeLessThan(1.3);
    expect(fuelShockFactor(shocks, 100 + 52 * 7)).toBeGreaterThan(1);
    expect(fuelShockFactor([{ day: 100, size: 0.3, phi: 0 }], 107)).toBe(1);
  });

  it("reach the scenario's quote, the player's bill and the rivals through one source", () => {
    const plain = startingScenario(airports, aircraftTypes, 2015);
    const shocked = startingScenario(airports, aircraftTypes, 2015, { fuelShocks: [{ afterDays: 7, size: 0.4 }] });
    const day = shocked.world.day + 7;
    expect(shocked.params.fuelShocks).toEqual([{ day, size: 0.4 }]);
    expect(marketJetAPriceUsdPerGallon(day, fuelSeedOf(shocked)) / marketJetAPriceUsdPerGallon(day, plain.world.seed)).toBeCloseTo(1.4, 9);
    // A week in, the Finance quote and the daily ledger both carry it.
    const a = runDays(plain, 8), b = runDays(shocked, 8);
    expect(fuelExposure(b)!.priceUsdPerGallon / fuelExposure(a)!.priceUsdPerGallon).toBeCloseTo(1.4 * Math.pow(0.97, 1 / 7), 2);
    expect(b.snapshots.at(-1)!.costs).toBeGreaterThan(a.snapshots.at(-1)!.costs);
    // It survives a save (params are part of the state).
    expect(JSON.parse(JSON.stringify(b)).params.fuelShocks).toEqual(shocked.params.fuelShocks);
  });

  it("load back from a save, and a damaged list is refused", () => {
    const s = startingScenario(airports, aircraftTypes, 2015, { fuelShocks: [{ afterDays: 30, size: 0.25, phi: 0.9 }] });
    const save = makeSave(s, { appVersion: "t", savedAt: "x" });
    const back = parseSave(JSON.stringify(save));
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.save.state.params.fuelShocks).toEqual(s.params.fuelShocks);
    const bad = JSON.parse(JSON.stringify(save));
    bad.state.params.fuelShocks = [{ day: "soon", size: 0.25 }];
    expect(parseSave(JSON.stringify(bad))).toMatchObject({ ok: false });
  });
});
