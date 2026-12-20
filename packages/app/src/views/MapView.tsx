import { useEffect, useMemo, useRef, useState } from "react";
import { AirMap, type AirMapHandle } from "../map/AirMap";
import type { MapRoute } from "../map/types";
import { uiAirports } from "../dev/airportSource";
import { stressRoutes } from "../dev/fixtures";
import { useCreation } from "../routes/store";
import { toMapRoutes, useRouteSummaries } from "../routes/useRoutes";
import { useUi } from "../store";
import { bridge, useSimSelector } from "../sim/useSim";
import { basesOf, homeHubOf } from "@arg/sim";

const SIM_MIN_PER_SEC = 20;
const TIER_VAR = { profit: "--route-profit", marginal: "--route-marginal", loss: "--route-loss", planned: "--route-planned" } as const;

export function MapView() {
  const ui = useUi();
  const speed = useSimSelector((s) => s.speed);
  const active = ui.view === "map";
  const mapRef = useRef<AirMapHandle>(null);
  // The city last clicked: only routes touching it are drawn until "Show all routes" (owner, 23 Nov 2026).
  const [focusCity, setFocusCity] = useState<string | null>(null);
  const [simTime, setSimTime] = useState(() => {
    const t = Number(new URLSearchParams(location.search).get("t"));
    return Number.isFinite(t) ? t : 0;
  });

  const airports = uiAirports;
  const summaries = useRouteSummaries();
  const rivalMarkets = useSimSelector((st) => st.rivals.markets);
  const creation = useCreation();
  // One rival at a time (playtest, Dec 2026): every carrier at once buries your own routes. The rival picked on the Competitors
  // screen is shown first, else the one with the most seats; "all" is still one choice away.
  const rivalList = useMemo(() => {
    const seats = new Map<string, { id: string; name: string; seats: number }>();
    for (const m of rivalMarkets) for (const c of m.carriers) {
      const cur = seats.get(c.rivalId) ?? { id: c.rivalId, name: c.name, seats: 0 };
      cur.seats += c.weeklySeats; seats.set(c.rivalId, cur);
    }
    return [...seats.values()].sort((x, y) => y.seats - x.seats || (x.name < y.name ? -1 : 1));
  }, [rivalMarkets]);
  const [rivalPick, setRivalPick] = useState<string | null>(null);
  useEffect(() => { if (ui.selectedRival) setRivalPick(ui.selectedRival); }, [ui.selectedRival]);
  const shownRival = rivalPick === "all" ? "all" : rivalList.find((r) => r.id === rivalPick)?.id ?? rivalList[0]?.id ?? null;
  const overlay = useMemo(() => {
    if (!ui.showCompetitors) return undefined;
    if (shownRival === "all" || shownRival === null) return rivalMarkets;
    return rivalMarkets
      .map((m) => {
        const carriers = m.carriers.filter((c) => c.rivalId === shownRival);
        return { ...m, carriers, totalWeeklySeats: carriers.reduce((s, c) => s + c.weeklySeats, 0) };
      })
      .filter((m) => m.carriers.length > 0);
  }, [ui.showCompetitors, shownRival, rivalMarkets]);
  const routes: MapRoute[] = useMemo(() => {
    const stress = Number(new URLSearchParams(location.search).get("stress"));
    if (stress > 0) return stressRoutes(airports, stress);
    const ids = new Set(airports.map((a) => a.id));
    return toMapRoutes(summaries).filter((r) => ids.has(r.origin) && ids.has(r.destination));
  }, [airports, summaries]);
  // Route ends and bases, for the camera a new or loaded game opens on (freshStart bumps the nonce).
  const networkFit = useMemo(() => {
    const sim = bridge.getSim?.() ?? null;
    const ids = new Set<string>(sim ? basesOf(sim) : [bridge.getState().airline.hub]);
    for (const r of bridge.getState().routes) { ids.add(r.origin); ids.add(r.destination); }
    return { nonce: ui.networkNonce, points: airports.filter((a) => ids.has(a.id)) };
  }, [ui.networkNonce]); // eslint-disable-line react-hooks/exhaustive-deps
  const ghost = useMemo(
    () => (creation.open ? { a: airports.find((a) => a.id === creation.origin) ?? null, b: airports.find((a) => a.id === creation.destination) ?? null } : null),
    [creation.open, creation.origin, creation.destination, airports],
  );

  // Map aircraft clock: advances only while the game runs and the map is visible.
  useEffect(() => {
    if (speed === 0 || !active) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      setSimTime((t) => t + ((now - last) / 1000) * SIM_MIN_PER_SEC * speed);
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [speed, active]);

  const sel = ui.selection;
  const selRoute = sel?.kind === "route" ? routes.find((r) => r.id === sel.id) : undefined;
  const padding = useMemo(() => ({ top: 70, left: 70, right: window.innerWidth > 900 ? 360 : 40, bottom: 210 }), []);
  // The loss swatch is dashed, like losing routes on the map.
  const dot = (tier: keyof typeof TIER_VAR) => ({ background: tier === "loss" ? `repeating-linear-gradient(90deg, var(${TIER_VAR[tier]}) 0 4px, transparent 4px 7px)` : `var(${TIER_VAR[tier]})` });
  // Clicking a city opens a new route there (owner, 22 Nov 2026; the airport information panel is gone). One of the player's hubs
  // or outstations becomes the origin; any other city becomes the destination from the home hub. With the creator open, a click
  // fills the end being picked, as before.
  const openRouteAt = (id: string) => {
    setFocusCity(id);
    if (creation.open) { creation.assign(id); return; }
    const sim = bridge.getSim?.() ?? null;
    const home = sim ? homeHubOf(sim) : bridge.getState().airline.hub;
    const bases = sim ? basesOf(sim) : [home];
    if (bases.includes(id)) { creation.begin(id); return; }
    creation.begin(home);
    useCreation.getState().assign(id, "destination");
  };

  return (
    <div className="map-view">
      <AirMap
        ref={mapRef} airports={airports} routes={routes} simTime={simTime} look={ui.skin}
        preset={ui.preset} presetNonce={ui.presetNonce} padding={padding}
        selectedRouteId={selRoute?.id ?? null} selectedAirportId={focusCity} focusAirportId={focusCity}
        rivalMarkets={overlay}
        networkFit={networkFit}
        ghost={ghost} showAllAirports={creation.open}
        onSelectRoute={(id) => { if (!creation.open) ui.select({ kind: "route", id }); }}
        onSelectAirport={openRouteAt}
      />

      <div className="map-tools">
        <button className="hud-btn" onClick={() => creation.begin()} title="New route (N)" aria-keyshortcuts="N">+ New route</button>
        <button className="hud-btn" aria-pressed={ui.showCompetitors} onClick={() => ui.setShowCompetitors(!ui.showCompetitors)} title="Draw competitor routes on the map">
          <i className="rival-swatch" aria-hidden="true" />Show competitors
        </button>
        {ui.showCompetitors && rivalList.length > 1 && (
          <select className="hud-btn" aria-label="Competitor shown on the map" value={shownRival ?? ""} onChange={(e) => setRivalPick(e.target.value)}>
            {rivalList.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            <option value="all">All competitors</option>
          </select>
        )}
        {focusCity && (
          <button className="hud-btn" aria-pressed="true" onClick={() => setFocusCity(null)} title="Draw every route again" data-testid="map-focus">
            Routes at {focusCity} <span aria-hidden="true">✕</span><span className="sr-only">, show all routes</span>
          </button>
        )}
        <div className="hud legend">
          {(["profit", "marginal", "loss", "planned"] as const).map((t) => (
            <span key={t}><i style={dot(t)} />{t === "profit" ? "Profit" : t === "marginal" ? "Marginal" : t === "loss" ? "Loss" : "Planned"}</span>
          ))}
        </div>
      </div>
      <div className="hud zoom">
        <button aria-label="Zoom in" onClick={() => mapRef.current?.zoomBy(0.8)}>+</button>
        <button aria-label="Zoom out" onClick={() => mapRef.current?.zoomBy(-0.8)}>{"−"}</button>
      </div>

      <div className="credit">Geometry: US Census (us-atlas) and Natural Earth (world-atlas)<span className="credit-more">. Demo data, not final.</span></div>
    </div>
  );
}
