import { isCompactSkin, useUi, type Skin, type ViewId } from "../store";
import { Fragment, useEffect, useRef, type RefObject } from "react";
import { VIEW_GROUPS, VIEWS, viewShortcut } from "./views";

/* Hall and model lay the views out in a row. A window too narrow for every button scrolls the row sideways; this lets a
   mouse wheel do that scrolling, marks which ends hide buttons (data-more, faded in shell.css), and keeps the open view's
   button in sight. Classic's column scrolls with the wheel on its own and is left alone. */
function useRowOverflow(ref: RefObject<HTMLElement | null>, skin: Skin, view: ViewId) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const isRow = () => getComputedStyle(el).flexDirection === "row";
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      // 12 px of slack: a button scrolled into view leaves the row's end padding hidden, and that is not "more".
      const more = max <= 1 || !isRow() ? "" : el.scrollLeft <= 12 ? "end" : el.scrollLeft >= max - 12 ? "start" : "both";
      if (more) el.dataset.more = more;
      else delete el.dataset.more;
    };
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || el.scrollWidth - el.clientWidth <= 1 || !isRow()) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    update();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    ro?.observe(el);
    el.addEventListener("scroll", update, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("resize", update);
    return () => {
      ro?.disconnect();
      el.removeEventListener("scroll", update);
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("resize", update);
    };
  }, [ref, skin]);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [ref, view, skin]);
}

export function Toolbar() {
  const view = useUi((s) => s.view);
  const setView = useUi((s) => s.setView);
  const skin = useUi((s) => s.skin);
  const hall = skin === "hall";
  const compact = isCompactSkin(skin);
  const nav = useRef<HTMLElement>(null);
  useRowOverflow(nav, skin, view);
  return (
    <nav className="toolbar" aria-label="Main views" ref={nav}>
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
