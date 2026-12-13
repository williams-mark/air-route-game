import { useEffect, useRef } from "react";
import { bridge, useSimSelector } from "../sim/useSim";
import { useUi } from "../store";
import { DealReview } from "./DealReview";
import { IntegrationPanel } from "./IntegrationPanel";

/** Mounts the deal panels and opens the integration checklist once when a deal closes. */
export function DealsHost() {
  const integId = useSimSelector(() => bridge.getSim?.()?.deals?.integration?.dealId ?? null);
  const setPanel = useUi((s) => s.setDealPanel);
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (integId && integId !== seen.current) setPanel("integration");
    seen.current = integId;
  }, [integId, setPanel]);
  return <><DealReview /><IntegrationPanel /></>;
}
