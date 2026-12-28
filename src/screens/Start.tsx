import { useState } from 'react';
import { backend } from '../backend';
import { errorText, navigate } from '../ui/kit';

export function Start() {
  const [name, setName] = useState('');
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ready = name.trim() && first.trim() && last.trim();
  const initials = `${first.trim()[0] ?? ''}${last.trim()[0] ?? ''}`.toUpperCase();

  async function start() {
    if (!ready || busy) return;
    setBusy(true); setErr('');
    try {
      const t = await backend.createTable(name, first, last);
      navigate(`/t/${t.slug}/share`);
    } catch (e) { setErr(errorText(e)); setBusy(false); }
  }

  async function demo() {
    const { slug } = await backend.seedDemo!();
    navigate(`/t/${slug}`);
  }

  return (
    <main className="screen">
      <div className="pad stack-28">
        <p className="word">On the Table</p>
        <div>
          <h1>Start a table</h1>
          <p className="lede">Everyone adds their own dishes as they order. Nobody does math at the end.</p>
        </div>
        <form className="stack-16" onSubmit={(e) => { e.preventDefault(); start(); }}>
          <label className="field">Name the dinner<input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Friday dinner" autoComplete="off" /></label>
          <div className="row-12">
            <label className="field">Your first name<input value={first} onChange={(e) => setFirst(e.target.value)} maxLength={40} autoComplete="given-name" /></label>
            <label className="field">Last name<input value={last} onChange={(e) => setLast(e.target.value)} maxLength={40} autoComplete="family-name" /></label>
          </div>
          {initials.length === 2 && <p className="hint-box">You'll show up as <strong>{initials}</strong></p>}
          {err && <p className="error" role="alert">{err}</p>}
          <button className="btn primary" disabled={!ready || busy}>{busy ? 'Starting…' : 'Start the table'}</button>
          <p className="muted center small">No app and no account. Guests join from a link.</p>
        </form>
        {backend.kind === 'local' && (
          <div className="demo-note">
            <p><strong>Demo mode.</strong> Tables live in this browser only. Open the link in a second tab to act as a second phone.</p>
            <button className="btn secondary" onClick={demo}>Open a demo dinner</button>
          </div>
        )}
      </div>
    </main>
  );
}
