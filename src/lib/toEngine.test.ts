// The database-to-engine mapping, fed with rows shaped like the real tables.
import { describe, expect, test } from 'vitest';
import * as demo from '../engine/demoDinner';
import { engineCards, finalTotals, receiptGap, runningTotals } from './toEngine';
import type { TableState } from './types';

/** Build TableState rows from the demo dinner. */
function rows(withReceipt: boolean, withCards: boolean): TableState {
  let t = 0;
  const ts = () => new Date(Date.UTC(2026, 11, 9, 19, 0, t++)).toISOString();
  const guests = demo.guests.map((g) => ({ id: g.id, table_id: 'T', user_id: `u-${g.id}`, first_name: g.firstName, last_name: g.lastName, initials: g.id, join_order: g.joinOrder }));
  const dishes: TableState['dishes'] = [];
  const units: TableState['units'] = [];
  const owners: TableState['owners'] = [];
  for (const d of demo.menuDishes) {
    const receipt = demo.receiptDishes.find((r) => r.id === d.id);
    dishes.push({ id: d.id, table_id: 'T', name: d.name, menu_price_cents: d.unitPriceCents, receipt_price_cents: withReceipt && receipt ? receipt.unitPriceCents : null, on_receipt: !withReceipt || !!receipt, created_by: null, created_at: ts() });
    d.units.forEach((u, i) => {
      units.push({ id: `${d.id}-${i}`, dish_id: d.id, table_id: 'T', created_at: ts() });
      u.owners.forEach((o) => owners.push({ unit_id: `${d.id}-${i}`, guest_id: o, table_id: 'T' }));
    });
  }
  if (withReceipt) {
    // Jon claimed the sparkling water.
    dishes.push({ id: 'sparkling', table_id: 'T', name: 'Sparkling water', menu_price_cents: 600, receipt_price_cents: 600, on_receipt: true, created_by: 'JT', created_at: ts() });
    units.push({ id: 'sparkling-0', dish_id: 'sparkling', table_id: 'T', created_at: ts() });
    owners.push({ unit_id: 'sparkling-0', guest_id: 'JT', table_id: 'T' });
  }
  return {
    table: { id: 'T', slug: 'abc', name: 'Friday dinner', host_guest_id: 'DK', phase: withReceipt ? 'checking' : 'ordering', pay_mode: withCards ? 'cards' : null, created_at: ts() },
    guests, dishes, units, owners,
    receipt: withReceipt ? { table_id: 'T', subtotal_cents: 25100, tax_cents: 2228, service_charge_cents: 0, discount_cents: 0, source: 'typed' } : null,
    receiptLines: [],
    cards: withCards ? demo.cards.map((c) => ({ table_id: 'T', crown_guest_id: c.crownId, tip_bps: c.tipBps })) : [],
    cardMembers: withCards ? demo.cards.flatMap((c) => c.memberIds.map((m) => ({ table_id: 'T', guest_id: m, crown_guest_id: c.crownId }))) : [],
  };
}

describe('toEngine', () => {
  test('order time uses menu prices', () => {
    const r = runningTotals(rows(false, false));
    expect(r.subtotalCents).toBe(25200);
    expect(r.guests.find((g) => g.guestId === 'MR')!.subtotalCents).toBe(3833);
  });
  test('receipt matches the bubbles to the cent', () => {
    expect(receiptGap(rows(true, false))).toBe(0);
  });
  test('no totals until everyone is on a card; a missing tip counts as none', () => {
    const s = rows(true, true);
    s.cards[1].tip_bps = null;
    expect(engineCards(s)![1].tipBps).toBe(0);
    s.cardMembers = s.cardMembers.filter((m) => m.guest_id !== 'AL');
    expect(engineCards(s)).toBeNull();
    expect(finalTotals(s)).toBeNull();
  });
  test('final totals equal the engine on the demo dinner', () => {
    const r = finalTotals(rows(true, true))!;
    const by = Object.fromEntries(r.guests.map((g) => [g.guestId, g.totalCents]));
    expect(by).toEqual({ DK: 5671, PS: 5199, JT: 10531, AL: 5624, MR: 5068 });
    expect(r.cards.map((c) => c.totalCents)).toEqual([15938, 16155]);
  });
  test('a unit everyone left costs nobody', () => {
    const s = rows(false, false);
    s.owners = s.owners.filter((o) => o.unit_id !== 'garlic-bread-0');
    expect(runningTotals(s).subtotalCents).toBe(25200 - 800);
  });
});
