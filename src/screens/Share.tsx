import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { backend } from '../backend';
import { tableLinkFor } from './links';
import { Icon, navigate, useToast } from '../ui/kit';

export function Share({ slug }: { slug: string }) {
  const link = tableLinkFor(slug);
  const [svg, setSvg] = useState('');
  const [name, setName] = useState('');
  const toast = useToast();

  useEffect(() => {
    QRCode.toString(link, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#191919', light: '#ffffff' } }).then(setSvg);
    backend.preview(slug).then((p) => p && setName(p.name));
  }, [link, slug]);

  async function copy() {
    try { await navigator.clipboard.writeText(link); toast.show('Link copied'); } catch { toast.show(link); }
  }
  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title: name || 'On the Table', text: `Join ${name || 'our table'}`, url: link }); } catch { /* closed */ }
    } else copy();
  }

  return (
    <main className="screen">
      <div className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={() => navigate('/')}><Icon name="back" size={20} /></button>
      </div>
      <div className="pad stack-20 center">
        <div>
          <h1>{name || 'Your table'} is open</h1>
          <p className="lede">Have the table scan this, or send the link.</p>
        </div>
        <div className="qr" role="img" aria-label="QR code for the table link" dangerouslySetInnerHTML={{ __html: svg }} />
        <div className="link-row">
          <span className="link-text">{link.replace(/^https?:\/\//, '')}</span>
          <button className="pill-btn" onClick={copy}><Icon name="copy" size={16} />Copy</button>
        </div>
        <p className="muted small inline-icon"><Icon name="clock" size={16} />Closes in 7 days. Then everything is deleted.</p>
      </div>
      <div className="bottom solid">
        <button className="btn primary" onClick={share}><Icon name="share" />Share link</button>
        <button className="btn secondary" onClick={() => navigate(`/t/${slug}`)}>Go to the table</button>
      </div>
      {toast.node}
    </main>
  );
}
