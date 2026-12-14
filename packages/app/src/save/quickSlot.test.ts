import { beforeEach, describe, expect, it } from "vitest";
import { RealSimBridge } from "../sim/realBridge";
import { MemoryStore } from "./store";
import { importFromFile, loadFromSlot, QUICK_SLOT_KEY, rememberQuickSlot, saveToSlot } from "./saves";

// Playtest finding (14 Dec 2026): the quick-save slot was global, so Ctrl+S in a new campaign overwrote the last campaign's slot.
// Node test environment: a minimal localStorage.
if (typeof globalThis.localStorage === "undefined") {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear() };
}

describe("quick-save slot belongs to one campaign", () => {
  beforeEach(() => localStorage.clear());

  it("a new game forgets it; loading a manual slot sets it; loading the autosave clears it", async () => {
    const store = new MemoryStore();
    const b = new RealSimBridge({ seed: 2015, startPaused: true });
    expect((await saveToSlot(b, "1", store)).ok).toBe(true);
    rememberQuickSlot("1");
    b.newGame(7);
    expect(localStorage.getItem(QUICK_SLOT_KEY)).toBeNull();
    expect((await loadFromSlot(b, "1", store)).ok).toBe(true);
    expect(localStorage.getItem(QUICK_SLOT_KEY)).toBe("1");
    expect((await saveToSlot(b, "auto", store)).ok).toBe(true);
    expect((await loadFromSlot(b, "auto", store)).ok).toBe(true);
    expect(localStorage.getItem(QUICK_SLOT_KEY)).toBeNull();
  });

  it("importing another campaign from a file forgets it too, so Ctrl+S cannot overwrite the slot it came from", async () => {
    const b = new RealSimBridge({ seed: 2015, startPaused: true });
    rememberQuickSlot("1");
    const file = { text: async () => JSON.stringify(b.serialize!()) } as unknown as File;
    expect((await importFromFile(b, file)).ok).toBe(true);
    expect(localStorage.getItem(QUICK_SLOT_KEY)).toBeNull();
  });
});
