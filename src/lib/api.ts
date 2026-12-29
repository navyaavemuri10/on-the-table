// The data layer. Screens call these; nothing else talks to Supabase.
// Rows are the source of truth: writes go to rows, and subscribe() reloads on any change.
import { ensureSignedIn, supabase } from './supabase';
import type { TableState } from './types';

function db() {
  if (!supabase) throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  return supabase;
}

function must<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

// ---------- Start and join ----------

export async function createTable(name: string, firstName: string, lastName: string) {
  await ensureSignedIn();
  const rows = must(await db().rpc('create_table', { p_name: name, p_first: firstName, p_last: lastName }));
  return rows[0] as { table_id: string; slug: string; guest_id: string };
}

export async function joinTable(slug: string, firstName: string, lastName: string) {
  await ensureSignedIn();
  const rows = must(await db().rpc('join_table', { p_slug: slug, p_first: firstName, p_last: lastName }));
  return rows[0] as { table_id: string; guest_id: string };
}

/** The link guests open: /t/<slug>. */
export function tableLink(slug: string) {
  return `${window.location.origin}/t/${slug}`;
}

// ---------- Load and live sync ----------

export async function loadTable(tableId: string): Promise<TableState> {
  const c = db();
  const by = <T,>(table: string) => c.from(table).select('*').eq('table_id', tableId).then((r) => must(r) as T[]);
  const [tableRows, guests, dishes, units, owners, receipts, receiptLines, cards, cardMembers] = await Promise.all([
    c.from('tables').select('*').eq('id', tableId).then((r) => must(r)),
    by<TableState['guests'][number]>('guests'),
    by<TableState['dishes'][number]>('dishes'),
    by<TableState['units'][number]>('units'),
    by<TableState['owners'][number]>('unit_owners'),
    by<NonNullable<TableState['receipt']>>('receipts'),
    by<TableState['receiptLines'][number]>('receipt_lines'),
    by<TableState['cards'][number]>('cards'),
    by<TableState['cardMembers'][number]>('card_members'),
  ]);
  if (!tableRows?.length) throw new Error('This table is closed or the link is wrong');
  return { table: tableRows[0], guests, dishes, units, owners, receipt: receipts[0] ?? null, receiptLines, cards, cardMembers };
}

const WATCHED = ['guests', 'dishes', 'units', 'unit_owners', 'receipts', 'receipt_lines', 'cards', 'card_members'];

/**
 * One channel per table. Any change reloads the whole table (it is small),
 * so a phone that missed an event still catches up on the next one.
 * Returns an unsubscribe function.
 */
export function subscribe(tableId: string, onState: (s: TableState) => void, onError?: (e: unknown) => void) {
  const c = db();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const reload = () => {
    clearTimeout(timer);
    timer = setTimeout(() => loadTable(tableId).then(onState).catch(onError), 80);
  };
  let channel = c.channel(`table:${tableId}`);
  channel = channel.on('postgres_changes', { event: '*', schema: 'public', table: 'tables', filter: `id=eq.${tableId}` }, reload);
  for (const t of WATCHED) {
    channel = channel.on('postgres_changes', { event: '*', schema: 'public', table: t, filter: `table_id=eq.${tableId}` }, reload);
  }
  channel.subscribe((status) => { if (status === 'SUBSCRIBED') reload(); });
  return () => { clearTimeout(timer); c.removeChannel(channel); };
}

// ---------- Dishes ----------

/** A new dish with one unit that is mine. */
export async function addDish(tableId: string, myGuestId: string, name: string, menuPriceCents: number) {
  const c = db();
  const dish = must(await c.from('dishes').insert({ table_id: tableId, name, menu_price_cents: menuPriceCents, created_by: myGuestId }).select().single());
  await plusOne(tableId, dish.id, myGuestId);
  return dish;
}

/** "+1, my own": another unit of the dish, owned by me. */
export async function plusOne(tableId: string, dishId: string, myGuestId: string) {
  const c = db();
  const unit = must(await c.from('units').insert({ dish_id: dishId, table_id: tableId }).select().single());
  must(await c.from('unit_owners').insert({ unit_id: unit.id, guest_id: myGuestId, table_id: tableId }));
  return unit;
}

/** "Share that one": join an existing unit; its cost is split evenly. */
export async function joinUnit(tableId: string, unitId: string, myGuestId: string) {
  must(await db().from('unit_owners').upsert({ unit_id: unitId, guest_id: myGuestId, table_id: tableId }));
}

/** "+1 for me" on a shared dish: off the shared units, onto a new one of my own. */
export async function swapToOwn(tableId: string, unitIds: string[], dishId: string, myGuestId: string) {
  const c = db();
  if (unitIds.length) must(await c.from('unit_owners').delete().in('unit_id', unitIds).eq('guest_id', myGuestId));
  const unit = await plusOne(tableId, dishId, myGuestId);
  return { newUnitId: unit.id as string, leftUnitIds: unitIds };
}

export async function undoSwap(tableId: string, myGuestId: string, undo: { newUnitId: string; leftUnitIds: string[] }) {
  const c = db();
  must(await c.from('units').delete().eq('id', undo.newUnitId));
  if (undo.leftUnitIds.length) must(await c.from('unit_owners').upsert(undo.leftUnitIds.map((u) => ({ unit_id: u, guest_id: myGuestId, table_id: tableId }))));
}

/** "Leave this dish": I come off every unit of it. Units nobody owns are removed. */
export async function leaveDish(state: TableState, dishId: string, myGuestId: string) {
  const c = db();
  const unitIds = state.units.filter((u) => u.dish_id === dishId).map((u) => u.id);
  must(await c.from('unit_owners').delete().in('unit_id', unitIds).eq('guest_id', myGuestId));
  const stillOwned = new Set(state.owners.filter((o) => unitIds.includes(o.unit_id) && o.guest_id !== myGuestId).map((o) => o.unit_id));
  const empty = unitIds.filter((id) => !stillOwned.has(id));
  if (empty.length) must(await c.from('units').delete().in('id', empty));
  if (empty.length === unitIds.length) must(await c.from('dishes').delete().eq('id', dishId));
}

/** Anyone can edit any bubble while the list is open. */
export async function editDish(dishId: string, patch: { name?: string; menu_price_cents?: number }) {
  must(await db().from('dishes').update(patch).eq('id', dishId));
}

// ---------- Check time ----------

export async function setPhase(tableId: string, phase: 'ordering' | 'checking') {
  must(await db().from('tables').update({ phase }).eq('id', tableId));
}

export async function saveReceipt(tableId: string, r: { subtotal_cents: number; tax_cents: number; service_charge_cents: number; discount_cents: number; source?: 'typed' | 'photo' }) {
  must(await db().from('receipts').upsert({ table_id: tableId, ...r }));
}

export async function setReceiptPrice(dishId: string, receiptPriceCents: number | null, onReceipt = true) {
  must(await db().from('dishes').update({ receipt_price_cents: receiptPriceCents, on_receipt: onReceipt }).eq('id', dishId));
}

/**
 * Save a typed receipt in one go: totals, each dish's receipt price, and lines nobody added.
 * Re-saving replaces the unclaimed lines; claimed and ignored ones stay as they are.
 */
export async function saveTypedReceipt(tableId: string, r: {
  subtotalCents: number; taxCents: number; serviceChargeCents: number; discountCents: number;
  dishes: { dishId: string; receiptPriceCents: number; onReceipt: boolean }[];
  extraLines: { name: string; quantity: number; unitPriceCents: number }[];
}) {
  const c = db();
  must(await c.from('receipts').upsert({ table_id: tableId, subtotal_cents: r.subtotalCents, tax_cents: r.taxCents, service_charge_cents: r.serviceChargeCents, discount_cents: r.discountCents, source: 'typed' }));
  await Promise.all(r.dishes.map(async (d) => must(await c.from('dishes').update({ receipt_price_cents: d.receiptPriceCents, on_receipt: d.onReceipt }).eq('id', d.dishId))));
  must(await c.from('receipt_lines').delete().eq('table_id', tableId).eq('status', 'unclaimed'));
  if (r.extraLines.length) {
    must(await c.from('receipt_lines').insert(r.extraLines.map((l) => ({ table_id: tableId, name: l.name, quantity: l.quantity, unit_price_cents: l.unitPriceCents, status: 'unclaimed' }))));
  }
}

/** "That was me": the line becomes a dish I own. */
export async function claimReceiptLine(tableId: string, lineId: string, myGuestId: string, name: string, unitPriceCents: number, quantity: number) {
  const c = db();
  const dish = must(await c.from('dishes').insert({ table_id: tableId, name, menu_price_cents: unitPriceCents, receipt_price_cents: unitPriceCents, created_by: myGuestId }).select().single());
  for (let i = 0; i < quantity; i++) await plusOne(tableId, dish.id, myGuestId);
  must(await c.from('receipt_lines').update({ status: 'claimed', dish_id: dish.id }).eq('id', lineId));
}

/** "Ignore": nobody pays for it. Ask the server to take it off. */
export async function ignoreReceiptLine(lineId: string) {
  must(await db().from('receipt_lines').update({ status: 'ignored' }).eq('id', lineId));
}

// ---------- Paying ----------

export async function setPayMode(tableId: string, mode: 'one' | 'cards') {
  must(await db().from('tables').update({ pay_mode: mode }).eq('id', tableId));
}

/** One person pays: this guest becomes the only crown. */
export async function setPayer(tableId: string, guestId: string) {
  const c = db();
  must(await c.from('cards').delete().eq('table_id', tableId).neq('crown_guest_id', guestId));
  await addCrown(tableId, guestId);
}

/** Put a crown on a card-holder. They are on their own card. */
export async function addCrown(tableId: string, guestId: string) {
  const c = db();
  must(await c.from('cards').upsert({ table_id: tableId, crown_guest_id: guestId }));
  must(await c.from('card_members').upsert({ table_id: tableId, guest_id: guestId, crown_guest_id: guestId }));
}

export async function removeCrown(tableId: string, guestId: string) {
  must(await db().from('cards').delete().eq('table_id', tableId).eq('crown_guest_id', guestId));
}

/** Each guest picks which crown they pay back. */
export async function payBack(tableId: string, myGuestId: string, crownGuestId: string) {
  must(await db().from('card_members').upsert({ table_id: tableId, guest_id: myGuestId, crown_guest_id: crownGuestId }));
}

/** Only the crown can set their tip. 2000 = 20%. */
export async function setTip(tableId: string, crownGuestId: string, tipBps: number) {
  must(await db().from('cards').update({ tip_bps: tipBps }).eq('table_id', tableId).eq('crown_guest_id', crownGuestId));
}

export async function reveal(tableId: string) {
  must(await db().rpc('reveal_table', { p_table: tableId }));
}

export async function reopen(tableId: string) {
  must(await db().rpc('reopen_table', { p_table: tableId }));
}
