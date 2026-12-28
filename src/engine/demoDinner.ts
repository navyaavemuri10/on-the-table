// The demo dinner from the design canvas: Friday dinner, hosted by Dan.
// Used by the tests, the seed and the demo mode.
import type { Card, Charges, Dish, Guest } from './split';

export const guests: Guest[] = [
  { id: 'DK', firstName: 'Dan', lastName: 'Kim', joinOrder: 0 },
  { id: 'PS', firstName: 'Priya', lastName: 'Shah', joinOrder: 1 },
  { id: 'JT', firstName: 'Jon', lastName: 'Tran', joinOrder: 2 },
  { id: 'AL', firstName: 'Ana', lastName: 'Lopez', joinOrder: 3 },
  { id: 'MR', firstName: 'Maya', lastName: 'Rao', joinOrder: 4 },
];

const own = (id: string) => ({ owners: [id] });

/** Order time: menu prices, before the receipt. */
export const menuDishes: Dish[] = [
  { id: 'negroni', name: 'Negroni', unitPriceCents: 1500, units: [own('PS'), own('AL'), own('JT')] },
  { id: 'ribeye', name: 'Ribeye', unitPriceCents: 4200, units: [own('JT')] },
  { id: 'margherita', name: 'Margherita', unitPriceCents: 1900, units: [own('MR'), own('JT')] },
  { id: 'risotto', name: 'Mushroom risotto', unitPriceCents: 2400, units: [own('AL')] },
  { id: 'rigatoni', name: 'Spicy rigatoni', unitPriceCents: 2200, units: [own('DK')] },
  { id: 'kids-pasta', name: 'Kids’ pasta', unitPriceCents: 1100, units: [own('DK'), own('DK')] },
  { id: 'burrata', name: 'Burrata', unitPriceCents: 1600, units: [{ owners: ['MR', 'PS', 'AL'] }] },
  { id: 'caesar', name: 'Caesar', unitPriceCents: 1400, units: [own('PS')] },
  { id: 'tiramisu', name: 'Tiramisu', unitPriceCents: 1200, units: [{ owners: ['MR', 'PS'] }] },
  { id: 'fries', name: 'Fries', unitPriceCents: 900, units: [{ owners: ['DK', 'JT'] }] },
  { id: 'garlic-bread', name: 'Garlic bread', unitPriceCents: 800, units: [own('MR')] },
];

/**
 * Check time, after matching the receipt:
 * Margherita is $20 on the receipt, fries were never charged,
 * and Jon claimed the $6 sparkling water nobody added.
 */
export const receiptDishes: Dish[] = [
  ...menuDishes
    .filter((d) => d.id !== 'fries')
    .map((d) => (d.id === 'margherita' ? { ...d, unitPriceCents: 2000 } : d)),
  { id: 'sparkling', name: 'Sparkling water', unitPriceCents: 600, units: [own('JT')] },
];

export const receiptCharges: Charges = { taxCents: 2228, serviceChargeCents: 0, discountCents: 0 };

/** Split across cards: Maya covers Dan and Priya at 20%, Jon covers Ana at 18%. */
export const cards: Card[] = [
  { crownId: 'MR', tipBps: 2000, memberIds: ['MR', 'DK', 'PS'] },
  { crownId: 'JT', tipBps: 1800, memberIds: ['JT', 'AL'] },
];
