-- Check time: "one person pays" needs no pay-back picks, since everyone is on the one card.
-- Replaces reveal_table() from 0001.

create or replace function public.reveal_table(p_table uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  mode text;
begin
  if not is_member(p_table) then raise exception 'Not at this table'; end if;
  if not exists (select 1 from receipts where table_id = p_table) then raise exception 'Add the receipt first'; end if;
  if exists (select 1 from receipt_lines where table_id = p_table and status = 'unclaimed') then
    raise exception 'Someone still needs to claim or ignore a receipt line';
  end if;
  select pay_mode into mode from tables where id = p_table;
  if mode is null then raise exception 'Pick how you are paying'; end if;
  if mode = 'one' then
    if (select count(*) from cards where table_id = p_table) <> 1 then raise exception 'Pick who is paying'; end if;
  else
    if not exists (select 1 from cards where table_id = p_table) then raise exception 'Add a crown for each card'; end if;
    if exists (select 1 from guests g where g.table_id = p_table
               and not exists (select 1 from card_members m where m.table_id = p_table and m.guest_id = g.id)) then
      raise exception 'Everyone needs to pick a card';
    end if;
  end if;
  if exists (select 1 from cards where table_id = p_table and tip_bps is null) then
    raise exception 'Waiting on a tip';
  end if;
  update tables set phase = 'revealed' where id = p_table;
end;
$$;

grant execute on function public.reveal_table(uuid) to authenticated;
