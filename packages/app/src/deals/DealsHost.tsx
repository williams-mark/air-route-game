import { useEffect, useRef } from "react";
import { bridge, useSimSelector } from "../sim/useSim";
import { useUi } from "../store";
import { integrationFinished, integrationView } from "./helpers";
import { DealReview } from "./DealReview";
import { IntegrationPanel } from "./IntegrationPanel";

/** Mounts the deal panels and opens the integration checklist once when a deal closes. */
export function DealsHost() {
  const integId = useSimSelector(() => bridge.getSim?.()?.deals?.integration?.dealId ?? null);
  const setPanel = useUi((s) => s.setDealPanel);
  const seen = useRef<string | null>(null);
  useEffect(() => {
    // Opens by itself only while the checklist is unfinished; a finished one stays in the deal history (dock and notices).
    const sim = bridge.getSim?.();
    const v = integId && integId !== seen.current && sim ? integrationView(sim) : null;
    if (v && !integrationFinished(v)) setPanel("integration");
    seen.current = integId;
  }, [integId, setPanel]);
  return <><DealReview /><IntegrationPanel /></>;
}
