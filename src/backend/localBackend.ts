// Demo mode: the same rules as the database, kept in this browser.
// Tabs stay in sync through BroadcastChannel, so two tabs act like two phones.
import * as demo from '../engine/demoDinner';
import { readiness } from '../lib/check';
import type { CardMemberRow, CardRow, DishRow, GuestRow, ReceiptLineRow, ReceiptRow, TableRow, TableState, UnitOwnerRow, UnitRow } from '../lib/types';
import type { Backend } from './types';

interface Db {
  tables: TableRow[]; guests: GuestRow[]; dishes: DishRow[]; units: UnitRow[]; owners: UnitOwnerRow[];
  receipts: ReceiptRow[]; receiptLines: ReceiptLineRow[]; cards: CardRow[]; cardMembers: CardMemberRow[];
}

const KEY = 'ott-local-db';
const empty = (): Db => ({ tables: [], guests: [], dishes: [], units: [], owners: [], receipts: [], receiptLines: [], cards: [], cardMembers: [] });
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const SEVEN_DAYS = 7 * 24 * 3600 * 1000;

function read(): Db {
  let db: Db;
  try { db = { ...empty(), ...(JSON.parse(localStorage.getItem(KEY) ?? '') as Partial<Db>) }; } catch { return empty(); }
  // The 7-day rule applies here too.
  const dead = new Set(db.tables.filter((t) => Date.now() - Date.parse(t.created_at) > SEVEN_DAYS).map((t) => t.id));
  if (!dead.size) return db;
  const keep = <T extends { table_id: string }>(rows: T[]) => rows.filter((r) => !dead.has(r.table_id));
  return {
    tables: db.tables.filter((t) => !dead.has(t.id)), guests: keep(db.guests), dishes: keep(db.dishes), units: keep(db.units), owners: keep(db.owners),
    receipts: keep(db.receipts), receiptLines: keep(db.receiptLines), cards: keep(db.cards), cardMembers: keep(db.cardMembers),
  };
}

let channel: BroadcastChannel | null = null;
try { channel = new BroadcastChannel('ott-local'); } catch { /* old browser: one tab only */ }
const listeners = new Set<() => void>();
channel?.addEventListener('message', () => listeners.forEach((l) => l()));

function write(mutate: (db: Db) => void) {
  const db = read();
  mutate(db);
  localStorage.setItem(KEY, JSON.stringify(db));
  channel?.postMessage('changed');
  listeners.forEach((l) => l());
}

/** One identity per tab, so two tabs are two people. */
function uid() {
  let u = sessionStorage.getItem('ott-uid');
  if (!u) { u = id(); sessionStorage.setItem('ott-uid', u); }
  return u;
}

function slug() {
  const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => a[b % a.length]).join('');
}

function nextInitials(db: Db, tableId: string, first: string, last: string) {
  const base = `${first.trim()[0] ?? ''}${last.trim()[0] ?? ''}`.toUpperCase();
  let c = base;
  for (let n = 2; db.guests.some((g) => g.table_id === tableId && g.initials === c); n++) c = `${base}${n}`;
  return c;
}

function addGuest(db: Db, tableId: string, first: string, last: string, userId = uid()) {
  const g: GuestRow = {
    id: id(), table_id: tableId, user_id: userId, first_name: first.trim(), last_name: last.trim(),
    initials: nextInitials(db, tableId, first, last),
    join_order: db.guests.filter((x) => x.table_id === tableId).length,
  };
  db.guests.push(g);
  return g;
}

function addUnit(db: Db, tableId: string, dishId: string, owners: string[]) {
  const u: UnitRow = { id: id(), dish_id: dishId, table_id: tableId, created_at: now() };
  db.units.push(u);
  owners.forEach((o) => db.owners.push({ unit_id: u.id, guest_id: o, table_id: tableId }));
  return u.id;
}

function isOpen(db: Db, tableId: string) {
  const t = db.tables.find((x) => x.id === tableId);
  if (!t) throw new Error('This table is closed or the link is wrong');
  if (t.phase === 'revealed') throw new Error('The list is locked');
}

function snapshot(db: Db, tableId: string): TableState {
  const of = <T extends { table_id: string }>(rows: T[]) => rows.filter((r) => r.table_id === tableId);
  return { table: db.tables.find((t) => t.id === tableId)!, guests: of(db.guests), dishes: of(db.dishes), units: of(db.units), owners: of(db.owners), receipt: of(db.receipts)[0] ?? null, receiptLines: of(db.receiptLines), cards: of(db.cards), cardMembers: of(db.cardMembers) };
}

/** Demo dinner stand-ins: this browser can act for them so the demo can finish. */
function standIn(db: Db, guestId: string) {
  return !!db.guests.find((g) => g.id === guestId)?.user_id.startsWith('demo-');
}

function myGuest(db: Db, tableId: string) {
  return db.guests.find((g) => g.table_id === tableId && g.user_id === uid());
}

function crown(db: Db, tableId: string, guestId: string) {
  if (!db.cards.some((c) => c.table_id === tableId && c.crown_guest_id === guestId)) db.cards.push({ table_id: tableId, crown_guest_id: guestId, tip_bps: null });
  db.cardMembers = db.cardMembers.filter((m) => !(m.table_id === tableId && m.guest_id === guestId));
  db.cardMembers.push({ table_id: tableId, guest_id: guestId, crown_guest_id: guestId });
}

function uncrown(db: Db, tableId: string, guestId: string) {
  db.cards = db.cards.filter((c) => !(c.table_id === tableId && c.crown_guest_id === guestId));
  db.cardMembers = db.cardMembers.filter((m) => !(m.table_id === tableId && m.crown_guest_id === guestId));
}

export function localBackend(): Backend {
  const self: Backend = {
    kind: 'local',
    async preview(s) {
      const db = read();
      const t = db.tables.find((x) => x.slug === s);
      if (!t) return null;
      const guests = db.guests.filter((g) => g.table_id === t.id).sort((a, b) => a.join_order - b.join_order);
      const host = guests.find((g) => g.id === t.host_guest_id);
      return { tableId: t.id, name: t.name, hostFirstName: host?.first_name ?? '', guests: guests.map((g) => ({ firstName: g.first_name, lastName: g.last_name, initials: g.initials, joinOrder: g.join_order })) };
    },
    async createTable(name, first, last) {
      let out = { tableId: '', slug: '', guestId: '' };
      write((db) => {
        const t: TableRow = { id: id(), slug: slug(), name: name.trim(), host_guest_id: null, phase: 'ordering', pay_mode: null, created_at: now() };
        db.tables.push(t);
        const g = addGuest(db, t.id, first, last);
        t.host_guest_id = g.id;
        out = { tableId: t.id, slug: t.slug, guestId: g.id };
      });
      return out;
    },
    async joinTable(s, first, last) {
      let out = { tableId: '', guestId: '' };
      write((db) => {
        const t = db.tables.find((x) => x.slug === s);
        if (!t) throw new Error('This table is closed or the link is wrong');
        const mine = db.guests.find((g) => g.table_id === t.id && g.user_id === uid());
        out = { tableId: t.id, guestId: (mine ?? addGuest(db, t.id, first, last)).id };
      });
      return out;
    },
    async findMe(s) {
      const db = read();
      const t = db.tables.find((x) => x.slug === s);
      const g = t && db.guests.find((x) => x.table_id === t.id && x.user_id === uid());
      return t && g ? { tableId: t.id, guestId: g.id } : null;
    },
    async load(tableId) {
      const db = read();
      const t = db.tables.find((x) => x.id === tableId);
      if (!t) throw new Error('This table is closed or the link is wrong');
      const of = <T extends { table_id: string }>(rows: T[]) => rows.filter((r) => r.table_id === tableId);
      return { table: t, guests: of(db.guests), dishes: of(db.dishes), units: of(db.units), owners: of(db.owners), receipt: of(db.receipts)[0] ?? null, receiptLines: of(db.receiptLines), cards: of(db.cards), cardMembers: of(db.cardMembers) };
    },
    subscribe(tableId, onState, onError) {
      const reload = () => self.load(tableId).then(onState).catch(onError);
      listeners.add(reload);
      reload();
      return () => { listeners.delete(reload); };
    },
    async addDish(tableId, me, name, cents) {
      write((db) => {
        isOpen(db, tableId);
        const d: DishRow = { id: id(), table_id: tableId, name: name.trim(), menu_price_cents: cents, receipt_price_cents: null, on_receipt: true, created_by: me, created_at: now() };
        db.dishes.push(d);
        addUnit(db, tableId, d.id, [me]);
      });
    },
    async plusOne(tableId, dishId, me) {
      write((db) => { isOpen(db, tableId); addUnit(db, tableId, dishId, [me]); });
    },
    async joinUnit(tableId, unitId, me) {
      write((db) => {
        isOpen(db, tableId);
        if (!db.owners.some((o) => o.unit_id === unitId && o.guest_id === me)) db.owners.push({ unit_id: unitId, guest_id: me, table_id: tableId });
      });
    },
    async swapToOwn(tableId, unitIds, dishId, me) {
      let newUnitId = '';
      write((db) => {
        isOpen(db, tableId);
        db.owners = db.owners.filter((o) => !(unitIds.includes(o.unit_id) && o.guest_id === me));
        newUnitId = addUnit(db, tableId, dishId, [me]);
      });
      return { newUnitId, leftUnitIds: unitIds };
    },
    async undoSwap(tableId, me, undo) {
      write((db) => {
        isOpen(db, tableId);
        db.units = db.units.filter((u) => u.id !== undo.newUnitId);
        db.owners = db.owners.filter((o) => o.unit_id !== undo.newUnitId);
        undo.leftUnitIds.forEach((u) => { if (db.units.some((x) => x.id === u) && !db.owners.some((o) => o.unit_id === u && o.guest_id === me)) db.owners.push({ unit_id: u, guest_id: me, table_id: tableId }); });
      });
    },
    async leaveDish(state, dishId, me) {
      write((db) => {
        isOpen(db, state.table.id);
        const unitIds = db.units.filter((u) => u.dish_id === dishId).map((u) => u.id);
        db.owners = db.owners.filter((o) => !(unitIds.includes(o.unit_id) && o.guest_id === me));
        const owned = new Set(db.owners.map((o) => o.unit_id));
        db.units = db.units.filter((u) => u.dish_id !== dishId || owned.has(u.id));
        if (!db.units.some((u) => u.dish_id === dishId)) db.dishes = db.dishes.filter((d) => d.id !== dishId);
      });
    },
    async editDish(dishId, patch) {
      write((db) => {
        const d = db.dishes.find((x) => x.id === dishId);
        if (!d) return;
        isOpen(db, d.table_id);
        Object.assign(d, patch);
      });
    },
    async setPhase(tableId, phase) {
      write((db) => { isOpen(db, tableId); db.tables.find((t) => t.id === tableId)!.phase = phase; });
    },
    async saveReceipt(tableId, r) {
      write((db) => {
        isOpen(db, tableId);
        db.receipts = db.receipts.filter((x) => x.table_id !== tableId);
        db.receipts.push({ table_id: tableId, subtotal_cents: r.subtotalCents, tax_cents: r.taxCents, service_charge_cents: r.serviceChargeCents, discount_cents: r.discountCents, source: 'typed' });
        for (const d of r.dishes) {
          const row = db.dishes.find((x) => x.id === d.dishId);
          if (row) { row.receipt_price_cents = d.receiptPriceCents; row.on_receipt = d.onReceipt; }
        }
        db.receiptLines = db.receiptLines.filter((l) => !(l.table_id === tableId && l.status === 'unclaimed'));
        r.extraLines.forEach((l) => db.receiptLines.push({ id: id(), table_id: tableId, name: l.name, quantity: l.quantity, unit_price_cents: l.unitPriceCents, dish_id: null, status: 'unclaimed' }));
      });
    },
    async claimLine(tableId, lineId, me) {
      write((db) => {
        isOpen(db, tableId);
        const l = db.receiptLines.find((x) => x.id === lineId);
        if (!l || l.status !== 'unclaimed') return;
        const d: DishRow = { id: id(), table_id: tableId, name: l.name, menu_price_cents: l.unit_price_cents, receipt_price_cents: l.unit_price_cents, on_receipt: true, created_by: me, created_at: now() };
        db.dishes.push(d);
        for (let i = 0; i < l.quantity; i++) addUnit(db, tableId, d.id, [me]);
        l.status = 'claimed';
        l.dish_id = d.id;
      });
    },
    async ignoreLine(lineId) {
      write((db) => {
        const l = db.receiptLines.find((x) => x.id === lineId);
        if (!l) return;
        isOpen(db, l.table_id);
        l.status = 'ignored';
      });
    },
    async setPayMode(tableId, mode) {
      write((db) => { isOpen(db, tableId); db.tables.find((t) => t.id === tableId)!.pay_mode = mode; });
    },
    async setPayer(tableId, guestId) {
      write((db) => {
        isOpen(db, tableId);
        db.cards.filter((c) => c.table_id === tableId && c.crown_guest_id !== guestId).forEach((c) => uncrown(db, tableId, c.crown_guest_id));
        crown(db, tableId, guestId);
      });
    },
    async addCrown(tableId, guestId) {
      write((db) => { isOpen(db, tableId); crown(db, tableId, guestId); });
    },
    async removeCrown(tableId, guestId) {
      write((db) => { isOpen(db, tableId); uncrown(db, tableId, guestId); });
    },
    async payBack(tableId, me, crownId) {
      write((db) => {
        isOpen(db, tableId);
        if (myGuest(db, tableId)?.id !== me && !standIn(db, me)) throw new Error('You can only pick your own card');
        db.cardMembers = db.cardMembers.filter((m) => !(m.table_id === tableId && m.guest_id === me));
        db.cardMembers.push({ table_id: tableId, guest_id: me, crown_guest_id: crownId });
      });
    },
    async setTip(tableId, crownId, tipBps) {
      write((db) => {
        isOpen(db, tableId);
        if (myGuest(db, tableId)?.id !== crownId && !standIn(db, crownId)) throw new Error('Only the card-holder sets their tip');
        const c = db.cards.find((x) => x.table_id === tableId && x.crown_guest_id === crownId);
        if (c) c.tip_bps = tipBps;
      });
    },
    async reveal(tableId) {
      write((db) => {
        isOpen(db, tableId);
        const r = readiness(snapshot(db, tableId), myGuest(db, tableId)?.id ?? '');
        if (!r.ready) throw new Error(r.waiting[0]);
        db.tables.find((t) => t.id === tableId)!.phase = 'revealed';
      });
    },
    async reopen(tableId) {
      write((db) => {
        const t = db.tables.find((x) => x.id === tableId);
        if (t && t.phase === 'revealed') t.phase = 'checking';
      });
    },
    async seedDemo() {
      let s = '';
      write((db) => {
        const t: TableRow = { id: id(), slug: slug(), name: 'Friday dinner', host_guest_id: null, phase: 'ordering', pay_mode: null, created_at: now() };
        db.tables.push(t);
        const byDemoId = new Map<string, string>();
        for (const g of demo.guests) {
          // You are Maya; everyone else is a stand-in from another "phone".
          const row = addGuest(db, t.id, g.firstName, g.lastName, g.id === 'MR' ? uid() : `demo-${g.id}`);
          byDemoId.set(g.id, row.id);
        }
        t.host_guest_id = byDemoId.get('DK')!;
        for (const d of demo.menuDishes) {
          const row: DishRow = { id: id(), table_id: t.id, name: d.name, menu_price_cents: d.unitPriceCents, receipt_price_cents: null, on_receipt: true, created_by: byDemoId.get(d.units[0].owners[0])!, created_at: now() };
          db.dishes.push(row);
          d.units.forEach((u) => addUnit(db, t.id, row.id, u.owners.map((o) => byDemoId.get(o)!)));
        }
        s = t.slug;
      });
      return { slug: s };
    },
  };
  return self;
}

export type { TableState };
