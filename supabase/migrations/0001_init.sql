-- On the Table v1 schema.
-- Run once in the Supabase SQL editor (or `supabase db push`).
-- Before running: Authentication > Sign In / Providers > turn on "Allow anonymous sign-ins".
-- Money is always integer cents. Rows are the source of truth; Realtime only says "something changed".

create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_cron;

-- ---------- Tables ----------

create table public.tables (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique default replace(replace(encode(extensions.gen_random_bytes(9), 'base64'), '/', '_'), '+', '-'),
  name text not null check (char_length(name) between 1 and 60),
  host_guest_id uuid,
  phase text not null default 'ordering' check (phase in ('ordering', 'checking', 'revealed')),
  pay_mode text check (pay_mode in ('one', 'cards')),
  created_at timestamptz not null default now()
);

create table public.guests (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.tables (id) on delete cascade,
  user_id uuid not null default auth.uid(),
  first_name text not null check (char_length(first_name) between 1 and 40),
  last_name text not null check (char_length(last_name) between 1 and 40),
  initials text not null,
  join_order int not null,
  created_at timestamptz not null default now(),
  unique (table_id, user_id),
  unique (table_id, initials),
  unique (table_id, join_order)
);

alter table public.tables
  add constraint tables_host_fk foreign key (host_guest_id) references public.guests (id) on delete set null;

create table public.dishes (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.tables (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  menu_price_cents int not null check (menu_price_cents >= 0),
  -- Set when the receipt is matched. The receipt price wins.
  receipt_price_cents int check (receipt_price_cents >= 0),
  -- False when the dish is missing from the receipt: nobody pays for it.
  on_receipt boolean not null default true,
  created_by uuid references public.guests (id) on delete set null,
  created_at timestamptz not null default now()
);

-- One row per unit. "2 × $19" is two units. A unit with several owners is split evenly.
create table public.units (
  id uuid primary key default gen_random_uuid(),
  dish_id uuid not null references public.dishes (id) on delete cascade,
  table_id uuid not null references public.tables (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.unit_owners (
  unit_id uuid not null references public.units (id) on delete cascade,
  guest_id uuid not null references public.guests (id) on delete cascade,
  table_id uuid not null references public.tables (id) on delete cascade,
  primary key (unit_id, guest_id)
);

create table public.receipts (
  table_id uuid primary key references public.tables (id) on delete cascade,
  subtotal_cents int not null check (subtotal_cents >= 0),
  tax_cents int not null default 0 check (tax_cents >= 0),
  service_charge_cents int not null default 0 check (service_charge_cents >= 0),
  discount_cents int not null default 0 check (discount_cents >= 0),
  source text not null default 'typed' check (source in ('typed', 'photo')),
  created_at timestamptz not null default now()
);

-- Receipt lines nobody added, or that need a person to confirm.
create table public.receipt_lines (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.tables (id) on delete cascade,
  name text not null,
  quantity int not null default 1 check (quantity > 0),
  unit_price_cents int not null check (unit_price_cents >= 0),
  dish_id uuid references public.dishes (id) on delete set null,
  status text not null default 'unclaimed' check (status in ('matched', 'unclaimed', 'claimed', 'ignored'))
);

-- A crown is a card-holder. tip_bps stays null until the crown sets it (2000 = 20%).
create table public.cards (
  table_id uuid not null references public.tables (id) on delete cascade,
  crown_guest_id uuid not null references public.guests (id) on delete cascade,
  tip_bps int check (tip_bps between 0 and 10000),
  primary key (table_id, crown_guest_id)
);

-- Which card covers each guest. A crown is on their own card.
create table public.card_members (
  table_id uuid not null references public.tables (id) on delete cascade,
  guest_id uuid not null references public.guests (id) on delete cascade,
  crown_guest_id uuid not null,
  primary key (table_id, guest_id),
  foreign key (table_id, crown_guest_id) references public.cards (table_id, crown_guest_id) on delete cascade
);

create index on public.guests (table_id);
create index on public.dishes (table_id);
create index on public.units (table_id);
create index on public.unit_owners (table_id);
create index on public.receipt_lines (table_id);
create index on public.card_members (table_id);

-- ---------- Helpers ----------

create or replace function public.is_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from guests where table_id = t and user_id = auth.uid());
$$;

create or replace function public.is_open(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from tables where id = t and phase <> 'revealed');
$$;

create or replace function public.my_guest_id(t uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from guests where table_id = t and user_id = auth.uid();
$$;

-- First and last initials; a clash gets a number ("SK", "SK2").
create or replace function public.next_initials(t uuid, first text, last text) returns text
language plpgsql security definer set search_path = public as $$
declare
  base text := upper(left(trim(first), 1) || left(trim(last), 1));
  candidate text := base;
  n int := 1;
begin
  while exists (select 1 from guests where table_id = t and initials = candidate) loop
    n := n + 1;
    candidate := base || n;
  end loop;
  return candidate;
end;
$$;

-- ---------- RPCs (the only way to create or join a table) ----------

create or replace function public.create_table(p_name text, p_first text, p_last text)
returns table (table_id uuid, slug text, guest_id uuid)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  t public.tables;
  g uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  insert into tables (name) values (trim(p_name)) returning * into t;
  insert into guests (table_id, user_id, first_name, last_name, initials, join_order)
    values (t.id, auth.uid(), trim(p_first), trim(p_last), next_initials(t.id, p_first, p_last), 0)
    returning id into g;
  update tables set host_guest_id = g where id = t.id;
  return query select t.id, t.slug, g;
end;
$$;

create or replace function public.join_table(p_slug text, p_first text, p_last text)
returns table (table_id uuid, guest_id uuid)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  t public.tables;
  g uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into t from tables where slug = p_slug;
  if t.id is null then raise exception 'This table is closed or the link is wrong'; end if;
  select id into g from guests where guests.table_id = t.id and user_id = auth.uid();
  if g is null then
    perform pg_advisory_xact_lock(hashtext(t.id::text));
    insert into guests (table_id, user_id, first_name, last_name, initials, join_order)
      values (t.id, auth.uid(), trim(p_first), trim(p_last), next_initials(t.id, p_first, p_last),
              (select coalesce(max(join_order), -1) + 1 from guests where guests.table_id = t.id))
      returning id into g;
  end if;
  return query select t.id, g;
end;
$$;

-- Reveal only when every guest is on a card and every crown has set a tip.
create or replace function public.reveal_table(p_table uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_table) then raise exception 'Not at this table'; end if;
  if not exists (select 1 from receipts where table_id = p_table) then raise exception 'Add the receipt first'; end if;
  if exists (select 1 from receipt_lines where table_id = p_table and status = 'unclaimed') then
    raise exception 'Someone still needs to claim or ignore a receipt line';
  end if;
  if exists (select 1 from guests g where g.table_id = p_table
             and not exists (select 1 from card_members m where m.table_id = p_table and m.guest_id = g.id)) then
    raise exception 'Everyone needs a card';
  end if;
  if exists (select 1 from cards where table_id = p_table and tip_bps is null) then
    raise exception 'Waiting on a tip';
  end if;
  update tables set phase = 'revealed' where id = p_table;
end;
$$;

-- Reopening recalculates everyone's total; the app tells them it changed.
create or replace function public.reopen_table(p_table uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_table) then raise exception 'Not at this table'; end if;
  update tables set phase = 'checking' where id = p_table and phase = 'revealed';
end;
$$;

revoke execute on function public.next_initials(uuid, text, text) from public, anon, authenticated;
grant execute on function public.create_table(text, text, text) to authenticated;
grant execute on function public.join_table(text, text, text) to authenticated;
grant execute on function public.reveal_table(uuid) to authenticated;
grant execute on function public.reopen_table(uuid) to authenticated;

-- ---------- Row-level security ----------
-- Anonymous sign-in gives each phone an auth.uid(). You can only see a table you joined.

alter table public.tables enable row level security;
alter table public.guests enable row level security;
alter table public.dishes enable row level security;
alter table public.units enable row level security;
alter table public.unit_owners enable row level security;
alter table public.receipts enable row level security;
alter table public.receipt_lines enable row level security;
alter table public.cards enable row level security;
alter table public.card_members enable row level security;

create policy "members read" on public.tables for select using (is_member(id));
create policy "members move phase" on public.tables for update using (is_member(id))
  with check (is_member(id) and phase <> 'revealed'); -- revealing goes through reveal_table()

create policy "members read" on public.guests for select using (is_member(table_id));
create policy "edit own name" on public.guests for update using (user_id = auth.uid());

-- Anyone at the table can edit any bubble while the list is open.
create policy "members read" on public.dishes for select using (is_member(table_id));
create policy "members write" on public.dishes for all using (is_member(table_id) and is_open(table_id))
  with check (is_member(table_id) and is_open(table_id));

create policy "members read" on public.units for select using (is_member(table_id));
create policy "members write" on public.units for all using (is_member(table_id) and is_open(table_id))
  with check (is_member(table_id) and is_open(table_id));

create policy "members read" on public.unit_owners for select using (is_member(table_id));
create policy "members write" on public.unit_owners for all using (is_member(table_id) and is_open(table_id))
  with check (is_member(table_id) and is_open(table_id));

create policy "members read" on public.receipts for select using (is_member(table_id));
create policy "members write" on public.receipts for all using (is_member(table_id) and is_open(table_id))
  with check (is_member(table_id) and is_open(table_id));

create policy "members read" on public.receipt_lines for select using (is_member(table_id));
create policy "members write" on public.receipt_lines for all using (is_member(table_id) and is_open(table_id))
  with check (is_member(table_id) and is_open(table_id));

create policy "members read" on public.cards for select using (is_member(table_id));
create policy "members add or remove crowns" on public.cards for insert with check (is_member(table_id) and is_open(table_id));
create policy "members remove crowns" on public.cards for delete using (is_member(table_id) and is_open(table_id));
-- Only the crown sets their tip.
create policy "crown sets tip" on public.cards for update
  using (crown_guest_id = my_guest_id(table_id) and is_open(table_id))
  with check (crown_guest_id = my_guest_id(table_id));

create policy "members read" on public.card_members for select using (is_member(table_id));
-- Each guest picks which crown they pay back. A crown is placed on their own card.
create policy "pick my crown" on public.card_members for all
  using (is_open(table_id) and (guest_id = my_guest_id(table_id) or guest_id = crown_guest_id))
  with check (is_member(table_id) and is_open(table_id) and (guest_id = my_guest_id(table_id) or guest_id = crown_guest_id));

-- ---------- Realtime ----------

alter publication supabase_realtime add table
  public.tables, public.guests, public.dishes, public.units, public.unit_owners,
  public.receipts, public.receipt_lines, public.cards, public.card_members;

-- ---------- Cleanup: every table and its data are deleted 7 days after it starts ----------

select cron.schedule(
  'delete-old-tables',
  '17 * * * *',
  $$ delete from public.tables where created_at < now() - interval '7 days' $$
);
