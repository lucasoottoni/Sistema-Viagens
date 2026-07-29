create type public.shopping_item_status as enum (
  'idea',
  'researching',
  'ready',
  'purchased',
  'skipped'
);

create type public.shopping_item_priority as enum ('low', 'medium', 'high', 'essential');
create type public.shopping_source_type as enum ('online', 'physical');

create table public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(trim(title)) between 2 and 120),
  notes text check (notes is null or char_length(notes) <= 2000),
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index shopping_lists_trip_order_idx
on public.shopping_lists (trip_id, position, created_at);

create table public.shopping_items (
  id uuid primary key default gen_random_uuid(),
  list_id uuid not null references public.shopping_lists(id) on delete cascade,
  created_by uuid not null references public.profiles(id) on delete restrict,
  title text not null check (char_length(trim(title)) between 2 and 180),
  description text check (description is null or char_length(description) <= 4000),
  category text not null default 'other' check (char_length(category) between 2 and 40),
  status public.shopping_item_status not null default 'idea',
  priority public.shopping_item_priority not null default 'medium',
  quantity numeric(10, 2) not null default 1 check (quantity > 0),
  brand text check (brand is null or char_length(brand) <= 120),
  model text check (model is null or char_length(model) <= 120),
  size text check (size is null or char_length(size) <= 80),
  color text check (color is null or char_length(color) <= 80),
  sku text check (sku is null or char_length(sku) <= 120),
  recipient text check (recipient is null or char_length(recipient) <= 120),
  target_price_cents bigint check (target_price_cents is null or target_price_cents >= 0),
  actual_price_cents bigint check (actual_price_cents is null or actual_price_cents >= 0),
  currency char(3) not null default 'BRL',
  practical_notes text check (practical_notes is null or char_length(practical_notes) <= 3000),
  purchased_at timestamptz,
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shopping_items_purchase_state check (
    status <> 'purchased' or purchased_at is not null
  )
);

create index shopping_items_list_order_idx
on public.shopping_items (list_id, status, priority, position, created_at);

create table public.shopping_item_sources (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.shopping_items(id) on delete cascade,
  source_type public.shopping_source_type not null,
  is_preferred boolean not null default false,
  store_name text check (store_name is null or char_length(store_name) <= 160),
  product_url text check (product_url is null or char_length(product_url) <= 2000),
  city_name text check (city_name is null or char_length(city_name) <= 120),
  address text check (address is null or char_length(address) <= 500),
  map_url text check (map_url is null or char_length(map_url) <= 2000),
  opening_hours text check (opening_hours is null or char_length(opening_hours) <= 1000),
  observed_price_cents bigint check (observed_price_cents is null or observed_price_cents >= 0),
  currency char(3) not null default 'BRL',
  availability text check (availability is null or char_length(availability) <= 300),
  visit_on date,
  delivery_destination text check (delivery_destination is null or char_length(delivery_destination) <= 300),
  accepts_packages_confirmed boolean,
  acceptance_from date,
  deliver_by date,
  estimated_delivery_days integer check (
    estimated_delivery_days is null or estimated_delivery_days between 0 and 365
  ),
  buffer_days integer not null default 2 check (buffer_days between 0 and 60),
  purchase_by date generated always as (
    case
      when deliver_by is not null and estimated_delivery_days is not null
      then deliver_by - (estimated_delivery_days + buffer_days)
      else null
    end
  ) stored,
  reminder_on date,
  tracking_code text check (tracking_code is null or char_length(tracking_code) <= 200),
  tracking_url text check (tracking_url is null or char_length(tracking_url) <= 2000),
  notes text check (notes is null or char_length(notes) <= 2000),
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shopping_sources_valid_product_url check (
    product_url is null or product_url ~* '^https?://'
  ),
  constraint shopping_sources_valid_map_url check (
    map_url is null or map_url ~* '^https?://'
  ),
  constraint shopping_sources_valid_tracking_url check (
    tracking_url is null or tracking_url ~* '^https?://'
  ),
  constraint shopping_sources_acceptance_window check (
    acceptance_from is null or deliver_by is null or deliver_by >= acceptance_from
  ),
  constraint shopping_sources_online_fields check (
    source_type = 'online'
    or (
      delivery_destination is null
      and accepts_packages_confirmed is null
      and acceptance_from is null
      and deliver_by is null
      and estimated_delivery_days is null
      and reminder_on is null
      and tracking_code is null
      and tracking_url is null
    )
  )
);

create index shopping_item_sources_item_order_idx
on public.shopping_item_sources (item_id, is_preferred desc, position, created_at);

create unique index shopping_item_one_preferred_source_idx
on public.shopping_item_sources (item_id)
where is_preferred;

create table public.shopping_item_images (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.shopping_items(id) on delete cascade,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 255),
  content_type text not null check (content_type in ('image/webp', 'image/jpeg', 'image/png')),
  size_bytes bigint not null check (size_bytes between 1 and 2097152),
  width integer check (width is null or width between 1 and 4000),
  height integer check (height is null or height between 1 and 4000),
  is_primary boolean not null default false,
  position integer not null default 0 check (position between 0 and 5),
  created_at timestamptz not null default now(),
  constraint shopping_images_path_matches_item check (
    split_part(storage_path, '/', 2) = item_id::text
  )
);

create index shopping_item_images_item_order_idx
on public.shopping_item_images (item_id, is_primary desc, position, created_at);

create unique index shopping_item_one_primary_image_idx
on public.shopping_item_images (item_id)
where is_primary;

create function public.shopping_list_trip_id(requested_list_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select trip_id from public.shopping_lists where id = requested_list_id;
$$;

create function public.shopping_item_trip_id(requested_item_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select shopping_lists.trip_id
  from public.shopping_items
  join public.shopping_lists on shopping_lists.id = shopping_items.list_id
  where shopping_items.id = requested_item_id;
$$;

create function public.shopping_item_from_source(requested_source_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select item_id from public.shopping_item_sources where id = requested_source_id;
$$;

create function public.shopping_item_trip_id_from_text(requested_item_id text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select shopping_lists.trip_id
  from public.shopping_items
  join public.shopping_lists on shopping_lists.id = shopping_items.list_id
  where shopping_items.id::text = requested_item_id;
$$;

create function public.touch_shopping_row()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create function public.protect_shopping_list_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.trip_id := old.trip_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  return new;
end;
$$;

create function public.protect_shopping_item_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.list_id := old.list_id;
  new.created_by := old.created_by;
  new.created_at := old.created_at;
  return new;
end;
$$;

create function public.protect_shopping_source_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.item_id := old.item_id;
  new.created_at := old.created_at;
  return new;
end;
$$;

create trigger protect_shopping_lists
before update on public.shopping_lists
for each row execute procedure public.protect_shopping_list_update();

create trigger protect_shopping_items
before update on public.shopping_items
for each row execute procedure public.protect_shopping_item_update();

create trigger protect_shopping_sources
before update on public.shopping_item_sources
for each row execute procedure public.protect_shopping_source_update();

create trigger touch_shopping_lists
before update on public.shopping_lists
for each row execute procedure public.touch_shopping_row();

create trigger touch_shopping_items
before update on public.shopping_items
for each row execute procedure public.touch_shopping_row();

create trigger touch_shopping_sources
before update on public.shopping_item_sources
for each row execute procedure public.touch_shopping_row();

alter table public.shopping_lists enable row level security;
alter table public.shopping_items enable row level security;
alter table public.shopping_item_sources enable row level security;
alter table public.shopping_item_images enable row level security;

create policy "members read shopping lists"
on public.shopping_lists for select to authenticated
using (public.is_trip_member(trip_id));

create policy "editors create shopping lists"
on public.shopping_lists for insert to authenticated
with check (created_by = auth.uid() and public.can_edit_trip(trip_id));

create policy "editors update shopping lists"
on public.shopping_lists for update to authenticated
using (public.can_edit_trip(trip_id))
with check (public.can_edit_trip(trip_id));

create policy "editors delete shopping lists"
on public.shopping_lists for delete to authenticated
using (public.can_edit_trip(trip_id));

create policy "members read shopping items"
on public.shopping_items for select to authenticated
using (public.is_trip_member(public.shopping_list_trip_id(list_id)));

create policy "editors create shopping items"
on public.shopping_items for insert to authenticated
with check (
  created_by = auth.uid()
  and public.can_edit_trip(public.shopping_list_trip_id(list_id))
);

create policy "editors update shopping items"
on public.shopping_items for update to authenticated
using (public.can_edit_trip(public.shopping_list_trip_id(list_id)))
with check (public.can_edit_trip(public.shopping_list_trip_id(list_id)));

create policy "editors delete shopping items"
on public.shopping_items for delete to authenticated
using (public.can_edit_trip(public.shopping_list_trip_id(list_id)));

create policy "members read shopping sources"
on public.shopping_item_sources for select to authenticated
using (public.is_trip_member(public.shopping_item_trip_id(item_id)));

create policy "editors manage shopping sources"
on public.shopping_item_sources for all to authenticated
using (public.can_edit_trip(public.shopping_item_trip_id(item_id)))
with check (public.can_edit_trip(public.shopping_item_trip_id(item_id)));

create policy "members read shopping images"
on public.shopping_item_images for select to authenticated
using (public.is_trip_member(public.shopping_item_trip_id(item_id)));

create policy "editors manage shopping images"
on public.shopping_item_images for all to authenticated
using (public.can_edit_trip(public.shopping_item_trip_id(item_id)))
with check (public.can_edit_trip(public.shopping_item_trip_id(item_id)));

revoke all on public.shopping_lists from anon;
revoke all on public.shopping_items from anon;
revoke all on public.shopping_item_sources from anon;
revoke all on public.shopping_item_images from anon;
grant select, insert, update, delete on public.shopping_lists to authenticated;
grant select, insert, update, delete on public.shopping_items to authenticated;
grant select, insert, update, delete on public.shopping_item_sources to authenticated;
grant select, insert, update, delete on public.shopping_item_images to authenticated;

revoke all on function public.shopping_list_trip_id(uuid) from public;
revoke all on function public.shopping_item_trip_id(uuid) from public;
revoke all on function public.shopping_item_from_source(uuid) from public;
revoke all on function public.shopping_item_trip_id_from_text(text) from public;
revoke all on function public.touch_shopping_row() from public;
revoke all on function public.protect_shopping_list_update() from public;
revoke all on function public.protect_shopping_item_update() from public;
revoke all on function public.protect_shopping_source_update() from public;
grant execute on function public.shopping_list_trip_id(uuid) to authenticated;
grant execute on function public.shopping_item_trip_id(uuid) to authenticated;
grant execute on function public.shopping_item_from_source(uuid) to authenticated;
grant execute on function public.shopping_item_trip_id_from_text(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'shopping-images',
  'shopping-images',
  false,
  2097152,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "members download shopping images"
on storage.objects for select to authenticated
using (
  bucket_id = 'shopping-images'
  and public.is_trip_member(public.shopping_item_trip_id_from_text(split_part(name, '/', 2)))
);

create policy "editors upload shopping images"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'shopping-images'
  and split_part(name, '/', 3) = auth.uid()::text
  and public.can_edit_trip(public.shopping_item_trip_id_from_text(split_part(name, '/', 2)))
);

create policy "editors delete shopping images"
on storage.objects for delete to authenticated
using (
  bucket_id = 'shopping-images'
  and public.can_edit_trip(public.shopping_item_trip_id_from_text(split_part(name, '/', 2)))
);
