import { useCreation } from "../routes/store";
import { useUi } from "../store";

/**
 * A new or loaded game opens on a clean map: whatever screen, inspector, selected rival or route draft the last game left open is
 * closed, and the map is framed on the player's own network.
 */
export function freshStart(): void {
  useCreation.getState().end(false);
  useUi.setState({ view: "map", selection: null, selectedRival: null, paletteOpen: false, helpOpen: false, saveDialog: null, briefing: false, networkNonce: useUi.getState().networkNonce + 1 });
}
