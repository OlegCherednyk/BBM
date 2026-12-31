-- Weekly schedule template from 2027-01-04.
-- Do not update existing lesson_types.duration_minutes: the live calendar and payouts read that column.
-- New single prices live in app_settings / subscription_plans until the 04.01 catalog migration.
-- Existing lesson_types / lesson_times rows stay in place so current polls and the public calendar keep working.

alter table public.lesson_types add column if not exists description text;
alter table public.lesson_types add column if not exists intensity smallint;
alter table public.lesson_types add column if not exists single_price_uah integer;
alter table public.lesson_types add column if not exists online_allowed boolean not null default false;
alter table public.lesson_types add column if not exists video_url text;
alter table public.lesson_types add column if not exists pair_slug text;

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
