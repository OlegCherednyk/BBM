-- Apply on 2027-01-04, not together with the stage-1 foundation migrations.
-- Fills CRM catalog fields and adds the four new directions.
-- Does not change lesson_types.duration_minutes on training/contemporary: live calendar and payouts read that column.
-- Public prices still come from public.prices until a later cutover.

update public.lesson_types
set
  single_price_uah = 550,
  online_allowed = true,
  pair_slug = 'contemporary'
where slug = 'training';

update public.lesson_types
set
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
