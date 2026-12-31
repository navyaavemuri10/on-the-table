// Check time, worked out from rows. Pure, so it is tested without a database.
import { onePayer, split } from '../engine/split';
import { engineCharges, engineDishes, engineGuests } from './toEngine';
import type { DishRow, GuestRow, ReceiptLineRow, TableState } from './types';

export interface ReceiptStatus {
  /** What the claimed dishes add up to at receipt prices. */
  dishesCents: number;
  receiptSubtotalCents: number;
  /** Lines nobody has claimed yet. Payment waits on these. */
  unclaimed: ReceiptLineRow[];
  ignored: ReceiptLineRow[];
  ignoredCents: number;
  /** Receipt minus dishes minus ignored lines. Zero means it matches to the cent. */
  gapCents: number;
  priceChanges: { dish: DishRow; fromCents: number; toCents: number }[];
  missing: DishRow[];
}

const lineCents = (l: ReceiptLineRow) => l.unit_price_cents * l.quantity;

export function receiptStatus(s: TableState): ReceiptStatus | null {
  if (!s.receipt) return null;
  const dishes = engineDishes(s);
  const dishesCents = dishes.reduce((a, d) => a + d.unitPriceCents * d.units.length, 0);
  const unclaimed = s.receiptLines.filter((l) => l.status === 'unclaimed');
  const ignored = s.receiptLines.filter((l) => l.status === 'ignored');
  const ignoredCents = ignored.reduce((a, l) => a + lineCents(l), 0);
  const hasUnits = new Set(s.units.filter((u) => s.owners.some((o) => o.unit_id === u.id)).map((u) => u.dish_id));
  const claimedFromReceipt = new Set(s.receiptLines.filter((l) => l.dish_id).map((l) => l.dish_id));
  const live = s.dishes.filter((d) => hasUnits.has(d.id));
  return {
    dishesCents,
    receiptSubtotalCents: s.receipt.subtotal_cents,
    unclaimed,
    ignored,
    ignoredCents,
    gapCents: s.receipt.subtotal_cents - dishesCents - ignoredCents - unclaimed.reduce((a, l) => a + lineCents(l), 0),
    priceChanges: live
      .filter((d) => d.on_receipt && d.receipt_price_cents !== null && d.receipt_price_cents !== d.menu_price_cents && !claimedFromReceipt.has(d.id))
      .map((d) => ({ dish: d, fromCents: d.menu_price_cents, toCents: d.receipt_price_cents! })),
    missing: live.filter((d) => !d.on_receipt),
  };
}

/** Each guest's pre-tax subtotal at receipt prices. */
export function subtotals(s: TableState): Map<string, number> {
  const guests = engineGuests(s);
  if (!guests.length) return new Map();
  const r = split(guests, engineDishes(s), { taxCents: 0, serviceChargeCents: 0, discountCents: 0 }, onePayer(guests, guests[0].id, 0));
  return new Map(r.guests.map((g) => [g.guestId, g.subtotalCents]));
}

/** Who each guest pays: their crown, or null if they have not picked. */
export function crownOf(s: TableState, guestId: string): string | null {
  if (s.table.pay_mode === 'one') return s.cards[0]?.crown_guest_id ?? null;
  return s.cardMembers.find((m) => m.guest_id === guestId)?.crown_guest_id ?? null;
}

export function cardMemberIds(s: TableState, crownId: string): string[] {
  if (s.table.pay_mode === 'one') return s.guests.map((g) => g.id);
  return s.cardMembers.filter((m) => m.crown_guest_id === crownId).map((m) => m.guest_id);
}

export interface Readiness {
  ready: boolean;
  /** Plain reasons the reveal is waiting, in the order to fix them. */
  waiting: string[];
  /** Crowns who have set a tip, for "Jon set 18%." */
  tipsSet: { crown: GuestRow; tipBps: number }[];
}

export function readiness(s: TableState, me: string): Readiness {
  const name = (g: GuestRow) => (g.id === me ? 'you' : g.first_name);
  const byId = new Map(s.guests.map((g) => [g.id, g]));
  const waiting: string[] = [];
  const st = receiptStatus(s);
  if (!st) waiting.push('Add the receipt first.');
  else if (st.unclaimed.length) waiting.push(`Someone needs to claim or ignore ${st.unclaimed.map((l) => l.name).join(', ')}.`);
  if (!s.table.pay_mode) waiting.push('Pick how you are paying.');
  else if (s.table.pay_mode === 'one' && s.cards.length !== 1) waiting.push('Pick who is paying.');
  else if (s.table.pay_mode === 'cards') {
    if (!s.cards.length) waiting.push('Tap a crown on each person putting down a card.');
    const unpicked = s.guests.filter((g) => !crownOf(s, g.id)).sort((a, b) => a.join_order - b.join_order);
    if (s.cards.length && unpicked.length) waiting.push(`Waiting on ${unpicked.map(name).join(', ')} to pick a card.`);
  }
  const tipsSet = s.cards.filter((c) => c.tip_bps !== null).map((c) => ({ crown: byId.get(c.crown_guest_id)!, tipBps: c.tip_bps! })).filter((t) => t.crown);
  return { ready: waiting.length === 0, waiting, tipsSet };
}

/**
 * If the receipt total is more than subtotal + tax + gratuity - discount,
 * the difference is probably a gratuity nobody entered. Returns that difference, or 0.
 */
export function unexplainedCents(r: { subtotal: number; tax: number; gratuity: number; discount: number; total: number | null }): number {
  if (r.total === null) return 0;
  return r.total - (r.subtotal + r.tax + r.gratuity - r.discount);
}

/** Days left before the table and its data are deleted. */
export function daysLeft(createdAt: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((Date.parse(createdAt) + 7 * 86400000 - now) / 86400000));
}

export { engineCharges };
