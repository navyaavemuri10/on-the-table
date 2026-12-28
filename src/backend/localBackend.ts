// Demo mode: the same rules as the database, kept in this browser.
// Tabs stay in sync through BroadcastChannel, so two tabs act like two phones.
import * as demo from '../engine/demoDinner';
import type { DishRow, GuestRow, TableRow, TableState, UnitOwnerRow, UnitRow } from '../lib/types';
import type { Backend } from './types';

interface Db { tables: TableRow[]; guests: GuestRow[]; dishes: DishRow[]; units: UnitRow[]; owners: UnitOwnerRow[] }

const KEY = 'ott-local-db';
const empty = (): Db => ({ tables: [], guests: [], dishes: [], units: [], owners: [] });
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const SEVEN_DAYS = 7 * 24 * 3600 * 1000;

function read(): Db {
  try {
    const db = JSON.parse(localStorage.getItem(KEY) ?? '') as Db;
    // The 7-day rule applies here too.
    const dead = new Set(db.tables.filter((t) => Date.now() - Date.parse(t.created_at) > SEVEN_DAYS).map((t) => t.id));
    if (!dead.size) return db;
    const keep = <T extends { table_id: string }>(rows: T[]) => rows.filter((r) => !dead.has(r.table_id));
    return { tables: db.tables.filter((t) => !dead.has(t.id)), guests: keep(db.guests), dishes: keep(db.dishes), units: keep(db.units), owners: keep(db.owners) };
  } catch {
    return empty();
  }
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
}

function isOpen(db: Db, tableId: string) {
  const t = db.tables.find((x) => x.id === tableId);
  if (!t) throw new Error('This table is closed or the link is wrong');
  if (t.phase === 'revealed') throw new Error('The list is locked');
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
      return { table: t, guests: of(db.guests), dishes: of(db.dishes), units: of(db.units), owners: of(db.owners), receipt: null, receiptLines: [], cards: [], cardMembers: [] };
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
