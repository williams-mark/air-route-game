import { describe, expect, it } from "vitest";
import { aircraftTypes, airports } from "@arg/data";
import { startingScenario, type SimState } from "@arg/sim";
import { goalProgress } from "./goalProgress";

describe("goal progress during the run", () => {
  const s: SimState = startingScenario(airports, aircraftTypes, 2015, { rivalField: "world", campaignYears: 5 });
  const active = s.rivals!.airlines.filter((r) => r.status === "active");

  it("route rank: counts the player's routes against the active rivals and prices the losing ones", () => {
    const routes = s.world.routes.map((r, i) => ({ name: `${r.origin}-${r.destination}`, weeklyProfit: i === 0 ? -50_000 : 20_000 }));
    const p = goalProgress(s, { kind: "routeRank", rank: 1 }, 150e6, routes);
    const rank = 1 + active.filter((r) => r.routes.length > s.world.routes.length).length;
    expect(p.standing).toContain(`rank ${rank} of ${active.length + 1}`);
    expect(p.status).toBe(rank <= 1 ? "met" : "behind");
    expect(p.weakRoutes).toEqual({
      count: 1, weeklyLossUsd: -50_000, names: [routes[0]!.name],
      rankWithout: 1 + active.filter((r) => r.routes.length > s.world.routes.length - 1).length,
    });
    expect(goalProgress(s, { kind: "routeRank", rank: 99 }, 150e6, routes).status).toBe("met");
  });

  it("an acquired route still in its wait does not count, so dropping it leaves the rank alone; tied leaders are all named", () => {
    const [a, b] = s.world.routes;
    const st: SimState = { ...s, deals: { ...(s.deals ?? { active: null, log: [], integration: null }), acquiredRoutes: { [a!.id]: s.world.day } } as SimState["deals"] };
    const routes = [{ name: "A", weeklyProfit: -10_000, route: { id: a!.id } }, { name: "B", weeklyProfit: -10_000, route: { id: b!.id } }];
    const p = goalProgress(st, { kind: "routeRank", rank: 1 }, 150e6, routes);
    const counted = s.world.routes.length - 1;
    expect(p.standing).toContain(`${counted} of your routes count (1 acquired waits`);
    // Two routes lose money, but only B counts: the rank without them drops one route, not two.
    expect(p.weakRoutes).toMatchObject({ count: 2, rankWithout: 1 + active.filter((r) => r.routes.length > counted - 1).length });
    const top = Math.max(...active.map((r) => r.routes.length));
    const tied = active.filter((r) => r.routes.length === top);
    if (top >= counted) expect(p.detail).toBe(`${tied.length <= 2 ? tied.map((r) => r.name).join(" and ") : `${tied[0]!.name} and ${tied.length - 1} others`} ${tied.length === 1 ? "flies" : "fly"} ${top}.`);
  });

  it("sustained routes: counts routes whose weekly-profit streak reached the target, and says what is close or broken", () => {
    const ids = s.world.routes.map((r) => r.id);
    const names = s.world.routes.map((r) => `${r.origin}-${r.destination}`);
    const weeks = [12, 15, 5, 3];
    // A fresh start has no reports yet: stub the two fields the panel reads.
    const reports = Object.fromEntries(ids.map((id, i) => [id, { profitWeeks: weeks[i] ?? 0, evaluation: { profit: i === 3 ? 0 : 1000 } }])) as unknown as SimState["routeReports"];
    const st: SimState = { ...s, routeReports: reports };
    const p = goalProgress(st, { kind: "sustainedRoutes", routes: 3, weeks: 12 }, 150e6, []);
    expect(p.status).toBe("behind");
    expect(p.standing).toBe("2 routes have made money 12 weeks running; you need 3.");
    // Route 4 has a streak but loses money today: it is named as losing, not as building.
    const fresh = ids.length - 4;
    const startText = fresh === 0 ? "" : fresh === 1 ? ` ${names[4]} starts counting at the next weekly check.` : ` ${fresh} routes start counting at the next weekly check.`;
    expect(p.detail).toBe(`${names[2]} is building a streak, at 5 of 12 weeks.${startText} ${names[3]} is losing money; if it still is at the next weekly check, its 3-week streak restarts.`);
    expect(goalProgress(st, { kind: "sustainedRoutes", routes: 2, weeks: 12 }, 150e6, []).status).toBe("met");
    const far = goalProgress(st, { kind: "sustainedRoutes", routes: 8, weeks: 12 }, 150e6, []);
    expect(far.detail).toContain(`Even with every streak finished you would have ${3 + fresh}: open routes or fix losing ones.`);
    // A losing route with no streak has nothing to restart; a finished route losing today is at risk of dropping out.
    const zero = { ...reports, [ids[3]!]: { profitWeeks: 0, evaluation: { profit: -5 } }, [ids[1]!]: { profitWeeks: 15, evaluation: { profit: -5 } } } as unknown as SimState["routeReports"];
    const pz = goalProgress({ ...st, routeReports: zero }, { kind: "sustainedRoutes", routes: 3, weeks: 12 }, 150e6, []);
    expect(pz.detail).toContain(`${names[3]} is losing money; its streak starts once it makes money at a weekly check.`);
    expect(pz.detail).toContain("1 finished route is losing money today and would drop out if still losing at the next weekly check.");
    // An acquired route in its wait is left out of every count.
    const acq: SimState = { ...st, deals: { ...(s.deals ?? { active: null, log: [], integration: null }), acquiredRoutes: { [ids[0]!]: s.world.day } } as SimState["deals"] };
    const pa = goalProgress(acq, { kind: "sustainedRoutes", routes: 3, weeks: 12 }, 150e6, []);
    expect(pa.standing).toBe("1 route has made money 12 weeks running; you need 3.");
    expect(pa.detail).toContain("1 acquired route joins the count after 12 weeks under you.");
    // It keeps its streak while it waits, so it counts toward what is still reachable.
    const pfar = goalProgress(acq, { kind: "sustainedRoutes", routes: 8, weeks: 12 }, 150e6, []);
    expect(pfar.detail).toContain(`would have ${3 + fresh}:`);
  });

  it("fleet rank and cash multiple read today's state", () => {
    expect(goalProgress(s, { kind: "fleetRank", rank: 999 }, 150e6, []).status).toBe("met");
    const cash = goalProgress(s, { kind: "cashMultiple", multiple: 2 }, s.world.cash, []);
    expect(cash.status).toBe("behind");
    expect(goalProgress(s, { kind: "cashMultiple", multiple: 1 }, s.world.cash, []).status).toBe("met");
    expect(cash.standing).toContain("2x");
  });

  it("profitable years: open before the window, behind once a counted year lost money, met when all are done and profitable", () => {
    const g = { kind: "profitableYears", years: 2 } as const;
    expect(goalProgress(s, g, 150e6, []).status).toBe("open");
    const c = s.campaign!;
    const at = (day: number, profit: Record<string, number>): SimState => ({ ...s, world: { ...s.world, day }, campaign: { ...c, profitByYear: profit } });
    // Campaign 2015-2019: the counted years are 2018 and 2019.
    const d2019 = c.endDay! - 200, d2020 = c.endDay!;
    expect(goalProgress(at(d2019, { 2018: -1 }), g, 150e6, []).status).toBe("behind");
    const midway = goalProgress(at(d2019, { 2018: 5e6, 2019: 1e6 }), g, 150e6, []);
    expect(midway.status).toBe("open");
    expect(midway.detail).toContain("2019 so far");
    expect(goalProgress(at(d2020, { 2018: 5e6, 2019: 1e6 }), g, 150e6, []).status).toBe("met");
  });
});
