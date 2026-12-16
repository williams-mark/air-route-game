import { isCompactSkin, useUi } from "../store";
import { Fragment } from "react";
import { VIEW_GROUPS, VIEWS, viewShortcut } from "./views";

export function Toolbar() {
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const hall = useUi((s) => s.skin === "hall");
  const compact = useUi((s) => isCompactSkin(s.skin));
  return (
    <nav className="toolbar" aria-label="Main views">
      {/* Hall pushes Settings to the far right instead of a rule; classic and model give it a rule like any group. */}
      {VIEWS.map((v, i) => (
        <Fragment key={v.id}>
        {i > 0 && VIEWS[i - 1]!.group !== v.group && (v.group !== "settings" || !hall) && <span className="tool-sep" role="separator" aria-label={VIEW_GROUPS.find((g) => g.id === v.group)?.label} />}
        <button
          className="tool-btn" aria-label={v.label} aria-current={view === v.id ? "page" : undefined}
          title={`${v.label} (${viewShortcut(v)})`} onClick={() => setView(v.id)}
        >
          <v.Icon size={22} />
          <span className="tool-label">{compact ? v.short : v.label.split(" ")[0]}</span>
        </button>
        </Fragment>
      ))}
    </nav>
  );
}
