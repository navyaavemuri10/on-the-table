import { useEffect, useMemo, useRef, useState } from 'react';
import { backend } from '../backend';
import { formatCents } from '../engine/split';
import { runningTotals } from '../lib/toEngine';
import type { GuestRow, TableState } from '../lib/types';
import { bubbleSize, colorOf, dishViews, joinPreviewCents, parsePrice, sharedUnitsWithMe, suggestions, swapMessage, unitToJoin, type DishView } from '../ui/dishView';
import { Avatar, AvatarStack, errorText, Icon, navigate, Sheet, useToast } from '../ui/kit';
import { pack } from '../ui/pack';
import { Check } from './Check';
import { Totals } from './Totals';

const short = (c: number) => formatCents(c);

export function Table({ tableId, me, startAdding }: { tableId: string; me: string; startAdding: boolean }) {
  const [s, setS] = useState<TableState | null>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState<'bubbles' | 'list'>('bubbles');
  const [adding, setAdding] = useState(startAdding);
  const [openDish, setOpenDish] = useState<string | null>(null);
  const [peek, setPeek] = useState(false);
  const toast = useToast();

  useEffect(() => backend.subscribe(tableId, setS, (e) => setErr(errorText(e))), [tableId]);

  const result = useMemo(() => (s ? runningTotals(s) : null), [s]);
  const views = useMemo(() => (s && result ? dishViews(s, result, me) : []), [s, result, me]);
  const guests = useMemo(() => (s ? [...s.guests].sort((a, b) => a.join_order - b.join_order) : []), [s]);
  const byId = useMemo(() => new Map(guests.map((g) => [g.id, g])), [guests]);

  if (err && !s) return <main className="screen pad"><p className="word">On the Table</p><h1>Can't open this table</h1><p className="lede">{err}</p><button className="btn secondary" onClick={() => navigate('/')}>Start a new table</button></main>;
  if (!s || !result) return <main className="screen pad"><p className="muted">Loading the table…</p></main>;

  // Everyone moves together: the table's phase decides the screen.
  if (s.table.phase === 'revealed') return <Totals s={s} me={me} />;
  if (s.table.phase === 'checking' && !peek) return <Check s={s} me={me} onShowOrder={() => setPeek(true)} />;
  const checking = s.table.phase === 'checking';

  const host = byId.get(s.table.host_guest_id ?? '');
  const mine = result.guests.find((g) => g.guestId === me)?.subtotalCents ?? 0;
  const run = async (f: () => Promise<void>) => { try { await f(); } catch (e) { toast.show(errorText(e)); } };
  const dish = views.find((d) => d.id === openDish) ?? null;
  // "+1 for me": on a dish I share, I leave the shared one and get my own (with Undo).
  const plusOneFor = (d: DishView) => run(async () => {
    const shared = sharedUnitsWithMe(d, me);
    if (!shared.length) { await backend.plusOne(tableId, d.id, me); return; }
    const msg = swapMessage(d, me, (id) => byId.get(id)?.first_name ?? 'Someone');
    const undo = await backend.swapToOwn(tableId, shared.map((u) => u.unitId), d.id, me);
    toast.show(msg, { label: 'Undo', onClick: () => run(() => backend.undoSwap(tableId, me, undo)) });
  });
  const units = views.reduce((a, d) => a + d.units.length, 0);

  // Me first, then everyone in join order.
  const chipOrder = [...guests].sort((a, b) => (a.id === me ? -1 : b.id === me ? 1 : 0));

  return (
    <main className="screen table-screen">
      <header className="pad-top">
        <div className="title-row">
          <div>
            <h1 className="h1-sm">{s.table.name}</h1>
            <p className="muted small">{guests.length} at the table{host ? ` · Hosted by ${host.first_name}` : ''}</p>
          </div>
          <div className="seg" role="group" aria-label="View">
            <button aria-pressed={view === 'bubbles'} onClick={() => setView('bubbles')}>Bubbles</button>
            <button aria-pressed={view === 'list'} onClick={() => setView('list')}>List</button>
          </div>
        </div>
        {view === 'bubbles' ? (
          <div className="total-card">
            <div>
              <div className="eyebrow">You, so far</div>
              <div className="big">≈ {short(mine)}</div>
            </div>
            <div className="right">
              <div className="muted small">Table</div>
              <div className="mid">≈ {short(result.subtotalCents)}</div>
            </div>
          </div>
        ) : (
          <div className="total-strip"><span>You <strong>≈ {short(mine)}</strong></span><span className="muted">Table ≈ {short(result.subtotalCents)}</span></div>
        )}
      </header>

      {view === 'bubbles' ? (
        <>
          <div className="chips" aria-label="Running totals">
            {chipOrder.map((g) => (
              <div className="chip" key={g.id}>
                <Avatar guest={g} size={26} />
                {g.id === me && <span className="you">You</span>}
                <span className="amt">{short(result.guests.find((x) => x.guestId === g.id)?.subtotalCents ?? 0)}</span>
              </div>
            ))}
          </div>
          {views.length === 0 ? (
            <div className="empty"><p>No dishes yet.</p><p className="muted">Add what you order and it shows up here for everyone.</p></div>
          ) : (
            <Bubbles views={views} byId={byId} me={me} onOpen={setOpenDish} />
          )}
        </>
      ) : (
        <section className="pad list-view">
          <div className="list-head"><h2>Read this to your server</h2><span className="muted">{units} {units === 1 ? 'item' : 'items'}</span></div>
          <ul>
            {views.map((d) => (
              <li key={d.id}>
                <button onClick={() => setOpenDish(d.id)}>
                  <span className="qty">{d.units.length}×</span>
                  <span className="name">{d.name}</span>
                  <AvatarStack guests={d.ownerIds.map((id) => byId.get(id)!).filter(Boolean)} size={24} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="bottom fade">
        {checking && <p className="check-banner"><Icon name="receipt" size={16} />Check time is on. Adding a dish still works.</p>}
        <div className="row-10">
          {checking
            ? <button className="btn secondary grow-1" onClick={() => setPeek(false)}>Back to the check</button>
            : <button className="btn secondary grow-1" disabled={views.length === 0} onClick={() => run(() => backend.setPhase(tableId, 'checking'))}><Icon name="receipt" />Check’s here</button>}
          <button className="btn primary grow-13" onClick={() => setAdding(true)}><Icon name="plus" />Add a dish</button>
        </div>
      </div>

      {adding && (
        <AddDish
          views={views}
          me={me}
          skippable={startAdding}
          onClose={() => setAdding(false)}
          onShare={(d) => run(async () => { const u = unitToJoin(d, me); if (u) await backend.joinUnit(tableId, u.unitId, me); setAdding(false); })}
          onPlusOne={(d) => { setAdding(false); plusOneFor(d); }}
          onAdd={(name, cents) => run(async () => { await backend.addDish(tableId, me, name, cents); setAdding(false); })}
        />
      )}
      {dish && (
        <DishSheet
          d={dish}
          me={me}
          byId={byId}
          onClose={() => setOpenDish(null)}
          onSplit={() => run(async () => { const u = unitToJoin(dish, me); if (u) await backend.joinUnit(tableId, u.unitId, me); })}
          onPlusOne={() => { setOpenDish(null); plusOneFor(dish); }}
          onLeave={() => run(async () => { await backend.leaveDish(s, dish.id, me); setOpenDish(null); })}
          onEdit={(patch) => run(() => backend.editDish(dish.id, patch))}
        />
      )}
      {toast.node}
    </main>
  );
}

function Bubbles({ views, byId, me, onOpen }: { views: DishView[]; byId: Map<string, GuestRow>; me: string; onOpen: (id: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(358);
  const seen = useRef(new Set<string>());
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const { placed, height } = useMemo(() => pack(views.map((v) => ({ id: v.id, d: bubbleSize(v.totalCents) })), width), [views, width]);
  const myColor = colorOf(byId.get(me) ?? { join_order: 0 });
  const isNew = (id: string) => { const n = seen.current.size > 0 && !seen.current.has(id); return n; };
  useEffect(() => { views.forEach((v) => seen.current.add(v.id)); });

  return (
    <div className="bubbles" ref={ref} style={{ height: height + 8 }}>
      {placed.map((p) => {
        const v = views.find((x) => x.id === p.id)!;
        const small = p.d <= 105;
        return (
          <button
            key={v.id}
            className={`bubble${v.mine ? ' mine' : ''}${isNew(v.id) ? ' drop' : ''}`}
            style={{ left: p.x, top: p.y, width: p.d, height: p.d, ...(v.mine ? { borderColor: myColor.bg, background: `color-mix(in srgb, ${myColor.bg} 7%, white)` } : {}) }}
            onClick={() => onOpen(v.id)}
            aria-label={`${v.name}, ${v.priceLabel}${v.splitTag ? `, split ${v.splitWays} ways` : ''}${v.mine ? ', yours' : ''}`}
          >
            <span className={`b-name${small ? ' sm' : ''}`}>{v.name}</span>
            <span className="b-price">{v.priceLabel}{v.splitTag && <span className="tag">{v.splitTag}</span>}</span>
            <AvatarStack guests={v.ownerIds.map((id) => byId.get(id)!).filter(Boolean)} max={3} />
          </button>
        );
      })}
    </div>
  );
}

function AddDish({ views, skippable, onClose, onShare, onPlusOne, onAdd }: {
  views: DishView[]; me: string; skippable: boolean; onClose: () => void;
  onShare: (d: DishView) => void; onPlusOne: (d: DishView) => void; onAdd: (name: string, cents: number) => void;
}) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const cents = parsePrice(price);
  const matches = suggestions(views, name);
  const ready = name.trim().length > 0 && cents !== null;
  return (
    <Sheet onClose={onClose} label="Add a dish">
      <div className="sheet-head">
        <h2>Add a dish</h2>
        {skippable ? <button className="text-btn" onClick={onClose}>Skip, add later</button> : <button className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" size={20} /></button>}
      </div>
      <form className="stack-16" onSubmit={(e) => { e.preventDefault(); if (ready) onAdd(name, cents!); }}>
        <label className="field">What did you order?<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="off" /></label>
        {matches.map((d) => (
          <div className="suggest" key={d.id}>
            <p className="eyebrow muted">Already on the table</p>
            <div className="suggest-row"><div><div className="s-name">{d.name}</div><div className="muted small">{d.priceLabel}</div></div></div>
            <div className="row-10">
              <button type="button" className="btn secondary sm" onClick={() => onShare(d)} disabled={!d.units.some((u) => u.owners.length)}>Share that one</button>
              <button type="button" className="btn primary sm" onClick={() => onPlusOne(d)}>+1, my own</button>
            </div>
          </div>
        ))}
        <label className="field">Menu price<input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="$" autoComplete="off" /></label>
        <p className="muted small tight">The receipt fixes any price later.</p>
        <button className="btn primary" disabled={!ready}><Icon name="plus" />Add to the table</button>
      </form>
    </Sheet>
  );
}

function DishSheet({ d, me, byId, onClose, onSplit, onPlusOne, onLeave, onEdit }: {
  d: DishView; me: string; byId: Map<string, GuestRow>; onClose: () => void;
  onSplit: () => void; onPlusOne: () => void; onLeave: () => void; onEdit: (p: { name?: string; menu_price_cents?: number }) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(d.name);
  const [price, setPrice] = useState((d.unitPriceCents / 100).toFixed(2));
  const cents = parsePrice(price);
  const owners = d.ownerIds.map((id) => byId.get(id)!).filter(Boolean);
  const names = owners.map((g) => (g.id === me ? 'You' : `${g.first_name} ${g.last_name[0]}.`)).join(', ');
  const join = unitToJoin(d, me);
  const sub = d.units.length > 1
    ? `${d.units.length} × ${formatCents(d.unitPriceCents)}${d.splitWays > 1 ? ' · some shared' : ''}`
    : `${formatCents(d.unitPriceCents)}${d.splitWays > 1 ? ` · split ${d.splitWays} ways` : ''}`;

  if (editing) {
    return (
      <Sheet onClose={onClose} label={`Edit ${d.name}`}>
        <h2>Edit dish</h2>
        <form className="stack-16" onSubmit={(e) => { e.preventDefault(); if (name.trim() && cents) { onEdit({ name: name.trim(), menu_price_cents: cents }); setEditing(false); } }}>
          <label className="field">Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} /></label>
          <label className="field">Menu price, each<input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" /></label>
          <div className="row-10">
            <button type="button" className="btn secondary" onClick={() => setEditing(false)}>Cancel</button>
            <button className="btn primary" disabled={!name.trim() || !cents}>Save</button>
          </div>
        </form>
      </Sheet>
    );
  }

  return (
    <Sheet onClose={onClose} label={d.name}>
      <div className="sheet-title"><h2>{d.name}</h2><span className="muted">{sub}</span></div>
      {d.mine ? (
        <div className="pay-box" style={{ background: `color-mix(in srgb, ${colorOf(byId.get(me)!).bg} 7%, white)` }}>
          <div><div className="eyebrow">You pay</div><div className="big">{formatCents(d.myCents)}</div></div>
          <div className="who"><AvatarStack guests={owners} size={30} ring="transparent" /><span className="muted small">{names}</span></div>
        </div>
      ) : (
        <div className="pay-box neutral">
          <div><div className="eyebrow muted">{join ? 'If you split it' : 'Yours'}</div><div className="big">{join ? formatCents(joinPreviewCents(d.unitPriceCents, join.owners.length)) : formatCents(d.myCents)}</div></div>
          <div className="who"><AvatarStack guests={owners} size={30} ring="transparent" /><span className="muted small">{names}</span></div>
        </div>
      )}
      {!d.mine && join && <button className="btn primary" onClick={onSplit}>Split it</button>}
      <div className="row-10">
        <button className="btn secondary" onClick={() => setEditing(true)}><Icon name="pencil" />Edit</button>
        <button className="btn secondary" onClick={onPlusOne}><Icon name="plus" />+1 for me</button>
      </div>
      {d.mine && <button className="text-btn wide" onClick={onLeave}>Leave this dish</button>}
    </Sheet>
  );
}
