import { shortTypeLabel } from "../aircraft/names";
import { useMemo, useState, type CSSProperties } from "react";
import type { ProfitTier } from "../map/types";
import { isCompactSkin, useUi } from "../store";
import { formatMoney } from "../sim/format";
import { useCreation, useSwapRequest } from "../routes/store";
import { useRouteSummaries, type RouteSummary } from "../routes/useRoutes";
import { operatingMix, profitBasis } from "../routes/helpers";
import { routeCategoryOf, type SimState } from "@arg/sim";
import { bridge } from "../sim/useSim";

/** What the Aircraft column shows: the route's aircraft category when it has one, else its aircraft type. */
export function aircraftLabel(route: { id: string; typeId: string }, sim: Pick<SimState, "planner"> | null): string {
  const cat = sim ? routeCategoryOf(sim.planner, route.id) : undefined;
  return cat ? sim!.planner!.categories![cat]!.name : shortTypeLabel(route.typeId);
}

const TIER_LABEL: Record<ProfitTier, string> = { profit: "Profitable", marginal: "Marginal", loss: "Losing", planned: "Planned" };
const TIERS: ProfitTier[] = ["profit", "marginal", "loss"];

type SortKey = "name" | "aircraft" | "freq" | "load" | "profit" | "margin";
const COLS: Array<{ key: SortKey; label: string; num?: boolean; get: (r: RouteSummary) => string | number }> = [
  { key: "name", label: "Route", get: (r) => r.name },
  { key: "aircraft", label: "Aircraft", get: (r) => aircraftLabel(r.route, bridge.getSim?.() ?? null) },
  { key: "freq", label: "Freq / wk", num: true, get: (r) => r.route.weeklyFrequency },
  { key: "load", label: "Load factor", num: true, get: (r) => r.loadFactor },
  { key: "margin", label: "Margin", num: true, get: (r) => r.margin },
  { key: "profit", label: "Profit / wk", num: true, get: (r) => r.weeklyProfit },
];

export function sortRoutes(rows: RouteSummary[], key: SortKey, dir: 1 | -1): RouteSummary[] {
  const col = COLS.find((c) => c.key === key)!;
  return [...rows].sort((x, y) => {
    const a = col.get(x), b = col.get(y);
    const c = typeof a === "number" && typeof b === "number" ? a - b : String(a).localeCompare(String(b));
    return (c || x.name.localeCompare(y.name)) * dir;
  });
}

/** Ten-lamp load gauge for the departures board (decorative: the percentage beside it carries the value). */
function Lamps({ value }: { value: number }) {
  const lit = Math.round(Math.min(1, Math.max(0, value)) * 10);
  const tone = value >= 0.75 ? "hi" : value >= 0.55 ? "mid" : "lo";
  // --load drives the model look's load pie; the hall look lights the lamps.
  return <span className={`lamps ${tone}`} style={{ "--load": Math.min(1, Math.max(0, value)).toFixed(3) } as CSSProperties} aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} className={i < lit ? "on" : ""} />)}</span>;
}

export default function RoutesView() {
  const rows = useRouteSummaries();
  const sel = useUi((s) => s.selection);
  const lamps = useUi((s) => isCompactSkin(s.skin));
  const select = useUi((s) => s.select);
  const begin = useCreation((s) => s.begin);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "profit", dir: -1 });
  const [tiers, setTiers] = useState<Set<ProfitTier>>(new Set());

  const counts = useMemo(() => {
    const m: Record<string, number> = { profit: 0, marginal: 0, loss: 0 };
    for (const r of rows) m[r.tier] = (m[r.tier] ?? 0) + 1;
    return m;
  }, [rows]);
  const shown = useMemo(() => sortRoutes(tiers.size ? rows.filter((r) => tiers.has(r.tier)) : rows, sort.key, sort.dir), [rows, tiers, sort]);
  const total = shown.reduce((s, r) => s + r.weeklyProfit, 0);
  const toggle = (t: ProfitTier) => setTiers((s) => { const n = new Set(s); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  const swapAc = useSwapRequest((s) => s.request);
  const open = (id: string) => select({ kind: "route", id });

  return (
    <div className="page">
      <header className="page-head routes-head">
        <div>
          <h1>Routes</h1>
          <p>{rows.length} routes{tiers.size ? `, ${shown.length} shown` : ""}. Weekly profit {formatMoney(total, { sign: true })}{shown.some((r) => r.afterOwnership) && shown.some((r) => !r.afterOwnership) ? " (a mix: owned-fleet routes before ownership, others after a notional lease; see the note on each row)" : shown.some((r) => r.afterOwnership) ? " after aircraft ownership" : " before aircraft ownership and overhead"}. Select a route to inspect and adjust it.</p>
        </div>
        <button className="primary" onClick={() => begin()} aria-keyshortcuts="N" title="New route (N)">+ New route <kbd>N</kbd></button>
      </header>
      <div className="chips" role="group" aria-label="Filter by profit tier">
        {TIERS.map((t) => (
          <button key={t} className="chip-btn" aria-pressed={tiers.has(t)} onClick={() => toggle(t)}>
            <span className={`dot tier-${t}`} aria-hidden="true" />{TIER_LABEL[t]} <span className="n">{counts[t] ?? 0}</span>
          </button>
        ))}
        {tiers.size > 0 && <button className="link-btn" onClick={() => setTiers(new Set())}>Clear filter</button>}
      </div>
      <div className="table-wrap">
        <table className="data routes-table">
          <thead>
            <tr>
              {COLS.map((c) => {
                const active = sort.key === c.key;
                return (
                  <th key={c.key} scope="col" className={`${c.num ? "num" : ""} col-${c.key}`} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                    <button className="th-btn" onClick={() => setSort({ key: c.key, dir: active ? (sort.dir === 1 ? -1 : 1) : c.num ? -1 : 1 })}>
                      {c.label}<span className="arrow" aria-hidden="true">{active ? (sort.dir === 1 ? "▲" : "▼") : ""}</span>
                    </button>
                  </th>
                );
              })}
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.route.id} className={`clickable ${sel?.kind === "route" && sel.id === r.route.id ? "selected" : ""}`} onClick={() => open(r.route.id)}>
                <th scope="row">
                  <button className="row-link" aria-label={`Inspect ${r.name}, ${TIER_LABEL[r.tier]}`} onClick={(e) => { e.stopPropagation(); open(r.route.id); }}>
                    <span className={`dot tier-${r.tier}`} aria-hidden="true" />{r.name}
                  </button>
                </th>
                <td className="col-ac">{(() => {
                  const sim = bridge.getSim?.() ?? null;
                  const inCat = !!sim && !!routeCategoryOf(sim.planner, r.route.id);
                  // Name the types actually flying when the scheduler uses others: Fleet's per-type "Short" is then covered by them.
                  const mix = sim ? operatingMix(sim.routeReports?.[r.route.id]?.scheduling ?? null, sim.world.fleet) : [];
                  const others = mix.filter((m) => m.typeId !== r.route.typeId);
                  const subs = others.length > 0 ? <span className="hint" data-testid="route-subs" title="Types the schedule actually uses on this route"> · flown by {others.map((m) => shortTypeLabel(m.typeId)).join(", ")}{mix.some((m) => m.typeId === r.route.typeId) ? " too" : ""}</span> : null;
                  return inCat
                    ? <span title={`Aircraft category; planned with the ${shortTypeLabel(r.route.typeId)}`}>{aircraftLabel(r.route, sim)} <span className="hint">(category)</span>{subs}</span>
                    : <>{shortTypeLabel(r.route.typeId)}{subs}</>;
                })()}</td>
                <td className="num">{r.scheduled !== undefined && r.scheduled < r.route.weeklyFrequency ? <span className="neg" title="Round trips actually flown with the aircraft you have">{r.scheduled} of {r.route.weeklyFrequency}</span> : r.route.weeklyFrequency}</td>
                <td className="num">{lamps && r.feasible && <Lamps value={r.loadFactor} />}{r.feasible ? `${Math.round(r.loadFactor * 100)}%` : "–"}</td>
                <td className={`num col-margin ${r.margin < 0 ? "neg" : "pos"}`}>{r.feasible ? `${(r.margin * 100).toFixed(0)}%` : "–"}</td>
                <td className={`num ${r.weeklyProfit < 0 ? "neg" : r.weeklyProfit > 0 ? "pos" : ""}`} title={`${r.preliminary ? "Preliminary: today's model estimate, replaced by the first daily report. " : ""}${profitBasis(r.afterOwnership).tip}`}>
                  {formatMoney(r.weeklyProfit, { sign: true })}<span className="profit-basis"> {r.preliminary ? "prelim., " : ""}{profitBasis(r.afterOwnership).short}</span>
                </td>
                <td><button className="row-act" title="Change aircraft" aria-label={`Change aircraft on ${r.name}`} onClick={(e) => { e.stopPropagation(); swapAc(r.route.id); }}><span className="act-long">Change aircraft</span><span className="act-short" aria-hidden="true">Change</span></button></td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={COLS.length + 1} className="empty-row">{rows.length === 0 ? "No routes yet. Press N to open your first." : "No routes match this filter."}</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
