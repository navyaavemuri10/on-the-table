// Turn database rows into split engine input. Pure, so it is tested without Supabase.
import { onePayer, split, type Card, type Charges, type Dish, type Guest, type SplitResult } from '../engine/split';
import type { TableState } from './types';

export function engineGuests(s: TableState): Guest[] {
  return [...s.guests]
    .sort((a, b) => a.join_order - b.join_order)
    .map((g) => ({ id: g.id, firstName: g.first_name, lastName: g.last_name, joinOrder: g.join_order }));
}

/**
 * Dishes as the engine sees them.
 * Order time: menu prices, every dish.
 * Once a receipt exists: receipt prices win, dishes missing from the receipt drop out.
 */
export function engineDishes(s: TableState): Dish[] {
  const useReceipt = s.receipt !== null;
  const ownersByUnit = new Map<string, string[]>();
  for (const o of s.owners) ownersByUnit.set(o.unit_id, [...(ownersByUnit.get(o.unit_id) ?? []), o.guest_id]);
  return s.dishes
    .filter((d) => !useReceipt || d.on_receipt)
    .map((d) => ({
      id: d.id,
      name: d.name,
      unitPriceCents: useReceipt && d.receipt_price_cents !== null ? d.receipt_price_cents : d.menu_price_cents,
      units: s.units
        .filter((u) => u.dish_id === d.id)
        .sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((u) => ({ owners: ownersByUnit.get(u.id) ?? [] }))
        .filter((u) => u.owners.length > 0), // a unit everyone left costs nobody
    }))
    .filter((d) => d.units.length > 0);
}

export function engineCharges(s: TableState): Charges {
  return {
    taxCents: s.receipt?.tax_cents ?? 0,
    serviceChargeCents: s.receipt?.service_charge_cents ?? 0,
    discountCents: s.receipt?.discount_cents ?? 0,
  };
}

/** Null until every guest is on a card and every crown has a tip. */
export function engineCards(s: TableState): Card[] | null {
  if (s.cards.length === 0) return null;
  // One person pays: everyone is on the one card, no picks needed.
  if (s.table.pay_mode === 'one') {
    if (s.cards.length !== 1 || s.cards[0].tip_bps === null) return null;
    return [{ crownId: s.cards[0].crown_guest_id, tipBps: s.cards[0].tip_bps, memberIds: s.guests.map((g) => g.id) }];
  }
  const cards = s.cards.map((c) => ({
    crownId: c.crown_guest_id,
    tipBps: c.tip_bps,
    memberIds: s.cardMembers.filter((m) => m.crown_guest_id === c.crown_guest_id).map((m) => m.guest_id),
  }));
  if (cards.some((c) => c.tipBps === null)) return null;
  const covered = new Set(cards.flatMap((c) => c.memberIds));
  if (s.guests.some((g) => !covered.has(g.id))) return null;
  return cards.map((c) => ({ ...c, tipBps: c.tipBps! }));
}

/** Running totals while ordering: menu prices, no tax or tip. */
export function runningTotals(s: TableState): SplitResult {
  const guests = engineGuests(s);
  const host = s.table.host_guest_id ?? guests[0]?.id;
  return split(guests, engineDishes({ ...s, receipt: null }), { taxCents: 0, serviceChargeCents: 0, discountCents: 0 }, host ? onePayer(guests, host, 0) : []);
}

/** Final totals, or null if a card or tip is still missing. */
export function finalTotals(s: TableState): SplitResult | null {
  const cards = engineCards(s);
  if (!cards || !s.receipt) return null;
  return split(engineGuests(s), engineDishes(s), engineCharges(s), cards);
}

/** The gap between the receipt subtotal and the claimed dishes. Zero means they match to the cent. */
export function receiptGap(s: TableState): number | null {
  if (!s.receipt) return null;
  const dishes = engineDishes(s).reduce((a, d) => a + d.unitPriceCents * d.units.length, 0);
  return s.receipt.subtotal_cents - dishes;
}
