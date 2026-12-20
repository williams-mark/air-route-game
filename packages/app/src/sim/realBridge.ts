import { shortTypeLabel } from "../aircraft/names";
// RealSimBridge: drives the real @arg/sim through the SimBridge interface.
// The clock accumulates real time (rAF dt, clamped) into whole simulated days; days are stepped in a batch and the UI gets
// exactly one snapshot per batch.
import { formatMoney } from "./format";
import type { CabinLayout, Command, Day, Id, SimEvent } from "@arg/contracts";
import { aircraftTypes as dataTypes, airports as rawAirports, terminalsFor } from "@arg/data";
import {
  applyCommand, createClock, makeSave, type SaveFile, defaultLayout, drainEvents, layoutSeats, maintenanceEnabled, LIFECYCLE_PARAMS, dayToDate, type CabinCommand, type OfferCommand, type PlannerCommand, startingScenario, stepDay, campaignReview, campaignReviewDue, type CampaignReview, type CampaignCommand, type CategoryRouteCommand, type AmenityCommand,
  validateSimState, type Clock, type SimState, type HubCommand, type FinanceCommand, homeHubOf, creditStatus, isBankrupt, fleetDiversity, holdingOf, playerIndirectUsd,
  CREDIT_PARAMS, forceInboundBid, type DealCommand,
} from "@arg/sim";

import type {
  CommandResult, Decision, FleetItem, Notice, OfferItem, OrderItem, Severity, SimBridge, SimSnapshot, Speed,
} from "./bridge";
import { DECISION_PARAMS, DecisionEngine, type EngineState, type PendingDecision } from "./decisions";
import { buildRivalsView, type RivalsView } from "../rivals/helpers";
import { dayRecord, type DayRecord } from "./finance";
import { useCabinDrafts } from "../cabin/store";
import { deregulateIfDue, regulationBlock, tutorialProblem, DEREGULATION_LABEL, type TutorialState } from "../tutorial/script";
import { rememberQuickSlot } from "../save/saves";

/** Data airports with the per-terminal fee tiers attached (packages/data keeps terminals in their own table), so the sim sees real terminals at big hubs. */
export const dataAirports = rawAirports.map((a) => { const t = terminalsFor(a.id); return t.length > 0 ? { ...a, terminals: t } : a; });

export interface RealBridgeOptions {
  seed?: number;
  /** Start at speed 0. Default is speed 1 (running). */
  startPaused?: boolean;
  /** Real-time delta is clamped to this, which bounds the days stepped per frame (max speed 15 days/s). Default 500 ms = 7 days. */
  maxDtMs?: number;
  initial?: SimState;
}

export const NOTICE_LIMIT = 60;
export const APP_VERSION = "0.1.0";

/** Bridge-side state stored beside the SimState in a save file. */
export interface BridgeExtras {
  notices: Notice[];
  nextNotice: number;
  ledger: DayRecord[];
  pending: PendingDecision[];
  engine: EngineState;
  lowCash: boolean;
  /** Tutorial game mode progress and the regulated era (tutorial/script.ts). Absent outside the tutorial and in older saves. */
  tutorial?: TutorialState;
  /** Cabin designs saved for new orders, per aircraft type id (cabin/store.ts). Absent in older saves. */
  orderLayouts?: Record<string, CabinLayout>;
  /** Scenario this campaign was started from (scenarios/catalog.ts). Absent for free games and in older saves. */
  scenario?: string;
}
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Problems with the saved UI extras (feed, ledger, pending decision cards, decision engine). Empty when usable. */
export function validateExtras(x: unknown): string[] {
  if (!isObj(x)) return ["the saved interface data is damaged"];
  const out: string[] = [];
  if (!Array.isArray(x.notices) || x.notices.some((n) => !isObj(n) || !isNum(n.id) || !isNum(n.day) || typeof n.text !== "string" || typeof n.severity !== "string")) out.push("the saved notices are damaged");
  if (!isNum(x.nextNotice)) out.push("the notice counter is invalid");
  if (!Array.isArray(x.ledger) || x.ledger.some((r) => !isObj(r) || !isNum(r.day) || !isNum(r.cash) || !isNum(r.revenue) || !isNum(r.costs) || !isNum(r.profit) || !isObj(r.by))) out.push("the saved finance ledger is damaged");
  if (!Array.isArray(x.pending) || x.pending.some((p) => !isObj(p) || typeof p.id !== "string" || typeof p.key !== "string" || !isNum(p.day) || !isNum(p.expiresDay) || typeof p.title !== "string" || !Array.isArray(p.options) || !isObj(p.commands))) out.push("the saved decision cards are damaged");
  const e = x.engine;
  if (!isObj(e) || !Array.isArray(e.cooldown) || !Array.isArray(e.status) || typeof e.primed !== "boolean"
    || e.cooldown.some((c) => !Array.isArray(c) || c.length !== 2) || e.status.some((c) => !Array.isArray(c) || c.length !== 2)) out.push("the saved decision engine is damaged");
  if (typeof x.lowCash !== "boolean") out.push("the low-cash flag is invalid");
  if (x.orderLayouts !== undefined && (!isObj(x.orderLayouts) || Object.values(x.orderLayouts).some((l) => !isObj(l)))) out.push("the saved cabin designs are damaged");
  if (x.scenario !== undefined && typeof x.scenario !== "string") out.push("the saved scenario is invalid");
  const tut = tutorialProblem(x.tutorial);
  if (tut) out.push(tut);
  return out;
}

/** Days before bankruptcy at which the game pauses a second time (it also pauses the day distress starts). */
export const DISTRESS_FINAL_PAUSE_DAYS = 14;

/** Cash at which a bankruptcy warning is raised (once, until cash recovers). */
export const LOW_CASH_USD = 15_000_000;

/** Severity from the text of a sim notice. Sim notices are plain strings; keep this list in step with the sim wording. */
export function classifyNotice(text: string): Severity {
  if (/Financial distress|Still in distress|Bankruptcy/.test(text)) return "alert";
  if (/Distress over/.test(text)) return "good";
  if (/Cash is below zero/.test(text)) return "warn";
  if (/under-supplied|forced|no spare aircraft can cover|deferring|Delivery delayed|Offer expiring soon|commitment on .* ends in/i.test(text)) return "warn";
  if (/cut .* fares|bankrupt|collapsed|ceased/i.test(text)) return "warn";
  if (/Delivered|back in service|back to its full|Opened|Ordered|is on schedule/i.test(text)) return "good";
  if (/enters [A-D] check|Closed/i.test(text)) return "warn";
  return "info";
}

/** Notices that are only noise in the feed. */
const QUIET = /A check done overnight|^Offer expired|^Offer expiring soon/;

/** Keep the newest `limit` notices, dropping routine ones (oldest first) before alerts so a cash warning is not pushed out by offer chatter. */
export function trimNotices<T extends { severity: string }>(list: readonly T[], limit: number): T[] {
  const out = [...list];
  while (out.length > limit) {
    let i = out.length - 1;
    while (i > 0 && out[i]!.severity === "alert") i--;
    out.splice(out[i]!.severity === "alert" ? out.length - 1 : i, 1);
  }
  return out;
}

export class RealSimBridge implements SimBridge {
  private sim!: SimState;
  private clock!: Clock;
  private listeners = new Set<() => void>();
  private snap!: SimSnapshot;
  private notices: Notice[] = [];
  private lastOverdrawnAlert = -Infinity;
  private nextNotice = 1;
  private ledger: DayRecord[] = [];
  /** Tutorial mode (null outside it). Kept beside the sim like the feed: it is game mode, not simulation. */
  private tutorial: TutorialState | null = null;
  private scenario: string | null = null;
  private pending: PendingDecision[] = [];
  private engine = new DecisionEngine();
  /** No notice or delivery pauses the clock (the owner removed those pauses). */
  private lowCash = false;
  private raf: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  private opts: RealBridgeOptions;

  constructor(opts: RealBridgeOptions = {}) {
    this.opts = opts;
    // The game behind the title screen and ?nostart links use the world field too, so every rival starts as the player does.
    this.reset(opts.initial ?? startingScenario(dataAirports, dataTypes, opts.seed ?? 2015, { categories: true, rivalField: "world" }), opts.startPaused ? 0 : 1, true);
  }

  /** (Re)initialise all bridge state around `sim`. Used by the constructor, newGame and loadGame. */
  private reset(sim: SimState, speed: Speed, welcome: boolean, extras?: BridgeExtras): void {
    this.sim = sim;
    this.notices = []; this.lastOverdrawnAlert = -Infinity; this.nextNotice = 1; this.ledger = []; this.pending = []; this.engine = new DecisionEngine();
    this.lowCash = false; this.offersOf = null; this.viewOf = null; this.rivalsOf = null; this.tutorial = null; this.scenario = null;
    this.clock = createClock({ startDay: this.sim.world.day, speed: this.frozen() ? 0 : speed, maxDtMs: this.opts.maxDtMs ?? 500 });
    this.sim = { ...this.sim, speed: this.clock.speed };
    if (extras) {
      this.notices = extras.notices; this.nextNotice = extras.nextNotice; this.ledger = extras.ledger; this.pending = extras.pending;
      this.engine = DecisionEngine.fromJSON(extras.engine); this.lowCash = extras.lowCash; this.tutorial = extras.tutorial ?? null; this.scenario = extras.scenario ?? null;
    }
    // Saved cabin designs belong to the campaign: a new game starts without any, a loaded one gets its own back.
    useCabinDrafts.setState({ orderLayouts: extras?.orderLayouts ?? {} });
    if (welcome) this.say(0, "info", `Welcome to ${this.sim.airlineName}. Your fleet is waiting at ${this.sim.baseAirport ?? "your base"}.`);
    this.snap = this.build();
    if (this.listeners.size) for (const l of this.listeners) l();
  }

  // --- Save / load ---------------------------------------------------------

  /** Snapshot of the whole game for a save file. */
  serialize(): SaveFile<BridgeExtras> {
    const { state } = drainEvents(this.sim); // keep queued events out of the file; they are already shown in the feed
    return makeSave<BridgeExtras>({ ...state, pendingEvents: [], events: [] }, {
      appVersion: APP_VERSION,
      extras: { notices: this.notices, nextNotice: this.nextNotice, ledger: this.ledger, pending: this.pending, engine: this.engine.toJSON(), lowCash: this.lowCash, ...(this.tutorial ? { tutorial: this.tutorial } : {}), ...(this.scenario ? { scenario: this.scenario } : {}), orderLayouts: useCabinDrafts.getState().orderLayouts },
    });
  }

  /**
   * Replace the running game with a loaded one (paused). The save is fully validated first (state, references and UI
   * extras) and one day is trial-run on a copy; if anything fails this throws and the running game is left untouched.
   */
  loadGame(save: SaveFile): void {
    const problems = [...validateSimState(save?.state), ...(save?.extras === undefined ? [] : validateExtras(save.extras))];
    if (problems.length > 0) throw new Error(`the save is damaged (${problems[0]})`);
    const extras = save.extras as BridgeExtras | undefined;
    // Trial: the sim must be able to step the loaded state (pure, so this leaves `save.state` unchanged).
    stepDay(save.state);
    const keep = this.captureFields();
    const keepLayouts = useCabinDrafts.getState().orderLayouts;
    try {
      this.reset(save.state, 0, false, extras);
      this.say(this.sim.world.day, "info", "Game loaded. Press Space to resume.");
      this.emit();
    } catch (e) {
      this.restoreFields(keep);
      useCabinDrafts.setState({ orderLayouts: keepLayouts });
      throw e;
    }
  }

  private static readonly FIELDS = [
    "sim", "clock", "snap", "notices", "nextNotice", "ledger", "pending", "engine", "lowCash",
    "offersOf", "offersCache", "viewOf", "rivalsOf", "rivalsCache", "tutorial", "scenario",
  ] as const;
  private captureFields(): Record<string, unknown> {
    const self = this as unknown as Record<string, unknown>;
    return Object.fromEntries(RealSimBridge.FIELDS.map((k) => [k, self[k]]));
  }
  private restoreFields(saved: Record<string, unknown>): void {
    Object.assign(this as unknown as Record<string, unknown>, saved);
  }

  /** Start a fresh game with `seed`, optionally at another home airport and under another airline name (see sim `startingScenario`). */
  newGame(seed: number, options: { hub?: string; name?: string; startYear?: number; presentYear?: number; campaignYears?: number | null; startFleet?: ReadonlyArray<readonly [string, number]>; rivalField?: "classic" | "world"; difficulty?: "easy" | "medium" | "hard"; pandemic?: boolean; takeoverBidDays?: number; fuelShocks?: ReadonlyArray<{ afterDays: number; size: number; phi?: number }>; tutorial?: TutorialState; scenario?: string } = {}): void {
    // New games use the generated world field of rival airlines (sim rivals/world; owner design of 20 Nov 2026).
    options = { rivalField: "world", ...options };
    const { tutorial, scenario: scenarioId, ...scenario } = options;
    this.reset(startingScenario(dataAirports, dataTypes, seed, { categories: true, ...scenario }), 1, true);
    rememberQuickSlot(null); // a new campaign: Ctrl+S must not write over the last campaign's slot
    if (tutorial || scenarioId) { this.tutorial = tutorial ?? null; this.scenario = scenarioId ?? null; this.snap = this.build(); this.emit(); }
  }

  // --- Tutorial ------------------------------------------------------------

  /** Replace the tutorial state (the coach card advances it). */
  setTutorial(t: TutorialState | null): void {
    this.tutorial = t;
    this.snap = this.build();
    this.emit();
  }

  // --- Driver --------------------------------------------------------------

  /** Real-time driver (requestAnimationFrame). Not started by default so tests stay deterministic. */
  start(): void {
    if (this.raf !== null || this.timer !== null) return;
    let last = performance.now();
    const frame = (now: number) => {
      this.advance(now - last);
      last = now;
      this.raf = requestAnimationFrame(frame);
    };
    if (typeof requestAnimationFrame === "function") this.raf = requestAnimationFrame(frame);
    else this.timer = setInterval(() => { const n = performance.now(); this.advance(n - last); last = n; }, 50);
  }
  stop(): void {
    if (this.raf !== null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(this.raf);
    if (this.timer) clearInterval(this.timer);
    this.raf = null; this.timer = null;
  }

  /** Advance by `ms` of real time at the current speed; one snapshot per call. Returns days stepped. */
  advance(ms: number): number {
    const granted = this.clock.advance(ms);
    let days = 0;
    if (granted > 0) {
      // A pause from inside the game (the tutorial's deregulation day, bankruptcy, the campaign review) ends the batch on that day.
      while (days < granted) { this.stepOne(); days++; if (this.clock.speed === 0) break; }
      this.syncSpeed();
      this.collect();
      this.emit();
    }
    return days;
  }

  /** Step exactly `n` days regardless of speed (tests, fast-forward). */
  stepDays(n: number): void {
    for (let i = 0; i < n; i++) this.stepOne();
    if (n > 0) { this.collect(); this.emit(); }
  }

  private stepOne(): void {
    // A bankrupt airline is frozen: nothing more to simulate (and the sim would hand back its last events again).
    if (this.frozen()) { this.clock.setSpeed(0); return; }
    const wasInDistress = this.sim.credit?.distressSinceDay != null;
    const speedBefore = this.sim.speed;
    this.sim = stepDay(this.sim);
    // The sim pauses itself for a takeover bid and for the closing of a deal (deals/): keep the clock in step.
    if (speedBefore !== 0 && this.sim.speed === 0) this.clock.setSpeed(0);
    // Distress is easy to miss at high speed: pause the day it starts and again two weeks before bankruptcy, so there is time to act.
    const since = this.sim.credit?.distressSinceDay;
    if (since != null && !this.sim.credit?.bankrupt) {
      const left = CREDIT_PARAMS.graceDays - (this.sim.world.day - since);
      if (!wasInDistress || left === DISTRESS_FINAL_PAUSE_DAYS) this.clock.setSpeed(0);
    }
    if (this.tutorial && !this.tutorial.deregulated) {
      const t = deregulateIfDue(this.tutorial, this.sim.world.day);
      if (t !== this.tutorial) {
        this.tutorial = t;
        this.clock.setSpeed(0); // a moment to read the news
        this.say(this.sim.world.day, "good", `Airline Deregulation Act signed (${DEREGULATION_LABEL}). You may now open routes of your own choosing.`);
      }
    }
    const snap = this.sim.events.find((e): e is Extract<SimEvent, { kind: "finance" }> => e.kind === "finance");
    if (snap) this.ledger.push(dayRecord(snap.snapshot, this.sim.routeReports, this.sim.credit?.lastInterestUsd ?? 0, this.sim.diversity?.lastUsd ?? 0,
      // The indirect line scales with ticket revenue; card and Wi-Fi income are in snapshot.revenue but not in the sim's base.
      playerIndirectUsd(this.sim, snap.snapshot.revenue - (this.sim.amenities?.lastRevenueUsd ?? 0)), this.sim.amenities?.lastCostUsd ?? 0, this.sim.amenities?.lastRevenueUsd ?? 0));
    if (this.frozen()) this.clock.setSpeed(0); // the sim has paused itself (bankruptcy or the campaign review); keep the clock in step
    const raised = this.engine.onDay(this.sim, this.pending);
    if (raised.length) this.pending = [...this.pending, ...raised];
    // Drain regularly so the sim queue (cap 2000) never drops events at high speed.
    if (this.sim.pendingEvents.length > 400) this.collect();
    const expired = this.pending.filter((p) => p.expiresDay <= this.sim.world.day);
    if (expired.length) {
      // A card that lapses unanswered says so (deep dive #32), so it does not just vanish from the dock.
      for (const p of expired) {
        this.engine.resolved(p.id, this.sim.world.day);
        // An option with no command is what happens anyway (a delivery card's "fly" when the scheduler already uses the aircraft,
        // else its "spare"); name the first such option so the player knows the outcome.
        const stays = p.options.find((o) => o.id in p.commands && p.commands[o.id] === null);
        this.say(this.sim.world.day, "info", `${p.title.replace(/\.$/, "")}: no answer in ${DECISION_PARAMS.expiryDays} days, so the card closed.${stays ? ` The default holds: ${stays.label.charAt(0).toLowerCase()}${stays.label.slice(1)}.` : ""}`);
      }
      this.pending = this.pending.filter((p) => !expired.includes(p));
      }
  }

  /** Turn queued sim events into feed notices. */
  private collect(): void {
    const { state, events } = drainEvents(this.sim);
    this.sim = state;
    for (const e of events) {
      if (e.kind !== "notice" || QUIET.test(e.text)) continue;
      const sev = classifyNotice(e.text);
      this.say(e.day, sev, e.text);
    }
    const cash = this.sim.world.cash;
    const today = this.sim.world.day;
    if (cash < LOW_CASH_USD && !this.lowCash) {
      this.lowCash = true;
      this.lastOverdrawnAlert = today;
      this.say(today, "alert", `Cash is down to ${formatMoney(cash)}. Delivery balances and running costs keep falling due: slow your orders or close routes that lose money.`);
    } else if (cash >= LOW_CASH_USD * 1.5) this.lowCash = false;
    // Overdrawn is not a one-off event: say so again every month while it lasts (not saved; a loaded game is told once more).
    // In distress the sim sends its own monthly reminder, so only the milder overdraft case is repeated here.
    else if (cash < 0 && this.sim.credit?.distressSinceDay == null && today - this.lastOverdrawnAlert >= 30) {
      this.lastOverdrawnAlert = today;
      this.say(today, "warn", `Still overdrawn: cash is ${formatMoney(cash)} against a credit line of ${formatMoney(creditStatus(this.sim).limitUsd)}.`);
    }
  }

  private say(day: Day, severity: Severity, text: string): void {
    this.notices = trimNotices([{ id: this.nextNotice++, day, severity, text }, ...this.notices], NOTICE_LIMIT);
  }

  private syncSpeed(): void {
    if (this.sim.speed !== this.clock.speed) this.sim = { ...this.sim, speed: this.clock.speed };
  }

  // --- SimBridge -----------------------------------------------------------

  getState = (): SimSnapshot => this.snap;
  subscribe = (l: () => void): (() => void) => { this.listeners.add(l); return () => { this.listeners.delete(l); }; };

  /** Direct read access for tests and debugging. */
  get simState(): SimState { return this.sim; }

  setSpeed(speed: Speed): void {
    if (speed === this.clock.speed || (speed > 0 && this.frozen())) return;
    this.clock.setSpeed(speed);
    this.syncSpeed();
    this.emit();
  }

  getSim = (): SimState => this.sim;

  dispatch(cmd: Command | OfferCommand | CabinCommand | PlannerCommand | HubCommand | FinanceCommand | CampaignCommand | CategoryRouteCommand | AmenityCommand | DealCommand): CommandResult | void {
    if (cmd.kind === "setSpeed") {
      if (![0, 1, 2, 3, 4, 5].includes(cmd.speed)) return { ok: false, error: { code: "invalid_speed", message: "Speed must be 0 to 5." } };
      this.setSpeed(cmd.speed);
      return { ok: true };
    }
    const cur = cmd.kind === "updateRoute" ? this.sim.world.routes.find((r) => r.id === cmd.id)?.fares : undefined;
    const blocked = regulationBlock(this.tutorial, cmd as { kind: string }, cur);
    if (blocked) return { ok: false, error: { code: "regulated", message: blocked } };
    const { state, result } = applyCommand(this.sim, cmd);
    this.sim = state;
    this.collect();
    if (!result.ok) {
      this.emit();
      return { ok: false, error: { code: result.error, message: result.message } };
    }
    this.emit();
    switch (result.kind) {
      case "openRoute": return { ok: true, routeId: result.routeId, warnings: result.warnings };
      case "updateRoute": return { ok: true, routeId: result.routeId, warnings: result.warnings };
      case "closeRoute": return { ok: true, routeId: result.routeId };
      case "cancelOrder": return { ok: true, orderId: result.orderId };
      case "orderAircraft": return { ok: true, orderId: result.orderId };
      case "acceptOffer": return { ok: true, orderId: result.orderId, offerId: result.offerId };
      case "dismissOffer": return { ok: true, offerId: result.offerId };
      default: return { ok: true };
    }
  }

  /** Test hook (window.__argTest): force an inbound takeover bid now. Rivals start with the player's cash, so none can pay a premium
   *  early on; if nobody can, the rivals are backed with $1.5B each first (as the sim's deal tests do) so the bid can be made. */
  forceTakeoverBid(): boolean {
    let next = forceInboundBid(this.sim);
    if (!next && this.sim.rivals) {
      const backed = { ...this.sim, rivals: { ...this.sim.rivals, airlines: this.sim.rivals.airlines.map((a) => ({ ...a, cash: a.cash + 1_500_000_000 })) } };
      next = forceInboundBid(backed);
    }
    if (!next) return false;
    this.sim = next;
    this.clock.setSpeed(0);
    this.syncSpeed();
    this.collect();
    this.emit();
    return true;
  }

  decide(decisionId: string, optionId: string): void {
    const d = this.pending.find((x) => x.id === decisionId);
    if (!d) return;
    this.pending = this.pending.filter((x) => x !== d);
    this.engine.resolved(d.id, this.sim.world.day);
    const opt = d.options.find((o) => o.id === optionId);
    const cmd = d.commands[optionId];
    if (cmd) {
      const res = this.dispatch(cmd);
      if (res && !res.ok) {
        this.say(this.sim.world.day, "alert", `Could not carry out "${opt?.label ?? optionId}": ${res.error.message}`);
      }
    } else if (opt) {
      this.say(this.sim.world.day, "info", `Decision: ${opt.label} (${d.title}).`);
    }
    this.emit();
  }

  // --- Snapshot ------------------------------------------------------------

  private build(): SimSnapshot {
    const sim = this.sim;
    const recent = this.ledger.slice(-30);
    const profitSeries = recent.map((r) => r.profit);
    return {
      day: sim.world.day,
      speed: this.clock.speed as Speed,
      cash: sim.world.cash,
      profit30: profitSeries.reduce((a, b) => a + b, 0),
      profitSeries,
      notices: this.notices,
      decisions: this.decisionsView(),
      routes: sim.world.routes,
      airline: { name: sim.airlineName, hub: sim.baseAirport ?? "" },
      fleet: buildFleet(sim),
      orders: buildOrders(sim),
      offers: this.offersView(),
      rivals: this.rivalsView(),
      reports: sim.routeReports,
      ledger: this.ledger.slice(),
      credit: creditStatus(sim),
      review: this.reviewView(),
      diversity: fleetDiversity(sim),
      tutorial: this.tutorial,
      scenario: this.scenario,
    };
  }

  /** The end-of-campaign review while it is due (the sim is paused on its end date); null otherwise. Cached per sim state. */
  private reviewOf: SimState | null = null;
  private reviewCache: CampaignReview | null = null;
  private reviewView(): CampaignReview | null {
    if (!campaignReviewDue(this.sim)) return null;
    if (this.reviewOf !== this.sim) { this.reviewOf = this.sim; this.reviewCache = campaignReview(this.sim); }
    return this.reviewCache;
  }

  /** The sim will not advance: bankrupt, or the campaign review is due and not dismissed. */
  private frozen(): boolean {
    return isBankrupt(this.sim) || campaignReviewDue(this.sim);
  }

  private offersOf: SimState["offers"] | null = null;
  private offersCache: OfferItem[] = [];
  /** Offer cards for the UI; keeps the same array while the sim's offer list is unchanged. */
  private offersView(): OfferItem[] {
    if (this.offersOf !== this.sim.offers) {
      this.offersOf = this.sim.offers;
      this.offersCache = buildOffers(this.sim);
    }
    return this.offersCache;
  }

  private rivalsOf: object | null = null;
  private rivalsCache!: RivalsView;
  /** Fogged rival view; recomputed when the rival state or the player's route list changes. */
  private rivalsView(): RivalsView {
    const key = this.sim.rivals ?? this.sim.world.routes;
    if (this.rivalsOf !== key || this.rivalsRoutes !== this.sim.world.routes) {
      this.rivalsOf = key; this.rivalsRoutes = this.sim.world.routes;
      this.rivalsCache = buildRivalsView(this.sim);
    }
    return this.rivalsCache;
  }
  private rivalsRoutes: object | null = null;

  private viewOf: PendingDecision[] | null = null;
  private view: Decision[] = [];
  /** Public card list; keeps the same array while the pending set is unchanged so subscribers can skip renders. */
  private decisionsView(): Decision[] {
    if (this.viewOf !== this.pending) {
      this.viewOf = this.pending;
      this.view = this.pending.map(({ commands: _c, expiresDay: _e, key: _k, ...d }): Decision => d);
    }
    return this.view;
  }

  private emit(): void {
    this.snap = this.build();
    for (const l of this.listeners) l();
  }
}

// --- Snapshot helpers ------------------------------------------------------

export function buildFleet(sim: SimState): FleetItem[] {
  const routeName = new Map(sim.world.routes.map((r) => [r.id, `${r.origin}–${r.destination}`]));
  const flies = new Map<Id, string[]>();
  for (const rep of Object.values(sim.routeReports)) {
    const n = routeName.get(rep.routeId);
    if (!n) continue;
    for (const id of rep.scheduling?.aircraftIds ?? []) flies.set(id, [...(flies.get(id) ?? []), n]);
  }
  const types = new Map(sim.aircraftTypes.map((t) => [t.id, t]));
  const day = sim.world.day;
  return sim.world.fleet.map((ac): FleetItem => {
    const meta = sim.fleetMeta[ac.id];
    const item: FleetItem = {
      id: ac.id, tail: ac.tailNumber, typeId: ac.typeId, typeName: shortTypeLabel(ac.typeId),
      status: ac.status, ageYears: ac.ageDays / 365.25, seats: layoutSeats(ac.layout), layout: ac.layout, routes: flies.get(ac.id) ?? [],
      hub: ac.hubId ?? homeHubOf(sim),
    };
    if (ac.financing) item.financing = ac.financing;
    item.holding = holdingOf(sim, ac);
    item.retireYear = dayToDate(day + Math.max(0, LIFECYCLE_PARAMS.maxAgeYears * LIFECYCLE_PARAMS.daysPerYear - ac.ageDays)).year;
    if (meta?.maintenance?.refit) item.refit = true;
    if (meta?.maintenance && (meta.maintenance.refit || maintenanceEnabled())) item.check = { kind: meta.maintenance.check, endDay: meta.maintenance.endDay, daysRemaining: Math.max(0, meta.maintenance.endDay - day) };
    if (ac.status === "delivery" && meta?.deliveryDay != null) item.deliveryDay = meta.deliveryDay;
    if (meta?.orderId) item.orderId = meta.orderId;
    if (meta && ac.status !== "delivery" && maintenanceEnabled()) {
      let best: FleetItem["nextCheck"];
      for (const kind of ["B", "C", "D"] as const) {
        const inDays = meta.intervals[kind] - meta.daysSince[kind];
        if (!best || inDays < best.inDays) best = { kind, inDays: Math.max(0, inDays) };
      }
      item.nextCheck = best;
    }
    return item;
  });
}

export function buildOrders(sim: SimState): OrderItem[] {
  const types = new Map(sim.aircraftTypes.map((t) => [t.id, t]));
  const status = new Map(sim.world.fleet.map((a) => [a.id, a.status]));
  return sim.orders.map((o) => ({
    id: o.id, typeId: o.typeId, typeName: shortTypeLabel(o.typeId), count: o.count,
    // Delivered = ordered minus still waiting. Aircraft retired or sold since delivery have left the order's list, so counting the
    // list would call them undelivered (older saves keep the original count: "0 of 1 delivered" for a retired aircraft).
    delivered: Math.max(0, o.count - o.aircraftIds.filter((id) => status.get(id) === "delivery").length),
    orderDay: o.orderDay, deliveryDays: o.deliveryDays,
    firstDelivery: o.deliveryDays.length ? Math.min(...o.deliveryDays) : o.orderDay, lastDelivery: o.deliveryDays.length ? Math.max(...o.deliveryDays) : o.orderDay,
    unitPriceUsd: o.unitPriceUsd, discount: o.discount, depositUsd: o.depositUsd, seats: layoutSeats(o.layout),
    financing: o.financing,
  }));
}

export function buildOffers(sim: SimState): OfferItem[] {
  const types = new Map(sim.aircraftTypes.map((t) => [t.id, t]));
  return sim.offers.map((o): OfferItem => {
    const t = types.get(o.typeId);
    return {
      ...o,
      typeName: shortTypeLabel(o.typeId),
      seats: layoutSeats(o.layout ?? (t ? defaultLayout(t) : { sections: [] })),
    };
  });
}
