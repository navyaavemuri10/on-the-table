// Row shapes, matching supabase/migrations/0001_init.sql.

export type Phase = 'ordering' | 'checking' | 'revealed';

export interface TableRow {
  id: string;
  slug: string;
  name: string;
  host_guest_id: string | null;
  phase: Phase;
  pay_mode: 'one' | 'cards' | null;
  created_at: string;
}

export interface GuestRow {
  id: string;
  table_id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  initials: string;
  join_order: number;
}

export interface DishRow {
  id: string;
  table_id: string;
  name: string;
  menu_price_cents: number;
  receipt_price_cents: number | null;
  on_receipt: boolean;
  created_by: string | null;
  created_at: string;
}

export interface UnitRow {
  id: string;
  dish_id: string;
  table_id: string;
  created_at: string;
}

export interface UnitOwnerRow {
  unit_id: string;
  guest_id: string;
  table_id: string;
}

export interface ReceiptRow {
  table_id: string;
  subtotal_cents: number;
  tax_cents: number;
  service_charge_cents: number;
  discount_cents: number;
  source: 'typed' | 'photo';
}

export interface ReceiptLineRow {
  id: string;
  table_id: string;
  name: string;
  quantity: number;
  unit_price_cents: number;
  dish_id: string | null;
  status: 'matched' | 'unclaimed' | 'claimed' | 'ignored';
}

export interface CardRow {
  table_id: string;
  crown_guest_id: string;
  tip_bps: number | null;
}

export interface CardMemberRow {
  table_id: string;
  guest_id: string;
  crown_guest_id: string;
}

/** Everything about one dinner, loaded in one go. */
export interface TableState {
  table: TableRow;
  guests: GuestRow[];
  dishes: DishRow[];
  units: UnitRow[];
  owners: UnitOwnerRow[];
  receipt: ReceiptRow | null;
  receiptLines: ReceiptLineRow[];
  cards: CardRow[];
  cardMembers: CardMemberRow[];
}
