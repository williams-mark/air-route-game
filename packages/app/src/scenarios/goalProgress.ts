import { campaignOf, countedRoutes, dayToDate, DEAL_PARAMS, routeProfitWeeks, type SimState } from "@arg/sim";
import type { ScenarioGoal } from "./catalog";
import { fleetBand } from "../rivals/helpers";

/** A route's weekly profit as the Routes table shows it. */
export interface RouteProfit { name: string; weeklyProfit: number; route?: { id: string } }

/**
 * Where the player stands against the scenario goal during the run (deep dive #10), and what the routes kept only for the count cost (#11).
 * `status` is "met" when the goal would be met if the campaign ended today, "behind" when not, "open" when it cannot be judged yet.
 */
export interface GoalProgress {
  status: "met" | "behind" | "open";
  /** One sentence: where the player stands. */
  standing: string;
  /** Optional second sentence: the leader, or the years still to come. */
  detail?: string;
  /** Route goals only: losing routes, their weekly loss, and the rank without them. */
  weakRoutes?: { count: number; weeklyLossUsd: number; rankWithout: number; names: string[] };
  /** Acquired routes that do not count yet. */
  pendingAcquired: number;
}

const rankOf = (mine: number, others: number[]) => 1 + others.filter((n) => n > mine).length;
/** "A", "A and B", or "A and 3 others": every rival tied at the top. */
const names = (xs: string[]) => (xs.length <= 2 ? xs.join(" and ") : `${xs[0]} and ${xs.length - 1} others`);
const money = (usd: number) => `$${(Math.abs(usd) / 1e6).toFixed(1)}M`;

export function goalProgress(sim: SimState, goal: ScenarioGoal, startCashUsd: number, routes: readonly RouteProfit[]): GoalProgress {
  const active = (sim.rivals?.airlines ?? []).filter((r) => r.status === "active");
  const counted = countedRoutes(sim);
  const pendingAcquired = sim.world.routes.length - counted;
  // Acquired routes still inside their wait do not count, so dropping one cannot change the rank.
  const wait = DEAL_PARAMS.acquiredCountWeeks * 7;
  const acquired = sim.deals?.acquiredRoutes ?? {};
  const pendingIds = new Set(Object.entries(acquired).filter(([, d]) => sim.world.day - d < wait).map(([id]) => id));
  switch (goal.kind) {
    case "fleetRank": {
      const mine = sim.world.fleet.filter((a) => a.status !== "delivery").length;
      const rank = rankOf(mine, active.map((r) => r.fleet.length));
      const top = Math.max(0, ...active.map((r) => r.fleet.length));
      const leaders = active.filter((r) => r.fleet.length === top).map((r) => r.name);
      return {
        status: rank <= goal.rank ? "met" : "behind",
        standing: `Your fleet of ${mine} ranks ${rank} of ${active.length + 1}; the goal is ${goal.rank === 1 ? "first" : `top ${goal.rank}`}.`,
        // Rival fleets in the same bands as Competitors, which never shows an exact count.
        ...(leaders.length && top > mine ? { detail: `${names(leaders)} ${leaders.length === 1 ? "leads" : "lead"} with ${fleetBand(top)} aircraft.` } : {}),
        pendingAcquired,
      };
    }
    case "routeRank": {
      const others = active.map((r) => r.routes.length);
      const rank = rankOf(counted, others);
      const top = Math.max(0, ...active.map((r) => r.routes.length));
      const leaders = active.filter((r) => r.routes.length === top).map((r) => r.name);
      const losing = routes.filter((r) => r.weeklyProfit < 0);
      const losingCounted = losing.filter((r) => !r.route || !pendingIds.has(r.route.id)).length;
      const waitNote = pendingAcquired > 0 ? ` (${pendingAcquired} acquired ${pendingAcquired === 1 ? "waits" : "wait"} ${DEAL_PARAMS.acquiredCountWeeks} weeks)` : "";
      return {
        status: rank <= goal.rank ? "met" : "behind",
        standing: `${counted} of your routes count${waitNote}, rank ${rank} of ${active.length + 1}; the goal is ${goal.rank === 1 ? "first" : `top ${goal.rank}`}.`,
        ...(leaders.length && top >= counted ? { detail: `${names(leaders)} ${leaders.length === 1 ? "flies" : "fly"} ${top}.` } : {}),
        ...(losing.length ? {
          weakRoutes: {
            count: losing.length,
            weeklyLossUsd: losing.reduce((s, r) => s + r.weeklyProfit, 0),
            rankWithout: rankOf(counted - losingCounted, others),
            names: losing.map((r) => r.name),
          },
        } : {}),
        pendingAcquired,
      };
    }
    case "cashMultiple": {
      const target = goal.multiple * startCashUsd;
      const cash = sim.world.cash;
      return {
        status: cash >= target ? "met" : "behind",
        standing: `Cash ${money(cash)} of the ${money(target)} target (${goal.multiple}x the starting ${money(startCashUsd)}).`,
        pendingAcquired,
      };
    }
    case "sustainedRoutes": {
      // Streaks are weekly checks of each counted route's profit (RouteReport.profitWeeks); a losing week starts it again.
      const streaks = routeProfitWeeks(sim);
      const done = streaks.filter((w) => w >= goal.weeks).length;
      const building = streaks.filter((w) => w > 0 && w < goal.weeks);
      const losing = routes.filter((r) => r.weeklyProfit < 0).length;
      const waitNote = pendingAcquired > 0 ? ` (${pendingAcquired} acquired ${pendingAcquired === 1 ? "waits" : "wait"} ${DEAL_PARAMS.acquiredCountWeeks} weeks)` : "";
      const parts = [
        building.length ? `${building.length}${done ? " more" : ""} ${building.length === 1 ? "is" : "are"} on the way, the closest at ${building[0]} of ${goal.weeks} weeks` : "",
        losing ? `${losing} ${losing === 1 ? "route is" : "routes are"} losing money and start${losing === 1 ? "s" : ""} again from zero` : "",
      ].filter(Boolean);
      return {
        status: done >= goal.routes ? "met" : "behind",
        standing: `${done} of your routes have made money ${goal.weeks} weeks running${waitNote}; the goal is ${goal.routes}.`,
        ...(parts.length ? { detail: `${parts.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()) } : {}),
        pendingAcquired,
      };
    }
    case "profitableYears": {
      const c = campaignOf(sim);
      if (!c?.endDay) return { status: "open", standing: "This game has no end date, so the final years are not set.", pendingAcquired };
      const endYear = dayToDate(c.endDay).year;
      const thisYear = dayToDate(sim.world.day).year;
      const window = Array.from({ length: goal.years }, (_, i) => endYear - goal.years + i);
      const done = window.filter((y) => y < thisYear);
      const lost = done.filter((y) => (c.profitByYear[String(y)] ?? 0) <= 0);
      const toDate = c.profitByYear[String(thisYear)] ?? 0;
      const inWindow = window.includes(thisYear);
      const standing = lost.length
        ? `${lost.join(" and ")} lost money, so the goal can no longer be met.`
        : done.length
          ? `${done.length} of the ${goal.years} counted years done, all profitable.`
          : `The counted years are ${window[0]}–${window.at(-1)}; none has started yet.`;
      return {
        status: lost.length ? "behind" : done.length === goal.years ? "met" : "open",
        standing,
        ...(inWindow && !lost.length ? { detail: `${thisYear} so far: ${toDate < 0 ? "−" : "+"}${money(toDate)}.` } : {}),
        pendingAcquired,
      };
    }
  }
}
