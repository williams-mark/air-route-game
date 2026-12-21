import { beforeAll, describe, expect, it, vi } from "vitest";

// The app store touches the DOM and storage on load; stub just enough for a node test.
type Store = typeof import("./store");
let pickSkin: Store["pickSkin"];
const removed: string[] = [];

beforeAll(async () => {
  vi.stubGlobal("document", { documentElement: { dataset: {}, style: { setProperty() {} } }, body: {} });
  vi.stubGlobal("window", { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} });
  vi.stubGlobal("location", { search: "" });
  vi.stubGlobal("localStorage", { getItem: (k: string) => (k === "arg-skin" ? "hall" : null), setItem() {}, removeItem: (k: string) => removed.push(k) });
  ({ pickSkin } = await import("./store"));
});

describe("look", () => {
  it("is the model look for players, whatever the old Settings row saved", async () => {
    expect(pickSkin("")).toBe("model");
    expect(pickSkin("?nostart=1")).toBe("model");
    const { useUi } = await import("./store");
    expect(useUi.getState().skin).toBe("model");
    expect(document.documentElement.dataset.skin).toBe("model");
  });
  it("drops the look saved by the removed Settings row", () => {
    expect(removed).toContain("arg-skin");
  });
  it("keeps hall and classic reachable by URL for development and e2e", () => {
    expect(pickSkin("?skin=hall")).toBe("hall");
    expect(pickSkin("?skin=classic&nostart=1")).toBe("classic");
    expect(pickSkin("?skin=neon")).toBe("model");
  });
});
