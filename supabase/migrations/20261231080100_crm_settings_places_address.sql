-- Studio settings editable later from admin, location limits, chat links, address fix.
-- Feature flag crm_v2_enabled defaults to false so current production behaviour stays unchanged.

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

comment on table public.app_settings is 'Редаговані правила студії: ліміти, дедлайни, посилання на чати, прапорець CRM v2';

alter table public.places add column if not exists capacity integer;
alter table public.places add column if not exists min_participants integer;
alter table public.places add column if not exists telegram_chat_id text;
alter table public.places add column if not exists invite_link text;
alter table public.places add column if not exists meet_url text;

comment on column public.places.capacity is 'Ліміт місць у групі; онлайн рахується окремим коефіцієнтом у правилах CRM';
comment on column public.places.min_participants is 'Реальний мінімум для проведення практики на цьому березі';
comment on column public.places.invite_link is 'Посилання на чат берега, редаговане без програміста';

-- Right bank: spec address is Кирилівська 40Б. Production currently stores 40Д.
update public.places
set address = regexp_replace(address, '40[ДдD]', '40Б', 'g')
where address ~ '40[ДдD]';

update public.places
set
  address = 'вул. Кирилівська, 40Б, Київ',
  capacity = 6,
  min_participants = 2,
  invite_link = coalesce(invite_link, 'https://t.me/+ZlGFxdtROmEzOGE6')
where river_bank ilike '%прав%'
   or name ilike '%Кирилівськ%'
   or address ilike '%Кирилівськ%';

update public.places
set
  capacity = 8,
  min_participants = 3,
  invite_link = coalesce(invite_link, 'https://t.me/+5QlZQ8tVSPliOTgy')
where river_bank ilike '%лів%'
   or name ilike '%Мішуг%'
   or address ilike '%Мішуг%';

insert into public.app_settings (key, value)
values
  ('crm_v2_enabled', 'false'::jsonb),
  ('online_weight', '0.5'::jsonb),
  ('cancel_hours', '24'::jsonb),
  ('payment_reminder_hours', '[24, 12]'::jsonb),
  ('unpaid_remove_hours', '6'::jsonb),
  ('teacher_cancel_hours', '6'::jsonb),
  ('waitlist_confirm_hours', '1'::jsonb),
  ('subscription_duration_days', '28'::jsonb),
  ('freeze_days_standard', '7'::jsonb),
  ('freeze_days_unlimited', '12'::jsonb),
  ('weekly_request_weekday', '0'::jsonb),
  ('weekly_request_time', '"12:00"'::jsonb),
  ('min_decision_time', '"00:00"'::jsonb),
  ('min_decision_morning_before', '"12:00"'::jsonb),
  ('min_decision_morning_time', '"20:00"'::jsonb),
  ('public_min_participants_label', '3'::jsonb),
  ('prices_effective_from', '"2027-01-04"'::jsonb),
  ('chat_invite_right', '"https://t.me/+ZlGFxdtROmEzOGE6"'::jsonb),
  ('chat_invite_left', '"https://t.me/+5QlZQ8tVSPliOTgy"'::jsonb),
  ('right_bank_capacity', '6'::jsonb),
  ('right_bank_min_participants', '2'::jsonb),
  ('left_bank_capacity', '8'::jsonb),
  ('left_bank_min_participants', '3'::jsonb),
  ('single_price_uah', '550'::jsonb),
  ('contemporary_single_price_uah', '650'::jsonb),
  ('online_price_uah', '300'::jsonb)
on conflict (key) do nothing;

alter table public.app_settings enable row level security;

revoke all on table public.app_settings from anon, authenticated;
grant select, insert, update, delete on table public.app_settings to authenticated;

drop policy if exists app_settings_admin_all on public.app_settings;
create policy app_settings_admin_all
on public.app_settings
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
