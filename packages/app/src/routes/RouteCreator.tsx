import { shortTypeLabel } from "../aircraft/names";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Airport, CabinClass, Fares, Route } from "@arg/contracts";
import { aircraftTypes, airportById } from "@arg/data";
import { AircraftPicker } from "../aircraft/AircraftPicker";
import { rangeNote, routeBlock, usableRangeKm } from "../aircraft/availability";
import { usePickerMemory } from "../aircraft/memory";
import { categoryBlockHours, dayToDate, fuelCostWeekly, protectedFrequency, routeHourSummary } from "@arg/sim";
import { categoriesOf, defaultCategoryFor } from "../fleet/categories";
import { ownedOrOrderedTypeIds } from "../fleet/typeTable";
import { useUi } from "../store";
import { bridge, useSim } from "../sim/useSim";
import { routeCompetitors } from "../rivals/helpers";
import { AirportField } from "./AirportField";
import { FrequencyBars } from "./charts";
import { FrequencyField, useDebounced } from "./editor";
import { Chip, DisplacedBlock, FuelCheck, HoursGauge, Ring } from "./creatorParts";
import { fareNote } from "../shell/inputNotes";
import { IconClose, IconPause, IconPeople, IconPlane, IconStar, IconSwap } from "../shell/icons";
import {
  bestFrequency, bestType, CABINS, eligibleTypes, fareHint, faresToText, frequencySweep, liveFrequencySweep, marketFares, marketInfo, parseFares, projectRoute, rivalPresence, routeName, isWorldField,
  LIVE_SWEEP_FREQS, openingFares, OPENING_FARE_LOAD_FACTOR, operatingMix, parseTargetLf, previewNewRoute, profitBasis, substitutionText, TARGET_LF_MESSAGE, validateRouteDraft, type RouteDraft,
} from "./helpers";
import { pct, usd, usdSigned } from "./fmt";
import { useCreation, useToasts } from "./store";
import { HubMoveCallout } from "./HubMoveCallout";

const SEG_LABEL = { business: "Business", leisure: "Leisure", vfr: "Family", budget: "Budget" } as const;
const SEG_LONG = { business: "Business travellers", leisure: "Leisure travellers", vfr: "Visiting friends and relatives", budget: "Budget travellers" } as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function RouteCreator() {
  const c = useCreation();
  const speed = useSim().speed;
  // Sandbox rule: the game stays paused while the creator is open.
  useEffect(() => { if (speed !== 0) bridge.setSpeed(0); }, [speed]);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titleRef.current?.focus({ preventScroll: true }); }, []);
  const origin = c.origin ? airportById.get(c.origin) : undefined;
  const destination = c.destination ? airportById.get(c.destination) : undefined;
  return (
    <>
      <header className="rp-head rc-head">
        <h2 id="rp-title" tabIndex={-1} ref={titleRef}>New route</h2>
        <span className="rc-pill" role="status" aria-label="Paused: route draft" title="Paused. The route is a draft until Open route; opening a hub or outstation is a separate purchase, paid when you confirm it.">
          <IconPause size={13} />
        </span>
        <button type="button" className="icon-btn sandbox-close" aria-label="Close sandbox and resume the clock" title="Close (Esc)" onClick={() => c.end()}><IconClose size={16} /></button>
      </header>
      <div className="rp-scroll">
        <div className="rp-pair">
          <AirportField label="From" value={c.origin} onChange={(id) => (id ? c.assign(id, "origin") : c.clear("origin"))} exclude={c.destination ? [c.destination] : []}
            picking={c.pick === "origin"} onPickMode={() => c.setPick("origin")} autoFocus={!c.origin} />
          <button type="button" className="icon-btn rp-swap" aria-label="Swap origin and destination" title="Swap" disabled={!c.origin && !c.destination} onClick={c.swap}><IconSwap size={16} /></button>
          <AirportField label="To" value={c.destination} onChange={(id) => (id ? c.assign(id, "destination") : c.clear("destination"))} exclude={c.origin ? [c.origin] : []}
            picking={c.pick === "destination"} onPickMode={() => c.setPick("destination")} />
        </div>
        {origin && destination ? (
          <PairSandbox key={`${origin.id}-${destination.id}`} originId={origin.id} destinationId={destination.id} />
        ) : null}
      </div>
    </>
  );
}

function PairSandbox({ originId, destinationId }: { originId: string; destinationId: string }) {
  const { day, routes } = useSim();
  const push = useToasts((s) => s.push);
  const end = useCreation((s) => s.end);
  const selectUi = useUi((s) => s.select);
  const a = airportById.get(originId)!, b = airportById.get(destinationId)!;
  const wkDay = Math.floor(day / 7) * 7;
  // The calendar year of today, not of the week's first day (1 Jan can fall in the previous year's last week).
  const year = dayToDate(day);
  const market = useMemo(() => marketInfo(a, b), [a, b]);
  const rival = useMemo(() => rivalPresence(a, b), [a, b]);
  // World field: the airlines that really fly this trip (same as the Competitors screen), not the classic stand-in.
  const rivalsView = useSim().rivals;
  const world = isWorldField();
  const real = useMemo(() => (world ? routeCompetitors(rivalsView, a.id, b.id) : null), [world, rivalsView, a.id, b.id]);
  const types = useMemo(() => eligibleTypes(a, b, year.year), [a, b, year.year]);
  const existing = routes.find((r) => (r.origin === originId && r.destination === destinationId) || (r.origin === destinationId && r.destination === originId));
  const mf = useMemo(() => marketFares(market.distanceKm, a, b), [market.distanceKm, a, b]);

  const ownedBest = (x: Airport, y: Airport, d: number) => {
    const owned = new Set((bridge.getSim?.()?.world.fleet ?? []).filter((ac) => ac.status === "active").map((ac) => ac.typeId));
    return owned.size > 0 ? bestType(x, y, d, 7, undefined, (t) => owned.has(t.id)) : null;
  };
  // Only types the airline owns or has on order can be picked; the rest are hidden, not offered.
  const fleetNow = useSim().fleet;
  const ownedIds = useMemo(() => ownedOrOrderedTypeIds(fleetNow), [fleetNow]);
  const ownedTypes = useMemo(() => aircraftTypes.filter((t) => ownedIds.has(t.id)), [ownedIds]);
  const [typeId, setTypeId] = useState(() => {
    const last = usePickerMemory.getState().last.route;
    const lastOk = last && ownedIds.has(last) ? types.find((o) => o.type.id === last && o.available) : undefined;
    // Default to the most profitable type the airline already owns that can fly the pair, else the first owned type that can.
    return lastOk?.type.id ?? ownedBest(a, b, wkDay)?.id ?? types.find((t) => t.available && ownedIds.has(t.type.id))?.type.id ?? "";
  });
  const [freq, setFreq] = useState<number>(() => {
    const t = typeId;
    if (!t) return 7;
    // With a live sim, size it against the real network, fleet and rivals; the standalone sweep (own notional fleet, no rival schedules) can
    // find every frequency loss-making and fall back to 1 a week, which is a pointless default.
    const live = bridge.getSim?.() ?? null;
    if (live && t) {
      const fares0: Fares = { Y: mf.Y };
      // Block hours at the origin hub cap the frequency the hub can fly; never default above it.
      const perWk = routeHourSummary(live, originId, destinationId, t, 1).needed;
      const fitFreq = perWk > 0 ? Math.floor(routeHourSummary(live, originId, destinationId, t, 1).free / perWk) : 0;
      let best: { f: number; profit: number; full: boolean } | null = null;
      for (const f of [3, 5, 7, 10, 14, 21, 28, 35]) {
        if (f > fitFreq) continue;
        const pv = previewNewRoute(live, { origin: originId, destination: destinationId, weeklyFrequency: f, fares: fares0, typeId: t });
        if (!pv || !pv.figures.feasible || pv.operatedFraction <= 0) continue;
        const full = pv.operatedFraction >= 0.97;
        // Network effect counts: a frequency that takes aircraft off the airline's other routes is not a good default.
        const net = pv.figures.profit + pv.otherRoutesDelta;
        if (!best || (full && !best.full) || (full === best.full && net > best.profit)) best = { f, profit: net, full };
      }
      if (best && best.profit > 0) return best.f;
      return Math.max(1, Math.min(fitFreq, best?.f ?? fitFreq));
    }
    return bestFrequency(frequencySweep({ origin: originId, destination: destinationId, weeklyFrequency: 7, fares: { Y: mf.Y }, typeId: t }, wkDay))?.frequency ?? 7;
  });
  const [fareText, setFareTextRaw] = useState<Record<CabinClass, string>>(() => faresToText({ Y: mf.Y }));
  // The suggested opening fare follows type and frequency until the player types a fare of their own.
  const [fareTouched, setFareTouched] = useState(false);
  const setFareText = (t: Record<CabinClass, string>) => { setFareTouched(true); setFareTextRaw(t); };
  const parsed = parseFares(fareText);
  const fares: Fares = parsed ?? { Y: mf.Y };
  const draft: RouteDraft = useMemo(
    () => ({ origin: originId, destination: destinationId, weeklyFrequency: freq, fares, typeId }),
    [originId, destinationId, freq, typeId, fares.Y, fares.W, fares.J, fares.F], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const dDraft = useDebounced(draft, 220);
  const settling = dDraft !== draft;
  const week = useMemo(() => (typeId ? projectRoute({ ...dDraft, id: "draft" }, wkDay) : null), [dDraft, wkDay, typeId]);
  // With a live sim the headline figures use the player's own fleet (substitutes included), rivals and hub network; otherwise the standalone model.
  const sim = bridge.getSim?.() ?? null;
  // Suggested opening fare: the fare that clears about 85% load on the live model at this type and frequency (the benchmark fare filled routes to 100%).
  const sugKey = useDebounced({ typeId, freq }, 300);
  const suggested = useMemo(
    () => (sim && sugKey.typeId ? openingFares(sim, { origin: originId, destination: destinationId, weeklyFrequency: sugKey.freq, fares: { Y: mf.Y }, typeId: sugKey.typeId }) : null),
    [sugKey.typeId, sugKey.freq, originId, destinationId, mf.Y, sim?.world.day, sim?.world.fleet], // eslint-disable-line react-hooks/exhaustive-deps
  );
  useEffect(() => { if (!fareTouched && suggested) setFareTextRaw(faresToText(suggested)); }, [suggested, fareTouched]);
  const categories = useMemo(() => categoriesOf(sim), [sim?.planner]); // eslint-disable-line react-hooks/exhaustive-deps
  // Routes default to a category (owner rule): the one the chosen type's aircraft are in. null = that default; "" = this type only.
  const [catChoice, setCategoryId] = useState<string | null>(null);
  useEffect(() => { setCategoryId(null); }, [typeId]);
  const defaultCat = useMemo(() => defaultCategoryFor(sim, aircraftTypes.find((t) => t.id === typeId)), [sim?.planner, sim?.world.fleet, typeId]); // eslint-disable-line react-hooks/exhaustive-deps
  const categoryId = catChoice ?? defaultCat?.id ?? "";
  const category = categories.find((x) => x.id === categoryId);
  // Block-hour pool of the origin hub for the chosen type (live figures); with an aircraft category, the category's pool. The open command
  // refuses more hours than are free there, so capFreq is the most this route can open at. The live preview would otherwise price the
  // requested frequency with substitute types (a cold review saw "Profit / wk at 3/wk" showing the 10/wk figure).
  const perFlight = sim && typeId ? routeHourSummary(sim, originId, destinationId, typeId, 1) : null;
  const typeHours = sim && typeId ? routeHourSummary(sim, originId, destinationId, typeId, freq) : null;
  const catPool = sim && category ? categoryBlockHours(sim, category.id, originId) : null;
  const hours = typeHours && catPool ? { needed: typeHours.needed, available: catPool.available, used: catPool.used, free: catPool.free } : typeHours;
  const capFreq = hours && perFlight && perFlight.needed > 0 ? Math.max(0, Math.floor((hours.free + 1e-9) / perFlight.needed)) : Infinity;
  const previewFreq = capFreq >= 1 ? Math.min(dDraft.weeklyFrequency, capFreq) : dDraft.weeklyFrequency;
  const livePrevAll = useMemo(
    () => (sim && typeId ? previewNewRoute(sim, { ...dDraft, weeklyFrequency: previewFreq }, undefined, category?.id) : null),
    [dDraft, previewFreq, typeId, sim?.world.day, sim?.world.fleet, category?.id], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // No aircraft could fly it today: keep the standalone "planned, not yet operating" projection (what it would earn once you have the aircraft) instead of an idle-route loss.
  const planned = !!livePrevAll && !livePrevAll.ownershipIncluded && livePrevAll.operatedFraction === 0;
  const livePrev = planned ? null : livePrevAll;
  const ev = livePrev ? { ...(week?.evaluation ?? livePrev.figures), ...livePrev.figures } : week?.evaluation;
  const operating = livePrev ? operatingMix(livePrev.scheduling, sim!.world.fleet) : [];
  const substituted = substitutionText(typeId, operating, shortTypeLabel);
  // The bars come from the headline's model: the live sweep on your network, fleet and rivals when the route can fly now, else the standalone
  // model (which the headline then uses too). Mixing them coloured bars red while the headline was profitable. Repriced once a sim week.
  const liveSweep = !!sim && !!typeId && !planned;
  const fareSweep = useMemo(
    () => (!typeId ? [] : liveSweep ? liveFrequencySweep(sim!, dDraft, category?.id) : frequencySweep(dDraft, wkDay)),
    [dDraft.origin, dDraft.destination, dDraft.typeId, dDraft.fares, wkDay, typeId, liveSweep, sim?.world.fleet, category?.id], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // While the fare follows the frequency (the player has not typed one), each bar is priced at its own suggested fare, as the headline
  // would be if that bar were picked; else the bars moved whenever the frequency changed. A fare search per bar costs ~50 ms, so the
  // sweep runs one frequency per task and swaps in when done; until then the bars use the fares on screen and the caption says so.
  const autoFares = liveSweep && !fareTouched;
  const autoKey = `${originId}|${destinationId}|${typeId}|${category?.id ?? ""}|${wkDay}|${sim?.world.fleet.length ?? 0}`;
  const [autoSweep, setAutoSweep] = useState<{ key: string; points: ReturnType<typeof liveFrequencySweep> } | null>(null);
  useEffect(() => {
    if (!autoFares || !sim || !typeId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const pts: ReturnType<typeof liveFrequencySweep> = [];
    let i = 0;
    const step = () => {
      if (cancelled) return;
      const f = LIVE_SWEEP_FREQS[i++]!;
      const base = { origin: originId, destination: destinationId, weeklyFrequency: f, fares: { Y: mf.Y }, typeId };
      const fares = openingFares(sim, base);
      pts.push(fares ? liveFrequencySweep(sim, { ...base, fares }, category?.id, [f])[0]! : { frequency: f, profit: 0, revenue: 0, loadFactor: 0, feasible: false });
      if (i < LIVE_SWEEP_FREQS.length) timer = setTimeout(step, 0);
      else setAutoSweep({ key: autoKey, points: pts });
    };
    timer = setTimeout(step, 120);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [autoKey, autoFares]); // eslint-disable-line react-hooks/exhaustive-deps
  const ownFares = autoFares && autoSweep?.key === autoKey;
  const sweep = ownFares ? autoSweep!.points : fareSweep;
  // The suggestion must be something the origin hub can actually fly: the open command refuses more block hours than are free there.
  // "Best" is the most profitable frequency within the cap, and only if it makes money: never a star on a loss.
  // When only bars past the hours cap are green, the caption must say the cap is the problem, not the market.
  const aboveCapWins = sweep.some((p) => p.feasible && p.frequency > capFreq && p.profit > 0);
  const best = useMemo(() => { const b = bestFrequency(sweep.filter((p) => p.frequency <= capFreq)); return b && b.profit > 0 ? b : null; }, [sweep, capFreq]);
  // Open at Best: the first frequency above is priced at the market fare, the bars at their own opening fares, so the two often
  // disagreed (3/wk against a starred 10/wk in playtests). Once the bars are priced, an untouched draft moves to Best, once. Best is
  // capped at the free hours, so the move never takes aircraft off another route.
  const firstFreq = useRef(freq);
  const [snapped, setSnapped] = useState(false);
  useEffect(() => {
    if (snapped || !ownFares || !best) return;
    setSnapped(true);
    if (freq === firstFreq.current && best.frequency !== freq) setFreq(best.frequency);
  }, [ownFares, best]); // eslint-disable-line react-hooks/exhaustive-deps
  // Until that move, a "Use best" button would offer what is about to happen anyway (playtest round 3 saw 10/wk, a button, then 21/wk).
  const snapPending = autoFares && !snapped && freq === firstFreq.current;
  // "Use best" now comes from the same sweep as the bars and the headline, so it is offered only when it beats the current figure.
  const useBest = !snapPending && best && (!livePrev || best.profit > livePrev.figures.profit) ? { frequency: best.frequency, profit: best.profit } : null;
  const selectedType = aircraftTypes.find((t) => t.id === typeId);
  const issue = typeId ? validateRouteDraft(draft, routes, undefined, undefined, wkDay) : { code: "no_type", message: "No owned type can fly this pair." };
  const hoursShort = !!hours && hours.needed > hours.free + 1e-9;
  // What the projection below really shows: it is priced at the most the hub's free block hours allow (capFreq), whatever is asked.
  const achievable = hoursShort ? Math.min(freq, capFreq) : freq;
  // Capped to nothing: there is no flight to project, so the KPIs show a dash rather than figures for a route that would not fly.
  const noFlights = hoursShort && achievable === 0;
  const capLine = hoursShort && hours ? (achievable === 0 ? `Needs ${hours.needed.toFixed(1)} block h/wk, ${Math.max(0, hours.free).toFixed(1)} free: not enough for even one flight a week, so there is nothing to project and Open route is disabled.` : `Needs ${hours.needed.toFixed(1)} block h/wk, ${Math.max(0, hours.free).toFixed(1)} free: flies ${achievable}/wk at most. The figures below are for ${achievable}/wk, not the ${freq}/wk requested, and Open route is disabled.`) : null;
  // Existing routes this one would take round trips from (the scheduler's answer, before any cap): shown, and the button says so.
  // The figures are priced at the cap, which by construction displaces nothing, so the cuts come from the frequency actually asked for.
  const askPrev = useMemo(
    () => (sim && typeId && livePrev && previewFreq < dDraft.weeklyFrequency ? previewNewRoute(sim, dDraft, undefined, category?.id) : null),
    [dDraft, previewFreq, typeId, !!livePrev, sim?.world.day, sim?.world.fleet, category?.id], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const cuts = ((askPrev ?? livePrev)?.displaced ?? []).map((d) => ({ ...d, name: routeName(routes.find((r) => r.id === d.routeId) ?? { origin: "?", destination: "?" }) }));
  const protect = () => {
    if (!sim) return;
    const f = protectedFrequency(sim, dDraft, { categoryId: category?.id });
    if (f > 0) { setFreq(f); push("info", `${f}/wk keeps your other routes' flights.`); }
    else push("alert", "Even one flight a week would take aircraft time from your other routes. Add aircraft or pick another type.");
  };
  const [lfText, setLfText] = useState("");
  const lf = parseTargetLf(lfText);
  const [openError, setOpenError] = useState<string | null>(null);
  useEffect(() => { setOpenError(null); }, [freq, typeId]);

  const open = () => {
    if (!parsed) { push("alert", "Economy fare required; other cabins positive or blank."); return; }
    if (!lf.ok) { push("alert", TARGET_LF_MESSAGE); return; }
    const routeDraft: RouteDraft = { ...draft, targetLoadFactor: lf.value ?? undefined };
    const res = category
      ? bridge.dispatch({ kind: "openCategoryRoute", route: routeDraft, categoryId: category.id })
      : bridge.dispatch({ kind: "openRoute", route: routeDraft });
    if (res && !res.ok) { setOpenError(res.error.message); push("alert", res.error.message); return; }
    const r: Route | undefined = bridge.getState().routes.find((x) => x.origin === originId && x.destination === destinationId);
    push("good", `Opened ${routeName(draft)}: ${freq}/wk, ${category ? `flown by "${category.name}"` : typeId}.`);
    if (res && res.ok && "warnings" in res && res.warnings && res.warnings.length > 0) push("alert", res.warnings.join(" "));
    end();
    if (r) selectUi({ kind: "route", id: res && res.ok && res.routeId ? res.routeId : r.id });
  };

  const existingMsg = existing ? `Already flown: ${routeName(existing)}.` : null;
  const issueMsg = issue && issue.code !== "duplicate_route" ? issue.message : null;
  const fareMsg = parsed ? null : "Economy fare required.";
  const lfMsg = lf.ok ? null : TARGET_LF_MESSAGE;
  // The same rules the open command applies: a button that is certain to be refused is disabled and says why.
  const blockedReason = existing ? "This pair is already flown; update that route instead."
    : issue ? issue.message
    : hoursShort ? `Not enough block hours free at ${originId}: fewer flights or another aircraft.`
    : null;
  // Said beside the disabled button too, not only in its tooltip (playtest round 3 hit it on a third route and found no reason).
  const hoursMsg = !existing && !issue && hoursShort ? `Needs more aircraft hours at ${originId}` : null;
  const footMsgs = [issueMsg, hoursMsg, fareMsg, lfMsg, openError].filter((m): m is string => !!m);
  const mix = (Object.keys(market.shares) as Array<keyof typeof market.shares>);
  const kRivals = real
    ? [
      ...real.nonstop.map((r) => ({ key: `n-${r.name}`, text: `${r.name} ${r.weeklyFrequency}/wk`, title: `${r.name}: ${r.weeklyFrequency}/wk nonstop on ${r.typeId}, ${usd(r.fareBand.low)}–${usd(r.fareBand.high)}` })),
      ...(real.oneStop.length > 0 ? [{ key: "one", text: `${real.oneStop.length} one-stop`, title: real.oneStop.map((o) => `${o.name} via ${o.via} ${o.weeklyFrequency}/wk`).join("\n") }] : []),
    ]
    : rival.directFrequency > 0 || rival.oneStop
      ? [{ key: "r", text: `${rival.directFrequency}/wk · ~${usd(rival.fare)}`, title: `Rivals: ${rival.directFrequency}/wk nonstop, about ${rival.directSeats} seats a flight, about ${usd(rival.fare)}${rival.oneStop ? `; one-stop about ${usd(rival.oneStopFare ?? 0)}` : ""}` }]
      : [];
  const partial = !!livePrev && !livePrev.ownershipIncluded && livePrev.operatedFraction > 0 && livePrev.operatedFraction < 1;
  // Same basis words as the route list and the route editor: the live model is before ownership unless it charges a notional lease.
  const basis = profitBasis(livePrev ? livePrev.ownershipIncluded : true);
  const profitLabel = settling ? "Updating" : `Profit / wk${hoursShort ? ` at ${achievable}/wk` : ""}`;
  const showProfit = !!ev && !noFlights;
  const lfVal = showProfit ? ev!.loadFactor : null;
  // Share of potential travellers (local passengers only, so it never exceeds the ring): in the Share ring's tooltip.
  const carry = showProfit && !settling && week && week.snapshot.weeklyDemand > 0 ? Math.round(Math.min(1, week.playerPassengersOneWay / week.snapshot.weeklyDemand) * 100) : null;
  return (
    <>
      <section className="rc-strip" aria-label="Market">
        <div className="rc-arc" role="img" aria-label={`${a.id} to ${b.id}, ${Math.round(market.distanceKm).toLocaleString()} km`}>
          <b>{a.id}</b>
          <svg viewBox="0 0 120 30" preserveAspectRatio="none" aria-hidden="true">
            <path d="M4 26 Q60 -6 116 26" className="rc-arc-line" />
            <circle cx="4" cy="26" r="3" className="rc-arc-dot" /><circle cx="116" cy="26" r="3" className="rc-arc-dot" />
          </svg>
          <b>{b.id}</b>
          <span className="rc-arc-km">{Math.round(market.distanceKm).toLocaleString()} km</span>
        </div>
        <div className="rc-mkt" title="Passengers a week, one way">
          <IconPeople size={18} /><b>{Math.round(market.weeklyOneWay).toLocaleString()}</b><span>/wk</span>
        </div>
        <div className="rc-mix">
          <div className="seg-bar" role="img" aria-label={`Segment mix: ${mix.map((m) => `${SEG_LABEL[m]} ${pct(market.shares[m])}`).join(", ")}`}>
            {mix.map((m) => <span key={m} className={`seg-${m}`} style={{ flexGrow: market.shares[m] }} title={`${SEG_LONG[m]} ${pct(market.shares[m])}`} />)}
          </div>
          <span className="seg-top" aria-hidden="true">{(() => { const top = mix.reduce((x, y) => (market.shares[y] > market.shares[x] ? y : x)); return <><i className={`seg-${top}`} />{SEG_LABEL[top]} {pct(market.shares[top])}</>; })()}</span>
        </div>
        <div className="rc-rivals" data-testid="rc-competitors" aria-label="Competitors">
          <IconPlane size={16} />
          {kRivals.length === 0 ? <span className="rc-tag none">No rivals</span> : kRivals.map((r) => <span key={r.key} className="rc-tag" title={r.title}>{r.text}</span>)}
        </div>
      </section>

      <div className="rc-body">
        <section className="rc-sec rc-plan" aria-label="Plan">
          {ownedTypes.length === 0 ? (
            <Chip tone="alert" role="alert" title="Order a type first (Orders)">No aircraft owned or on order</Chip>
          ) : types.length === 0 ? (
            <Chip tone="alert" role="alert" title="Range, runway or overwater rules rule out every type">No aircraft can fly this pair</Chip>
          ) : (
            <div className="rp-field" title={`${types.filter((t) => t.available).length} of ${aircraftTypes.length} types fly this pair${selectedType ? `; ${rangeNote(selectedType)}, usable ${usableRangeKm(selectedType).toLocaleString()} km` : ""}`}>
              <AircraftPicker label="Aircraft" value={typeId} onChange={setTypeId} year={year.year} types={ownedTypes}
                block={(t) => routeBlock(t, a, b, year.year, ownedIds.has(t.id))} memoryKey="route" />
            </div>
          )}
          {categories.length > 0 && (
            <div className="rp-field" title={category ? `Any aircraft of "${category.name}" based at ${originId} or ${destinationId} may fly it; the type is used for planning` : undefined}>
              <label htmlFor="rc-cat">Fly with</label>
              <select id="rc-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">This type only</option>
                {categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
            </div>
          )}
          <div className="rc-freqrow">
            <FrequencyField value={freq} onChange={setFreq} compact />
            {useBest && useBest.frequency !== freq ? (
              <button type="button" className="rc-best" onClick={() => setFreq(useBest.frequency)} aria-label={`Use best: ${useBest.frequency}/wk (${usdSigned(useBest.profit)})`} title={`Best: ${useBest.frequency}/wk, ${usdSigned(useBest.profit)} a week`}>
                <IconStar size={14} />{useBest.frequency}/wk
              </button>
            ) : best && best.frequency === freq ? (
              <span className="rc-best on" title="This frequency is the best"><IconStar size={14} />Best</span>
            ) : null}
          </div>
          {hours && <HoursGauge needed={hours.needed} free={hours.free} available={hours.available} where={`${originId}${category ? ` (${category.name})` : ""}`} />}
          {sim && <HubMoveCallout originId={originId} destinationId={destinationId} typeId={typeId} available={hours?.available ?? 0} needed={hours?.needed ?? 0} free={hours?.free ?? 0} />}
          {sweep.length > 0 && (
            <div className="rc-chart" title={livePrev ? "Where profit peaks by frequency. Click a bar to price it on your fleet." : "Click a bar to pick it."}>
              <FrequencyBars points={sweep} bestFreq={best?.frequency ?? null} current={hoursShort ? achievable : freq} onPick={setFreq} cap={capFreq} capWhere={originId} />
              {!best && <p className="hint rc-chart-basis" data-testid="rc-chart-basis">{aboveCapWins ? "Outlined bars need more aircraft." : ownFares ? "Loses money at any frequency." : "Loses money at any frequency at these fares."}</p>}
            </div>
          )}
        </section>

        <section className="rc-sec rc-result" aria-label="Projection">
          <div className="rc-out" aria-live="polite" aria-busy={settling} title={`${MONTHS[year.month]} ${year.year}${livePrev ? ", on your fleet" : ", standalone model"}. ${basis.tip}`}>
            <div className="rc-profit">
              <span className="k">{profitLabel}{!settling && <span className="rc-basis"> · {basis.short}</span>}</span>
              <span className={`big ${!showProfit || settling ? "settling" : ev!.profit >= 0 ? "pos" : "neg"}`}>{showProfit ? usdSigned(ev!.profit) : "–"}</span>
            </div>
            <Ring value={lfVal} label="Load" tone={lfVal === null ? undefined : lfVal >= 0.75 ? "pos" : lfVal >= 0.55 ? "mid" : "neg"} title="Load factor" />
            <Ring value={week && !noFlights ? week.snapshot.playerShare : null} label="Share" title={`Your share of everyone who flies this market (you and rivals).${carry !== null ? ` You would carry ${carry}% of ${Math.round(week!.snapshot.weeklyDemand).toLocaleString()} potential passengers a week each way.` : ""}`} />
          </div>
          <div className="rc-chips">
            {capLine && achievable > 0 && <Chip tone="warn" role="status" title={capLine}>Capped at {achievable}/wk</Chip>}
            {substituted && <Chip tone="info" role="status" title={substituted}>Flown by {substituted.replace(/^Planned .*?, flown by /, "")}</Chip>}
            {planned && <Chip tone="info" role="status" title="No free aircraft today; figures use the standalone model">No free aircraft</Chip>}
            {partial && <Chip tone="info" role="status" title="Your fleet can fly this share of the round trips">Fleet flies {Math.round(livePrev!.operatedFraction * 100)}%</Chip>}
            {ev && !ev.feasible && <Chip tone="alert" role="alert" title={ev.infeasibleReasons.join("; ")}>{ev.infeasibleReasons[0] ?? "Not feasible"}</Chip>}
          </div>
          <DisplacedBlock cuts={cuts} companyEffect={livePrev ? livePrev.figures.profit + livePrev.otherRoutesDelta : null} onProtect={protect} usdSigned={usdSigned} />
          {showProfit && !settling && (
            <FuelCheck fuelWeekly={livePrev ? livePrev.figures.fuelCost : week ? fuelCostWeekly(week.evaluation) : 0}
              priceUsdPerGallon={livePrev ? livePrev.figures.fuelUsdPerGallon : week?.evaluation.fuelUsdPerGallon ?? 0}
              day={livePrev ? day : wkDay} profit={ev!.profit} usd={usd} usdSigned={usdSigned} compact />
          )}
          <FareStrip text={fareText} onChange={setFareText} km={market.distanceKm} from={a} to={b}
            suggested={suggested && fareTouched && parsed?.Y !== suggested.Y ? suggested.Y : null}
            suggestedTitle={suggested ? `Clears about ${Math.round(OPENING_FARE_LOAD_FACTOR * 100)}% load at ${sugKey.freq}/wk on your fleet` : undefined}
            onSuggested={() => { if (suggested) { setFareTouched(false); setFareTextRaw(faresToText(suggested)); } }} />
          <details className="rc-more">
            <summary>Options{lf.ok && lf.value ? ` · LF ${lf.value}%` : ""}</summary>
            <div className="rc-more-body">
              <div className="rp-field" title="Fares adjust to hit this load factor. Blank = off.">
                <label htmlFor="rc-lf">Target load</label>
                <div className="rc-lf-in">
                  <input id="rc-lf" type="number" inputMode="numeric" min={50} max={95} step={1} placeholder="off" value={lfText}
                    aria-invalid={!lf.ok || undefined} onChange={(e) => setLfText(e.target.value)} />
                  <span aria-hidden="true">%</span>
                </div>
              </div>
            </div>
          </details>
        </section>
      </div>
      <div className="rc-foot">
        <div className="rc-msgs" aria-live="polite">
          {existing && existingMsg && (
            <button type="button" className="rc-existing" title={`${existingMsg} Open it to change its flights, aircraft or fares.`}
              onClick={() => { end(); selectUi({ kind: "route", id: existing.id }); }}>You fly {routeName(existing)}: open it</button>
          )}
          {footMsgs.map((m) => <Chip key={m} tone="alert" role="alert">{m}</Chip>)}
        </div>
        <button type="button" onClick={() => end()}>Cancel</button>
        <button type="button" className="primary" disabled={!typeId || !parsed || !lf.ok || !!blockedReason} title={blockedReason ?? undefined} onClick={open}>{cuts.length > 0 && !blockedReason ? "Open and cut flights" : "Open route"}</button>
      </div>
    </>
  );
}

const SHORT_CABIN: Record<CabinClass, string> = { F: "First", J: "Business", W: "Premium", Y: "Economy" };

/** Four fare boxes in a row. Economy is required; the market fare sits under each box as a one-tap fill. */
function FareStrip({ text, onChange, km, from, to, suggested, suggestedTitle, onSuggested }: {
  text: Record<CabinClass, string>; onChange: (t: Record<CabinClass, string>) => void; km: number; from: Airport; to: Airport;
  suggested: number | null; suggestedTitle?: string; onSuggested: () => void;
}) {
  return (
    <fieldset className="rc-fares">
      <legend title="One way, per passenger">Fares{suggested !== null && <button type="button" className="rc-sugg" title={suggestedTitle} onClick={onSuggested}><IconStar size={12} />{usd(suggested)}</button>}</legend>
      <div className="rc-fare-row">
        {[...CABINS].reverse().map((c) => {
          const hint = fareHint(km, c, from, to);
          const note = fareNote(text[c]);
          return (
            <div className={`rc-fare cab-${c}`} key={c}>
              <label htmlFor={`rc-fare-${c}`}>{SHORT_CABIN[c]}</label>
              <div className="rp-fare-in">
                <span aria-hidden="true">$</span>
                <input id={`rc-fare-${c}`} type="number" inputMode="numeric" min={1} step={1} value={text[c]} placeholder={c === "Y" ? "req." : "–"}
                  title={`${c === "Y" ? "Required" : "Optional; blank = not offered"}. Market fare $${hint}: double-click to use it.`} onDoubleClick={() => { if (text[c] === "") onChange({ ...text, [c]: String(hint) }); }} onChange={(e) => onChange({ ...text, [c]: e.target.value })} aria-invalid={note !== null || undefined} />
              </div>
              {note && <div className="rp-input-note" role="status">{note}</div>}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}
