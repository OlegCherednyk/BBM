-- New subscription catalog and v2 fields. Existing rows stay rules_kind = legacy.

create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  visits_count integer,
  amount_uah integer not null check (amount_uah >= 0),
  duration_days integer not null default 28 check (duration_days > 0),
  max_freeze_days integer not null default 7 check (max_freeze_days >= 0),
  is_unlimited boolean not null default false,
  effective_from date not null default current_date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint subscription_plans_visits_positive check (visits_count is null or visits_count > 0)
);

insert into public.subscription_plans (slug, name, visits_count, amount_uah, duration_days, max_freeze_days, is_unlimited, effective_from)
values
  ('visits_4', 'Абонемент на 4 практики', 4, 2000, 28, 7, false, current_date),
  ('visits_8', 'Абонемент на 8 практик', 8, 3600, 28, 7, false, current_date),
  ('visits_12', 'Абонемент на 12 практик', 12, 4800, 28, 7, false, current_date),
  ('unlimited', 'Безлімітний абонемент', null, 6000, 28, 12, true, current_date)
on conflict (slug) do update set
  amount_uah = excluded.amount_uah,
  visits_count = excluded.visits_count,
  duration_days = excluded.duration_days,
  max_freeze_days = excluded.max_freeze_days,
  is_unlimited = excluded.is_unlimited,
  effective_from = excluded.effective_from,
  is_active = true;

alter table public.subscriptions add column if not exists rules_kind text not null default 'legacy';
alter table public.subscriptions add column if not exists plan_id uuid references public.subscription_plans(id);
alter table public.subscriptions add column if not exists starts_on date;
alter table public.subscriptions add column if not exists is_unlimited boolean not null default false;
alter table public.subscriptions add column if not exists freeze_used boolean not null default false;
alter table public.subscriptions add column if not exists freeze_starts_on date;
alter table public.subscriptions add column if not exists freeze_days integer;
alter table public.subscriptions add column if not exists frozen_until date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'subscriptions_rules_kind_check'
      and conrelid = 'public.subscriptions'::regclass
  ) then
    alter table public.subscriptions
      add constraint subscriptions_rules_kind_check
      check (rules_kind in ('legacy', 'v2'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'subscriptions_freeze_days_check'
      and conrelid = 'public.subscriptions'::regclass
  ) then
    alter table public.subscriptions
      add constraint subscriptions_freeze_days_check
      check (freeze_days is null or freeze_days > 0);
  end if;
end $$;

create index if not exists subscriptions_plan_id_idx on public.subscriptions(plan_id);
create index if not exists subscriptions_rules_kind_idx on public.subscriptions(rules_kind);

create unique index if not exists subscriptions_one_active_v2_idx
  on public.subscriptions(student_id)
  where status = 'active' and rules_kind = 'v2';

comment on column public.subscriptions.rules_kind is 'legacy = старі правила й ціни до закінчення; v2 = абонемент на всі напрями';
comment on column public.subscriptions.starts_on is 'Для v2: дата першої відвіданої практики';
comment on column public.subscriptions.freeze_used is 'Заморозка доступна один раз; UI бота буде пізніше';

alter table public.subscription_plans enable row level security;

revoke all on table public.subscription_plans from anon, authenticated;
grant select, insert, update, delete on table public.subscription_plans to authenticated;

drop policy if exists subscription_plans_admin_all on public.subscription_plans;
create policy subscription_plans_admin_all
on public.subscription_plans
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
