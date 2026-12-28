// Bubble layout. Places bubbles in creation order, each in the first free spot
// scanning top to bottom, so adding a dish never moves the ones already there.

export interface Placed { id: string; x: number; y: number; d: number }

export function pack(items: { id: string; d: number }[], width: number, gap = 6, step = 4): { placed: Placed[]; height: number } {
  const placed: Placed[] = [];
  let height = 0;
  for (const it of items) {
    const r = it.d / 2;
    const minX = r;
    const maxX = Math.max(r, width - r);
    let spot: { cx: number; cy: number } | null = null;
    for (let cy = r; !spot && cy < 20000; cy += step) {
      for (let cx = minX; cx <= maxX; cx += step) {
        if (placed.every((p) => Math.hypot(cx - (p.x + p.d / 2), cy - (p.y + p.d / 2)) >= r + p.d / 2 + gap)) {
          spot = { cx, cy };
          break;
        }
      }
    }
    const s = spot ?? { cx: r, cy: height + r };
    placed.push({ id: it.id, x: s.cx - r, y: s.cy - r, d: it.d });
    height = Math.max(height, s.cy + r);
  }
  return { placed, height };
}
