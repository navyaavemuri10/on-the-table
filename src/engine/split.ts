// On the Table split engine.
// Pure functions, integer cents only. No floats are stored or returned.
// Leftover cents go out by largest remainder; ties go to the guest who joined the table first.

export type GuestId = string;

export interface Guest {
  id: GuestId;
  firstName: string;
  lastName: string;
  /** Position in join order. Lower joined first. Breaks rounding ties. */
  joinOrder: number;
}

export interface Unit {
  /** Everyone sharing this one unit. One owner = "my own". Several = split evenly. */
  owners: GuestId[];
}

export interface Dish {
  id: string;
  name: string;
  /** Price per unit in cents. Use the receipt price once the receipt is matched. */
  unitPriceCents: number;
  units: Unit[];
}

export interface Charges {
  taxCents: number;
  serviceChargeCents: number;
  /** A positive number: the amount taken off. */
  discountCents: number;
}

export interface Card {
  /** The crown: the guest whose card pays. */
  crownId: GuestId;
  /** Tip in basis points (2000 = 20%). Set only by the crown. */
  tipBps: number;
  /** Guests on this card, the crown included. */
  memberIds: GuestId[];
}

export interface DishLine {
  dishId: string;
  name: string;
  /** How many units this guest is on. */
  units: number;
  /** How many people share each unit, when shared. 1 = their own. */
  splitWays: number;
  cents: number;
}

export interface GuestTotal {
  guestId: GuestId;
  lines: DishLine[];
  subtotalCents: number;
  taxCents: number;
  serviceChargeCents: number;
  discountCents: number;
  tipCents: number;
  tipBps: number;
  totalCents: number;
  /** The crown whose card covered this guest. Equal to guestId for a crown. */
  cardCrownId: GuestId;
}

export interface CardTotal {
  crownId: GuestId;
  memberIds: GuestId[];
  tipBps: number;
  tipCents: number;
  /** What the server runs on this card, tip included. */
  totalCents: number;
}

export interface SplitResult {
  guests: GuestTotal[];
  cards: CardTotal[];
  subtotalCents: number;
  totalCents: number;
}

export class SplitError extends Error {}

function assertCents(n: number, label: string) {
  if (!Number.isInteger(n) || n < 0) throw new SplitError(`${label} must be a whole number of cents, got ${n}`);
}

/**
 * Split `amount` cents across weights so the parts add up exactly.
 * Each part is floor(amount * w / sum); leftover cents go to the largest
 * fractional remainders, ties to `tieOrder` (lower first).
 */
export function allocate(amount: number, weights: number[], tieOrder: number[] = weights.map((_, i) => i)): number[] {
  assertCents(amount, 'amount');
  const sum = weights.reduce((a, b) => a + b, 0);
  if (weights.length === 0) {
    if (amount === 0) return [];
    throw new SplitError('Cannot allocate cents to nobody');
  }
  if (sum === 0) {
    // Nobody has a weight: split evenly.
    return allocate(amount, weights.map(() => 1), tieOrder);
  }
  // Exact integer math: amount * w can exceed 2^53 only for absurd bills, but guard anyway.
  const parts = weights.map((w) => {
    const num = BigInt(amount) * BigInt(w);
    return { floor: Number(num / BigInt(sum)), rem: Number(num % BigInt(sum)) };
  });
  let left = amount - parts.reduce((a, p) => a + p.floor, 0);
  const order = parts
    .map((_, i) => i)
    .sort((a, b) => parts[b].rem - parts[a].rem || tieOrder[a] - tieOrder[b]);
  const out = parts.map((p) => p.floor);
  for (const i of order) {
    if (left === 0) break;
    out[i] += 1;
    left -= 1;
  }
  return out;
}

/** Tip on a pre-tax base, rounded half up to the cent. */
export function tipFor(baseCents: number, tipBps: number): number {
  assertCents(baseCents, 'tip base');
  assertCents(tipBps, 'tip');
  return Math.floor((baseCents * tipBps + 5000) / 10000);
}

export function split(guests: Guest[], dishes: Dish[], charges: Charges, cards: Card[]): SplitResult {
  const byId = new Map(guests.map((g) => [g.id, g]));
  const order = (id: GuestId) => {
    const g = byId.get(id);
    if (!g) throw new SplitError(`Unknown guest ${id}`);
    return g.joinOrder;
  };
  assertCents(charges.taxCents, 'tax');
  assertCents(charges.serviceChargeCents, 'service charge');
  assertCents(charges.discountCents, 'discount');

  // 1. Dishes: each unit split evenly among its owners.
  const lines = new Map<GuestId, Map<string, DishLine>>(guests.map((g) => [g.id, new Map()]));
  const sub = new Map<GuestId, number>(guests.map((g) => [g.id, 0]));
  let subtotal = 0;
  for (const dish of dishes) {
    assertCents(dish.unitPriceCents, `price of ${dish.name}`);
    for (const unit of dish.units) {
      if (unit.owners.length === 0) throw new SplitError(`${dish.name} has a unit nobody claimed`);
      const owners = [...new Set(unit.owners)].sort((a, b) => order(a) - order(b));
      const parts = allocate(dish.unitPriceCents, owners.map(() => 1), owners.map(order));
      owners.forEach((gid, i) => {
        const m = lines.get(gid)!;
        const prev = m.get(dish.id);
        if (prev) {
          prev.units += 1;
          prev.cents += parts[i];
          prev.splitWays = Math.max(prev.splitWays, owners.length);
        } else {
          m.set(dish.id, { dishId: dish.id, name: dish.name, units: 1, splitWays: owners.length, cents: parts[i] });
        }
        sub.set(gid, sub.get(gid)! + parts[i]);
      });
      subtotal += dish.unitPriceCents;
    }
  }

  // 2. Tax, service charge and discount: proportional to each guest's subtotal.
  const ids = guests.map((g) => g.id);
  const weights = ids.map((id) => sub.get(id)!);
  const ties = ids.map(order);
  const tax = allocate(charges.taxCents, weights, ties);
  const svc = allocate(charges.serviceChargeCents, weights, ties);
  const disc = allocate(charges.discountCents, weights, ties);

  // 3. Cards: every guest on exactly one card. Tip is on the card's pre-tax subtotal.
  const cardOf = new Map<GuestId, Card>();
  for (const card of cards) {
    if (!card.memberIds.includes(card.crownId)) throw new SplitError(`Crown ${card.crownId} must be on their own card`);
    for (const m of card.memberIds) {
      if (cardOf.has(m)) throw new SplitError(`Guest ${m} is on two cards`);
      cardOf.set(m, card);
    }
  }
  for (const id of ids) if (!cardOf.has(id)) throw new SplitError(`Guest ${id} is not on any card`);

  const tip = new Map<GuestId, number>();
  const cardTotals: CardTotal[] = cards.map((card) => {
    const members = [...card.memberIds].sort((a, b) => order(a) - order(b));
    const base = members.reduce((a, m) => a + sub.get(m)!, 0);
    const cardTip = tipFor(base, card.tipBps);
    const parts = allocate(cardTip, members.map((m) => sub.get(m)!), members.map(order));
    members.forEach((m, i) => tip.set(m, parts[i]));
    return { crownId: card.crownId, memberIds: members, tipBps: card.tipBps, tipCents: cardTip, totalCents: 0 };
  });

  const guestTotals: GuestTotal[] = ids.map((id, i) => {
    const s = sub.get(id)!;
    const t = tip.get(id)!;
    const total = s + tax[i] + svc[i] - disc[i] + t;
    return {
      guestId: id,
      lines: [...lines.get(id)!.values()],
      subtotalCents: s,
      taxCents: tax[i],
      serviceChargeCents: svc[i],
      discountCents: disc[i],
      tipCents: t,
      tipBps: cardOf.get(id)!.tipBps,
      totalCents: total,
      cardCrownId: cardOf.get(id)!.crownId,
    };
  });

  const totalOf = new Map(guestTotals.map((g) => [g.guestId, g.totalCents]));
  for (const c of cardTotals) c.totalCents = c.memberIds.reduce((a, m) => a + totalOf.get(m)!, 0);

  const total = subtotal + charges.taxCents + charges.serviceChargeCents - charges.discountCents + cardTotals.reduce((a, c) => a + c.tipCents, 0);
  const check = guestTotals.reduce((a, g) => a + g.totalCents, 0);
  if (check !== total) throw new SplitError(`Totals drift by ${check - total} cents`);

  return { guests: guestTotals, cards: cardTotals, subtotalCents: subtotal, totalCents: total };
}

/** One person pays: a single card holding everyone. */
export function onePayer(guests: Guest[], payerId: GuestId, tipBps: number): Card[] {
  return [{ crownId: payerId, tipBps, memberIds: guests.map((g) => g.id) }];
}

/** "$50.69". Display only; never parse this back into money. */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const a = Math.abs(cents);
  return `${sign}$${Math.floor(a / 100).toLocaleString('en-US')}.${String(a % 100).padStart(2, '0')}`;
}

/** First and last initials, upper case. */
export function initials(firstName: string, lastName: string): string {
  return `${firstName.trim()[0] ?? ''}${lastName.trim()[0] ?? ''}`.toUpperCase();
}
