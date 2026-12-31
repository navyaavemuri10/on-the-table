import * as api from '../lib/api';
import { ensureSignedIn, supabase } from '../lib/supabase';
import type { Backend } from './types';

export function supabaseBackend(): Backend {
  const c = supabase!;
  return {
    kind: 'supabase',
    async preview(slug) {
      const { data, error } = await c.rpc('table_preview', { p_slug: slug });
      if (error) throw new Error(error.message);
      const rows = (data ?? []) as { table_id: string; name: string; host_first_name: string; first_name: string | null; last_name: string | null; initials: string | null; join_order: number | null }[];
      if (!rows.length) return null;
      return {
        tableId: rows[0].table_id,
        name: rows[0].name,
        hostFirstName: rows[0].host_first_name,
        guests: rows.filter((r) => r.initials).map((r) => ({ firstName: r.first_name!, lastName: r.last_name!, initials: r.initials!, joinOrder: r.join_order! })),
      };
    },
    async createTable(name, first, last) {
      const r = await api.createTable(name, first, last);
      return { tableId: r.table_id, slug: r.slug, guestId: r.guest_id };
    },
    async joinTable(slug, first, last) {
      const r = await api.joinTable(slug, first, last);
      return { tableId: r.table_id, guestId: r.guest_id };
    },
    async findMe(slug) {
      const user = await ensureSignedIn();
      // Errors throw instead of reading as "not at this table", so a setup problem never shows the host the join screen.
      const { data: t, error: e1 } = await c.from('tables').select('id').eq('slug', slug).maybeSingle();
      if (e1) throw e1;
      if (!t) return null;
      const { data: g, error: e2 } = await c.from('guests').select('id').eq('table_id', t.id).eq('user_id', user.id).maybeSingle();
      if (e2) throw e2;
      return g ? { tableId: t.id, guestId: g.id } : null;
    },
    load: api.loadTable,
    subscribe: api.subscribe,
    async addDish(tableId, me, name, cents) { await api.addDish(tableId, me, name, cents); },
    async plusOne(tableId, dishId, me) { await api.plusOne(tableId, dishId, me); },
    joinUnit: api.joinUnit,
    swapToOwn: api.swapToOwn,
    undoSwap: api.undoSwap,
    leaveDish: api.leaveDish,
    editDish: api.editDish,
    setPhase: api.setPhase,
    saveReceipt: api.saveTypedReceipt,
    async claimLine(tableId, lineId, me) {
      const { data, error } = await c.from('receipt_lines').select('*').eq('id', lineId).single();
      if (error) throw new Error(error.message);
      await api.claimReceiptLine(tableId, lineId, me, data.name, data.unit_price_cents, data.quantity);
    },
    ignoreLine: api.ignoreReceiptLine,
    setPayMode: api.setPayMode,
    setPayer: api.setPayer,
    addCrown: api.addCrown,
    removeCrown: api.removeCrown,
    payBack: api.payBack,
    setTip: api.setTip,
    reveal: api.reveal,
    reopen: api.reopen,
  };
}
