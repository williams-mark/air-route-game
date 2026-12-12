import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { typeShortName } from "../aircraft/names";
import { aircraftTypes } from "@arg/data";
import { COMMAND_PARAMS, dayToDate, defaultLayout, FINANCING_PARAMS, homeHubOf, layoutSeats, orderableTypes, orderDiscount, basesOf } from "@arg/sim";
import { bridge, useSim } from "../sim/useSim";
import { formatDate, formatMoney, formatMonthYear } from "../sim/format";
import { useToasts } from "../routes/store";
import { AircraftPicker } from "../aircraft/AircraftPicker";
import { orderBlock } from "../aircraft/availability";
import { usePickerMemory } from "../aircraft/memory";
import { OffersPanel } from "../offers/OffersPanel";
import { useOffersUi } from "../offers/store";
import { CabinDialog } from "../cabin/CabinDialog";
import { useCabinDrafts } from "../cabin/store";
import { ownedHubChoices } from "../hubs/hubs";
import { adoptTypeCommand, aircraftCategories, categoriesOf, defaultCategoryFor, seatSplit, suggestCategoryName } from "../fleet/categories";
import { MAX_CATEGORIES } from "@arg/sim";
import type { FleetItem } from "../sim/bridge";
import { cancelTerms, leaseBill, needsOrderConfirm, ORDER_LOCK_MS, orderFundingQuote, orderQuoteKey, parseQuantity, pendingBalanceUsd } from "./orderExposure";

type Financing = "purchase" | "lease";

export default function OrdersView() {
  const { day, cash, orders, decisions, offers, credit, fleet } = useSim();
  const [openOrder, setOpenOrder] = useState<string | null>(null);
  // Category commands change the planner, not the fleet list: bump this to re-read them.
  const [catVersion, setCatVersion] = useState(0);
  // Every order goes into a category (owner rule): an existing one, or a new one named here. null = the default for the type.
  const [orderCat, setOrderCat] = useState<string | null>(null);
  const [newCatName, setNewCatName] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<string | null>(null);
  const tab = useOffersUi((s) => s.tab);
  const setTab = useOffersUi((s) => s.setTab);
  const push = useToasts((s) => s.push);
  const year = dayToDate(day).year;
  // The order list is what the sim will take an order for on this date (in production or recently out, introduced by the order lead).
  const types = useMemo(() => orderableTypes(aircraftTypes, year, COMMAND_PARAMS.orderLeadYears), [year]);
  const remembered = usePickerMemory((s) => s.last.order);
  const [typeId, setTypeId] = useState(remembered ?? "");
  // A "order this type" link elsewhere (route aircraft section) updates the remembered choice while this view is mounted.
  useEffect(() => { if (remembered) setTypeId(remembered); }, [remembered]);
  const [qty, setQty] = useState(1);
  const [financing, setFinancing] = useState<Financing>("purchase");
  const [designing, setDesigning] = useState(false);
  const orderLayouts = useCabinDrafts((s) => s.orderLayouts);
  const setOrderLayout = useCabinDrafts((s) => s.setOrderLayout);
  // Default to the in-production type closest to a 180-seat narrowbody, a sensible first order.
  const type = types.find((t) => t.id === typeId) ?? [...types].sort((a, b) => Math.abs(a.maxSeats - 190) - Math.abs(b.maxSeats - 190))[0];
  // The quote follows the field only while it holds a whole number in range; otherwise the form says so and refuses to order.
  const parsedQty = parseQuantity(qty, COMMAND_PARAMS.maxOrderCount);
  const count = parsedQty ?? 1;
  const discount = orderDiscount(count);
  const unit = type ? type.listPriceUsdM * 1e6 * (1 - discount) : 0;
  const listEach = type ? type.listPriceUsdM * 1e6 : 0;
  // Purchase: share of the net price now, the rest at delivery. Lease: down payment on list price now, payments from delivery.
  const deposit = financing === "purchase" ? unit * count * FINANCING_PARAMS.purchaseDownFraction : listEach * count * FINANCING_PARAMS.leaseDownFractionOfList;
  const balance = unit * count * (1 - FINANCING_PARAMS.purchaseDownFraction);
  // The deposit may come out of the credit line: it only has to leave cash within minus the limit (same rule as the sim, for leases and purchases).
  const short = credit ? cash - deposit < -credit.limitUsd : deposit > cash;
  // Purchase balances fall due in full on delivery day and nothing checks cash then, so show what is already committed.
  const owedAtDelivery = pendingBalanceUsd(orders);
  const cashAfter = cash - deposit - owedAtDelivery - (financing === "purchase" ? balance : 0);
  // The sim refuses an order whose delivery balances would take cash past the credit line; show its verdict before the click.
  const simQuote = bridge.getSim?.() ?? null;
  const funding = simQuote && type && parsedQty !== null && !short
    ? orderFundingQuote(simQuote, { financing, count, depositUsd: deposit, netUnitUsd: unit, listEachUsd: listEach })
    : null;

  // A lease's real cost is the monthly bill from delivery on: show it, when it starts, and how it compares with what the airline earns.
  const bill = type ? leaseBill(type, count, unit, day, simQuote?.params.overheadPerAircraftPerDay ?? 0) : null;
  const billMonthly = bill ? bill.leaseUsd + bill.upliftUsd : 0;
  const ledgerNow = bridge.getState().ledger;
  const earned30 = ledgerNow.length >= 30 ? ledgerNow.slice(-30).reduce((t, r) => t + r.profit, 0) : null;
  const custom = type ? orderLayouts[type.id] : undefined;
  // New aircraft are delivered to a hub the player owns; the home hub is the default.
  const simNow = bridge.getSim?.() ?? null;
  const home = simNow ? homeHubOf(simNow) : bridge.getState().airline.hub;
  const hubs = ownedHubChoices(simNow ? basesOf(simNow) : [home], home);
  const [deliveryHub, setDeliveryHub] = useState<string>(home);
  const deliveryHubId = hubs.includes(deliveryHub) ? deliveryHub : home;
  const categories = useMemo(() => categoriesOf(simNow), [simNow, catVersion, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const cats = useMemo(() => aircraftCategories(simNow), [simNow, catVersion, fleet, day]); // eslint-disable-line react-hooks/exhaustive-deps
  const catNames = new Map(categories.map((c) => [c.id, c.name]));
  const canCreate = categories.length < MAX_CATEGORIES;
  const defaultCat = defaultCategoryFor(simNow, type);
  const orderCategory = orderCat === "new" && canCreate ? "new" : orderCat && categories.some((c) => c.id === orderCat) ? orderCat : defaultCat?.id ?? (canCreate ? "new" : categories[0]?.id ?? "new");
  const suggestedName = type ? suggestCategoryName(simNow, type, typeShortName(type)) : "";
  const catName = (newCatName ?? suggestedName).trim().slice(0, 40);
  const catNameError = orderCategory !== "new" ? null : !catName ? "Name the category" : categories.some((c) => c.name.toLowerCase() === catName.toLowerCase()) ? "Name taken" : null;
  // A new type resets the choice to that type's own default category.
  useEffect(() => { setOrderCat(null); setNewCatName(null); }, [type?.id]);
  // Double-click guard: after an order the button stays disabled until the quote changes or the lock runs out. Purchases and deposits over $10M
  // first show an inline confirm step, since the deposit cannot be refunded if the order is cancelled.
  const quoteKey = orderQuoteKey({ typeId: type?.id ?? "", count, financing, deliveryHubId });
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLDivElement>(null);
  // The confirm step appears at the bottom of a long form; scroll it into view so it is not left under the time controls.
  useEffect(() => { if (confirming) confirmRef.current?.scrollIntoView?.({ block: "center", behavior: "smooth" }); }, [confirming]);
  const [lockedKey, setLockedKey] = useState<string | null>(null);
  useEffect(() => { setConfirming(false); setLockedKey(null); }, [quoteKey]);
  useEffect(() => {
    if (lockedKey === null) return;
    const t = setTimeout(() => setLockedKey(null), ORDER_LOCK_MS);
    return () => clearTimeout(t);
  }, [lockedKey]);
  const needsConfirm = needsOrderConfirm(financing, deposit);
  const place = () => {
    if (!type || parsedQty === null || funding?.refusal || catNameError || lockedKey !== null) return;
    const res = bridge.dispatch({ kind: "orderAircraft", typeId: type.id, count, layout: custom ?? { sections: [] }, financing, deliveryHubId });
    setConfirming(false);
    if (res && !res.ok) { push("alert", res.error.message); return; }
    setLockedKey(quoteKey);
    // Into the category: a new one is created with the type as an automatic type (unless another category already claims it);
    // an existing one adopts the type when nobody claims it. Aircraft that would still land elsewhere are placed explicitly.
    let catNote = "";
    const newIds = res && res.ok && res.orderId ? bridge.getSim?.()?.orders.find((o) => o.id === res.orderId)?.aircraftIds ?? [] : [];
    let catId = orderCategory;
    if (orderCategory === "new") {
      const claimed = Object.values(bridge.getSim?.()?.planner?.categories ?? {}).some((c) => c.autoTypeIds.includes(type.id));
      const c = bridge.dispatch({ kind: "createCategory", name: catName, autoTypeIds: claimed ? [] : [type.id] });
      if (c && !c.ok) { push("alert", c.error.message); catId = ""; } else if (c && c.ok && "categoryId" in c) catId = String(c.categoryId);
    } else {
      const adopt = adoptTypeCommand(bridge.getSim?.() ?? null, orderCategory, type.id);
      if (adopt) bridge.dispatch(adopt);
    }
    if (catId) {
      const now = aircraftCategories(bridge.getSim?.() ?? null);
      const stray = newIds.filter((id) => now.get(id) !== catId);
      const c = stray.length > 0 ? bridge.dispatch({ kind: "setAircraftCategory", aircraftIds: stray, categoryId: catId }) : null;
      if (c && !c.ok) push("alert", c.error.message);
      else catNote = ` In "${bridge.getSim?.()?.planner?.categories?.[catId]?.name ?? catName}".`;
      setCatVersion((n) => n + 1);
      setOrderCat(null); setNewCatName(null);
    }
    push("good", `Ordered ${count} ${typeShortName(type)} on ${financing}. ${financing === "purchase" ? "Deposit" : "Down payment"} ${formatMoney(deposit)} paid.${catNote}`);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (lockedKey !== null) return;
    if (needsConfirm && !confirming) { setConfirming(true); return; }
    place();
  };

  const open = orders.filter((o) => o.delivered < o.count);
  const done = orders.filter((o) => o.delivered >= o.count);
  return (
    <div className="page">
      <header className="page-head"><h1>Orders / Offers</h1><p>Order new aircraft from the manufacturers. Delivery takes 6 to 30 months depending on size; buy outright (20% now, 80% at delivery) or lease (a 10% down payment on list price now, lease payments from delivery; the lease down payment is not refunded). Deposits and down payments may be paid from your credit line: cash can go negative, down to minus the limit, and the same rule applies to leases and purchases. An order is also refused when the balances falling due at delivery would take cash past your credit line (see Finance). Deposits show in Finance under Aircraft deposits. Check the Offers tab for launch deals, last production slots, flash sales and used aircraft.</p></header>

      <div className="orders-tabs" role="tablist" aria-label="Orders and offers">
        <button role="tab" id="tab-orders" aria-selected={tab === "orders"} aria-controls="panel-orders" onClick={() => setTab("orders")}>Orders</button>
        <button role="tab" id="tab-offers" aria-selected={tab === "offers"} aria-controls="panel-offers" onClick={() => setTab("offers")}>
          Offers {offers.length > 0 && <span className="n" aria-label={`${offers.length} open`}>{offers.length}</span>}
        </button>
      </div>
      {tab === "offers" ? <div role="tabpanel" id="panel-offers" aria-labelledby="tab-offers"><OffersPanel /></div> : <div role="tabpanel" id="panel-orders" aria-labelledby="tab-orders">
      <section className="panel-box" aria-labelledby="order-h">
        <h2 id="order-h">New order</h2>
        <form className="order-form" onSubmit={submit}>
          <div className="rp-field">
            <AircraftPicker label="Aircraft type" value={type?.id ?? ""} onChange={setTypeId} year={year} types={types} block={(t) => orderBlock(t, year)} memoryKey="order" />
          </div>
          <div className="rp-field">
            <label htmlFor="ord-qty">Quantity</label>
            <input id="ord-qty" type="number" min={1} max={COMMAND_PARAMS.maxOrderCount} value={qty} aria-invalid={parsedQty === null || undefined} aria-describedby={parsedQty === null ? "ord-qty-err" : undefined} onChange={(e) => setQty(e.target.value === "" ? NaN : Number(e.target.value))} />
            {parsedQty === null && <div id="ord-qty-err" className="rp-err" role="alert">1 to {COMMAND_PARAMS.maxOrderCount}</div>}
          </div>
          <div className="rp-field">
            <label htmlFor="ord-hub">Deliver to</label>
            <select id="ord-hub" value={deliveryHubId} onChange={(e) => setDeliveryHub(e.target.value)}>
              {hubs.map((h) => <option key={h} value={h}>{h}{h === home ? " (home)" : ""}</option>)}
            </select>
          </div>
          <div className="rp-field">
            <label htmlFor="ord-cat">Category</label>
            <select id="ord-cat" value={orderCategory} onChange={(e) => setOrderCat(e.target.value)} title="Routes are flown by a category: any of its aircraft may fly them">
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              {canCreate && <option value="new">+ New category</option>}
            </select>
            {orderCategory === "new" && (
              <input id="ord-cat-name" aria-label="New category name" maxLength={40} value={newCatName ?? suggestedName} placeholder={suggestedName}
                aria-invalid={!!catNameError || undefined} onChange={(e) => setNewCatName(e.target.value)} />
            )}
            {catNameError && <div className="rp-err" role="alert">{catNameError}</div>}
          </div>
          <div className="rp-field">
            <label htmlFor="ord-layout">Cabin</label>
            <div className="cabin-head-row" style={{ margin: 0 }}>
              <select id="ord-layout" value={custom ? "custom" : "default"} onChange={(e) => { if (e.target.value === "default" && type) setOrderLayout(type.id, null); }}>
                <option value="default">Default{type ? ` · ${layoutSeats(defaultLayout(type))} seats` : ""}</option>
                {custom && <option value="custom">Custom · {layoutSeats(custom)} seats</option>}
              </select>
              <button type="button" disabled={!type} onClick={() => setDesigning(true)} aria-label="Design cabin" title="Design cabin">{"✎"}</button>
            </div>
          </div>
          <fieldset className="fin-cards">
            <legend>Financing</legend>
            <div className="fin-grid" role="radiogroup" aria-label="Financing">
              <button type="button" role="radio" aria-checked={financing === "purchase"} className={`fin-card${financing === "purchase" ? " on" : ""}`} onClick={() => setFinancing("purchase")}
                title="20% of the net price now, 80% at delivery. Owned outright: no lease payments.">
                <strong>Purchase</strong>
                <span className="fin-split" aria-hidden="true"><i className="now" style={{ flexGrow: 20 }}>20%</i><i className="later" style={{ flexGrow: 80 }}>80% at delivery</i></span>
                <span className="fin-amt"><b>{formatMoney(unit * count * FINANCING_PARAMS.purchaseDownFraction)}</b> now · {formatMoney(balance)} later</span>
              </button>
              <button type="button" role="radio" aria-checked={financing === "lease"} className={`fin-card${financing === "lease" ? " on" : ""}`} onClick={() => setFinancing("lease")}
                title="10% of list price down now (not refunded). Lease payments and a 15% higher fixed operating cost from delivery.">
                <strong>Lease</strong>
                <span className="fin-split" aria-hidden="true"><i className="now" style={{ flexGrow: 10 }}>10%</i><i className="monthly" style={{ flexGrow: 90 }}>{Array.from({ length: 12 }, (_, k) => <u key={k} />)}</i></span>
                <span className="fin-amt"><b>{formatMoney(listEach * count * FINANCING_PARAMS.leaseDownFractionOfList)}</b> now · then {formatMoney(billMonthly)}/mo</span>
              </button>
            </div>
          </fieldset>
          <OrderQuote list={type ? type.listPriceUsdM * 1e6 : null} discount={discount} unit={unit} count={count} deposit={deposit} short={short}
            balance={financing === "purchase" ? balance : 0} owed={owedAtDelivery} cashAfter={cashAfter} room={funding ? funding.outlook.marginUsd : null}
            capacity={cash + (credit?.limitUsd ?? 0)} creditLimit={credit?.limitUsd ?? null} depositLabel={financing === "purchase" ? "Deposit" : "Down payment"} />
          {funding?.refusal && <div className="rp-err" role="alert" data-testid="order-refusal">{funding.refusal}</div>}
          {confirming ? (
            <div ref={confirmRef} className="order-confirm" role="group" aria-label="Confirm order" data-testid="order-confirm">
              <p><b>{formatMoney(deposit)}</b> {financing === "purchase" ? "deposit" : "down payment"}, not refundable</p>
              {financing === "lease" && bill && (
                <p data-testid="lease-bill" title={`Lease ${formatMoney(bill.leaseUsd)} plus ${formatMoney(bill.upliftUsd)} higher running cost a month, once all ${count} have arrived`}>
                  Then <b>{formatMoney(billMonthly)}</b> a month, starting at the first delivery in {bill.firstDeliveryMonths[0]}–{bill.firstDeliveryMonths[1]} months
                  {earned30 !== null ? <>; the last 30 days earned <b className={earned30 < billMonthly ? "neg" : undefined}>{formatMoney(earned30, { sign: true })}</b></> : null}.
                </p>
              )}
              <button type="button" className="primary" disabled={lockedKey !== null} onClick={place}>Confirm</button>
              <button type="button" onClick={() => setConfirming(false)}>Back</button>
            </div>
          ) : (
            <button type="submit" className="primary" disabled={!type || parsedQty === null || !!funding?.refusal || !!catNameError || lockedKey !== null}>Place order</button>
          )}
        </form>
      </section>
      {designing && type && (
        <CabinDialog
          title={`Cabin layout for new ${type.name}`} type={type} initial={custom ?? defaultLayout(type)} day={day} confirmLabel="Use this layout"
          onConfirm={(l) => { setOrderLayout(type.id, l); setDesigning(false); }} onClose={() => setDesigning(false)}
        />
      )}

      <section className="panel-box" aria-labelledby="pending-h">
        <h2 id="pending-h">Pending orders</h2>
        {open.length === 0 ? (
          <p className="rp-empty">No open orders.{decisions.length > 0 ? ` ${decisions.length} decision${decisions.length > 1 ? "s are" : " is"} waiting on the map.` : ""}</p>
        ) : (
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th scope="col">Order</th><th scope="col">Aircraft</th><th scope="col" className="num">Delivered</th><th scope="col">Ordered</th><th scope="col">Delivery window</th><th scope="col">Next delivery</th><th scope="col" className="num">Net price each</th><th scope="col"><span className="sr-only">Cancel</span></th></tr></thead>
              <tbody>
                {open.map((o) => {
                  const next = o.deliveryDays.filter((d) => d >= day).sort((a, b) => a - b)[0];
                  return (
                    <Fragment key={o.id}>
                    <tr className={openOrder === o.id ? "open" : undefined}>
                      <th scope="row">
                        <button type="button" className="link-btn fleet-type-toggle" aria-expanded={openOrder === o.id} aria-controls={`order-ac-${o.id}`}
                          onClick={() => setOpenOrder(openOrder === o.id ? null : o.id)}>{openOrder === o.id ? "▾" : "▸"} {o.id}</button>
                      </th>
                      <td>{o.typeName}</td>
                      <td className="num">{o.delivered} of {o.count}</td>
                      <td>{formatDate(o.orderDay)}</td>
                      <td>{formatMonthYear(o.firstDelivery)}{o.lastDelivery - o.firstDelivery > 20 ? ` to ${formatMonthYear(o.lastDelivery)}` : ""}</td>
                      <td>{next !== undefined ? formatDate(next) : "–"}</td>
                      <td className="num">{formatMoney(o.unitPriceUsd)}</td>
                      <td>
                        {cancelling === o.id ? (() => {
                          const t = cancelTerms(o);
                          return (
                            <span className="cancel-confirm">
                              <span title={`Cancel ${t.aircraft} undelivered${t.relievedUsd > 0 ? `; no longer owe ${formatMoney(t.relievedUsd)} at delivery` : ""}`}>Forfeit {formatMoney(t.forfeitedUsd)}</span>
                              <button onClick={() => {
                                const res = bridge.dispatch({ kind: "cancelOrder", orderId: o.id });
                                setCancelling(null);
                                if (res && !res.ok) push("alert", res.error.message); else push("info", `Cancelled the undelivered aircraft on ${o.id}.`);
                              }}>Confirm cancel</button>
                              <button onClick={() => setCancelling(null)}>Keep order</button>
                            </span>
                          );
                        })() : <button onClick={() => setCancelling(o.id)} aria-label={`Cancel the undelivered aircraft on ${o.id}`}>Cancel</button>}
                      </td>
                    </tr>
                    {openOrder === o.id && (
                      <tr id={`order-ac-${o.id}`}>
                        <td colSpan={8}>
                          <OrderAircraft aircraft={fleet.filter((a) => a.orderId === o.id)} hubs={hubs} home={home} categories={categories} cats={cats} catNames={catNames}
                            onChanged={() => setCatVersion((n) => n + 1)} />
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {done.length > 0 && <p className="foot-note">{done.length} earlier order{done.length > 1 ? "s" : ""} fully delivered.</p>}
      </section>
      </div>}
    </div>
  );
}

/** The aircraft of one order, with what the Fleet screen shows for them: cabin, category, delivery hub, delivery date. Hub and category can be changed before delivery. */
function OrderAircraft({ aircraft, hubs, home, categories, cats, catNames, onChanged }: {
  aircraft: FleetItem[]; hubs: string[]; home: string; categories: { id: string; name: string }[];
  cats: ReadonlyMap<string, string>; catNames: ReadonlyMap<string, string>; onChanged: () => void;
}) {
  const push = useToasts((s) => s.push);
  if (aircraft.length === 0) return <p className="hint">Every aircraft on this order has been delivered; see Fleet.</p>;
  const setHub = (a: FleetItem, hubId: string) => {
    const res = bridge.dispatch({ kind: "setAircraftHub", aircraftId: a.id, hubId });
    if (res && !res.ok) push("alert", res.error.message); else push("good", `${a.tail} will be delivered to ${hubId}.`);
  };
  const setCat = (a: FleetItem, categoryId: string | null) => {
    const res = bridge.dispatch({ kind: "setAircraftCategory", aircraftIds: [a.id], categoryId });
    if (res && !res.ok) { push("alert", res.error.message); return; }
    onChanged();
  };
  return (
    <table className="fleet-members" aria-label="Aircraft on this order">
      <thead><tr>
        <th scope="col">Tail</th><th scope="col">Type</th><th scope="col">Seats F/J/W/Y</th><th scope="col" className="num">Seats</th>
        <th scope="col">Category</th><th scope="col">Delivery hub</th><th scope="col">Delivery</th><th scope="col">Financing</th>
      </tr></thead>
      <tbody>
        {aircraft.map((a) => (
          <tr key={a.id}>
            <td>{a.tail}</td>
            <td>{a.typeName}</td>
            <td className="num" title="First / Business / Premium economy / Economy">{seatSplit(a.layout)}</td>
            <td className="num">{a.seats}</td>
            <td>
              {a.status === "delivery" ? (
                <select aria-label={`Category for ${a.tail}`} value={cats.get(a.id) ?? "none"} onChange={(e) => setCat(a, e.target.value === "none" ? null : e.target.value)}>
                  <option value="none">No category</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              ) : (catNames.get(cats.get(a.id) ?? "") ?? "–")}
            </td>
            <td>
              {a.status === "delivery" ? (
                <select aria-label={`Delivery hub for ${a.tail}`} value={a.hub ?? home} onChange={(e) => setHub(a, e.target.value)}>
                  {(hubs.includes(a.hub ?? home) ? hubs : [a.hub ?? home, ...hubs]).map((h) => <option key={h} value={h}>{h}{h === home ? " (home hub)" : ""}</option>)}
                </select>
              ) : (a.hub ?? "–")}
            </td>
            <td>{a.status === "delivery" ? (a.deliveryDay !== undefined ? formatDate(a.deliveryDay) : "–") : "Delivered"}</td>
            <td>{a.financing === "lease" ? "Lease" : a.financing === "purchase" ? "Purchase" : "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The price as one line of tags and the cash picture as one bar: what this order takes now, at delivery, what is already owed, and the room left. */
function OrderQuote({ list, discount, unit, count, deposit, short, balance, owed, cashAfter, room, capacity, creditLimit, depositLabel }: {
  list: number | null; discount: number; unit: number; count: number; deposit: number; short: boolean; balance: number; owed: number; cashAfter: number;
  room: number | null; capacity: number; creditLimit: number | null; depositLabel: string;
}) {
  const left = room ?? capacity - deposit - balance - owed;
  const parts = [
    { k: "now", label: `${depositLabel} now`, v: deposit, cls: short ? "neg" : "now" },
    { k: "bal", label: "At delivery", v: balance, cls: "later" },
    { k: "owed", label: "Already owed", v: owed, cls: "owed" },
    { k: "left", label: "Room left", v: Math.max(0, left), cls: left < 0 ? "neg" : "left" },
  ].filter((p) => p.v > 0 || p.k === "now" || p.k === "left");
  return (
    <div className="order-quote" aria-live="polite">
      <div className="oq-price" title={`List ${list !== null ? formatMoney(list) : "–"} each; ${(discount * 100).toFixed(0)}% volume discount; net ${formatMoney(unit)} each`}>
        <span className="oq-tag">{list !== null ? formatMoney(list) : "–"}</span>
        {discount > 0 && <span className="oq-tag pos">−{(discount * 100).toFixed(0)}%</span>}
        <span className="oq-arrow" aria-hidden="true">→</span>
        <span className="oq-net"><b>{formatMoney(unit * count)}</b>{count > 1 ? ` · ${count} × ${formatMoney(unit)}` : ""}</span>
      </div>
      <div className="oq-bar" role="img" aria-label={parts.map((p) => `${p.label} ${formatMoney(p.v)}`).join(", ")}
        title={`Cash plus credit line${creditLimit !== null ? ` (${formatMoney(creditLimit)}, grows as aircraft are delivered)` : ""}. Cash after every balance: ${formatMoney(cashAfter)}`}>
        {parts.map((p) => <span key={p.k} className={p.cls} style={{ flexGrow: Math.max(p.v, capacity * 0.01) }} />)}
      </div>
      <ul className="oq-legend">
        {parts.map((p) => <li key={p.k}><i className={p.cls} />{p.label} <b className={p.cls === "neg" ? "neg" : undefined}>{p.k === "left" && left < 0 ? formatMoney(left) : formatMoney(p.v)}</b></li>)}
      </ul>
    </div>
  );
}
