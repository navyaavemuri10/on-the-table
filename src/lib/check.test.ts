import { describe, expect, test } from 'vitest';
import * as demo from '../engine/demoDinner';
import { daysLeft, readiness, receiptStatus, subtotals } from './check';
import { finalTotals } from './toEngine';
import type { TableState } from './types';

/** Friday dinner after the receipt is typed in, before anyone resolves the sparkling water. */
function atCheckTime(): TableState {
  let t = 0;
  const ts = () => new Date(Date.UTC(2026, 11, 9, 19, 0, t++)).toISOString();
  const guests = demo.guests.map((g) => ({ id: g.id, table_id: 'T', user_id: `u-${g.id}`, first_name: g.firstName, last_name: g.lastName, initials: g.id, join_order: g.joinOrder }));
  const dishes: TableState['dishes'] = [];
  const units: TableState['units'] = [];
  const owners: TableState['owners'] = [];
  for (const d of demo.menuDishes) {
    dishes.push({ id: d.id, table_id: 'T', name: d.name, menu_price_cents: d.unitPriceCents, receipt_price_cents: d.id === 'margherita' ? 2000 : d.unitPriceCents, on_receipt: d.id !== 'fries', created_by: null, created_at: ts() });
    d.units.forEach((u, i) => {
      units.push({ id: `${d.id}-${i}`, dish_id: d.id, table_id: 'T', created_at: ts() });
      u.owners.forEach((o) => owners.push({ unit_id: `${d.id}-${i}`, guest_id: o, table_id: 'T' }));
    });
  }
  return {
    table: { id: 'T', slug: 'abc', name: 'Friday dinner', host_guest_id: 'DK', phase: 'checking', pay_mode: null, created_at: ts() },
    guests, dishes, units, owners,
    receipt: { table_id: 'T', subtotal_cents: 25100, tax_cents: 2228, service_charge_cents: 0, discount_cents: 0, source: 'typed' },
    receiptLines: [{ id: 'L1', table_id: 'T', name: 'Sparkling water', quantity: 1, unit_price_cents: 600, dish_id: null, status: 'unclaimed' }],
    cards: [],
    cardMembers: [],
  };
}

/** Jon claims the water: what claimLine() does to the rows. */
function claimWater(s: TableState): TableState {
  return {
    ...s,
    dishes: [...s.dishes, { id: 'sparkling', table_id: 'T', name: 'Sparkling water', menu_price_cents: 600, receipt_price_cents: 600, on_receipt: true, created_by: 'JT', created_at: '2026-12-09T20:00:00.000Z' }],
    units: [...s.units, { id: 'sp-0', dish_id: 'sparkling', table_id: 'T', created_at: '2026-12-09T20:00:00.000Z' }],
    owners: [...s.owners, { unit_id: 'sp-0', guest_id: 'JT', table_id: 'T' }],
    receiptLines: s.receiptLines.map((l) => ({ ...l, status: 'claimed' as const, dish_id: 'sparkling' })),
  };
}

describe('receipt status', () => {
  test('flags the unclaimed line, the price change and the missing dish', () => {
    const st = receiptStatus(atCheckTime())!;
    expect(st.unclaimed.map((l) => l.name)).toEqual(['Sparkling water']);
    expect(st.priceChanges.map((c) => [c.dish.name, c.fromCents, c.toCents])).toEqual([['Margherita', 1900, 2000]]);
    expect(st.missing.map((d) => d.name)).toEqual(['Fries']);
    expect(st.gapCents).toBe(0);
  });
  test('matches to the cent once the water is claimed', () => {
    const st = receiptStatus(claimWater(atCheckTime()))!;
    expect(st.unclaimed).toEqual([]);
    expect(st.dishesCents).toBe(25100);
    expect(st.gapCents).toBe(0);
    expect(st.priceChanges).toHaveLength(1); // the claimed water is not a "price change"
  });
  test('ignoring the line leaves a gap to raise with the server, not a hidden one', () => {
    const s = atCheckTime();
    s.receiptLines[0].status = 'ignored';
    const st = receiptStatus(s)!;
    expect(st.ignoredCents).toBe(600);
    expect(st.gapCents).toBe(0);
    expect(st.dishesCents).toBe(24500);
  });
  test('a typo in the subtotal shows as a gap', () => {
    const s = claimWater(atCheckTime());
    s.receipt!.subtotal_cents = 25300;
    expect(receiptStatus(s)!.gapCents).toBe(200);
  });
});

describe('readiness', () => {
  test('lists what the reveal waits on', () => {
    const r = readiness(atCheckTime(), 'MR');
    expect(r.ready).toBe(false);
    expect(r.waiting[0]).toMatch(/Sparkling water/);
    expect(r.waiting[1]).toMatch(/how you are paying/);
  });
  test('two cards: waits on picks and tips, then is ready', () => {
    const s = claimWater(atCheckTime());
    s.table.pay_mode = 'cards';
    s.cards = [{ table_id: 'T', crown_guest_id: 'MR', tip_bps: 2000 }, { table_id: 'T', crown_guest_id: 'JT', tip_bps: null }];
    s.cardMembers = [{ table_id: 'T', guest_id: 'MR', crown_guest_id: 'MR' }, { table_id: 'T', guest_id: 'JT', crown_guest_id: 'JT' }, { table_id: 'T', guest_id: 'DK', crown_guest_id: 'MR' }];
    let r = readiness(s, 'MR');
    expect(r.waiting).toEqual(['Waiting on Priya, Ana to pick a card.']); // the tip is optional
    s.cardMembers.push({ table_id: 'T', guest_id: 'PS', crown_guest_id: 'MR' }, { table_id: 'T', guest_id: 'AL', crown_guest_id: 'JT' });
    s.cards[1].tip_bps = 1800;
    r = readiness(s, 'MR');
    expect(r.ready).toBe(true);
    expect(r.tipsSet.map((t) => [t.crown.first_name, t.tipBps])).toEqual([['Maya', 2000], ['Jon', 1800]]);
    // The full pipeline reproduces the design's numbers.
    const totals = finalTotals(s)!;
    expect(totals.cards.map((c) => c.totalCents)).toEqual([15938, 16155]);
  });
  test('one person pays: no picks needed', () => {
    const s = claimWater(atCheckTime());
    s.table.pay_mode = 'one';
    s.cards = [{ table_id: 'T', crown_guest_id: 'DK', tip_bps: 2000 }];
    expect(readiness(s, 'MR').ready).toBe(true);
    const totals = finalTotals(s)!;
    expect(totals.cards).toHaveLength(1);
    expect(totals.guests.every((g) => g.cardCrownId === 'DK')).toBe(true);
    expect(totals.totalCents).toBe(27328 + 5020);
  });
});

describe('optional tip', () => {
  test('a crown with no tip set tips nothing, and nobody waits on it', () => {
    const s = claimWater(atCheckTime());
    s.table.pay_mode = 'one';
    s.cards = [{ table_id: 'T', crown_guest_id: 'DK', tip_bps: null }];
    expect(readiness(s, 'MR').ready).toBe(true);
    const totals = finalTotals(s)!;
    expect(totals.cards[0].tipCents).toBe(0);
    expect(totals.totalCents).toBe(27328);
  });
});

describe('helpers', () => {
  test('subtotals at receipt prices', () => {
    const sub = subtotals(claimWater(atCheckTime()));
    expect(sub.get('MR')).toBe(3933);
    expect(sub.get('DK')).toBe(4400);
  });
  test('days left', () => {
    const start = Date.UTC(2026, 11, 9);
    expect(daysLeft(new Date(start).toISOString(), start + 3600000)).toBe(7);
    expect(daysLeft(new Date(start).toISOString(), start + 6.5 * 86400000)).toBe(1);
    expect(daysLeft(new Date(start).toISOString(), start + 8 * 86400000)).toBe(0);
  });
});

import { unexplainedCents } from './check';
describe('auto-gratuity', () => {
  test('a total higher than subtotal and tax points to a gratuity', () => {
    expect(unexplainedCents({ subtotal: 25100, tax: 2228, gratuity: 0, discount: 0, total: 32248 })).toBe(4920);
  });
  test('once the gratuity is entered, nothing is left over', () => {
    expect(unexplainedCents({ subtotal: 25100, tax: 2228, gratuity: 4920, discount: 0, total: 32248 })).toBe(0);
  });
  test('no total typed, no check', () => {
    expect(unexplainedCents({ subtotal: 25100, tax: 2228, gratuity: 0, discount: 0, total: null })).toBe(0);
  });
});
