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
import { TitleGlobe } from "./TitleGlobe";
import "./save.css";
import "./title.css";

/** Starting cash by difficulty (sim rivals/config.ts DIFFICULTY). */
const DIFFICULTY_CASH = { easy: DIFFICULTY.easy.startingCashUsd, medium: DIFFICULTY.medium.startingCashUsd, hard: DIFFICULTY.hard.startingCashUsd } as const;

/** What each difficulty changes (sim rivals/config.ts DIFFICULTY). Every rival starts with your cash and no bigger fleet. */
const DIFFICULTY_HINT: Record<"easy" | "medium" | "hard", string> = {
  easy: "35 slow, cautious rivals. None at your hub.",
  medium: "50 rivals, one at your hub.",
  hard: "65 lean, fast rivals. Three near your hub.",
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

type Stage = "menu" | "setup" | "scenarios" | "load";
type Difficulty = "easy" | "medium" | "hard";

/** A row of radio-style buttons: one choice from a few. */
function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

/** Touch screens have no Space bar: point at the play button instead. */
const clockHint = () => (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? "Tap ▶ to start the clock." : "Press Space to start the clock.");

export function StartScreen() {
  const setStart = useUi((s) => s.setStartOpen);
  const setDialog = useUi((s) => s.setSaveDialog);
  const push = useToasts((s) => s.push);
  const { metas, error } = useSlots();
  const [stage, setStage] = useState<Stage>("menu");
  const [seed, setSeed] = useState("2015");
  // Start year: 2015 is the standard start. The floor is the same `earliestStartYear` the sim validates against.
  const presentYear = useMemo(() => new Date().getFullYear(), []);
  const minYear = earliestStartYear(aircraftTypes);
  const [yearText, setYearText] = useState("2015");
  // Campaign length: the review is due on 1 January of the year it ends. Endless has no review.
  const [campaign, setCampaign] = useState<"10" | "15" | "25" | "endless">("15");
  // Difficulty (sim rivals/config.ts DIFFICULTY): starting cash and how hard the competing airlines play.
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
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
  const latest = metas ? latestSlot(metas) : null;

  const begin = (o: Outcome) => { setMsg(o); if (o.ok) { freshStart(); setStart(false); setDialog(null); push("good", o.message); } };
  const parsed = parseSeed(seed);
  const [slotBusy, setSlotBusy] = useState(false);
  const load = async (slot: SlotId) => { setSlotBusy(true); begin(await loadFromSlot(bridge, slot)); setSlotBusy(false); };
  const startScenario = (sc: Scenario) => {
    bridge.newGame?.(sc.seed, { hub: sc.hub, name: sc.airline, startYear: sc.year, presentYear, campaignYears: sc.campaignYears, difficulty: sc.difficulty, scenario: sc.id, ...(sc.pandemic ? { pandemic: true } : {}), ...(sc.takeoverBidDays !== undefined ? { takeoverBidDays: sc.takeoverBidDays } : {}), ...(sc.fuelShocks ? { fuelShocks: sc.fuelShocks } : {}) });
    bridge.setSpeed(0);
    begin({ ok: true, message: `${sc.airline}: ${goalText(sc.goal)} ${clockHint()}` });
    useUi.setState({ briefing: true });
  };
  const startTutorial = () => {
    bridge.newGame?.(TUTORIAL_SEED, { hub: TUTORIAL_HUB, startYear: TUTORIAL_YEAR, presentYear, campaignYears: null, difficulty: "easy", startFleet: TUTORIAL_FLEET, tutorial: initialTutorial(jan1Day(TUTORIAL_YEAR)) });
    bridge.setSpeed(0);
    useUi.getState().setView("map");
    begin({ ok: true, message: "Tutorial: Los Angeles, January 1978. Follow the card at the bottom of the screen." });
  };
  const submit = () => {
    if (parsed === null) { setMsg({ ok: false, message: "Seed must be a whole number from 0 to 999999999." }); return; }
    if (yearErr) { setMsg({ ok: false, message: yearErr }); return; }
    if (fleetErr) { setMsg({ ok: false, message: fleetErr }); return; }
    bridge.newGame?.(parsed, { hub, name: airline, startYear: yearNum, presentYear, campaignYears: campaign === "endless" ? null : Number(campaign), difficulty, ...(fleetMode === "custom" ? { startFleet: shownPicks } : {}) });
    bridge.setSpeed(0);
    begin({ ok: true, message: `Welcome to ${airline.trim() || STARTING_AIRLINE}. ${clockHint()}` });
    useUi.setState({ briefing: true });
  };
  const status = (<>
    {error && <p className="save-msg bad" role="alert">{error}</p>}
    <p className={`save-msg ${msg && !msg.ok ? "bad" : ""}`} role="status" aria-live="polite">{msg?.message ?? ""}</p>
  </>);

  if (stage === "scenarios") return (
    <Modal key="scenarios" label="Scenarios" scrimClassName="start" className="start-card scenarios-open" initialFocus='.scn-card[aria-checked="true"]' closeOnBackdrop={false} onClose={() => setStage("menu")}>
      <ScenariosPage onBack={() => setStage("menu")} onStart={startScenario} />
    </Modal>
  );

  if (stage === "setup") return (
    <Modal key="setup" label="Start screen" scrimClassName="start" className="start-card setup-card" initialFocus="#start-airline" closeOnBackdrop={false} onClose={() => { setStage("menu"); setMsg(null); }}>
      <form className="setup" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <header className="setup-head">
          <button type="button" className="setup-back" onClick={() => { setStage("menu"); setMsg(null); }} aria-label="Back to the title menu">{"←"} Back</button>
          <h1>New airline</h1>
        </header>
        <div className="setup-cols">
          <section className="setup-where" aria-label="Airline and home airport">
            <label htmlFor="start-airline">Airline name</label>
            <input id="start-airline" maxLength={40} value={airline} placeholder={STARTING_AIRLINE} onChange={(e) => setAirline(e.target.value)} />
            <StartHubMap hubs={hubs} value={hub} onChange={setHub} />
            <label htmlFor="start-hub">Home airport</label>
            <select id="start-hub" value={hub} onChange={(e) => setHub(e.target.value)}>
              {hubGroups.map((g) => (
                <optgroup key={g.continent} label={g.continent}>
                  {g.hubs.map((h) => (
                    <option key={h.id} value={h.id}>{h.id} {"·"} {h.city}{h.country === "US" ? `, ${h.region}` : `, ${countryName(h.country)}`}</option>
                  ))}
                </optgroup>
              ))}
            </select>
          </section>
          <section className="setup-rules" aria-label="Game settings">
            <span className="setup-label" id="start-difficulty-label">Difficulty</span>
            <Segmented label="Difficulty" value={difficulty} onChange={setDifficulty} options={[["easy", "Easy"], ["medium", "Medium"], ["hard", "Hard"]] as const} />
            <p className="start-hint">${Math.round(DIFFICULTY_CASH[difficulty] / 1e6)}M cash {"·"} {DIFFICULTY_HINT[difficulty]} Every rival starts as you do.</p>
            <label htmlFor="start-year">Start year</label>
            <input id="start-year" inputMode="numeric" value={yearText} onChange={(e) => setYearText(e.target.value)} aria-invalid={yearErr !== null} aria-describedby="start-year-hint" />
            <p id="start-year-hint" className={`start-hint ${yearErr ? "bad" : ""}`}>{yearErr ?? `${minYear} to ${presentYear}. Each era flies its own aircraft.`}</p>
            <span className="setup-label">Campaign</span>
            <Segmented label="Campaign length" value={campaign} onChange={setCampaign} options={[["10", "10 yrs"], ["15", "15 yrs"], ["25", "25 yrs"], ["endless", "Endless"]] as const} />
            <span className="setup-label">Starting fleet</span>
            <Segmented label="Starting fleet" value={fleetMode} onChange={setFleetMode} options={[["standard", "Standard"], ["custom", "Pick my own"]] as const} />
            {fleetMode === "custom" && <p className="start-hint">Up to $500M of new aircraft, free. You start with no routes.</p>}
            <details className="setup-adv">
              <summary>Advanced</summary>
              <label htmlFor="start-seed">World seed</label>
              <input id="start-seed" inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value)} aria-invalid={parsed === null} />
            </details>
          </section>
        </div>
        {fleetMode === "custom" && <div className="start-fleet-wrap"><StartFleet year={yearNum} picks={shownPicks} onChange={setPicks} />{fleetErr && shownPicks.length > 0 && <p className="start-hint bad">{fleetErr}</p>}</div>}
        <footer className="setup-foot">
          {status}
          {fleetErr !== null && shownPicks.length === 0 && <p className="start-hint setup-why">Add at least one aircraft.</p>}
          <button type="submit" className="primary setup-go" disabled={fleetErr !== null}>Start game</button>
        </footer>
      </form>
    </Modal>
  );

  if (stage === "load") {
    const saved = ALL_SLOTS.filter((s) => (metas ?? []).some((m) => m.slot === s));
    return (
      <Modal key="load" label="Load game" scrimClassName="start" className="start-card load-card" initialFocus=".slot button, .save-files button" closeOnBackdrop={false} onClose={() => { setStage("menu"); setMsg(null); }}>
        <header className="setup-head">
          <button type="button" className="setup-back" onClick={() => { setStage("menu"); setMsg(null); }} aria-label="Back to the title menu">{"←"} Back</button>
          <h1>Load game</h1>
        </header>
        {metas && saved.length === 0 && <p className="load-empty">No saved games in this browser yet.</p>}
        {saved.length > 0 && (
          <ul className="slots" aria-label="Save slots">
            {saved.map((s) => (<SlotRow key={s} slot={s} meta={(metas ?? []).find((m) => m.slot === s)} mode="load" busy={slotBusy} onLoad={() => load(s)} />))}
          </ul>
        )}
        <FileButtons importOnly onResult={begin} />
        {status}
      </Modal>
    );
  }

  return (
    <Modal key="menu" label="Start screen" scrimClassName="start title-scene" className="title-card" closeOnEscape={false} closeOnBackdrop={false} onClose={() => undefined}>
      <div className="title-sky" aria-hidden="true"><i className="cloud c1" /><i className="cloud c2" /><i className="cloud c3" /></div>
      <div className="title-art"><TitleGlobe className="title-globe" /></div>
      <div className="title-menu">
        <h1 className="title-word">Air<span>.io</span></h1>
        <p className="title-tag">Build an airline. Anywhere. Any year since {minYear}.</p>
        <nav className="title-buttons" aria-label="Title menu">
          {latest && (
            <button className="start-primary title-btn" disabled={slotBusy} onClick={() => load(latest.slot)}>
              <strong>Continue</strong>
              <span>{latest.airline} {"·"} {formatDate(latest.day)}</span>
            </button>
          )}
          <button className={`title-btn ${latest ? "" : "start-primary"}`} onClick={() => { setStage("setup"); setMsg(null); }}><strong>New game</strong></button>
          <button type="button" className="title-btn start-scenarios" data-testid="open-scenarios" onClick={() => setStage("scenarios")}><strong>Scenarios</strong></button>
          {bridge.setTutorial && <button className="title-btn start-tutorial" onClick={startTutorial}><strong>Tutorial</strong></button>}
          <button className="title-btn" onClick={() => { setStage("load"); setMsg(null); }}><strong>Load game</strong></button>
        </nav>
        {status}
      </div>
      <p className="title-foot">{airports.length.toLocaleString("en-US")} airports {"·"} {aircraftTypes.length} aircraft types {"·"} build {__BUILD_SHA__}</p>
    </Modal>
  );
}
