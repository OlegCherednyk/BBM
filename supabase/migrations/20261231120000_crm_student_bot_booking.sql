-- Student bot registration fields, booking payment stub, weekly delivery log,
-- and atomic book/cancel functions. Safe to re-run on production.

alter table public.students add column if not exists source text;
alter table public.students add column if not exists bot_started_at timestamptz;
alter table public.students add column if not exists privacy_accepted_at timestamptz;

comment on column public.students.source is 'Параметр start / UTM без сторонніх трекерів';
comment on column public.students.bot_started_at is 'Коли учениця вперше відкрила особистий чат із ботом';

create table if not exists public.student_preferences (
  student_id uuid primary key references public.students(id) on delete cascade,
  banks text[] not null default '{}',
  direction_ids uuid[] not null default '{}',
  weekly_request boolean not null default true,
  quiet_mode boolean not null default false,
  reminder_settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.student_preferences add column if not exists banks text[] not null default '{}';
alter table public.student_preferences add column if not exists direction_ids uuid[] not null default '{}';
alter table public.student_preferences add column if not exists weekly_request boolean not null default true;
alter table public.student_preferences add column if not exists quiet_mode boolean not null default false;
alter table public.student_preferences add column if not exists reminder_settings jsonb not null default '{}'::jsonb;

alter table public.bookings add column if not exists payment_status text not null default 'unpaid';

alter table public.bookings drop constraint if exists bookings_payment_status_check;
alter table public.bookings
  add constraint bookings_payment_status_check
  check (payment_status in ('unpaid', 'paid', 'not_required'));

comment on column public.bookings.payment_status is 'unpaid = stub оплати; paid ставить адмін пізніше; not_required для абонемента';

create table if not exists public.bot_deliveries (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  student_id uuid references public.students(id) on delete cascade,
  session_id uuid references public.practice_sessions(id) on delete cascade,
  period_key text,
  sent_at timestamptz not null default now()
);

alter table public.bot_deliveries add column if not exists kind text;
alter table public.bot_deliveries add column if not exists student_id uuid;
alter table public.bot_deliveries add column if not exists session_id uuid;
alter table public.bot_deliveries add column if not exists period_key text;
alter table public.bot_deliveries add column if not exists sent_at timestamptz not null default now();

create unique index if not exists bot_deliveries_kind_student_period_uidx
  on public.bot_deliveries (kind, student_id, period_key)
  where session_id is null;

create unique index if not exists bot_deliveries_kind_student_session_period_uidx
  on public.bot_deliveries (kind, student_id, session_id, period_key)
  where session_id is not null;

create index if not exists students_phone_idx on public.students (phone);
create index if not exists bookings_payment_status_idx on public.bookings (payment_status);

alter table public.student_preferences enable row level security;
alter table public.bot_deliveries enable row level security;

revoke all on table public.student_preferences from anon, authenticated;
revoke all on table public.bot_deliveries from anon, authenticated;
grant select, insert, update, delete on table public.student_preferences to authenticated;
grant select, insert, update, delete on table public.bot_deliveries to authenticated;

drop policy if exists student_preferences_admin_all on public.student_preferences;
create policy student_preferences_admin_all
on public.student_preferences
for all
to authenticated
using (
  exists (
    select 1 from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
);

drop policy if exists bot_deliveries_admin_all on public.bot_deliveries;
create policy bot_deliveries_admin_all
on public.bot_deliveries
for all
to authenticated
using (
  exists (
    select 1 from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.admin_allowlist aa
    where aa.user_id = (select auth.uid())
  )
);

create or replace function public.crm_book_practice(
  p_student_id uuid,
  p_session_id uuid,
  p_format text,
  p_subscription_id uuid default null,
  p_payment_status text default 'unpaid',
  p_online_weight numeric default 0.5,
  p_now timestamptz default now()
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  sess public.practice_sessions%rowtype;
  existing public.bookings%rowtype;
  occupancy numeric;
  weight numeric;
  booking_row public.bookings%rowtype;
begin
  if p_format not in ('subscription', 'single', 'online') then
    return jsonb_build_object('ok', false, 'reason', 'format');
  end if;

  select * into sess
  from public.practice_sessions
  where id = p_session_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'session_not_found');
  end if;
  if sess.status not in ('booking', 'confirmed') then
    return jsonb_build_object('ok', false, 'reason', 'session_closed');
  end if;
  if sess.starts_at <= coalesce(p_now, now()) then
    return jsonb_build_object('ok', false, 'reason', 'already_started');
  end if;

  select * into existing
  from public.bookings
  where student_id = p_student_id
    and session_id = p_session_id
  for update;

  if found and existing.status = 'booked' then
    return jsonb_build_object('ok', false, 'reason', 'already_booked', 'booking_id', existing.id);
  end if;

  weight := case when p_format = 'online' then coalesce(p_online_weight, 0.5) else 1 end;

  select coalesce(sum(
    case
      when b.online or b.format = 'online' then coalesce(p_online_weight, 0.5)
      else 1
    end
  ), 0)
  into occupancy
  from public.bookings b
  where b.session_id = p_session_id
    and b.status in ('booked', 'attended');

  if occupancy + weight > sess.capacity then
    return jsonb_build_object('ok', false, 'reason', 'capacity', 'occupancy', occupancy);
  end if;

  if found then
    update public.bookings
    set
      format = p_format,
      status = 'booked',
      online = (p_format = 'online'),
      subscription_id = p_subscription_id,
      payment_status = coalesce(p_payment_status, 'unpaid'),
      burns_visit = false,
      booked_at = coalesce(p_now, now()),
      cancelled_at = null
    where id = existing.id
    returning * into booking_row;
  else
    insert into public.bookings (
      student_id, session_id, format, status, online, subscription_id, payment_status, burns_visit, booked_at
    ) values (
      p_student_id,
      p_session_id,
      p_format,
      'booked',
      p_format = 'online',
      p_subscription_id,
      coalesce(p_payment_status, 'unpaid'),
      false,
      coalesce(p_now, now())
    )
    returning * into booking_row;
  end if;

  return jsonb_build_object(
    'ok', true,
    'booking_id', booking_row.id,
    'booking', to_jsonb(booking_row)
  );
end;
$$;

create or replace function public.crm_cancel_booking(
  p_student_id uuid,
  p_session_id uuid,
  p_cancelled_at timestamptz default now(),
  p_confirm_late boolean default false,
  p_cancel_hours numeric default 24
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  sess public.practice_sessions%rowtype;
  booking_row public.bookings%rowtype;
  in_time boolean;
  burns boolean;
begin
  select * into sess
  from public.practice_sessions
  where id = p_session_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'session_not_found');
  end if;

  select * into booking_row
  from public.bookings
  where student_id = p_student_id
    and session_id = p_session_id
    and status = 'booked'
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_booked');
  end if;

  in_time := (sess.starts_at - coalesce(p_cancelled_at, now())) > make_interval(hours => coalesce(p_cancel_hours, 24)::int);
  burns := not in_time;

  if burns and not coalesce(p_confirm_late, false) then
    return jsonb_build_object(
      'ok', false,
      'reason', 'late_needs_confirm',
      'inTime', false,
      'in_time', false,
      'burnsVisit', true,
      'burns_visit', true
    );
  end if;

  update public.bookings
  set
    status = 'cancelled',
    cancelled_at = coalesce(p_cancelled_at, now()),
    burns_visit = burns
  where id = booking_row.id
  returning * into booking_row;

  return jsonb_build_object(
    'ok', true,
    'booking_id', booking_row.id,
    'inTime', in_time,
    'in_time', in_time,
    'burnsVisit', burns,
    'burns_visit', burns,
    'booking', to_jsonb(booking_row)
  );
end;
$$;

revoke all on function public.crm_book_practice(uuid, uuid, text, uuid, text, numeric, timestamptz) from public, anon, authenticated;
revoke all on function public.crm_cancel_booking(uuid, uuid, timestamptz, boolean, numeric) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.crm_book_practice(uuid, uuid, text, uuid, text, numeric, timestamptz) to service_role;
    grant execute on function public.crm_cancel_booking(uuid, uuid, timestamptz, boolean, numeric) to service_role;
  end if;
end $$;
