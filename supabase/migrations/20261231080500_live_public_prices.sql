-- New public prices go live immediately. Existing subscriptions keep their stored amounts and legacy rules.
-- Public site and admin read public.prices.
-- Prod today has 6 rows: training single 500 / abon 4 1600 / abon 8 2600;
-- contemporary single 600 / abon 4 2000 / abon 8 3200. Existing rows are updated, missing packages are inserted.

alter table public.prices add column if not exists visits_count integer;
alter table public.prices alter column visits_count drop not null;

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.prices'::regclass
      and c.contype = 'c'
      and (
        pg_get_constraintdef(c.oid) ilike '%price_kind%'
        or pg_get_constraintdef(c.oid) ilike '%visits_count%'
      )
  loop
    execute format('alter table public.prices drop constraint if exists %I', constraint_name);
  end loop;
end $$;

alter table public.prices drop constraint if exists prices_price_kind_check;
alter table public.prices
  add constraint prices_price_kind_check
  check (price_kind in ('single', 'abon', 'online'));

alter table public.prices drop constraint if exists prices_visits_count_check;
alter table public.prices
  add constraint prices_visits_count_check
  check (visits_count is null or visits_count > 0);

update public.prices p
set amount_uah = 550,
    visits_count = 1
from public.lesson_types lt
where p.lesson_type_id = lt.id
  and lt.slug = 'training'
  and p.price_kind = 'single';

update public.prices p
set amount_uah = 650,
    visits_count = 1
from public.lesson_types lt
where p.lesson_type_id = lt.id
  and lt.slug = 'contemporary'
  and p.price_kind = 'single';

update public.prices p
set amount_uah = 2000
from public.lesson_types lt
where p.lesson_type_id = lt.id
  and lt.slug in ('training', 'contemporary')
  and p.price_kind = 'abon'
  and p.visits_count = 4;

update public.prices p
set amount_uah = 3600
from public.lesson_types lt
where p.lesson_type_id = lt.id
  and lt.slug in ('training', 'contemporary')
  and p.price_kind = 'abon'
  and p.visits_count = 8;

update public.prices p
set amount_uah = 4800
from public.lesson_types lt
where p.lesson_type_id = lt.id
  and lt.slug in ('training', 'contemporary')
  and p.price_kind = 'abon'
  and p.visits_count = 12;

update public.prices p
set amount_uah = 6000
from public.lesson_types lt
where p.lesson_type_id = lt.id
  and lt.slug in ('training', 'contemporary')
  and p.price_kind = 'abon'
  and p.visits_count is null;

update public.prices
set amount_uah = 300,
    visits_count = 1
where price_kind = 'online';

insert into public.prices (lesson_type_id, price_kind, visits_count, amount_uah)
select lt.id, 'single', 1, 550
from public.lesson_types lt
where lt.slug = 'training'
  and not exists (
    select 1 from public.prices p
    where p.lesson_type_id = lt.id and p.price_kind = 'single'
  );

insert into public.prices (lesson_type_id, price_kind, visits_count, amount_uah)
select lt.id, 'single', 1, 650
from public.lesson_types lt
where lt.slug = 'contemporary'
  and not exists (
    select 1 from public.prices p
    where p.lesson_type_id = lt.id and p.price_kind = 'single'
  );

insert into public.prices (lesson_type_id, price_kind, visits_count, amount_uah)
select lt.id, 'abon', pkg.visits_count, pkg.amount_uah
from public.lesson_types lt
cross join (
  values
    (4, 2000),
    (8, 3600),
    (12, 4800)
) as pkg(visits_count, amount_uah)
where lt.slug in ('training', 'contemporary')
  and not exists (
    select 1 from public.prices p
    where p.lesson_type_id = lt.id
      and p.price_kind = 'abon'
      and p.visits_count = pkg.visits_count
  );

insert into public.prices (lesson_type_id, price_kind, visits_count, amount_uah)
select lt.id, 'abon', null, 6000
from public.lesson_types lt
where lt.slug in ('training', 'contemporary')
  and not exists (
    select 1 from public.prices p
    where p.lesson_type_id = lt.id
      and p.price_kind = 'abon'
      and p.visits_count is null
  );

insert into public.prices (lesson_type_id, price_kind, visits_count, amount_uah)
select lt.id, 'online', 1, 300
from public.lesson_types lt
where lt.slug = 'training'
  and not exists (
    select 1 from public.prices p
    where p.price_kind = 'online'
  );
