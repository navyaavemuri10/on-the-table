-- The join screen shows "Join Dan's dinner" and who is already there before you join.
-- Row-level security hides tables from non-members, so this one read goes through a function
-- that returns only what the join screen needs: no dishes, no money.

create or replace function public.table_preview(p_slug text)
returns table (table_id uuid, name text, host_first_name text, first_name text, last_name text, initials text, join_order int)
language sql stable security definer set search_path = public as $$
  select t.id, t.name, h.first_name, g.first_name, g.last_name, g.initials, g.join_order
  from tables t
  left join guests h on h.id = t.host_guest_id
  left join guests g on g.table_id = t.id
  where t.slug = p_slug
  order by g.join_order;
$$;

grant execute on function public.table_preview(text) to anon, authenticated;
