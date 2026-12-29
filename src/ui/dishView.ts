// What a bubble shows, worked out from rows. Pure, so it is tested.
import { allocate, formatCents, type SplitResult } from '../engine/split';
import type { GuestRow, TableState } from '../lib/types';

/** Guest colors by join order. White text passes 4.5:1 on all but yellow, which gets dark text. */
export const PALETTE: { bg: string; fg: string }[] = [
  { bg: '#1A73E8', fg: '#fff' },
  { bg: '#188038', fg: '#fff' },
  { bg: '#8430CE', fg: '#fff' },
  { bg: '#F9AB00', fg: '#3C2A00' },
  { bg: '#D93025', fg: '#fff' },
  { bg: '#007B83', fg: '#fff' },
  { bg: '#B06000', fg: '#fff' },
  { bg: '#C2185B', fg: '#fff' },
];
export const colorOf = (g: Pick<GuestRow, 'join_order'>) => PALETTE[g.join_order % PALETTE.length];

export interface UnitView { unitId: string; owners: string[] }

export interface DishView {
  id: string;
  name: string;
  unitPriceCents: number;
  units: UnitView[];
  totalCents: number;
  /** "$16", "2 × $19". */
  priceLabel: string;
  /** "÷3" when people share a plate, else "". */
  splitTag: string;
  splitWays: number;
  ownerIds: string[];
  mine: boolean;
  myCents: number;
  createdAt: string;
}

export function dishViews(s: TableState, result: SplitResult | null, me: string): DishView[] {
  const order = new Map(s.guests.map((g) => [g.id, g.join_order]));
  const myLines = result?.guests.find((g) => g.guestId === me)?.lines ?? [];
  return [...s.dishes]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((d) => {
      const units = s.units
        .filter((u) => u.dish_id === d.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((u) => ({ unitId: u.id, owners: s.owners.filter((o) => o.unit_id === u.id).map((o) => o.guest_id) }))
        .filter((u) => u.owners.length > 0);
      const splitWays = Math.max(1, ...units.map((u) => u.owners.length));
      const ownerIds = [...new Set(units.flatMap((u) => u.owners))].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
      const price = formatCents(d.menu_price_cents).replace(/\.00$/, '');
      return {
        id: d.id,
        name: d.name,
        unitPriceCents: d.menu_price_cents,
        units,
        totalCents: d.menu_price_cents * units.length,
        priceLabel: units.length > 1 ? `${units.length} × ${price}` : price,
        splitTag: splitWays > 1 ? `÷${splitWays}` : '',
        splitWays,
        ownerIds,
        mine: ownerIds.includes(me),
        myCents: myLines.find((l) => l.dishId === d.id)?.cents ?? 0,
        createdAt: d.created_at,
      };
    })
    .filter((d) => d.units.length > 0);
}

/** "Split it" preview: what I would pay if I joined this unit. Shown before I commit. */
export function joinPreviewCents(unitPriceCents: number, ownersNow: number): number {
  return Math.max(...allocate(unitPriceCents, Array(ownersNow + 1).fill(1)));
}

/** The unit "Share that one" joins: the first one I am not on, with the fewest people. */
export function unitToJoin(d: DishView, me: string): UnitView | null {
  const open = d.units.filter((u) => !u.owners.includes(me));
  if (!open.length) return null;
  return open.reduce((a, b) => (b.owners.length < a.owners.length ? b : a));
}

/** Shared units I am on. "+1 for me" takes me off these: I get my own instead. */
export function sharedUnitsWithMe(d: DishView, me: string): UnitView[] {
  return d.units.filter((u) => u.owners.length > 1 && u.owners.includes(me));
}

/** Toast after "+1 for me" on a shared dish: who keeps the shared one. */
export function swapMessage(d: DishView, me: string, firstName: (id: string) => string): string {
  const others = [...new Set(sharedUnitsWithMe(d, me).flatMap((u) => u.owners).filter((id) => id !== me))].map(firstName);
  const who = others.length > 1 ? `${others.slice(0, -1).join(', ')} and ${others[others.length - 1]} split` : `${others[0]} keeps`;
  return `You have your own ${d.name} now. ${who} the shared one.`;
}

/** Suggestions while typing a dish: dishes already on the table whose name matches. */
export function suggestions(views: DishView[], typed: string): DishView[] {
  const q = typed.trim().toLowerCase();
  if (q.length < 2) return [];
  return views.filter((d) => d.name.toLowerCase().includes(q)).slice(0, 3);
}

/** "$19.50" or "19.5" or "19" → cents. Null if not a valid price. */
export function parsePrice(input: string): number | null {
  const m = input.trim().replace(/^\$/, '').match(/^(\d{1,4})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  return cents > 0 ? cents : null;
}

/** Bubble diameter from the dish's total cost. */
export function bubbleSize(totalCents: number): number {
  return Math.round(Math.min(150, 52 + 12 * Math.sqrt(totalCents / 100)));
}

/** Like parsePrice, but empty or 0 is allowed (tax, service charge, discount). */
export function parseMoney(input: string): number | null {
  if (input.trim() === '') return 0;
  if (/^\$?0*(\.0{0,2})?$/.test(input.trim())) return 0;
  return parsePrice(input);
}

/** "20%" from basis points. */
export const pct = (bps: number) => `${Number.isInteger(bps / 100) ? bps / 100 : (bps / 100).toFixed(1)}%`;
