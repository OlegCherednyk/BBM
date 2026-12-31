-- New public prices go live immediately. Existing subscriptions keep their stored amounts and legacy rules.
-- Public site and admin read public.prices.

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
      and pg_get_constraintdef(c.oid) ilike '%price_kind%'
  loop
    execute format('alter table public.prices drop constraint %I', constraint_name);
  end loop;
end $$;

alter table public.prices drop constraint if exists prices_price_kind_check;
alter table public.prices
  add constraint prices_price_kind_check
  check (price_kind in ('single', 'abon', 'online'));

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
set amount_uah = 3600
from public.lesson_types lt
where p.lesson_type_id = lt.id
  and lt.slug in ('training', 'contemporary')
  and p.price_kind = 'abon'
  and p.visits_count = 8;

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
      and p.amount_uah = 6000
  );

insert into public.prices (lesson_type_id, price_kind, visits_count, amount_uah)
select lt.id, 'online', 1, 300
from public.lesson_types lt
where lt.slug = 'training'
  and not exists (
    select 1 from public.prices p
    where p.price_kind = 'online'
  );
