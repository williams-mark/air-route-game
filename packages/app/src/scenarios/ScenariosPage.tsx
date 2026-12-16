import { useState } from "react";
import { aircraftImageUrl } from "../aircraft/images";
import { goalText, SCENARIOS, type Scenario } from "./catalog";
import "./scenarios.css";

const DIFF = { easy: "Easy", medium: "Medium", hard: "Hard" } as const;

/**
 * Scenarios page inside the start screen: picture cards (title, year, hub, difficulty), and for the chosen one its brief, its goal and
 * a Start button. Only the chosen card's two sentences are shown, to keep to the screen's text budget.
 */
export function ScenariosPage({ onBack, onStart }: { onBack: () => void; onStart: (s: Scenario) => void }) {
  const [pick, setPick] = useState<Scenario>(SCENARIOS[0]!);
  return (
    <div className="scenarios">
      <div className="scn-head">
        <button type="button" className="scn-back" onClick={onBack}>Back</button>
        <h1>Scenarios</h1>
      </div>
      <div className="scn-grid" role="radiogroup" aria-label="Scenario">
        {SCENARIOS.map((s) => {
          const img = aircraftImageUrl(s.picture);
          return (
            <button key={s.id} type="button" role="radio" aria-checked={pick.id === s.id} className="scn-card" data-testid={`scenario-${s.id}`} onClick={() => setPick(s)}>
              <span className="scn-pic">{img && <img src={img} alt="" loading="lazy" />}</span>
              <strong>{s.title}</strong>
              <span className="scn-meta">{s.year} {"·"} {s.hub} {"·"} {s.campaignYears} {s.campaignYears === 1 ? "year" : "years"}</span>
              <span className={`scn-meta scn-diff scn-${s.difficulty}`}>{DIFF[s.difficulty]}</span>
            </button>
          );
        })}
      </div>
      <div className="scn-detail" aria-live="polite">
        <div>
          <p className="scn-airline">{pick.airline}</p>
          <p className="scn-brief">{pick.brief}</p>
          <p className="scn-goal"><span className="scn-goal-tag">Goal by {pick.year + pick.campaignYears}</span> {goalText(pick.goal)}</p>
        </div>
        <button type="button" className="primary scn-start" onClick={() => onStart(pick)}>Start</button>
      </div>
    </div>
  );
}
