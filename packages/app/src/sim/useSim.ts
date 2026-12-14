import { useSyncExternalStore } from "react";
import { fuelSeedOf } from "@arg/sim";
import type { SimBridge, SimSnapshot, Speed } from "./bridge";
import { createBridge } from "./create";
import { useUi } from "../store";
import { setLiveFuelSeedSource, setLiveRivalsSource } from "../routes/helpers";

export const bridge: SimBridge = createBridge();
// Standalone route projections price against the running game's airlines (see projectRoute).
setLiveRivalsSource(() => bridge.getSim?.()?.rivals);
setLiveFuelSeedSource(() => { const s = bridge.getSim?.(); return s ? fuelSeedOf(s) : undefined; });
// Test hook (e2e/run.mjs): step days at once and open a takeover bid without playing years for one.
(globalThis as unknown as { __argTest?: object }).__argTest = {
  forceTakeoverBid: () => bridge.forceTakeoverBid?.() ?? false,
  stepDays: (n: number) => (bridge as SimBridge & { stepDays?: (n: number) => void }).stepDays?.(n),
};


/** Subscribe to a slice of the snapshot; re-renders only when the selected value changes (compare with ===). */
export function useSimSelector<T>(select: (s: SimSnapshot) => T): T {
  return useSyncExternalStore(bridge.subscribe, () => select(bridge.getState()), () => select(bridge.getState()));
}

export function useSim(): SimSnapshot {
  return useSyncExternalStore(bridge.subscribe, bridge.getState, bridge.getState);
}

let lastSpeed: Speed = 1;
export function setSpeed(s: Speed) {
  if (s > 0) lastSpeed = s;
  bridge.dispatch({ kind: "setSpeed", speed: s });
}
export function togglePause() {
  setSpeed(bridge.getState().speed === 0 ? lastSpeed : 0);
}
export function bumpSpeed(delta: number) {
  const cur = bridge.getState().speed;
  const base = cur === 0 ? lastSpeed : cur;
  const next = Math.min(5, Math.max(1, base + delta)) as Speed;
  setSpeed(next);
}
