import type { TableState } from '../lib/types';

export interface TablePreview {
  tableId: string;
  name: string;
  hostFirstName: string;
  guests: { firstName: string; lastName: string; initials: string; joinOrder: number }[];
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
  leaveDish(state: TableState, dishId: string, me: string): Promise<void>;
  editDish(dishId: string, patch: { name?: string; menu_price_cents?: number }): Promise<void>;
  /** Local only: a ready-made Friday dinner where you are Maya. */
  seedDemo?(): Promise<{ slug: string }>;
}
