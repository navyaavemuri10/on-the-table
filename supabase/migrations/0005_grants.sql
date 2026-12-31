-- Newer Supabase projects don't grant the API roles access to new tables by default.
-- Row-level security (from 0001) still decides which rows each phone can see;
-- these grants only let signed-in phones reach the tables at all.

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on
  public.tables, public.guests, public.dishes, public.units, public.unit_owners,
  public.receipts, public.receipt_lines, public.cards, public.card_members
to authenticated;

-- Tables created later in this schema get the same access.
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;

-- Everyone, including not-yet-signed-in phones, can call the join preview; the rest need a sign-in.
grant execute on function public.table_preview(text) to anon, authenticated;
grant execute on function public.create_table(text, text, text) to authenticated;
grant execute on function public.join_table(text, text, text) to authenticated;
grant execute on function public.reveal_table(uuid) to authenticated;
grant execute on function public.reopen_table(uuid) to authenticated;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.is_open(uuid) to authenticated;
grant execute on function public.my_guest_id(uuid) to authenticated;
