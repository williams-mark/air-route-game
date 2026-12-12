import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { aircraftTypes } from "@arg/data";
import { AIRCRAFT_DRAWINGS, aircraftImageUrl } from "./images";

const pub = join(__dirname, "../../public/aircraft");

describe("aircraft side-view images", () => {
  it("every aircraft type has a drawing on disk", () => {
    const missing = aircraftTypes.filter((t) => !AIRCRAFT_DRAWINGS.has(t.id) || !existsSync(join(pub, `${t.id}.webp`))).map((t) => t.id);
    expect(missing).toEqual([]);
  });
  it("images are WebP files of a sensible size", () => {
    for (const id of AIRCRAFT_DRAWINGS) {
      const buf = readFileSync(join(pub, `${id}.webp`));
      expect(buf.subarray(0, 4).toString("latin1"), id).toBe("RIFF");
      expect(buf.subarray(8, 12).toString("latin1"), id).toBe("WEBP");
      expect(buf.length, id).toBeLessThan(120_000);
    }
  });
  it("builds URLs under the base path", () => {
    expect(aircraftImageUrl("B737-800", "/game/")).toBe("/game/aircraft/B737-800.webp");
    expect(aircraftImageUrl("NOPE", "/")).toBeNull();
  });
});
