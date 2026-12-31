-- Practice occurrences and bookings for CRM v2. Current lesson_vote_occurrences stay unchanged.

create table if not exists public.practice_sessions (
  id uuid primary key default gen_random_uuid(),
  schedule_slot_id uuid references public.crm_schedule_slots(id) on delete set null,
  lesson_time_id uuid references public.lesson_times(id) on delete set null,
  place_id uuid references public.places(id) on delete set null,
  lesson_type_id uuid references public.lesson_types(id) on delete set null,
  starts_at timestamptz not null,
  capacity integer not null check (capacity > 0),
  status text not null default 'booking'
    check (status in ('booking', 'confirmed', 'cancelled', 'done')),
  teacher_id uuid references public.teachers(id) on delete set null,
  teacher_confirmed boolean not null default false,
  meet_url text,
  cancelled_at timestamptz,
  cancel_reason text,
  created_at timestamptz not null default now(),
  unique (schedule_slot_id, starts_at)
);

create index if not exists practice_sessions_starts_at_idx on public.practice_sessions(starts_at);
create index if not exists practice_sessions_place_id_idx on public.practice_sessions(place_id);
create index if not exists practice_sessions_lesson_type_id_idx on public.practice_sessions(lesson_type_id);
create index if not exists practice_sessions_teacher_id_idx on public.practice_sessions(teacher_id);
create index if not exists practice_sessions_lesson_time_id_idx on public.practice_sessions(lesson_time_id);

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  session_id uuid not null references public.practice_sessions(id) on delete cascade,
  format text not null check (format in ('subscription', 'single', 'online')),
  status text not null default 'booked'
    check (status in ('booked', 'cancelled', 'attended', 'no_show', 'waitlist')),
  online boolean not null default false,
  subscription_id uuid references public.subscriptions(id) on delete set null,
  burns_visit boolean not null default false,
  booked_at timestamptz not null default now(),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  unique (student_id, session_id)
);

create index if not exists bookings_session_id_idx on public.bookings(session_id);
create index if not exists bookings_student_id_idx on public.bookings(student_id);
create index if not exists bookings_subscription_id_idx on public.bookings(subscription_id);
create index if not exists bookings_status_idx on public.bookings(status);

comment on table public.practice_sessions is 'Конкретна практика CRM v2 з лімітом місць';
comment on table public.bookings is 'Запис учениці на практику: booked / cancelled / attended / no_show / waitlist';
comment on column public.bookings.cancelled_at is 'Час скасування для правила 24 годин';
comment on column public.bookings.online is 'Онлайн-формат; у ліміті й мінімумі рахується з коефіцієнтом online_weight';

alter table public.practice_sessions enable row level security;
alter table public.bookings enable row level security;

revoke all on table public.practice_sessions from anon, authenticated;
revoke all on table public.bookings from anon, authenticated;
grant select, insert, update, delete on table public.practice_sessions to authenticated;
grant select, insert, update, delete on table public.bookings to authenticated;

drop policy if exists practice_sessions_admin_all on public.practice_sessions;
create policy practice_sessions_admin_all
on public.practice_sessions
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

drop policy if exists bookings_admin_all on public.bookings;
create policy bookings_admin_all
on public.bookings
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
