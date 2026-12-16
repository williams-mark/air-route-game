import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { freshStart } from "../shell/freshStart";
import { aircraftTypes, airports } from "@arg/data";
import { DIFFICULTY, earliestStartYear, hubCandidates, startFleetError, startYearError, STARTING_AIRLINE } from "@arg/sim";
import { StartFleet, prunePicks, type FleetPick } from "./StartFleet";
import { countryName } from "../routes/geoNames";
import { hubsByContinent, START_HUB_COUNT } from "./startHubs";
import { StartHubMap } from "./StartHubMap";
import { ScenariosPage } from "../scenarios/ScenariosPage";
import { goalText, type Scenario } from "../scenarios/catalog";
import { bridge } from "../sim/useSim";
import { formatDate, formatMoney } from "../sim/format";
import { useUi } from "../store";
import { useToasts } from "../routes/store";
import { exportToFile, importFromFile, latestSlot, loadFromSlot, parseSeed, QUICK_SLOT_KEY, rememberQuickSlot, saveToSlot, slotName, type Outcome } from "./saves";
import { ALL_SLOTS, getStore, MANUAL_SLOTS, type SlotId, type SlotMeta } from "./store";
import { Modal } from "../shell/Modal";
import { initialTutorial, TUTORIAL_FLEET, TUTORIAL_HUB, TUTORIAL_SEED, TUTORIAL_YEAR } from "../tutorial/script";
import { jan1Day } from "@arg/sim";
import "../tutorial/tutorial.css";
import "./save.css";

/** Starting cash by difficulty (sim rivals/config.ts DIFFICULTY). */
const DIFFICULTY_CASH = { easy: DIFFICULTY.easy.startingCashUsd, medium: DIFFICULTY.medium.startingCashUsd, hard: DIFFICULTY.hard.startingCashUsd } as const;

/** What each difficulty changes (sim rivals/config.ts DIFFICULTY). */
const DIFFICULTY_HINT: Record<"easy" | "medium" | "hard", string> = {
  easy: "$250M to start. 35 competing airlines that expand slowly, size routes small and carry high overheads; none starts at your hub.",
  medium: "$150M to start. 50 competing airlines, one of them based at your hub.",
  hard: "$90M to start. 65 lean competing airlines that expand fast with bigger routes; three are based at or near your hub.",
};

function useSlots() {
  const [metas, setMetas] = useState<SlotMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refresh = useCallback(() => {
    getStore().list().then((m) => { setMetas(m); setError(null); }).catch((e) => { setMetas([]); setError(`Saved games are unavailable in this browser (${e instanceof Error ? e.message : String(e)}). You can still export to a file.`); });
  }, []);
  useEffect(refresh, [refresh]);
  return { metas, error, refresh };
}

const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }); };

function SlotRow({ slot, meta, mode, busy, onSave, onLoad }: { slot: SlotId; meta?: SlotMeta; mode: "save" | "load"; busy: boolean; onSave?: () => void; onLoad: () => void }) {
  return (
    <li className="slot">
      <div className="slot-main">
        <strong>{slotName(slot)}</strong>
        {meta ? (
          <span className="slot-meta">{meta.airline} {"·"} {formatDate(meta.day)} {"·"} {formatMoney(meta.cash)} {"·"} seed {meta.seed} <em>saved {when(meta.savedAt)}</em></span>
        ) : (<span className="slot-meta empty">Empty</span>)}
      </div>
      {mode === "save" && slot !== "auto" && <button disabled={busy} onClick={onSave}>{meta ? "Overwrite" : "Save here"}</button>}
      {mode === "load" && <button disabled={busy || !meta} onClick={onLoad}>Load</button>}
    </li>
  );
}

function FileButtons({ onResult, importOnly }: { onResult: (o: Outcome) => void; importOnly?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="save-files">
      {!importOnly && <button onClick={() => { void exportToFile(bridge).then(onResult); }}>Export to file</button>}
      <button onClick={() => input.current?.click()}>Import from file</button>
      <input ref={input} type="file" accept=".json,application/json" hidden aria-label="Import save file" onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = "";
        if (f) onResult(await importFromFile(bridge, f));
      }} />
    </div>
  );
}

export function SaveDialog() {
  const mode = useUi((s) => s.saveDialog)!;
  const setDialog = useUi((s) => s.setSaveDialog);
  const push = useToasts((s) => s.push);
  const { metas, error, refresh } = useSlots();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Outcome | null>(null);
  const close = () => setDialog(null);
  const byslot = new Map((metas ?? []).map((m) => [m.slot, m]));

  const finish = (o: Outcome, closeOnOk: boolean) => {
    setMsg(o);
    if (o.ok) { push("good", o.message); if (closeOnOk) close(); } else push("alert", o.message);
  };
  const doSave = async (slot: SlotId) => {
    setBusy(true);
    const o = await saveToSlot(bridge, slot);
    if (o.ok) rememberQuickSlot(slot);
    setBusy(false); refresh(); finish(o, false);
  };
  const doLoad = async (slot: SlotId) => { setBusy(true); const o = await loadFromSlot(bridge, slot); setBusy(false); finish(o, true); };

  return (
    <Modal label="Save and load" className="dialog save-dialog" onClose={close} initialFocus='button[aria-label="Close"]'>
        <div className="dialog-head">
          <div className="seg" role="tablist" aria-label="Save or load">
            {(["save", "load"] as const).map((m) => (<button key={m} role="tab" aria-selected={mode === m} aria-pressed={mode === m} onClick={() => { setDialog(m); setMsg(null); }}>{m === "save" ? "Save game" : "Load game"}</button>))}
          </div>
          <button className="icon-btn" aria-label="Close" onClick={close}>{"✕"}</button>
        </div>
        <div className="save-body">
          {error && <p className="save-msg bad" role="alert">{error}</p>}
          <ul className="slots" aria-label="Save slots">
            {ALL_SLOTS.filter((s) => mode === "load" || s !== "auto").map((s) => (
              <SlotRow key={s} slot={s} meta={byslot.get(s)} mode={mode} busy={busy || metas === null} onSave={() => doSave(s)} onLoad={() => doLoad(s)} />
            ))}
          </ul>
          <FileButtons onResult={(o) => finish(o, o.ok && mode === "load")} />
          <p className="save-note">Autosave happens on the first of each month and when you leave the tab. Ctrl+S saves to the last slot you used.</p>
          <p className={`save-msg ${msg && !msg.ok ? "bad" : ""}`} role="status" aria-live="polite">{msg?.message ?? ""}</p>
        </div>
    </Modal>
  );
}

/** Ctrl+S: save to the last manual slot used. With none chosen yet, open the save dialog so the player picks one. */
export async function quickSave(): Promise<void> {
  let slot: SlotId | null = null;
  try { const s = localStorage.getItem(QUICK_SLOT_KEY) as SlotId | null; if (s && MANUAL_SLOTS.includes(s)) slot = s; } catch { /* ignore */ }
  if (slot === null) { useUi.getState().setSaveDialog("save"); return; }
  const o = await saveToSlot(bridge, slot);
  const day = bridge.getState().day;
  useToasts.getState().push(o.ok ? "good" : "alert", o.ok ? `Saved to ${slotName(slot)} · ${formatDate(day)}` : o.message);
}

export function StartScreen() {
  const setStart = useUi((s) => s.setStartOpen);
  const setDialog = useUi((s) => s.setSaveDialog);
  const push = useToasts((s) => s.push);
  const { metas, error } = useSlots();
  const [seed, setSeed] = useState("2015");
  // Start year: 2015 is the standard start. The floor is the same `earliestStartYear` the sim validates against.
  const presentYear = useMemo(() => new Date().getFullYear(), []);
  const minYear = earliestStartYear(aircraftTypes);
  const [yearText, setYearText] = useState("2015");
  // Campaign length: the review is due on 1 January of the year it ends. Endless has no review.
  const [campaign, setCampaign] = useState("15");
  // Difficulty (sim rivals/config.ts DIFFICULTY): starting cash and how hard the competing airlines play.
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const yearNum = yearText.trim() === "" ? NaN : Number(yearText);
  const yearErr = Number.isNaN(yearNum) ? "Start year must be a whole number." : startYearError(yearNum, presentYear, aircraftTypes);
  const [hub, setHub] = useState("LAX");
  const [airline, setAirline] = useState("");
  // Starting fleet: the standard fleet and routes, or a fleet the player picks (up to $500M at list price, delivered on day one, no routes).
  const [fleetMode, setFleetMode] = useState<"standard" | "custom">("standard");
  const [picks, setPicks] = useState<FleetPick>([]);
  const shownPicks = Number.isFinite(yearNum) ? prunePicks(picks, yearNum) : picks;
  const fleetErr = fleetMode === "custom" && Number.isFinite(yearNum) ? startFleetError(aircraftTypes, shownPicks, yearNum) : null;
  const hubs = useMemo(() => hubCandidates(airports, START_HUB_COUNT), []);
  const hubGroups = useMemo(() => hubsByContinent(hubs), [hubs]);
  const [msg, setMsg] = useState<Outcome | null>(null);
  const [showLoad, setShowLoad] = useState(false);
  const latest = metas ? latestSlot(metas) : null;

  const begin = (o: Outcome) => { setMsg(o); if (o.ok) { freshStart(); setStart(false); setDialog(null); push("good", o.message); } };
  const parsed = parseSeed(seed);
  const [slotBusy, setSlotBusy] = useState(false);
  const [scenarios, setScenarios] = useState(false);
  const startScenario = (sc: Scenario) => {
    bridge.newGame?.(sc.seed, { hub: sc.hub, name: sc.airline, startYear: sc.year, presentYear, campaignYears: sc.campaignYears, difficulty: sc.difficulty, scenario: sc.id, ...(sc.pandemic ? { pandemic: true } : {}), ...(sc.takeoverBidDays !== undefined ? { takeoverBidDays: sc.takeoverBidDays } : {}), ...(sc.fuelShocks ? { fuelShocks: sc.fuelShocks } : {}) });
    bridge.setSpeed(0);
    begin({ ok: true, message: `${sc.airline}: ${goalText(sc.goal)} Paused: press Space to start.` });
    useUi.setState({ briefing: true });
  };
  if (scenarios) return (
    <Modal label="Scenarios" scrimClassName="start" className="start-card scenarios-open" initialFocus='.scn-card[aria-checked="true"]' closeOnEscape={false} closeOnBackdrop={false} onClose={() => undefined}>
      <ScenariosPage onBack={() => setScenarios(false)} onStart={startScenario} />
    </Modal>
  );
  return (
    <Modal label="Start screen" scrimClassName="start" className="start-card" closeOnEscape={false} closeOnBackdrop={false} onClose={() => undefined}>
      <>
        <h1>Air.io</h1>
        <p className="start-sub">Build an airline anywhere in the world, starting in any year from {minYear} to {presentYear}.</p>
        {latest ? (
          <button className="start-primary" disabled={slotBusy} onClick={async () => { setSlotBusy(true); begin(await loadFromSlot(bridge, latest.slot)); setSlotBusy(false); }}>
            <strong>Continue</strong>
            <span>{latest.airline} {"·"} {formatDate(latest.day)} {"·"} {slotName(latest.slot)}</span>
          </button>
        ) : (<p className="start-none">{metas === null ? "Looking for saved games…" : "No saved game yet."}</p>)}
        {bridge.setTutorial && (
          <button className="start-tutorial" onClick={() => {
            bridge.newGame?.(TUTORIAL_SEED, { hub: TUTORIAL_HUB, startYear: TUTORIAL_YEAR, presentYear, campaignYears: null, difficulty: "easy", startFleet: TUTORIAL_FLEET, tutorial: initialTutorial(jan1Day(TUTORIAL_YEAR)) });
            bridge.setSpeed(0);
            useUi.getState().setView("map");
            begin({ ok: true, message: "Tutorial: Los Angeles, January 1978. Follow the card at the bottom of the screen." });
          }}>
            <strong>Tutorial: 1978, before deregulation</strong>
            <span>Learn the game step by step. The government awards your routes until the Airline Deregulation Act; then the skies open.</span>
          </button>
        )}
        <button type="button" className="start-scenarios" data-testid="open-scenarios" onClick={() => setScenarios(true)}>
          <strong>Scenarios</strong>
          <span>Six starts from 1970 to 2018, each with a goal.</span>
        </button>
        <form className="start-new" onSubmit={(e) => { e.preventDefault(); if (parsed === null) { setMsg({ ok: false, message: "Seed must be a whole number from 0 to 999999999." }); return; } if (yearErr) { setMsg({ ok: false, message: yearErr }); return; } if (fleetErr) { setMsg({ ok: false, message: fleetErr }); return; } bridge.newGame?.(parsed, { hub, name: airline, startYear: yearNum, presentYear, campaignYears: campaign === "endless" ? null : Number(campaign), difficulty, ...(fleetMode === "custom" ? { startFleet: shownPicks } : {}) }); bridge.setSpeed(0); begin({ ok: true, message: `New game (${difficulty}), seed ${parsed}, ${yearNum}, ${airline.trim() || STARTING_AIRLINE} at ${hub}. Paused: press Space to start.` }); useUi.setState({ briefing: true }); }}>
          <label htmlFor="start-airline">Airline name</label>
          <input id="start-airline" className="wide" maxLength={40} value={airline} placeholder={STARTING_AIRLINE} onChange={(e) => setAirline(e.target.value)} />
          <StartHubMap hubs={hubs} value={hub} onChange={setHub} />
          <label htmlFor="start-hub">Home airport</label>
          <select id="start-hub" value={hub} onChange={(e) => setHub(e.target.value)}>
            {hubGroups.map((g) => (
              <optgroup key={g.continent} label={g.continent}>
                {g.hubs.map((h) => (
                  <option key={h.id} value={h.id}>{h.id} {"·"} {h.city}{h.country === "US" ? `, ${h.region}` : `, ${countryName(h.country)}`}{h.id === "LAX" ? " (default)" : ""}</option>
                ))}
              </optgroup>
            ))}
          </select>
          <label htmlFor="start-year">Start year</label>
          <input id="start-year" inputMode="numeric" value={yearText} onChange={(e) => setYearText(e.target.value)} aria-invalid={yearErr !== null} aria-describedby="start-year-hint" />
          <p id="start-year-hint" className="start-hint">{yearErr ?? `${minYear} to ${presentYear}. Older starts use that year's aircraft on today's airport map: a city's newer airport stands in for the one it replaced (Denver International for Stapleton before 1995).`}</p>
          <label htmlFor="start-campaign">Campaign length</label>
          <select id="start-campaign" value={campaign} onChange={(e) => setCampaign(e.target.value)} aria-describedby="start-campaign-hint">
            <option value="10">10 years</option>
            <option value="15">15 years (default)</option>
            <option value="25">25 years</option>
            <option value="endless">Endless</option>
          </select>
          <p id="start-campaign-hint" className="start-hint">At the end date the game pauses for a campaign review. Endless never does.</p>
          <label htmlFor="start-difficulty">Difficulty</label>
          <select id="start-difficulty" value={difficulty} onChange={(e) => setDifficulty(e.target.value as "easy" | "medium" | "hard")} aria-describedby="start-difficulty-hint">
            <option value="easy">Easy</option>
            <option value="medium">Medium (default)</option>
            <option value="hard">Hard</option>
          </select>
          <p id="start-difficulty-hint" className="start-hint">{DIFFICULTY_HINT[difficulty]}</p>
          <label htmlFor="start-fleet-mode">Starting fleet</label>
          <select id="start-fleet-mode" value={fleetMode} onChange={(e) => setFleetMode(e.target.value as "standard" | "custom")} aria-describedby="start-fleet-hint">
            <option value="standard">Standard fleet and routes</option>
            <option value="custom">Choose my own ($500M)</option>
          </select>
          <p id="start-fleet-hint" className="start-hint">{fleetMode === "standard"
            ? "A few aircraft and routes that suit the home airport."
            : `Brand-new aircraft, delivered on day one and owned outright: up to $500M at list price, free of charge. They do not come out of your cash, which stays at the difficulty's ${formatMoney(DIFFICULTY_CASH[difficulty])}. You start with no routes.`}</p>
          {fleetMode === "custom" && <div className="start-fleet-wrap"><StartFleet year={yearNum} picks={shownPicks} onChange={setPicks} />{fleetErr && shownPicks.length > 0 && <p className="start-hint bad">{fleetErr}</p>}</div>}
          <label htmlFor="start-seed">Seed</label>
          <input id="start-seed" inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value)} aria-invalid={parsed === null} />
          <button type="submit" className="primary" disabled={fleetErr !== null}>New game</button>
        </form>
        <p className="start-hint">The same seed always gives the same world and the same competitors.</p>
        <div className="start-row">
          <button aria-expanded={showLoad} onClick={() => setShowLoad((v) => !v)}>Load slot</button>
          <FileButtons importOnly onResult={begin} />
        </div>
        {showLoad && (
          <ul className="slots" aria-label="Save slots">
            {ALL_SLOTS.map((s) => (<SlotRow key={s} slot={s} meta={(metas ?? []).find((m) => m.slot === s)} mode="load" busy={slotBusy} onLoad={async () => { setSlotBusy(true); begin(await loadFromSlot(bridge, s)); setSlotBusy(false); }} />))}
          </ul>
        )}
        {error && <p className="save-msg bad" role="alert">{error}</p>}
        <p className={`save-msg ${msg && !msg.ok ? "bad" : ""}`} role="status" aria-live="polite">{msg?.message ?? ""}</p>
      </>
    </Modal>
  );
}
