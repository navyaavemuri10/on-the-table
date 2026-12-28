import { useState } from 'react';
import { backend, type TablePreview } from '../backend';
import { Avatar, errorText } from '../ui/kit';

export function Join({ slug, preview, onJoined }: { slug: string; preview: TablePreview; onJoined: (r: { tableId: string; guestId: string }) => void }) {
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ready = first.trim() && last.trim();
  const mine = `${first.trim()[0] ?? ''}${last.trim()[0] ?? ''}`.toUpperCase();
  const taken = preview.guests.some((g) => g.initials === mine);

  async function join() {
    if (!ready || busy) return;
    setBusy(true); setErr('');
    try { onJoined(await backend.joinTable(slug, first, last)); }
    catch (e) { setErr(errorText(e)); setBusy(false); }
  }

  return (
    <main className="screen">
      <div className="pad stack-28">
        <p className="word">On the Table</p>
        <div>
          <p className="eyebrow">You're invited</p>
          <h1>Join {preview.hostFirstName ? `${preview.hostFirstName}'s` : 'the'} dinner</h1>
          <p className="lede">{preview.name} · {preview.guests.length} here so far</p>
        </div>
        <form className="stack-16" onSubmit={(e) => { e.preventDefault(); join(); }}>
          <div className="row-12">
            <label className="field">First name<input value={first} onChange={(e) => setFirst(e.target.value)} maxLength={40} autoComplete="given-name" /></label>
            <label className="field">Last name<input value={last} onChange={(e) => setLast(e.target.value)} maxLength={40} autoComplete="family-name" /></label>
          </div>
          {err && <p className="error" role="alert">{err}</p>}
          <button className="btn primary" disabled={!ready || busy}>{busy ? 'Joining…' : 'Join the table'}</button>
        </form>
      </div>
      <section className="at-table" aria-label="At the table">
        <p className="label">At the table</p>
        <div className="at-row">
          {preview.guests.map((g) => (
            <div className="at-guest" key={g.initials}>
              <Avatar guest={{ initials: g.initials, join_order: g.joinOrder }} size={52} ring="#F6F7F8" />
              <span>{g.firstName} {g.lastName[0]}.</span>
            </div>
          ))}
          {mine.length === 2 && (
            <div className="at-guest you">
              <span className="avatar dashed" style={{ width: 52, height: 52 }}>{taken ? `${mine}2` : mine}</span>
              <span>You</span>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
