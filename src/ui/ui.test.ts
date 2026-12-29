import { describe, expect, test } from 'vitest';
import { pack } from './pack';
import { bubbleSize, joinPreviewCents, parsePrice, suggestions, unitToJoin, type DishView } from './dishView';

describe('pack', () => {
  test('never overlaps and stays inside the width', () => {
    const items = Array.from({ length: 15 }, (_, i) => ({ id: `${i}`, d: 80 + (i % 5) * 15 }));
    const { placed } = pack(items, 360);
    for (const a of placed) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.x + a.d).toBeLessThanOrEqual(360);
      for (const b of placed) {
        if (a === b) continue;
        const dist = Math.hypot(a.x + a.d / 2 - (b.x + b.d / 2), a.y + a.d / 2 - (b.y + b.d / 2));
        expect(dist).toBeGreaterThanOrEqual(a.d / 2 + b.d / 2);
      }
    }
  });
  test('adding a bubble keeps the others where they were', () => {
    const items = [{ id: 'a', d: 120 }, { id: 'b', d: 90 }];
    const before = pack(items, 360).placed;
    const after = pack([...items, { id: 'c', d: 140 }], 360).placed;
    expect(after.slice(0, 2)).toEqual(before);
  });
});

describe('dish helpers', () => {
  test('parsePrice', () => {
    expect(parsePrice('19')).toBe(1900);
    expect(parsePrice('$19.5')).toBe(1950);
    expect(parsePrice('19.05')).toBe(1905);
    expect(parsePrice('0')).toBeNull();
    expect(parsePrice('abc')).toBeNull();
    expect(parsePrice('19.999')).toBeNull();
  });
  test('split preview shows what I would pay', () => {
    expect(joinPreviewCents(1600, 2)).toBe(534);
    expect(joinPreviewCents(1900, 1)).toBe(950);
  });
  test('share joins the least shared unit I am not on', () => {
    const d = { units: [{ unitId: 'u1', owners: ['a', 'b'] }, { unitId: 'u2', owners: ['c'] }, { unitId: 'u3', owners: ['me'] }] } as DishView;
    expect(unitToJoin(d, 'me')?.unitId).toBe('u2');
  });
  test('suggestions need two letters', () => {
    const views = [{ name: 'Margherita' }, { name: 'Burrata' }] as DishView[];
    expect(suggestions(views, 'm')).toEqual([]);
    expect(suggestions(views, 'marg').map((d) => d.name)).toEqual(['Margherita']);
  });
  test('bigger dish, bigger bubble, capped', () => {
    expect(bubbleSize(4500)).toBeGreaterThan(bubbleSize(800));
    expect(bubbleSize(50000)).toBe(150);
  });
});

import { sharedUnitsWithMe, swapMessage } from './dishView';
describe('+1 on a shared dish', () => {
  const name = (id: string) => ({ PS: 'Priya', AL: 'Ana' })[id] ?? id;
  test('finds the shared units I am on and says who keeps them', () => {
    const d = { name: 'Burrata', units: [{ unitId: 'u1', owners: ['PS', 'AL', 'me'] }] } as DishView;
    expect(sharedUnitsWithMe(d, 'me').map((u) => u.unitId)).toEqual(['u1']);
    expect(swapMessage(d, 'me', name)).toBe('You have your own Burrata now. Priya and Ana split the shared one.');
  });
  test('one person left keeps it', () => {
    const d = { name: 'Fries', units: [{ unitId: 'u1', owners: ['AL', 'me'] }] } as DishView;
    expect(swapMessage(d, 'me', name)).toBe('You have your own Fries now. Ana keeps the shared one.');
  });
  test('my own units are not shared', () => {
    const d = { name: 'Negroni', units: [{ unitId: 'u1', owners: ['me'] }, { unitId: 'u2', owners: ['PS'] }] } as DishView;
    expect(sharedUnitsWithMe(d, 'me')).toEqual([]);
  });
});
