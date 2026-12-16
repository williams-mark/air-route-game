import { useSim } from "../sim/useSim";
import { toggleDock } from "../notify/NotificationDock";
import { formatDay, formatMoney } from "../sim/format";
import { isCompactSkin, useUi } from "../store";
import { IconKeyboard, IconMoon, IconSearch, IconSun, IconBell, IconTag, IconInfo } from "./icons";
import { Sparkline } from "./Sparkline";
import { useOffersUi } from "../offers/store";
import { GameMenu } from "./GameMenu";
import { Flap } from "../ui/Flap";

export function TopBar() {
  const sim = useSim();
  const ui = useUi();
  const hall = ui.skin === "hall";
  const compact = isCompactSkin(ui.skin);
  const pending = sim.decisions.length;
  const offerCount = sim.offers.length;
  const openOffers = () => { useOffersUi.getState().setTab("offers"); useOffersUi.getState().markSeen(sim.offers.map((o) => o.id)); ui.setView("orders"); };
  return (
    <header className="topbar">
      <div className="brand" title={`Hub: ${sim.airline.hub}`}>
        <strong className="brand-name" title={sim.airline.name}>{sim.airline.name}</strong>
        <span className="chip">Hub {sim.airline.hub}</span>
      </div>

      <div className="stats" role="group" aria-label="Company status">
        <div className="stat stat-date"><span className="k">Date</span><span className="v" aria-live="off">{hall ? <Flap text={formatDay(sim.day)} /> : formatDay(sim.day)}</span></div>
        <div className="stat stat-cash"><span className="k">Cash</span><span className="v">{hall ? <Flap text={formatMoney(sim.cash)} /> : formatMoney(sim.cash)}</span></div>
        <div className="stat stat-profit">
          <span className="k">Profit, 30 days</span>
          <span className={`v ${sim.profit30 >= 0 ? "pos" : "neg"}`}>
            {hall ? <Flap text={formatMoney(sim.profit30, { sign: true })} /> : formatMoney(sim.profit30, { sign: true })}
            <Sparkline values={sim.profitSeries} label="Daily profit over the last 30 days" />
          </span>
        </div>
      </div>

      <div className="topbar-right">
        <GameMenu />
        {pending > 0 && (
          <button className="pill-btn" aria-label={`${pending} pending decisions. Show`} onClick={() => { ui.unsnoozeAll(); toggleDock(true); }}>
            <IconBell size={16} /> {pending}
          </button>
        )}
        {offerCount > 0 && (
          <button className="pill-btn offers-badge" aria-label={`${offerCount} open offer${offerCount > 1 ? "s" : ""}. Show`} title="Open manufacturer and market offers" onClick={openOffers}>
            <IconTag size={16} /> {offerCount}
          </button>
        )}
        {compact && <button className="icon-btn" aria-label="Show explanations" aria-pressed={ui.explain} title="Show or hide explanatory notes" onClick={() => ui.setExplain(!ui.explain)}><IconInfo size={18} /></button>}
        <button className="icon-btn" aria-label="Open command palette" title="Command palette (Ctrl/Cmd+K)" onClick={() => ui.setPalette(true)}><IconSearch size={18} /></button>
        <button className="icon-btn hide-narrow" aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)" onClick={() => ui.setHelp(true)}><IconKeyboard size={18} /></button>
        <button className="icon-btn" aria-label={`Switch to ${ui.theme === "dark" ? "light" : "dark"} theme`} title="Toggle theme" onClick={() => ui.setTheme(ui.theme === "dark" ? "light" : "dark")}>
          {ui.theme === "dark" ? <IconSun size={18} /> : <IconMoon size={18} />}
        </button>
      </div>
    </header>
  );
}
