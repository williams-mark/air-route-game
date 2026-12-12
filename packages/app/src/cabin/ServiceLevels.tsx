import { CLASS_NAME, SERVICE_LEVELS, SERVICE_LEVEL_NAME } from "@arg/sim";
import type { CabinClass, ServiceLevel } from "@arg/contracts";
import { bridge, useSim } from "../sim/useSim";
import { useToasts } from "../routes/store";

const SERVICE_CABINS: CabinClass[] = ["F", "J", "W", "Y"];

/** Airline-wide service level per cabin. Superior service supports higher premium fares; basic service earns less. */
export function ServiceLevels() {
  useSim(); // re-render when the level changes
  const push = useToasts((s) => s.push);
  const levels = bridge.getSim?.()?.world.serviceLevels ?? {};
  const set = (cabin: CabinClass, level: ServiceLevel) => {
    const res = bridge.dispatch({ kind: "setServiceLevel", cabin, level });
    if (res && !res.ok) push("alert", res.error.message);
    else if (res && res.ok) push("good", `${CLASS_NAME[cabin]} service is now ${SERVICE_LEVEL_NAME[level].toLowerCase()}.`);
  };
  return (
    <fieldset className="svc-levels">
      <legend>Service level by cabin <span className="hint">airline-wide</span></legend>
      {SERVICE_CABINS.map((c) => (
        <label key={c} className="svc-level" title={c === "Y" ? "Economy: comfort score only; economy fares follow the market" : "Raises or lowers this cabin's fares"}>
          <span>{CLASS_NAME[c]}{c === "Y" && <span className="hint"> comfort</span>}</span>
          <select value={levels[c] ?? "standard"} onChange={(e) => set(c, e.target.value as ServiceLevel)} aria-label={`${CLASS_NAME[c]} service level`}>
            {SERVICE_LEVELS.map((l) => <option key={l} value={l}>{SERVICE_LEVEL_NAME[l]}</option>)}
          </select>
        </label>
      ))}
    </fieldset>
  );
}
