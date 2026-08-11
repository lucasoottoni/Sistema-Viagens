-- Constrain shopping currencies to the app-supported set (BRL, USD).
-- Existing rows already default to BRL; unknown codes (if any) fall back to BRL.

update public.shopping_items
set currency = 'BRL'
where currency is null
   or upper(trim(currency)) not in ('BRL', 'USD');

update public.shopping_item_sources
set currency = 'BRL'
where currency is null
   or upper(trim(currency)) not in ('BRL', 'USD');

alter table public.shopping_items
  alter column currency set default 'BRL';

alter table public.shopping_item_sources
  alter column currency set default 'BRL';

alter table public.shopping_items
  drop constraint if exists shopping_items_currency_supported;

alter table public.shopping_items
  add constraint shopping_items_currency_supported
  check (currency in ('BRL', 'USD'));

alter table public.shopping_item_sources
  drop constraint if exists shopping_sources_currency_supported;

alter table public.shopping_item_sources
  add constraint shopping_sources_currency_supported
  check (currency in ('BRL', 'USD'));
