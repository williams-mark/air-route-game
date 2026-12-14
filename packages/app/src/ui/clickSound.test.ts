import { describe, expect, it } from "vitest";
import { MIN_GAP_MS, parseVolume, pitchFor, shouldPlay } from "./clickSound";

describe("click sound", () => {
  it("throttles clicks closer than the minimum gap", () => {
    expect(shouldPlay(1000, null)).toBe(true);
    expect(shouldPlay(1000 + MIN_GAP_MS - 1, 1000)).toBe(false);
    expect(shouldPlay(1000 + MIN_GAP_MS, 1000)).toBe(true);
  });
  it("reads a stored volume defensively", () => {
    expect(parseVolume(null)).toBe(60);
    expect(parseVolume("")).toBe(60);
    expect(parseVolume("abc")).toBe(60);
    expect(parseVolume("35")).toBe(35);
    expect(parseVolume("-5")).toBe(0);
    expect(parseVolume("250")).toBe(100);
    expect(parseVolume("42.6")).toBe(43);
  });
  it("pitches toggles on above and off below a plain press", () => {
    expect(pitchFor("toggle-on")).toBeGreaterThan(pitchFor("press"));
    expect(pitchFor("toggle-off")).toBeLessThan(pitchFor("press"));
  });
});
