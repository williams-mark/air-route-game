import { Suspense, lazy, useEffect, type ReactNode } from "react";
import { BriefingCard } from "./shell/BriefingCard";
import { bridge, bumpSpeed, setSpeed, togglePause } from "./sim/useSim";
import type { Speed } from "./sim/bridge";
import { useUi, type ViewId } from "./store";
import { TopBar } from "./shell/TopBar";
import { DistressBanner } from "./shell/DistressBanner";
import { GameOver } from "./shell/GameOver";
import { CampaignReviewCard } from "./shell/CampaignReview";
import { DealsHost } from "./deals/DealsHost";
import { Toolbar } from "./shell/Toolbar";
import { useDock } from "./notify/dockStore";
import { NotificationDock, minimizeDock, toggleDock } from "./notify/NotificationDock";
import { TimeControls } from "./shell/TimeControls";
import { CommandPalette } from "./shell/CommandPalette";
import { ShortcutsOverlay } from "./shell/ShortcutsOverlay";
import { PLANNER_ENABLED, VIEWS, viewForKey } from "./shell/views";
import { MapView } from "./views/MapView";
import { RoutePanel, usePanelCompact, usePanelOpen } from "./routes/RoutePanel";
import { Toasts } from "./routes/Toasts";
import { useToasts } from "./routes/store";
import { useCreation } from "./routes/store";
import { SaveDialog, StartScreen, quickSave } from "./save/SaveUi";
import { installAutosave } from "./save/saves";
import { useAchievementTracker } from "./achievements/useAchievementTracker";
import { TutorialCoach } from "./tutorial/TutorialCoach";
import "./routes/routes.css";

const LAZY: Partial<Record<ViewId, ReturnType<typeof lazy>>> = {
  routes: lazy(() => import("./views/RoutesView")),
  fleet: lazy(() => import("./views/FleetView")),
  planner: PLANNER_ENABLED ? lazy(() => import("./views/PlannerView")) : undefined,
  orders: lazy(() => import("./views/OrdersView")),
  cabin: lazy(() => import("./views/CabinView")),
  finance: lazy(() => import("./views/FinanceView")),
  hubs: lazy(() => import("./views/HubsView")),
  farepolicy: lazy(() => import("./views/FarePolicyView")),
  service: lazy(() => import("./views/ServiceView")),
  hubboard: lazy(() => import("./views/HubBoardView")),
  rivals: lazy(() => import("./views/RivalsView")),
  settings: lazy(() => import("./views/SettingsView")),
};

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
}

const dockCollapsed = () => {
  const d = useDock.getState();
  return useUi.getState().view === "map" ? d.minimized : !d.peek;
};

function useGlobalKeys() {
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const st = useUi.getState();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); st.setPalette(!st.paletteOpen); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); if (!st.startOpen) void quickSave(); return; }
      if (st.startOpen) return;
      if (e.key === "Escape") {
        if (st.saveDialog) st.setSaveDialog(null);
        else if (st.paletteOpen) st.setPalette(false); else if (st.helpOpen) st.setHelp(false);
        else if (useCreation.getState().open) useCreation.getState().end();
        else if (!dockCollapsed()) minimizeDock();
        return;
      }
      if (st.paletteOpen || st.helpOpen || st.saveDialog) return;
      if (isTyping(e.target)) return;
      const altView = e.altKey ? viewForKey(e) : undefined;
      if (altView) { st.setView(altView.id); e.preventDefault(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === " " || e.code === "Space") { e.preventDefault(); if (!e.repeat) togglePause(); }
      else if (/^[1-5]$/.test(e.key)) setSpeed(Number(e.key) as Speed);
      else if (e.key === "+" || e.key === "=" || e.code === "NumpadAdd") { e.preventDefault(); bumpSpeed(1); }
      else if (e.key === "-" || e.key === "_" || e.code === "NumpadSubtract") { e.preventDefault(); bumpSpeed(-1); }
      else if (e.key === "?") { st.setHelp(true); }
      else if (e.key === "j" || e.key === "J") { e.preventDefault(); toggleDock(); }
      else if (e.key === "n" || e.key === "N") { e.preventDefault(); useCreation.getState().begin(); }
    };
    // Stop a focused button from also being "clicked" when Space is used as the pause key.
    const up = (e: KeyboardEvent) => {
      const st = useUi.getState();
      if ((e.key === " " || e.code === "Space") && !isTyping(e.target) && !st.paletteOpen && !st.helpOpen && !st.saveDialog && !st.startOpen) e.preventDefault();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);
}

function useAutosave() {
  useEffect(() => installAutosave(bridge, {
    // A bankrupt airline is not autosaved: "Continue" must not drop the player back into the game-over screen.
    // Nor is the campaign review: the last autosave stays the pre-end game, and "Keep playing" writes the endless state itself.
    blocked: () => useUi.getState().startOpen || !!bridge.getState().credit?.bankrupt || !!bridge.getState().review,
    onError: (m) => useToasts.getState().push("info", `Autosave failed: ${m}`),
  }), []);
}

export function Shell() {
  const view = useUi((s) => s.view);
  const palette = useUi((s) => s.paletteOpen);
  const help = useUi((s) => s.helpOpen);
  const panel = usePanelOpen();
  const panelCompact = usePanelCompact();
  useGlobalKeys();
  useAutosave();
  useAchievementTracker();
  const startOpen = useUi((s) => s.startOpen);
  const saveDialog = useUi((s) => s.saveDialog);
  const Lazy = LAZY[view];
  let page: ReactNode = null;
  if (Lazy) page = (<main className="view" id="main" aria-label={VIEWS.find((v) => v.id === view)?.label}><Suspense fallback={<div className="page"><p>Loading{"…"}</p></div>}><Lazy /></Suspense></main>);
  return (
    <div className="shell">
      <TopBar />
      <DistressBanner />
      <Toolbar />
      <div className={`main ${view === "map" ? "on-map" : ""} ${panel && !panelCompact ? "has-panel" : ""}`}>
        <MapView />
        {page}
        <RoutePanel />
        <TimeControls />
        <TutorialCoach />
        <BriefingCard />
      </div>
      <NotificationDock />
      <Toasts />
      {palette && <CommandPalette />}
      {help && <ShortcutsOverlay />}
      {saveDialog && <SaveDialog />}
      {!startOpen && !saveDialog && <GameOver />}
      {!startOpen && !saveDialog && <CampaignReviewCard />}
      {!startOpen && !saveDialog && <DealsHost />}
      {startOpen && <StartScreen />}
    </div>
  );
}
