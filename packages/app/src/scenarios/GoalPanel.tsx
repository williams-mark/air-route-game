import { campaignOf, DIFFICULTY } from "@arg/sim";
import { Modal } from "../shell/Modal";
import { bridge, useSim } from "../sim/useSim";
import { formatDate, formatMoney } from "../sim/format";
import { useRouteSummaries } from "../routes/useRoutes";
import { goalText, scenarioById } from "./catalog";
import { ACQUIRED_COUNT_WEEKS, goalProgress } from "./goalProgress";

const STATUS_TEXT = { met: "On target", behind: "Behind", open: "Not decided yet" } as const;

/** The goal and where the player stands, opened from the Game menu (deep dive #10, #11). */
export function GoalPanel({ onClose }: { onClose: () => void }) {
  const view = useSim();
  const routes = useRouteSummaries();
  const sim = bridge.getSim?.() ?? null;
  const c = sim ? campaignOf(sim) : null;
  const scenario = scenarioById(view.scenario);
  const p = sim && scenario ? goalProgress(sim, scenario.goal, DIFFICULTY[scenario.difficulty].startingCashUsd, routes) : null;
  const daysLeft = sim && c?.endDay != null ? c.endDay - sim.world.day : null;

  return (
    <Modal label="Goal" className="dialog goal-panel" initialFocus="h2" onClose={onClose}>
      <div className="dialog-head"><h2 tabIndex={-1}>{scenario ? `${scenario.title}: the goal` : "Campaign"}</h2></div>
      <div className="goal-body">
      <p data-testid="goal-target">
        {scenario ? <strong>{goalText(scenario.goal)}</strong> : "No scenario goal: the review grades how much the company is worth against the start."}
        {c?.endDay != null && daysLeft !== null ? ` The campaign ends ${formatDate(c.endDay)}, ${daysLeft > 120 ? `${(daysLeft / 365.25).toFixed(1)} years` : `${daysLeft} days`} from now.` : " This game has no end date."}
      </p>
      {p && (
        <section className={`goal-status goal-${p.status}`} data-testid="goal-status">
          <span className="goal-badge">{STATUS_TEXT[p.status]}</span>
          <p>{p.standing}{p.detail ? ` ${p.detail}` : ""}</p>
        </section>
      )}
      {p?.weakRoutes && (
        <section className="goal-weak" data-testid="goal-weak">
          <h2>Losing routes and the count</h2>
          <p>
            {p.weakRoutes.count} {p.weakRoutes.count === 1 ? "route loses" : "routes lose"} {formatMoney(-p.weakRoutes.weeklyLossUsd)} a week together; without {p.weakRoutes.count === 1 ? "it" : "them"} you would rank {p.weakRoutes.rankWithout}.
          </p>
          <p className="hint">{p.weakRoutes.names.slice(0, 6).join(", ")}{p.weakRoutes.names.length > 6 ? ` and ${p.weakRoutes.names.length - 6} more` : ""}</p>
        </section>
      )}
      {p && p.pendingAcquired > 0 && (
        <p className="hint" data-testid="goal-pending">{p.pendingAcquired} acquired {p.pendingAcquired === 1 ? "route counts" : "routes count"} once {p.pendingAcquired === 1 ? "it has" : "they have"} flown {ACQUIRED_COUNT_WEEKS} weeks under your name.</p>
      )}
      <div className="goal-actions"><button onClick={onClose}>Close</button></div>
      </div>
    </Modal>
  );
}
