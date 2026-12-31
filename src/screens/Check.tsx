// Check time: type in the receipt, resolve what doesn't match, pick how you're paying.
import { useMemo, useState } from 'react';
import { backend } from '../backend';
import { formatCents } from '../engine/split';
import { cardMemberIds, crownOf, readiness, receiptStatus, subtotals, unexplainedCents } from '../lib/check';
import type { GuestRow, TableState } from '../lib/types';
import { dishViews, parseMoney, parsePrice, pct } from '../ui/dishView';
import { Avatar, errorText, Icon, Sheet, useToast } from '../ui/kit';

type Step = 'receipt' | 'match' | 'pay';

export function Check({ s, me, onShowOrder }: { s: TableState; me: string; onShowOrder: () => void }) {
  const st = receiptStatus(s);
  // Until you tap through yourself, follow the table: typing, then matching, then paying.
  const [picked, setStep] = useState<Step | null>(null);
  const auto: Step = !st ? 'receipt' : s.table.pay_mode && !st.unclaimed.length && !st.gapCents ? 'pay' : 'match';
  const step = picked ?? auto;
  const toast = useToast();
  const run = async (f: () => Promise<void>) => { try { await f(); } catch (e) { toast.show(errorText(e)); } };
  // Someone else deleted the receipt? Go back to typing it.
  const current: Step = !s.receipt ? 'receipt' : step;

  return (
    <main className="screen">
      <div className="topbar spread">
        <button className="icon-btn" aria-label="Back" onClick={() => (current === 'pay' ? setStep('match') : current === 'match' ? setStep('receipt') : onShowOrder())}><Icon name="back" size={20} /></button>
        <span className="topbar-title">Check time</span>
        <button className="text-btn" onClick={onShowOrder}>Bubbles</button>
      </div>
      {current === 'receipt' && <ReceiptEntry s={s} run={run} onSaved={() => setStep('match')} />}
      {current === 'match' && <Match s={s} me={me} run={run} onEdit={() => setStep('receipt')} onNext={() => setStep('pay')} />}
      {current === 'pay' && <Pay s={s} me={me} run={run} />}
      {toast.node}
    </main>
  );
}

type Run = (f: () => Promise<void>) => Promise<void>;
const money = (c: number) => formatCents(c);

// ---------- 1. Type in the receipt ----------

function ReceiptEntry({ s, run, onSaved }: { s: TableState; run: Run; onSaved: () => void }) {
  const views = useMemo(() => dishViews(s, null, ''), [s]);
  const byId = new Map(s.dishes.map((d) => [d.id, d]));
  const [prices, setPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(views.map((v) => [v.id, ((byId.get(v.id)!.receipt_price_cents ?? v.unitPriceCents) / 100).toFixed(2)])));
  const [onReceipt, setOnReceipt] = useState<Record<string, boolean>>(() => Object.fromEntries(views.map((v) => [v.id, byId.get(v.id)!.on_receipt])));
  const [extras, setExtras] = useState(() => s.receiptLines.filter((l) => l.status === 'unclaimed').map((l) => ({ name: l.name, qty: String(l.quantity), price: (l.unit_price_cents / 100).toFixed(2) })));
  const r = s.receipt;
  const [subtotal, setSubtotal] = useState(r ? (r.subtotal_cents / 100).toFixed(2) : '');
  const [tax, setTax] = useState(r ? (r.tax_cents / 100).toFixed(2) : '');
  const [service, setService] = useState(r && r.service_charge_cents ? (r.service_charge_cents / 100).toFixed(2) : '');
  const [discount, setDiscount] = useState(r && r.discount_cents ? (r.discount_cents / 100).toFixed(2) : '');
  // Restaurants call it a service charge, gratuity or auto-gratuity. Ask outright so it never gets tipped on twice.
  const [hasGratuity, setHasGratuity] = useState<boolean | null>(r ? r.service_charge_cents > 0 : null);
  const [total, setTotal] = useState('');
  const [busy, setBusy] = useState(false);

  const dishCents = views.map((v) => ({ v, cents: parsePrice(prices[v.id] ?? '') }));
  const extraCents = extras.map((e) => ({ e, cents: parsePrice(e.price), qty: Number(e.qty) }));
  const badDish = dishCents.some((d) => onReceipt[d.v.id] && d.cents === null);
  const badExtra = extraCents.some((x) => !x.e.name.trim() || x.cents === null || !Number.isInteger(x.qty) || x.qty < 1);
  const linesTotal = dishCents.reduce((a, d) => a + (onReceipt[d.v.id] && d.cents ? d.cents * d.v.units.length : 0), 0)
    + extraCents.reduce((a, x) => a + (x.cents && x.qty > 0 ? x.cents * x.qty : 0), 0);
  const sub = parsePrice(subtotal);
  const t = parseMoney(tax), dc = parseMoney(discount);
  const sv = hasGratuity ? parsePrice(service) : 0;
  const tot = total.trim() ? parsePrice(total) : null;
  const extra = sub !== null && t !== null && dc !== null && sv !== null && tot !== null ? unexplainedCents({ subtotal: sub, tax: t, gratuity: sv, discount: dc, total: tot }) : 0;
  const gap = sub !== null ? sub - linesTotal : null;
  const ready = !badDish && !badExtra && sub !== null && t !== null && hasGratuity !== null && sv !== null && dc !== null && !busy;

  async function save() {
    if (!ready) return;
    setBusy(true);
    await run(async () => {
      await backend.saveReceipt(s.table.id, {
        subtotalCents: sub!, taxCents: t!, serviceChargeCents: sv!, discountCents: dc!,
        dishes: dishCents.map((d) => ({ dishId: d.v.id, receiptPriceCents: d.cents ?? d.v.unitPriceCents, onReceipt: onReceipt[d.v.id] })),
        extraLines: extraCents.map((x) => ({ name: x.e.name.trim(), quantity: x.qty, unitPriceCents: x.cents! })),
      });
      onSaved();
    });
    setBusy(false);
  }

  return (
    <form className="pad-sm stack-20" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div>
        <h1>Type in the receipt</h1>
        <p className="lede">Check each price against the receipt. The receipt wins.</p>
      </div>

      <section className="stack-8" aria-label="Dishes">
        {views.map((v) => (
          <div className={`r-row${onReceipt[v.id] ? '' : ' off'}`} key={v.id}>
            <label className="r-check">
              <input type="checkbox" checked={onReceipt[v.id]} onChange={(e) => setOnReceipt({ ...onReceipt, [v.id]: e.target.checked })} />
              <span><span className="qty-sm">{v.units.length}×</span> {v.name}</span>
            </label>
            {onReceipt[v.id]
              ? <input className="r-price" aria-label={`${v.name} price each`} inputMode="decimal" value={prices[v.id]} onChange={(e) => setPrices({ ...prices, [v.id]: e.target.value })} />
              : <span className="muted small">Not on it</span>}
          </div>
        ))}
        <p className="muted small">Uncheck anything the receipt doesn't show. Nobody pays for it.</p>
      </section>

      <section className="stack-8" aria-label="Lines nobody added">
        <h2 className="h-sm">On the receipt but not in the bubbles</h2>
        {extras.map((x, i) => (
          <div className="extra-row" key={i}>
            <input aria-label="Item" placeholder="Item" value={x.name} onChange={(e) => setExtras(extras.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
            <input aria-label="Quantity" inputMode="numeric" value={x.qty} onChange={(e) => setExtras(extras.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)))} />
            <input aria-label="Price each" placeholder="$" inputMode="decimal" value={x.price} onChange={(e) => setExtras(extras.map((y, j) => (j === i ? { ...y, price: e.target.value } : y)))} />
            <button type="button" className="icon-btn sm" aria-label={`Remove ${x.name || 'line'}`} onClick={() => setExtras(extras.filter((_, j) => j !== i))}><Icon name="x" size={16} /></button>
          </div>
        ))}
        <button type="button" className="btn secondary sm" onClick={() => setExtras([...extras, { name: '', qty: '1', price: '' }])}><Icon name="plus" />Add a line</button>
      </section>

      <section className="totals-box stack-12" aria-label="Receipt totals">
        <label className="t-row">Subtotal<input inputMode="decimal" placeholder="$" value={subtotal} onChange={(e) => setSubtotal(e.target.value)} /></label>
        <label className="t-row">Tax<input inputMode="decimal" placeholder="$0" value={tax} onChange={(e) => setTax(e.target.value)} /></label>
        <label className="t-row">Discount<input inputMode="decimal" placeholder="$0" value={discount} onChange={(e) => setDiscount(e.target.value)} /></label>
        <label className="t-row">Total <span className="muted optional">(optional)</span><input inputMode="decimal" placeholder="$" value={total} onChange={(e) => setTotal(e.target.value)} /></label>
      </section>

      <section className="grat-box stack-12" aria-label="Gratuity">
        <p className="grat-q">Does the receipt already include a tip?</p>
        <p className="muted small tight-top">It might say gratuity, service charge or auto-gratuity.</p>
        <div className="row-10" role="group" aria-label="Receipt includes a tip">
          <button type="button" className={`mode-sm${hasGratuity === true ? ' on' : ''}`} aria-pressed={hasGratuity === true} onClick={() => setHasGratuity(true)}>Yes</button>
          <button type="button" className={`mode-sm${hasGratuity === false ? ' on' : ''}`} aria-pressed={hasGratuity === false} onClick={() => { setHasGratuity(false); setService(''); }}>No</button>
        </div>
        {hasGratuity && <label className="t-row">How much?<input autoFocus inputMode="decimal" placeholder="$" value={service} onChange={(e) => setService(e.target.value)} /></label>}
      </section>

      {extra > 0 && (
        <div className="warn-card">
          <Icon name="alert" />
          <div className="grow"><strong>The total is {money(extra)} more than it should be.</strong><p className="muted small">Is that a gratuity the restaurant added?</p></div>
          <button type="button" className="text-btn" onClick={() => { setHasGratuity(true); setService((((sv ?? 0) + extra) / 100).toFixed(2)); }}>Yes, add it</button>
        </div>
      )}
      {extra < 0 && <p className="warn-line"><Icon name="alert" size={16} />The total is {money(-extra)} less than subtotal, tax and tip. Check the numbers.</p>}

      {gap !== null && (gap === 0
        ? <p className="ok-line"><Icon name="check" size={16} />Lines add up to the subtotal.</p>
        : <p className="warn-line"><Icon name="alert" size={16} />Lines add up to {money(linesTotal)}, {money(Math.abs(gap))} {gap > 0 ? 'less' : 'more'} than the subtotal. Check the prices or add a line.</p>)}

      <div className="bottom solid"><button className="btn primary" disabled={!ready}>{busy ? 'Saving…' : 'Save receipt'}</button></div>
    </form>
  );
}

// ---------- 2. What matched, what didn't ----------

function Match({ s, me, run, onEdit, onNext }: { s: TableState; me: string; run: Run; onEdit: () => void; onNext: () => void }) {
  const st = receiptStatus(s)!;
  const r = s.receipt!;
  const owners = (dishId: string) => {
    const ids = new Set(s.owners.filter((o) => s.units.some((u) => u.id === o.unit_id && u.dish_id === dishId)).map((o) => o.guest_id));
    return s.guests.filter((g) => ids.has(g.id)).sort((a, b) => (a.id === me ? 1 : b.id === me ? -1 : a.join_order - b.join_order)).map((g) => (g.id === me ? 'you' : g.first_name));
  };
  /** "Jon and you pay more", "Dan pays more". */
  const whoPays = (dishId: string, more: boolean) => {
    const names = owners(dishId);
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? 'Nobody';
    const verb = names.length === 1 && names[0] !== 'you' ? 'pays' : 'pay';
    return `${list[0].toUpperCase()}${list.slice(1)} ${verb} ${more ? 'more' : 'less'}.`;
  };
  const total = r.subtotal_cents + r.tax_cents + r.service_charge_cents - r.discount_cents;
  const changes = st.priceChanges.length + st.missing.length + st.ignored.length;

  return (
    <div className="pad-sm stack-16">
      <div>
        <h1>Receipt check</h1>
        <p className="lede">{st.unclaimed.length ? `${st.unclaimed.length} ${st.unclaimed.length === 1 ? 'line needs' : 'lines need'} a person.` : st.gapCents ? 'Something doesn’t add up.' : 'Everything matches the receipt.'}</p>
      </div>

      {st.unclaimed.map((l) => (
        <div className="claim-card" key={l.id}>
          <div className="eyebrow">Nobody added this</div>
          <div className="claim-name">{l.quantity > 1 ? `${l.quantity} × ` : ''}{l.name} · {money(l.unit_price_cents * l.quantity)}</div>
          <div className="row-10">
            <button className="btn primary sm flat" onClick={() => run(() => backend.claimLine(s.table.id, l.id, me))}>That was me</button>
            <button className="btn secondary sm" onClick={() => run(() => backend.ignoreLine(l.id))}>Ignore</button>
          </div>
          <p className="muted small">Ignore takes it off everyone's total. Ask the server to remove it.</p>
        </div>
      ))}

      {st.gapCents !== 0 && (
        <div className="warn-card">
          <Icon name="alert" />
          <div><strong>The receipt is {money(Math.abs(st.gapCents))} {st.gapCents > 0 ? 'more' : 'less'} than the dishes.</strong><p className="muted small">Fix a price or add the missing line. Nobody gets charged for a gap.</p></div>
          <button className="text-btn" onClick={onEdit}>Edit</button>
        </div>
      )}

      {changes > 0 && (
        <section className="stack-12">
          <p className="eyebrow muted">What changed</p>
          {st.priceChanges.map((c) => (
            <div className="change" key={c.dish.id}>
              <span className="c-icon blue"><Icon name="pencil" size={16} /></span>
              <div><div className="c-title">{c.dish.name} is {money(c.toCents)}, not {money(c.fromCents)}</div><div className="muted small">The receipt price wins. {whoPays(c.dish.id, c.toCents > c.fromCents)}</div></div>
            </div>
          ))}
          {st.missing.map((d) => (
            <div className="change" key={d.id}>
              <span className="c-icon green"><Icon name="minus" size={16} /></span>
              <div><div className="c-title">{d.name} {d.name.endsWith('s') ? 'aren’t' : 'isn’t'} on the receipt</div><div className="muted small">Nobody pays for {d.name.endsWith('s') ? 'them' : 'it'}.</div></div>
            </div>
          ))}
          {st.ignored.map((l) => (
            <div className="change" key={l.id}>
              <span className="c-icon gray"><Icon name="x" size={16} /></span>
              <div><div className="c-title">{l.name} ignored · {money(l.unit_price_cents * l.quantity)}</div><div className="muted small">Ask the server to take it off.</div></div>
            </div>
          ))}
        </section>
      )}

      <div className="totals-box stack-8">
        <div className="t-line"><span>Subtotal</span><span>{money(r.subtotal_cents)}</span></div>
        <div className="t-line"><span>Tax</span><span>{money(r.tax_cents)}</span></div>
        <div className="t-line muted"><span>Tip on the receipt</span><span>{r.service_charge_cents ? money(r.service_charge_cents) : 'None'}</span></div>
        {r.discount_cents > 0 && <div className="t-line"><span>Discount</span><span>−{money(r.discount_cents)}</span></div>}
        <span className="rule" />
        <div className="t-line strong"><span>Receipt total</span><span>{money(total)}</span></div>
      </div>

      <div className="bottom solid">
        <button className="btn primary" disabled={st.unclaimed.length > 0 || st.gapCents !== 0} onClick={onNext}>Continue to payment</button>
      </div>
    </div>
  );
}

// ---------- 3. Payment: crowns, pay-back picks, tips ----------

const TIPS = [1500, 1800, 2000, 2200];

/** "19", "19.5" or "19%" → basis points (1950). Null if not 0–100 with at most 1 decimal. */
export function parsePercent(input: string): number | null {
  const m = input.trim().replace(/%$/, '').match(/^(\d{1,3})(?:\.(\d))?$/);
  if (!m) return null;
  const bps = Number(m[1]) * 100 + Number(m[2] ?? 0) * 10;
  return bps <= 10000 ? bps : null;
}

function Pay({ s, me, run }: { s: TableState; me: string; run: Run }) {
  const guests = [...s.guests].sort((a, b) => a.join_order - b.join_order);
  const byId = new Map(guests.map((g) => [g.id, g]));
  const mode = s.table.pay_mode;
  const crowns = s.cards.map((c) => c.crown_guest_id);
  const isCrown = (id: string) => crowns.includes(id);
  const mine = s.cards.find((c) => c.crown_guest_id === me);
  const sub = useMemo(() => subtotals(s), [s]);
  const base = mine ? cardMemberIds(s, me).reduce((a, id) => a + (sub.get(id) ?? 0), 0) : 0;
  const service = s.receipt?.service_charge_cents ?? 0;
  const r = readiness(s, me);
  const [picking, setPicking] = useState<GuestRow | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [custom, setCustom] = useState<string | null>(null);
  const [addExtra, setAddExtra] = useState(false);
  // Demo mode: you can act for the stand-in guests so the demo can finish.
  const canActFor = (g: GuestRow) => g.id === me || g.user_id.startsWith('demo-');
  const cardName = (id: string) => (id === me ? 'Your card' : `${byId.get(id)?.first_name}'s card`);

  return (
    <div className="pad-sm stack-16">
      <h1>Payment</h1>
      <div className="row-10">
        <button className={`mode${mode === 'one' ? ' on' : ''}`} aria-pressed={mode === 'one'} onClick={() => run(() => backend.setPayMode(s.table.id, 'one'))}>
          <span className="m-title">One person pays</span><span className="muted small">Everyone pays them back</span>
        </button>
        <button className={`mode${mode === 'cards' ? ' on' : ''}`} aria-pressed={mode === 'cards'} onClick={() => run(() => backend.setPayMode(s.table.id, 'cards'))}>
          <span className="m-title">Split across cards</span><span className="muted small">Tap a crown on each card</span>
        </button>
      </div>

      {mode && (
        <ul className="pay-list" aria-label="Who pays">
          {guests.map((g) => {
            const you = g.id === me ? <span className="muted"> (you)</span> : null;
            const crownBtn = (
              <button className={`crown-btn${isCrown(g.id) ? ' on' : ''}`} aria-pressed={isCrown(g.id)} aria-label={`${isCrown(g.id) ? 'Remove crown from' : 'Crown'} ${g.first_name}`}
                onClick={() => run(() => (mode === 'one' ? backend.setPayer(s.table.id, g.id) : isCrown(g.id) ? backend.removeCrown(s.table.id, g.id) : backend.addCrown(s.table.id, g.id)))}>
                <Icon name="crown" size={18} />
              </button>
            );
            let right;
            if (isCrown(g.id)) right = <span className="pill gold"><Icon name="crown" size={15} />{cardName(g.id)}</span>;
            else if (mode === 'one') right = crowns[0] ? <span className="pill">Pays back <Avatar guest={byId.get(crowns[0])!} size={22} /></span> : null;
            else {
              const c = crownOf(s, g.id);
              right = canActFor(g) && crowns.length
                ? <button className="pill btnish" onClick={() => setPicking(g)}>{c ? <>Pays back <Avatar guest={byId.get(c)!} size={22} /></> : 'Pick a card'}</button>
                : <span className={`pill${c ? '' : ' muted'}`}>{c ? <>Pays back <Avatar guest={byId.get(c)!} size={22} /></> : 'Not picked yet'}</span>;
            }
            return (
              <li key={g.id}>
                <Avatar guest={g} size={36} />
                <span className="p-name">{g.first_name} {g.last_name[0]}.{you}</span>
                {right}
                {crownBtn}
              </li>
            );
          })}
        </ul>
      )}

      {mine && (
        <div className="tip-box stack-12">
          <div className="t-line"><strong>{service > 0 ? 'Extra tip' : 'Tip on your card'} <span className="muted optional">(optional)</span></strong><span className="muted small">{money(base)} before tax</span></div>
          {service > 0 && <p className="ok-line small"><Icon name="check" size={16} />The receipt already includes a {money(service)} tip, split by what everyone ordered.</p>}
          {service > 0 && !addExtra && !(mine.tip_bps ?? 0) ? (
            <button className="btn secondary sm" onClick={() => setAddExtra(true)}><Icon name="plus" />Add extra tip</button>
          ) : (<>
          <div className="tip-grid">
            {[0, ...TIPS].map((b) => (
              <button key={b} className={`tip${mine.tip_bps === b ? ' on' : ''}`} aria-pressed={mine.tip_bps === b} onClick={() => { setCustom(null); run(() => backend.setTip(s.table.id, me, b)); }}>{b === 0 ? 'No tip' : pct(b)}</button>
            ))}
            {(() => {
              const isCustom = mine.tip_bps !== null && ![0, ...TIPS].includes(mine.tip_bps);
              return <button className={`tip${isCustom || custom !== null ? ' on' : ''}`} aria-pressed={isCustom} onClick={() => setCustom(isCustom ? String(mine.tip_bps! / 100) : '')}>{isCustom ? pct(mine.tip_bps!) : 'Custom'}</button>;
            })()}
          </div>
          {custom !== null && (
            <form className="custom-tip" onSubmit={(e) => { e.preventDefault(); const b = parsePercent(custom); if (b !== null) { run(() => backend.setTip(s.table.id, me, b)); setCustom(null); } }}>
              <label className="custom-field"><span className="sr-only">Custom tip percent</span><input autoFocus inputMode="decimal" placeholder="19" value={custom} onChange={(e) => setCustom(e.target.value)} /><span>%</span></label>
              {parsePercent(custom) !== null && <span className="muted small">{money(Math.floor((base * parsePercent(custom)! + 5000) / 10000))}</span>}
              <button className="btn primary sm flat" disabled={parsePercent(custom) === null}>Set tip</button>
            </form>
          )}
          </>)}
          {mine.tip_bps === null && service === 0 && <p className="muted small">No tip unless you add one.</p>}
        </div>
      )}
      {/* Demo mode: set tips for stand-in crowns. */}
      {s.cards.filter((c) => c.crown_guest_id !== me && canActFor(byId.get(c.crown_guest_id)!) && c.tip_bps === null).map((c) => (
        <button key={c.crown_guest_id} className="btn secondary sm" onClick={() => run(() => backend.setTip(s.table.id, c.crown_guest_id, 1800))}>Demo: {byId.get(c.crown_guest_id)!.first_name} sets 18%</button>
      ))}

      <div className="status-lines">
        {r.tipsSet.filter((t) => t.crown.id !== me).map((t) => <p key={t.crown.id} className="muted small">{t.crown.first_name} set {t.tipBps === 0 ? 'no tip' : pct(t.tipBps)} on their card.</p>)}
        {r.waiting.map((w) => <p key={w} className="muted small">{w}</p>)}
      </div>

      <div className="bottom solid">
        <button className="btn primary" disabled={!r.ready || revealing} onClick={async () => { setRevealing(true); await run(() => backend.reveal(s.table.id)); setRevealing(false); }}>See your total</button>
      </div>

      {picking && (
        <Sheet label="Who are you paying back?" onClose={() => setPicking(null)}>
          <h2>{picking.id === me ? 'Who are you paying back?' : `Who is ${picking.first_name} paying back?`}</h2>
          <div className="stack-8">
            {crowns.map((id) => (
              <button key={id} className="pick-row" onClick={() => { const g = picking; setPicking(null); run(() => backend.payBack(s.table.id, g.id, id)); }}>
                <Avatar guest={byId.get(id)!} size={36} /><span>{id === me ? 'You' : `${byId.get(id)!.first_name} ${byId.get(id)!.last_name[0]}.`}</span>
                {crownOf(s, picking.id) === id && <Icon name="check" />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </div>
  );
}
