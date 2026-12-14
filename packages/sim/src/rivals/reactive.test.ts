import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { makeSave, parseSave, runDays, startingScenario, type SimState } from "../index";
import { marketKey, REACT_COOLDOWN_DAYS } from "./index";

// Rivals react within the week when the player cuts a market by a quarter or more, or leaves it (deep dive on 8d01b88).
const start = () => runDays(startingScenario(airports, aircraftTypes, 2015, { rivalField: "world" }), 14);
const keyOf = (r: { origin: string; destination: string }) => marketKey(r.origin, r.destination);
const setFreq = (s: SimState, id: string, f: number): SimState => ({ ...s, world: { ...s.world, routes: s.world.routes.map((r) => (r.id === id ? { ...r, weeklyFrequency: f } : r)) } });
const drop = (s: SimState, id: string): SimState => ({ ...s, world: { ...s.world, routes: s.world.routes.filter((r) => r.id !== id) } });
const rivalFreq = (s: SimState, k: string) => s.rivals!.airlines.reduce((n, a) => n + a.routes.filter((r) => keyOf(r) === k).reduce((m, r) => m + r.frequency, 0), 0);

describe("reactive rival reviews", () => {
  const s0 = start();
  // A starting market with a rival incumbent (every starting market has one: passiveStart.test.ts).
  const route = s0.world.routes.find((r) => rivalFreq(s0, keyOf(r)) > 0 && r.weeklyFrequency >= 4)!;
  const k = keyOf(route);

  it("remembers the player's frequencies at each weekly step", () => {
    expect(route).toBeDefined();
    expect(s0.rivals!.playerFreq?.[k]).toBe(route.weeklyFrequency);
  });

  it("a cut of half the flights brings an incumbent's response within a week, with the cause in the news and a notice", () => {
    const s1 = runDays(setFreq(s0, route.id, Math.floor(route.weeklyFrequency / 2)), 7);
    const news = s1.rivals!.news.filter((n) => n.day >= s0.world.day && /after you cut your service/.test(n.text));
    expect(news.length).toBeGreaterThan(0);
    expect(news[0]!.text).toMatch(new RegExp(`${route.origin}-${route.destination}|${route.destination}-${route.origin}`));
    expect(s1.pendingEvents.some((e) => e.kind === "notice" && /after you cut your service/.test(e.text))).toBe(true);
    const reacted = s1.rivals!.airlines.find((a) => (a.reactedUntil?.[k] ?? -Infinity) >= s0.world.day)!;
    expect(reacted).toBeDefined();
    // A frequency rise now, or an order for the aircraft to make it.
    expect(rivalFreq(s1, k) > rivalFreq(s0, k) || (reacted.orders ?? []).length > (s0.rivals!.airlines.find((a) => a.id === reacted.id)!.orders ?? []).length).toBe(true);

    // Cooldown: a second cut a week later does not move the same airline again.
    const s2 = runDays(setFreq(s1, route.id, 1), 7);
    const again = s2.rivals!.news.filter((n) => n.day >= s1.world.day && n.rivalId === reacted.id && /after you cut your service/.test(n.text));
    expect(again).toHaveLength(0);
    expect(reacted.reactedUntil![k]).toBeLessThanOrEqual(s1.world.day + REACT_COOLDOWN_DAYS);
  }, 60_000);

  it("a small trim does not trigger a review", () => {
    const s1 = runDays(setFreq(s0, route.id, route.weeklyFrequency - 1), 7);
    if (route.weeklyFrequency - 1 > route.weeklyFrequency * 0.75) {
      expect(s1.rivals!.news.some((n) => n.day >= s0.world.day && /after you (cut your service|left the route)/.test(n.text))).toBe(false);
    }
  }, 60_000);

  it("leaving a market is announced to the player even though they no longer fly it", () => {
    const s1 = runDays(drop(s0, route.id), 7);
    expect(s1.pendingEvents.some((e) => e.kind === "notice" && /after you left the route/.test(e.text))).toBe(true);
  }, 60_000);

  it("a save and reload mid-game continues exactly as the uninterrupted run", () => {
    const cut = setFreq(s0, route.id, Math.floor(route.weeklyFrequency / 2));
    const straight = runDays(cut, 35);
    const mid = runDays(cut, 12);
    const back = parseSave(JSON.stringify(makeSave(mid, { appVersion: "t", savedAt: "x" })));
    expect(back.ok).toBe(true);
    const resumed = runDays((back as { ok: true; save: { state: SimState } }).save.state, 23);
    expect(JSON.stringify(resumed.rivals)).toBe(JSON.stringify(straight.rivals));
    expect(resumed.world.cash).toBe(straight.world.cash);
  }, 120_000);
});
