import type { TableState } from '../lib/types';

export interface TablePreview {
  tableId: string;
  name: string;
  hostFirstName: string;
  guests: { firstName: string; lastName: string; initials: string; joinOrder: number }[];
}

export interface SwapUndo { newUnitId: string; leftUnitIds: string[] }

export interface ReceiptInput {
  subtotalCents: number;
  taxCents: number;
  serviceChargeCents: number;
  discountCents: number;
  dishes: { dishId: string; receiptPriceCents: number; onReceipt: boolean }[];
  /** Lines on the receipt that match no bubble. They wait for someone to claim or ignore them. */
  extraLines: { name: string; quantity: number; unitPriceCents: number }[];
}

/** Everything the screens can do. Two implementations: Supabase (live) and local (demo, this browser only). */
export interface Backend {
  kind: 'supabase' | 'local';
  preview(slug: string): Promise<TablePreview | null>;
  createTable(name: string, firstName: string, lastName: string): Promise<{ tableId: string; slug: string; guestId: string }>;
  joinTable(slug: string, firstName: string, lastName: string): Promise<{ tableId: string; guestId: string }>;
  /** If this phone already joined the table at `slug`. */
  findMe(slug: string): Promise<{ tableId: string; guestId: string } | null>;
  load(tableId: string): Promise<TableState>;
  subscribe(tableId: string, onState: (s: TableState) => void, onError?: (e: unknown) => void): () => void;
  addDish(tableId: string, me: string, name: string, menuPriceCents: number): Promise<void>;
  plusOne(tableId: string, dishId: string, me: string): Promise<void>;
  joinUnit(tableId: string, unitId: string, me: string): Promise<void>;
  /** "+1 for me" on a dish I share: leave the shared units, get my own. Returns what to undo. */
  swapToOwn(tableId: string, unitIds: string[], dishId: string, me: string): Promise<SwapUndo>;
  undoSwap(tableId: string, me: string, undo: SwapUndo): Promise<void>;
  leaveDish(state: TableState, dishId: string, me: string): Promise<void>;
  editDish(dishId: string, patch: { name?: string; menu_price_cents?: number }): Promise<void>;
  // ---------- Check time ----------
  setPhase(tableId: string, phase: 'ordering' | 'checking'): Promise<void>;
  /** Save a typed receipt: totals, the receipt price of each dish, and lines nobody added. */
  saveReceipt(tableId: string, input: ReceiptInput): Promise<void>;
  claimLine(tableId: string, lineId: string, me: string): Promise<void>;
  ignoreLine(lineId: string): Promise<void>;
  setPayMode(tableId: string, mode: 'one' | 'cards'): Promise<void>;
  /** One person pays: make this guest the only crown. */
  setPayer(tableId: string, guestId: string): Promise<void>;
  addCrown(tableId: string, guestId: string): Promise<void>;
  removeCrown(tableId: string, guestId: string): Promise<void>;
  payBack(tableId: string, me: string, crownId: string): Promise<void>;
  setTip(tableId: string, crownId: string, tipBps: number): Promise<void>;
  reveal(tableId: string): Promise<void>;
  reopen(tableId: string): Promise<void>;
  /** Local only: a ready-made Friday dinner where you are Maya. */
  seedDemo?(): Promise<{ slug: string }>;
}
