import { describe, expect, test } from 'vitest';
import { allocate, formatCents, initials, onePayer, split, SplitError, tipFor, type Dish, type Guest } from './split';
import * as demo from './demoDinner';

const zero = { taxCents: 0, serviceChargeCents: 0, discountCents: 0 };
const byGuest = (r: ReturnType<typeof split>) => Object.fromEntries(r.guests.map((g) => [g.guestId, g]));

describe('allocate', () => {
  test('parts always add up exactly', () => {
    expect(allocate(1600, [1, 1, 1])).toEqual([534, 533, 533]);
    expect(allocate(100, [1, 1, 1]).reduce((a, b) => a + b)).toBe(100);
  });
  test('ties go to the lowest tie order', () => {
    expect(allocate(1600, [1, 1, 1], [2, 0, 1])).toEqual([533, 534, 533]);
  });
  test('largest remainder wins before tie order', () => {
    // 10 cents by 1:2 -> 3.33 and 6.67: the 6.67 gets the extra cent.
    expect(allocate(10, [1, 2])).toEqual([3, 7]);
  });
  test('zero weights split evenly', () => {
    expect(allocate(5, [0, 0])).toEqual([3, 2]);
  });
  test('rejects fractional cents', () => {
    expect(() => allocate(10.5, [1])).toThrow(SplitError);
  });
});

describe('tip', () => {
  test('rounds half up on the pre-tax base', () => {
    expect(tipFor(12367, 2000)).toBe(2473);
    expect(tipFor(12750, 1800)).toBe(2295);
    expect(tipFor(25, 2000)).toBe(5);
  });
});

describe('demo dinner, order time (menu prices)', () => {
  const r = split(demo.guests, demo.menuDishes, zero, onePayer(demo.guests, 'DK', 0));
  const g = byGuest(r);
  test('table total', () => expect(r.subtotalCents).toBe(25200));
  test('each person so far', () => {
    expect(g.MR.subtotalCents).toBe(3833);
    expect(g.DK.subtotalCents).toBe(4850);
    expect(g.PS.subtotalCents).toBe(4034);
    expect(g.JT.subtotalCents).toBe(8050);
    expect(g.AL.subtotalCents).toBe(4433);
  });
  test('burrata ÷3: the extra cent goes to Priya, who joined first', () => {
    const line = (id: string) => g[id].lines.find((l) => l.dishId === 'burrata')!;
    expect([line('PS').cents, line('AL').cents, line('MR').cents]).toEqual([534, 533, 533]);
    expect(line('MR').splitWays).toBe(3);
  });
  test('+1 units are owned, not split', () => {
    expect(g.DK.lines.find((l) => l.dishId === 'kids-pasta')).toMatchObject({ units: 2, splitWays: 1, cents: 2200 });
  });
});

describe('demo dinner, check time (receipt, two cards)', () => {
  const r = split(demo.guests, demo.receiptDishes, demo.receiptCharges, demo.cards);
  const g = byGuest(r);

  test('matches the receipt', () => {
    expect(r.subtotalCents).toBe(25100);
    expect(r.subtotalCents + demo.receiptCharges.taxCents).toBe(27328);
  });
  test('Maya, card-holder', () => {
    expect(g.MR).toMatchObject({ subtotalCents: 3933, taxCents: 349, tipCents: 786, tipBps: 2000, totalCents: 5068, cardCrownId: 'MR' });
  });
  test('Dan, guest on Maya’s card', () => {
    expect(g.DK).toMatchObject({ subtotalCents: 4400, taxCents: 391, tipCents: 880, totalCents: 5671, cardCrownId: 'MR' });
    expect(g.DK.lines.map((l) => l.dishId)).not.toContain('fries');
  });
  test('cards for the server', () => {
    expect(r.cards).toEqual([
      { crownId: 'MR', memberIds: ['DK', 'PS', 'MR'], tipBps: 2000, tipCents: 2473, totalCents: 15938 },
      { crownId: 'JT', memberIds: ['JT', 'AL'], tipBps: 1800, tipCents: 2292, totalCents: 16155 },
    ]);
  });
  test('everything adds up to the cent', () => {
    const sum = r.guests.reduce((a, x) => a + x.totalCents, 0);
    expect(sum).toBe(r.totalCents);
    expect(r.totalCents).toBe(27328 + 2473 + 2292);
    expect(r.cards.reduce((a, c) => a + c.totalCents, 0)).toBe(r.totalCents);
  });
});

describe('charges', () => {
  const guests: Guest[] = [
    { id: 'a', firstName: 'A', lastName: 'A', joinOrder: 0 },
    { id: 'b', firstName: 'B', lastName: 'B', joinOrder: 1 },
  ];
  const dishes: Dish[] = [
    { id: 'x', name: 'X', unitPriceCents: 3000, units: [{ owners: ['a'] }] },
    { id: 'y', name: 'Y', unitPriceCents: 1000, units: [{ owners: ['b'] }] },
  ];
  test('service charge and discount are proportional', () => {
    const r = split(guests, dishes, { taxCents: 400, serviceChargeCents: 800, discountCents: 1000 }, onePayer(guests, 'a', 0));
    const g = byGuest(r);
    expect(g.a).toMatchObject({ taxCents: 300, serviceChargeCents: 600, discountCents: 750, totalCents: 3150 });
    expect(g.b).toMatchObject({ taxCents: 100, serviceChargeCents: 200, discountCents: 250, totalCents: 1050 });
  });
  test('one payer covers everyone', () => {
    const r = split(guests, dishes, zero, onePayer(guests, 'b', 2000));
    expect(r.cards).toHaveLength(1);
    expect(r.cards[0]).toMatchObject({ crownId: 'b', tipCents: 800, totalCents: 4800 });
    expect(byGuest(r).a.cardCrownId).toBe('b');
  });
});

describe('guards', () => {
  const guests = demo.guests;
  test('unclaimed unit', () => {
    expect(() => split(guests, [{ id: 'q', name: 'Q', unitPriceCents: 100, units: [{ owners: [] }] }], zero, onePayer(guests, 'DK', 0))).toThrow(/nobody claimed/);
  });
  test('guest missing from every card', () => {
    expect(() => split(guests, demo.receiptDishes, zero, [{ crownId: 'MR', tipBps: 0, memberIds: ['MR'] }])).toThrow(/not on any card/);
  });
  test('guest on two cards', () => {
    expect(() => split(guests, [], zero, [
      { crownId: 'MR', tipBps: 0, memberIds: ['MR', 'DK', 'PS', 'JT', 'AL'] },
      { crownId: 'JT', tipBps: 0, memberIds: ['JT'] },
    ])).toThrow(/two cards/);
  });
  test('crown not on their own card', () => {
    expect(() => split(guests, [], zero, [{ crownId: 'MR', tipBps: 0, memberIds: ['DK', 'PS', 'JT', 'AL'] }])).toThrow(/own card/);
  });
});

describe('fuzz: totals never drift', () => {
  // Deterministic pseudo-random so failures reproduce.
  let seed = 42;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed % n);
  test('500 random dinners', () => {
    for (let t = 0; t < 500; t++) {
      const n = 2 + rnd(9);
      const gs: Guest[] = Array.from({ length: n }, (_, i) => ({ id: `g${i}`, firstName: 'G', lastName: `${i}`, joinOrder: i }));
      const dishes: Dish[] = Array.from({ length: 1 + rnd(15) }, (_, d) => ({
        id: `d${d}`,
        name: `D${d}`,
        unitPriceCents: 1 + rnd(9000),
        units: Array.from({ length: 1 + rnd(3) }, () => ({ owners: gs.filter(() => rnd(3) === 0).map((x) => x.id).concat(`g${rnd(n)}`) })),
      }));
      const crowns = gs.filter((_, i) => i === 0 || rnd(4) === 0);
      const cards = crowns.map((c) => ({ crownId: c.id, tipBps: rnd(3000), memberIds: [c.id] }));
      gs.forEach((x) => { if (!crowns.includes(x)) cards[rnd(cards.length)].memberIds.push(x.id); });
      const r = split(gs, dishes, { taxCents: rnd(5000), serviceChargeCents: rnd(3000), discountCents: rnd(500) }, cards);
      expect(r.guests.reduce((a, x) => a + x.totalCents, 0)).toBe(r.totalCents);
      expect(r.cards.reduce((a, c) => a + c.totalCents, 0)).toBe(r.totalCents);
      for (const x of r.guests) expect(Number.isInteger(x.totalCents)).toBe(true);
    }
  });
});

describe('display helpers', () => {
  test('formatCents', () => {
    expect(formatCents(5068)).toBe('$50.68');
    expect(formatCents(32093)).toBe('$320.93');
    expect(formatCents(123456)).toBe('$1,234.56');
    expect(formatCents(5)).toBe('$0.05');
  });
  test('initials', () => expect(initials(' maya ', 'rao')).toBe('MR'));
});
