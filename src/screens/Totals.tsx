// After the reveal: each person sees their own total. A crown also sees their card and who owes them.
import { backend } from '../backend';
import { formatCents } from '../engine/split';
import { daysLeft } from '../lib/check';
import { finalTotals } from '../lib/toEngine';
import type { TableState } from '../lib/types';
import { pct } from '../ui/dishView';
import { Avatar, errorText, Icon, useToast } from '../ui/kit';

export function Totals({ s, me }: { s: TableState; me: string }) {
  const toast = useToast();
  const result = finalTotals(s);
  const byId = new Map(s.guests.map((g) => [g.id, g]));
  if (!result) return <main className="screen pad"><h1>Totals aren't ready</h1><p className="lede">Something changed. Reopen the list to finish the check.</p></main>;

  const g = result.guests.find((x) => x.guestId === me)!;
  const isCrown = g.cardCrownId === me;
  const card = result.cards.find((c) => c.crownId === g.cardCrownId)!;
  const owesMe = isCrown ? result.guests.filter((x) => x.cardCrownId === me && x.guestId !== me).sort((a, b) => byId.get(a.guestId)!.join_order - byId.get(b.guestId)!.join_order) : [];
  const crown = byId.get(g.cardCrownId)!;
  const days = daysLeft(s.table.created_at);
  const line = (label: string, cents: number, cls = '') => <div className={`t-line ${cls}`}><span>{label}</span><span>{formatCents(cents)}</span></div>;

  return (
    <main className="screen">
      <div className="pad-top stack-14">
        <div className="t-line"><strong>{s.table.name}</strong><span className="muted small inline-icon"><Icon name="lock" size={15} />Locked</span></div>
        <div className="hero">
          <div className="eyebrow">Your share</div>
          <div className="huge">{formatCents(g.totalCents)}</div>
        </div>

        {isCrown ? (
          <div className="card-box">
            <div><div className="gold-label"><Icon name="crown" size={16} />Your card</div><div className="small gold-sub">Tip {formatCents(card.tipCents)} ({pct(card.tipBps)})</div></div>
            <span className="card-amt">{formatCents(card.totalCents)}</span>
          </div>
        ) : (
          <div className="payback-box">
            <Avatar guest={crown} size={40} ring="transparent" />
            <div className="grow"><div className="eyebrow">Pay back</div><div className="pb-name">{crown.first_name} {crown.last_name[0]}.</div></div>
            <span className="card-amt">{formatCents(g.totalCents)}</span>
          </div>
        )}

        {owesMe.length > 0 && (
          <div className="owes-box">
            <div className="muted small strong">Owes you</div>
            {owesMe.map((x) => {
              const who = byId.get(x.guestId)!;
              return <div className="owe-row" key={x.guestId}><Avatar guest={who} size={32} /><span className="grow strong">{who.first_name} {who.last_name[0]}.</span><strong>{formatCents(x.totalCents)}</strong></div>;
            })}
          </div>
        )}

        <div className="totals-box stack-7">
          {g.lines.map((l) => line(`${l.name}${l.units > 1 ? ` ×${l.units}` : ''}${l.splitWays > 1 ? ` ÷${l.splitWays}` : ''}`, l.cents))}
          <span className="rule" />
          {g.taxCents > 0 && line('Tax', g.taxCents, 'muted')}
          {g.serviceChargeCents > 0 && line('Tip on the receipt', g.serviceChargeCents, 'muted')}
          {g.discountCents > 0 && line('Discount', -g.discountCents, 'muted')}
          {(g.tipCents > 0 || g.serviceChargeCents === 0) && line(g.serviceChargeCents > 0 ? `Extra tip ${pct(g.tipBps)}` : `Tip ${pct(g.tipBps)}`, g.tipCents, 'muted')}
          <span className="rule" />
          {line('Your share', g.totalCents, 'strong')}
        </div>

        <p className="muted small inline-icon center-row"><Icon name="clock" size={15} />{days > 0 ? `Closes in ${days} ${days === 1 ? 'day' : 'days'}` : 'Closes today'}</p>
        <button className="text-btn wide" onClick={async () => { try { await backend.reopen(s.table.id); } catch (e) { toast.show(errorText(e)); } }}>Reopen the list</button>
      </div>
      {toast.node}
    </main>
  );
}
