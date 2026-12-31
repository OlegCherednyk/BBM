-- Tester allow-list for CRM v2 student bot. Empty array keeps production behaviour unchanged
-- until the owner adds Telegram ids or @usernames. Safe to re-run.

insert into public.app_settings (key, value)
values ('crm_v2_testers', '[]'::jsonb)
on conflict (key) do nothing;
