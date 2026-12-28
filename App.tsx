import { useEffect, useState } from 'react';
import { backend, type TablePreview } from './backend';
import { Join } from './screens/Join';
import { Share } from './screens/Share';
import { Start } from './screens/Start';
import { Table } from './screens/Table';
import { errorText, navigate, usePath } from './ui/kit';

export default function App() {
  const path = usePath();
  const m = path.match(/^\/t\/([\w-]+)(\/share)?/);
  if (!m) return <Start />;
  if (m[2]) return <Share slug={m[1]} />;
  return <TableGate key={m[1]} slug={m[1]} />;
}

type Gate =
  | { kind: 'loading' }
  | { kind: 'missing'; msg: string }
  | { kind: 'join'; preview: TablePreview }
  | { kind: 'table'; tableId: string; me: string; startAdding: boolean };

/** /t/<slug>: show the table if this phone joined it, the join screen if not. */
function TableGate({ slug }: { slug: string }) {
  const [gate, setGate] = useState<Gate>({ kind: 'loading' });
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const mine = await backend.findMe(slug);
        if (mine) return alive && setGate({ kind: 'table', tableId: mine.tableId, me: mine.guestId, startAdding: false });
        const preview = await backend.preview(slug);
        if (!alive) return;
        setGate(preview ? { kind: 'join', preview } : { kind: 'missing', msg: 'This table is closed or the link is wrong. Tables are deleted 7 days after they start.' });
      } catch (e) { if (alive) setGate({ kind: 'missing', msg: errorText(e) }); }
    })();
    return () => { alive = false; };
  }, [slug]);

  if (gate.kind === 'loading') return <main className="screen pad"><p className="muted">Opening the table…</p></main>;
  if (gate.kind === 'missing') return (
    <main className="screen pad stack-20">
      <p className="word">On the Table</p>
      <h1>Can't find this table</h1>
      <p className="lede">{gate.msg}</p>
      <button className="btn secondary" onClick={() => navigate('/')}>Start a new table</button>
    </main>
  );
  if (gate.kind === 'join') return <Join slug={slug} preview={gate.preview} onJoined={(r) => setGate({ kind: 'table', tableId: r.tableId, me: r.guestId, startAdding: true })} />;
  return <Table tableId={gate.tableId} me={gate.me} startAdding={gate.startAdding} />;
}
