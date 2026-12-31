-- Enable admin-only RLS on tables that were previously open to anon/authenticated.
-- Admin pages read these tables with the signed-in user session (anon key + JWT).
-- The Express server uses the service role and bypasses RLS.

-- Prod advisors: function_search_path_mutable on the updated_at trigger functions.
do $$
declare
  fn text;
begin
  foreach fn in array array[
    'set_smm_prices_updated_at',
    'set_places_prices_updated_at',
    'set_lesson_student_discounts_updated_at',
    'set_updated_at_telegram_chat_targets'
  ]
  loop
    if exists (
      select 1
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'
        and p.proname = fn
        and pg_get_function_identity_arguments(p.oid) = ''
    ) then
      execute format('alter function public.%I() set search_path = public, pg_temp', fn);
    end if;
  end loop;
end $$;

alter table public.teachers enable row level security;
alter table public.lessons enable row level security;
alter table public.smm_prices enable row level security;
alter table public.places_prices enable row level security;

revoke all on table public.teachers from anon, authenticated;
revoke all on table public.lessons from anon, authenticated;
revoke all on table public.smm_prices from anon, authenticated;
revoke all on table public.places_prices from anon, authenticated;

grant select, insert, update, delete on table public.teachers to authenticated;
grant select, insert, update, delete on table public.lessons to authenticated;
grant select, insert, update, delete on table public.smm_prices to authenticated;
grant select, insert, update, delete on table public.places_prices to authenticated;

drop policy if exists teachers_admin_all on public.teachers;
create policy teachers_admin_all
on public.teachers
for all
to authenticated
using (
  exists (
    select 1
    from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
);

drop policy if exists lessons_admin_all on public.lessons;
create policy lessons_admin_all
on public.lessons
for all
to authenticated
using (
  exists (
    select 1
    from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
);

drop policy if exists smm_prices_admin_all on public.smm_prices;
create policy smm_prices_admin_all
on public.smm_prices
for all
to authenticated
using (
  exists (
    select 1
    from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
);

drop policy if exists places_prices_admin_all on public.places_prices;
create policy places_prices_admin_all
on public.places_prices
for all
to authenticated
using (
  exists (
    select 1
    from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1
    from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
);
