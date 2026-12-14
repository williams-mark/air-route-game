import { useMemo, useState } from "react";
import type { Airport, Id } from "@arg/contracts";
import { COMMAND_PARAMS, OUTSTATION_PARAMS, baseSlotFeeUsd, homeHubOf, hubCongestion, outstationBlockHours, outstationsOf, ownedHubsOf, playerHubs, playerTerminalOf, terminalsOf, weeklySlotFees } from "@arg/sim";
import { Modal } from "../shell/Modal";
import { usd } from "../routes/fmt";
import { bridge, useSim } from "../sim/useSim";
import { useToasts } from "../routes/store";
import { deltaText, hubCardIds, hubTitle, slotBar, terminalRows, type TerminalRow } from "../hubs/hubs";
import { AirportSchematic } from "../hubs/AirportSchematic";
import { AirportField } from "../routes/AirportField";
import "../hubs/hubs.css";

const n0 = (v: number) => Math.round(v).toLocaleString("en-US");

interface Move { airport: Airport; from: TerminalRow; to: TerminalRow }

/** Hubs: slot congestion at each of your hubs (home hub included) and the terminal you occupy there (estimated slot and terminal fees). */
export default function HubsView() {
  const { cash } = useSim(); // re-render on every snapshot (day steps, commands)
  const sim = bridge.getSim?.() ?? null;
  const [move, setMove] = useState<Move | null>(null);
  const [unlockId, setUnlockId] = useState("");
  const owned = sim ? ownedHubsOf(sim) : [];
  const stations = sim ? outstationsOf(sim) : [];
  const unlockCost = COMMAND_PARAMS.hubUnlockUsd, stationCost = COMMAND_PARAMS.outstationUsd;
  const run = (kind: "unlockHub" | "openOutstation", id: string, good: string) => {
    const res = bridge.dispatch({ kind, airportId: id });
    if (res && !res.ok) useToasts.getState().push("alert", res.error.message);
    else useToasts.getState().push("good", good);
    setUnlockId("");
  };
  const unlock = () => run("unlockHub", unlockId, `${unlockId} is now one of your hubs.`);
  const openStation = () => run("openOutstation", unlockId, `${unlockId} is now one of your outstations.`);
  const [staged, setStaged] = useState<Record<Id, Id>>({});
  const home = sim ? homeHubOf(sim) : bridge.getState().airline.hub;
  const hubs = sim ? hubCardIds(playerHubs(sim), home) : [];
  const total = sim ? weeklySlotFees(sim).total : 0;
  const airportById = useMemo(() => new Map((sim?.airports ?? []).map((a) => [a.id, a])), [sim?.airports]);

  const confirm = () => {
    if (!move) return;
    const res = bridge.dispatch({ kind: "setHubTerminal", airportId: move.airport.id, terminalId: move.to.id });
    if (res && !res.ok) useToasts.getState().push("alert", res.error.message);
    else useToasts.getState().push("good", `${move.airport.id}: your slots moved to ${move.to.name}.`);
    setStaged((s) => { const { [move.airport.id]: _gone, ...rest } = s; return rest; });
    setMove(null);
  };

  return (
    <div className="hubs">
      <header className="hubs-head">
        <h1>Hubs</h1>
        <span className="hubs-home" title="Your home hub is listed first, with the same terminal choice as the other hubs">Home hub <b>{home}</b></span>
        {sim && <span className="hubs-total">Slot and terminal fees across all airports <b>{usd(total)}</b> a week</span>}
      </header>
<p className="hubs-intro">Each round trip a week uses 2 slots at both of its airports. Slot counts, slot fees and the terminal fee tiers below are estimates built for this game, not published airport figures. You can move the slots at your home hub too.</p>
      {sim && (
        <div className="hubs-unlock">
          <AirportField label="Open a hub or outstation" value={unlockId || null} onChange={(id) => setUnlockId(id ?? "")} exclude={owned} picking={false} onPickMode={() => undefined} hidePick />
          <button className="primary" disabled={!unlockId || cash < stationCost || stations.includes(unlockId)} onClick={openStation} title={!unlockId ? "Search for an airport first" : stations.includes(unlockId) ? "Already an outstation" : cash < stationCost ? "Not enough cash" : undefined}>
            Open outstation for {usd(stationCost)}
          </button>
          <button disabled={!unlockId || cash < unlockCost} onClick={unlock} title={!unlockId ? "Search for an airport first" : cash < unlockCost ? "Not enough cash" : undefined}>
            Unlock hub for {usd(unlockCost)}
          </button>
          <span className="dim">Aircraft can be based, delivered and start routes only at your hubs and outstations. An outstation allows {OUTSTATION_PARAMS.blockHoursPerWeek} block hours a week of your flights through the airport; a hub has no limit.</span>
        </div>
      )}
      {sim && stations.length > 0 && (
        <section className="hubs-card" aria-label="Outstations">
          <div className="hubs-card-head"><h2>Outstations</h2><span className="hubs-nums dim">Block hours a week of your flights touching each airport, of {OUTSTATION_PARAMS.blockHoursPerWeek}</span></div>
          <table className="hubs-table">
            <thead><tr><th scope="col">Airport</th><th scope="col" className="num">Used</th><th scope="col" className="num">Free</th><th scope="col">Routes</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {stations.map((id) => {
                const h = outstationBlockHours(sim, id);
                const routes = sim.world.routes.filter((r) => r.origin === id || r.destination === id).map((r) => (r.origin === id ? r.destination : r.origin));
                return (
                  <tr key={id}>
                    <th scope="row">{airportById.get(id) ? hubTitle(airportById.get(id)!) : id}</th>
                    <td className="num">{n0(h.used)}</td>
                    <td className={`num${h.free < 0 ? " neg" : ""}`}>{n0(h.free)}</td>
                    <td>{routes.length ? routes.sort().join(", ") : <span className="dim">none yet</span>}</td>
                    <td><button disabled={cash < unlockCost} title={cash < unlockCost ? "Not enough cash" : "No block-hour limit as a hub"} onClick={() => run("unlockHub", id, `${id} is now one of your hubs.`)}>Make hub ({usd(unlockCost)})</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      {!sim ? (
        <div className="empty-state"><h2>Needs the full simulation</h2><p>Slots and terminals are not modelled in the mock game (?mock), so there is nothing to show here.</p></div>
      ) : hubs.length === 0 ? (
        <div className="empty-state"><h2>No hubs yet</h2><p>Your home hub appears here once the game has a home airport.</p></div>
      ) : (
        <div className="hubs-list">
          {hubs.map((id) => {
            const airport = airportById.get(id);
            if (!airport) return null;
            const c = hubCongestion(sim, id);
            const current = playerTerminalOf(sim, airport);
            const rows = terminalRows(terminalsOf(airport), c, current.id, baseSlotFeeUsd(airport));
            const mine = rows.find((r) => r.yours)!;
            const bar = slotBar(c);
            const target = rows.find((r) => r.id === (staged[id] ?? current.id)) ?? mine;
            const anyEstimate = rows.some((r) => r.estimate);
            const single = rows.length === 1;
            return (
              <section key={id} className="hubs-card" aria-label={`Hub ${id}`}>
                <div className="hubs-card-head">
                  <h2>{hubTitle(airport)}{id === home && <span className="hubs-tag you">home</span>}</h2>
                  <span className="hubs-nums">
                    <span>You <b>{n0(c.slotsUsedByPlayer)}</b></span>
                    <span>All airlines <b>{n0(c.slotsUsedByAll)}</b></span>
                    <span>Available <b className={c.slotsAvailable === 0 ? "neg" : undefined}>{n0(c.slotsAvailable)}</b></span>
                    <span className="dim">of {n0(c.slotsPerWeekTotal)} slots a week</span>
                  </span>
                </div>
                <div className="hubs-bar" role="img" aria-label={`${id}: you use ${n0(c.slotsUsedByPlayer)}, other airlines ${n0(c.slotsUsedByAll - c.slotsUsedByPlayer)}, ${n0(c.slotsAvailable)} free of ${n0(c.slotsPerWeekTotal)} weekly slots`}>
                  <i className="mine" style={{ width: `${bar.mine * 100}%` }} />
                  <i className="others" style={{ width: `${bar.others * 100}%` }} />
                  <i className="free" style={{ width: `${bar.free * 100}%` }} />
                </div>
                <div className="hubs-legend"><span><i className="mine" />You</span><span><i className="others" />Other airlines and background traffic</span><span><i className="free" />Free</span></div>
                <table className="hubs-table">
                  <thead>
                    <tr><th scope="col">Terminal</th><th scope="col" className="num">Fee tier</th><th scope="col">Source</th><th scope="col" className="num">Your slots</th><th scope="col" className="num">Capacity</th><th scope="col" className="num">Weekly fee</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id} className={r.yours ? "yours" : undefined}>
                        <th scope="row">{r.name}{r.yours && <span className="hubs-tag you">yours</span>}{r.premium && <span className="hubs-tag prem">premium</span>}</th>
                        <td className="num">x{r.feeMultiplier.toFixed(2)}</td>
                        <td className="src" title={r.source}>{r.implicit ? "No terminal data: one terminal" : r.estimate ? <span className="hubs-est">Estimate</span> : r.source.replace(/^https?:\/\//, "").slice(0, 36)}</td>
                        <td className="num">{n0(r.slotsUsedByPlayer)}</td>
                        <td className="num">{n0(r.slotsCapacity)}</td>
                        <td className="num">{r.yours ? usd(r.weeklyFeeUsd) : <span className="dim">{usd(r.feeIfMovedUsd)} if moved</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <AirportSchematic airport={airport} rows={rows} targetId={target.id} />
                {anyEstimate && <p className="hubs-warn">Terminal fee tiers here are estimates (no airport publishes a per-terminal schedule). Source: {mine.estimate ? mine.source : rows.find((r) => r.estimate)?.source}.</p>}
                {single ? (
                  <p className="hubs-note">{id} has a single terminal, so there is nothing to choose. Your slots here cost {usd(mine.weeklyFeeUsd)} a week.</p>
                ) : (
                  <div className="hubs-move">
                    <label>Move to terminal
                      <select value={target.id} onChange={(e) => setStaged((s) => ({ ...s, [id]: e.target.value }))} aria-label={`Terminal at ${id}`}>
                        {rows.map((r) => <option key={r.id} value={r.id}>{r.name}{r.yours ? " (current)" : ""}</option>)}
                      </select>
                    </label>
                    <span className={`hubs-delta ${target.deltaUsd > 0 ? "neg" : target.deltaUsd < 0 ? "pos" : ""}`}>{target.yours ? "Select another terminal to compare fees." : deltaText(target.deltaUsd)}</span>
                    <button className="primary" disabled={target.yours} onClick={() => setMove({ airport, from: mine, to: target })}>Review move</button>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
      {move && (
        <Modal label={`Move ${move.airport.id} slots to ${move.to.name}`} onClose={() => setMove(null)}>
          <div className="dialog-head"><h2>Move {move.airport.id} to {move.to.name}?</h2></div>
          <div className="hubs-confirm">
            <p>All your slots at {move.airport.id} move from <b>{move.from.name}</b> (x{move.from.feeMultiplier.toFixed(2)}) to <b>{move.to.name}</b> (x{move.to.feeMultiplier.toFixed(2)}).</p>
            <dl>
              <dt>Weekly fee now</dt><dd>{usd(move.from.weeklyFeeUsd)}</dd>
              <dt>Weekly fee after</dt><dd>{usd(move.to.feeIfMovedUsd)}</dd>
              <dt>Difference</dt><dd className={move.to.deltaUsd > 0 ? "neg" : move.to.deltaUsd < 0 ? "pos" : undefined}>{deltaText(move.to.deltaUsd)}</dd>
            </dl>
            <p className="hubs-note">Only the fee changes: demand, fares and the flights you can add are the same in every terminal.</p>
            {move.to.estimate && <p className="hubs-warn">This fee tier is an estimate, not a published figure.</p>}
            <div className="hubs-confirm-actions"><button onClick={() => setMove(null)}>Cancel</button><button className="primary" onClick={confirm}>Move slots</button></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
