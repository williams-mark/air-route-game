import { campaignOf, countedRoutes, dayToDate, DEAL_PARAMS, type SimState } from "@arg/sim";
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
      // Streaks are weekly checks of each counted route's profit (RouteReport.profitWeeks); a week at or below zero resets it.
      // Read from the sim's own reports, so acquired routes still in their wait are left out here as in the goal check.
      const rows = sim.world.routes.filter((r) => !pendingIds.has(r.id)).map((r) => {
        const rep = sim.routeReports[r.id];
        return { name: `${r.origin}-${r.destination}`, weeks: rep?.profitWeeks ?? 0, losing: !!rep && rep.evaluation.profit <= 0 };
      });
      const done = rows.filter((r) => r.weeks >= goal.weeks).length;
      const building = rows.filter((r) => !r.losing && r.weeks > 0 && r.weeks < goal.weeks).sort((x, y) => y.weeks - x.weeks);
      const starting = rows.filter((r) => !r.losing && r.weeks === 0);
      const losing = rows.filter((r) => r.losing && r.weeks < goal.weeks);
      const losingDone = rows.filter((r) => r.losing && r.weeks >= goal.weeks).length;
      const parts: string[] = [];
      if (building.length) {
        const top = building[0]!;
        parts.push(building.length === 1
          ? `${top.name} is building a streak, at ${top.weeks} of ${goal.weeks} weeks.`
          : `${building.length}${done ? " more" : ""} routes are building streaks; the closest, ${top.name}, is at ${top.weeks} of ${goal.weeks} weeks.`);
      }
      if (starting.length) parts.push(starting.length === 1 ? `${starting[0]!.name} starts counting at the next weekly check.` : `${starting.length} routes start counting at the next weekly check.`);
      if (losing.length === 1) {
        const l = losing[0]!;
        parts.push(l.weeks > 0
          ? `${l.name} is losing money; if it still is at the next weekly check, its ${l.weeks}-week streak restarts.`
          : `${l.name} is losing money; its streak starts once it makes money at a weekly check.`);
      } else if (losing.length > 1) {
        parts.push(`${losing.length} routes are losing money; none counts until it makes money at a weekly check, and any streak it has restarts.`);
      }
      if (losingDone) parts.push(`${losingDone === 1 ? "1 finished route is" : `${losingDone} finished routes are`} losing money today and would drop out if still losing at the next weekly check.`);
      // Acquired routes keep their streaks during the wait, so they can join already complete.
      const reachable = done + building.length + starting.length + pendingAcquired;
      if (done < goal.routes && reachable < goal.routes) {
        parts.push(`Even with every streak finished you would have ${reachable}: open routes or fix losing ones.`);
      }
      if (pendingAcquired > 0) parts.push(`${pendingAcquired} acquired ${pendingAcquired === 1 ? "route joins" : "routes join"} the count after ${DEAL_PARAMS.acquiredCountWeeks} weeks under you.`);
      return {
        status: done >= goal.routes ? "met" : "behind",
        standing: `${done === 1 ? "1 route has" : `${done} routes have`} made money ${goal.weeks} weeks running; you need ${goal.routes}.`,
        ...(parts.length ? { detail: parts.join(" ") } : {}),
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
