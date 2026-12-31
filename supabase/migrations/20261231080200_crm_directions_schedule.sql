-- Six directions and the weekly schedule template from 2027-01-04.
-- Price catalog is updated separately and goes live immediately.
-- Existing lesson_times rows stay in place so current polls keep working.

alter table public.lesson_types add column if not exists description text;
alter table public.lesson_types add column if not exists intensity smallint;
alter table public.lesson_types add column if not exists single_price_uah integer;
alter table public.lesson_types add column if not exists online_allowed boolean not null default false;
alter table public.lesson_types add column if not exists video_url text;
alter table public.lesson_types add column if not exists pair_slug text;

-- Prod currently allows only contemporary/training. Extend the named check before inserting new slugs.
alter table public.lesson_types drop constraint if exists lesson_types_slug_check;
do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.lesson_types'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%slug%'
  loop
    execute format('alter table public.lesson_types drop constraint if exists %I', constraint_name);
  end loop;
end $$;

alter table public.lesson_types drop constraint if exists lesson_types_slug_check;
alter table public.lesson_types
  add constraint lesson_types_slug_check
  check (slug in (
    'contemporary',
    'training',
    'gentle_flow',
    'stretching',
    'awakening',
    'mobilizing'
  ));

update public.lesson_types
set
  duration_minutes = 60,
  single_price_uah = 550,
  online_allowed = true,
  pair_slug = 'contemporary'
where slug = 'training';

update public.lesson_types
set
  duration_minutes = 90,
  single_price_uah = 650,
  online_allowed = false,
  pair_slug = 'training'
where slug = 'contemporary';

insert into public.lesson_types (slug, name, duration_minutes, sort_order, single_price_uah, online_allowed, pair_slug)
select 'gentle_flow', 'Дбайливий flow', 60, 30, 550, false, 'stretching'
where not exists (select 1 from public.lesson_types lt where lt.slug = 'gentle_flow');

insert into public.lesson_types (slug, name, duration_minutes, sort_order, single_price_uah, online_allowed, pair_slug)
select 'stretching', 'Стретчинг', 60, 40, 550, true, 'gentle_flow'
where not exists (select 1 from public.lesson_types lt where lt.slug = 'stretching');

insert into public.lesson_types (slug, name, duration_minutes, sort_order, single_price_uah, online_allowed, pair_slug)
select 'awakening', 'Пробуджуюча руханка', 60, 50, 550, true, 'mobilizing'
where not exists (select 1 from public.lesson_types lt where lt.slug = 'awakening');

insert into public.lesson_types (slug, name, duration_minutes, sort_order, single_price_uah, online_allowed, pair_slug)
select 'mobilizing', 'Мобілізуюча практика', 60, 60, 550, true, 'awakening'
where not exists (select 1 from public.lesson_types lt where lt.slug = 'mobilizing');

create table if not exists public.crm_schedule_slots (
  id uuid primary key default gen_random_uuid(),
  river_bank text not null check (river_bank in ('right', 'left')),
  lesson_type_slug text not null,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  start_time time not null,
  duration_minutes integer not null check (duration_minutes > 0),
  effective_from date not null default '2027-01-04',
  effective_until date,
  created_at timestamptz not null default now(),
  unique (river_bank, lesson_type_slug, day_of_week, start_time, effective_from)
);

comment on table public.crm_schedule_slots is 'Новий тижневий шаблон з 04.01.2027. Поточний lesson_times не змінюється, доки CRM v2 вимкнений.';
comment on column public.crm_schedule_slots.day_of_week is '0 = неділя, як у lesson_times';

insert into public.crm_schedule_slots (river_bank, lesson_type_slug, day_of_week, start_time, duration_minutes, effective_from)
values
  ('right', 'gentle_flow', 1, '18:00', 60, '2027-01-04'),
  ('right', 'stretching', 1, '19:00', 60, '2027-01-04'),
  ('right', 'awakening', 2, '09:00', 60, '2027-01-04'),
  ('right', 'mobilizing', 2, '10:00', 60, '2027-01-04'),
  ('left', 'contemporary', 2, '19:00', 90, '2027-01-04'),
  ('right', 'training', 3, '18:00', 60, '2027-01-04'),
  ('right', 'contemporary', 3, '19:00', 90, '2027-01-04'),
  ('right', 'awakening', 4, '09:00', 60, '2027-01-04'),
  ('right', 'mobilizing', 4, '10:00', 60, '2027-01-04'),
  ('left', 'contemporary', 4, '19:00', 90, '2027-01-04'),
  ('right', 'gentle_flow', 5, '18:00', 60, '2027-01-04'),
  ('right', 'stretching', 5, '19:00', 60, '2027-01-04'),
  ('right', 'training', 6, '10:00', 60, '2027-01-04'),
  ('right', 'contemporary', 6, '11:00', 90, '2027-01-04')
on conflict (river_bank, lesson_type_slug, day_of_week, start_time, effective_from) do nothing;

alter table public.crm_schedule_slots enable row level security;

revoke all on table public.crm_schedule_slots from anon, authenticated;
grant select, insert, update, delete on table public.crm_schedule_slots to authenticated;

drop policy if exists crm_schedule_slots_admin_all on public.crm_schedule_slots;
create policy crm_schedule_slots_admin_all
on public.crm_schedule_slots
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
