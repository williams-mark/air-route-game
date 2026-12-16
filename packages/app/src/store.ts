import { create } from "zustand";
import type { CameraPresetId, Theme } from "./map/types";
import { startScreenWanted } from "./save/saves";
import { parseVolume } from "./ui/clickSound";

export type Selection = { kind: "route" | "airport"; id: string } | null;
export type ViewId = "map" | "routes" | "fleet" | "planner" | "orders" | "cabin" | "finance" | "rivals" | "settings" | "hubboard" | "hubs" | "farepolicy" | "service";
/** Visual skin: "model" = the model-airport diorama (default); "hall" = departure-hall signage and split-flap boards; "classic" = the original panels. */
export type Skin = "model" | "hall" | "classic";
export const SKINS: readonly Skin[] = ["model", "hall", "classic"];
/** Skins that follow the owner's text budget: short nav labels, the (i) button for explanatory notes, aircraft pictures, load lamps. */
export const isCompactSkin = (s: Skin) => s !== "classic";
export const UI_SCALES = [90, 100, 110, 125] as const;

interface UiState {
  theme: Theme;
  skin: Skin;
  /** Model and hall skins: show the explanatory notes they normally hide (not persisted). */
  explain: boolean;
  view: ViewId;
  selection: Selection;
  preset: CameraPresetId;
  presetNonce: number;
  /** First-run briefing card (a new airline, not the tutorial); not persisted. */
  briefing: boolean;
  /** Increment to fit the map to the player's network (a new or loaded game). */
  networkNonce: number;
  uiScale: number;
  paletteOpen: boolean;
  /** Save/load dialog (null = closed). */
  saveDialog: "save" | "load" | null;
  startOpen: boolean;
  showCompetitors: boolean;
  /** Button click sound (Settings); volume 0-100. */
  soundOn: boolean;
  soundVolume: number;
  selectedRival: string | null;
  helpOpen: boolean;
  feedOpen: boolean;
  /** Decision ids the player chose to decide later (hidden until reopened). */
  snoozed: string[];
  /** Takeover deal review or post-closing integration checklist (null = closed); not persisted. */
  dealPanel: "deal" | "integration" | null;
  /** Fleet view sort (per session). */
  setTheme: (t: Theme) => void;
  setSkin: (s: Skin) => void;
  setExplain: (v: boolean) => void;
  setView: (v: ViewId) => void;
  select: (s: Selection) => void;
  flyTo: (p: CameraPresetId) => void;
  setUiScale: (v: number) => void;
  setPalette: (v: boolean) => void;
  setSaveDialog: (v: "save" | "load" | null) => void;
  setStartOpen: (v: boolean) => void;
  setShowCompetitors: (v: boolean) => void;
  setSoundOn: (v: boolean) => void;
  setSoundVolume: (v: number) => void;
  selectRival: (id: string | null) => void;
  setHelp: (v: boolean) => void;
  setFeedOpen: (v: boolean) => void;
  snooze: (id: string) => void;
  unsnoozeAll: () => void;
  setDealPanel: (v: "deal" | "integration" | null) => void;
}

const read = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

function applyTheme(t: Theme) {
  document.documentElement.dataset.theme = t; // synchronous so map code can read CSS variables right away
}
function applySkin(s: Skin) {
  document.documentElement.dataset.skin = s;
}
function applyScale(pct: number) {
  document.documentElement.style.fontSize = `${(16 * pct) / 100}px`;
}

const initial: Theme = (() => {
  try {
    const q = new URLSearchParams(location.search).get("theme");
    if (q === "light" || q === "dark") return q;
  } catch { /* ignore */ }
  const s = read("arg-theme");
  return s === "light" || s === "dark" ? s : "light";
})();
const initialSkin: Skin = (() => {
  try {
    const q = new URLSearchParams(location.search).get("skin");
    if ((SKINS as readonly string[]).includes(q ?? "")) return q as Skin;
  } catch { /* ignore */ }
  const s = read("arg-skin");
  return (SKINS as readonly string[]).includes(s ?? "") ? (s as Skin) : "model";
})();
const initialScale = (() => {
  const n = Number(read("arg-scale"));
  return (UI_SCALES as readonly number[]).includes(n) ? n : 100;
})();
applyTheme(initial);
applySkin(initialSkin);
applyScale(initialScale);
document.documentElement.dataset.view = "map";

export const useUi = create<UiState>((set) => ({
  theme: initial,
  skin: initialSkin,
  explain: false,
  view: "map",
  selection: null,
  preset: "world",
  presetNonce: 0,
  networkNonce: 0,
  briefing: false,
  uiScale: initialScale,
  paletteOpen: false,
  saveDialog: null,
  startOpen: (() => { try { return startScreenWanted(location.search); } catch { return false; } })(),
  showCompetitors: read("arg-competitors") === "1",
  soundOn: read("arg-sound") !== "0",
  soundVolume: parseVolume(read("arg-volume")),
  selectedRival: null,
  helpOpen: false,
  feedOpen: true,
  snoozed: [],
  dealPanel: null,
  setTheme: (t) => { applyTheme(t); write("arg-theme", t); set({ theme: t }); },
  setSkin: (skin) => { applySkin(skin); write("arg-skin", skin); set({ skin }); },
  setExplain: (explain) => { if (explain) document.documentElement.dataset.explain = "1"; else delete document.documentElement.dataset.explain; set({ explain }); },
  // The route inspector belongs to the map and the Routes list: switching to any other screen closes it in the same click.
  setView: (view) => {
    document.documentElement.dataset.view = view;
    set((s) => ({ view, selection: s.selection?.kind === "route" && view !== "map" && view !== "routes" ? null : s.selection }));
  },
  select: (selection) => set({ selection }),
  flyTo: (preset) => set((s) => ({ preset, presetNonce: s.presetNonce + 1 })),
  setUiScale: (uiScale) => { applyScale(uiScale); write("arg-scale", String(uiScale)); set({ uiScale }); },
  setPalette: (paletteOpen) => set({ paletteOpen }),
  setSaveDialog: (saveDialog) => set({ saveDialog }),
  setStartOpen: (startOpen) => set({ startOpen }),
  setShowCompetitors: (showCompetitors) => { write("arg-competitors", showCompetitors ? "1" : "0"); set({ showCompetitors }); },
  setSoundOn: (soundOn) => { write("arg-sound", soundOn ? "1" : "0"); set({ soundOn }); },
  setSoundVolume: (v) => { const soundVolume = parseVolume(String(v)); write("arg-volume", String(soundVolume)); set({ soundVolume }); },
  selectRival: (selectedRival) => set({ selectedRival }),
  setHelp: (helpOpen) => set({ helpOpen }),
  setFeedOpen: (feedOpen) => set({ feedOpen }),
  snooze: (id) => set((s) => (s.snoozed.includes(id) ? s : { snoozed: [...s.snoozed, id] })),
  unsnoozeAll: () => set({ snoozed: [] }),
  setDealPanel: (dealPanel) => set({ dealPanel }),
}));
