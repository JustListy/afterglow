begin;

create schema afterglow_private;
revoke all on schema afterglow_private from public, anon, authenticated;

create function afterglow_private.valid_username(value text) returns boolean
language sql immutable set search_path = '' as $$
  select value ~ '^[a-z0-9_-]{3,24}$' and value not in
    ('admin','settings','profile','api','login','logout','register','discover','afterglow','home','editor','music','account','onboarding','search','support','help','auth','public','storage')
$$;

create function afterglow_private.https_url(value text) returns boolean
language sql immutable set search_path = '' as $$
  select char_length(value) <= 600 and value ~* '^https://[a-z0-9][a-z0-9.:-]*([/?#][^[:space:]\\]*)?$'
$$;

create function afterglow_private.image_path(owner uuid, value text) returns boolean
language sql immutable set search_path = '' as $$
  select value ~ ('^' || coalesce(owner::text,'[a-f0-9-]{36}') || '/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}[.](webp|png|jpeg)$')
$$;

create table afterglow_private.accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  telegram_id bigint not null unique check (telegram_id > 0),
  media_directory uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleting_at timestamptz
);
create table afterglow_private.telegram_redemptions (
  hash text primary key check (hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null
);
create index telegram_redemptions_expiry on afterglow_private.telegram_redemptions (expires_at);
create table afterglow_private.telegram_rate (
  telegram_id bigint not null,
  minute bigint not null,
  hits integer not null,
  primary key (telegram_id, minute)
);
create index telegram_rate_minute on afterglow_private.telegram_rate (minute);

create table public.profiles (
  id uuid primary key references afterglow_private.accounts(user_id) on delete cascade,
  username text not null unique check (afterglow_private.valid_username(username)),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 40),
  bio text not null default '' check (char_length(bio) <= 240),
  mood text not null default 'Ночной вайб' check (mood in ('Ночной вайб','Вдохновение','Спокойствие','Ностальгия','На подъёме')),
  avatar_path text check (afterglow_private.image_path(null, avatar_path)),
  cover_path text check (afterglow_private.image_path(null, cover_path)),
  is_public boolean not null default false,
  was_public boolean not null default false,
  revision integer not null default 1 check (revision > 0),
  imported_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index afterglow_public_usernames on public.profiles (username text_pattern_ops) where is_public;

create table public.profile_settings (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  theme text not null check (theme in ('Midnight','Void','Nostalgia','Phantom')),
  accent_color text check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  background_color text check (background_color ~ '^#[0-9A-Fa-f]{6}$'),
  background_image_path text check (afterglow_private.image_path(null, background_image_path)),
  visible_blocks jsonb not null check (jsonb_typeof(visible_blocks) = 'object'
    and visible_blocks ?& array['track','album','artist']
    and jsonb_typeof(visible_blocks->'track') = 'boolean'
    and jsonb_typeof(visible_blocks->'album') = 'boolean'
    and jsonb_typeof(visible_blocks->'artist') = 'boolean'
    and visible_blocks - array['track','album','artist'] = '{}'::jsonb),
  updated_at timestamptz not null default now()
);
create table public.music_items (
  user_id uuid not null references public.profiles(id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,100}$'),
  type text not null check (type in ('track','album','artist')),
  title text not null check (char_length(btrim(title)) between 1 and 90),
  artist text check (char_length(artist) <= 90),
  artwork_path text check (afterglow_private.image_path(null, artwork_path)),
  external_url text check (afterglow_private.https_url(external_url)),
  position smallint not null check (position between 0 and 119),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id,id),
  unique (user_id,id,type)
);
create index afterglow_music_order on public.music_items (user_id, position, id);
create table public.featured_tracks (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  music_item_id text not null,
  item_type text generated always as ('track'::text) stored,
  updated_at timestamptz not null default now(),
  foreign key (user_id,music_item_id,item_type) references public.music_items(user_id,id,type) on delete cascade
);
create table public.social_links (
  user_id uuid not null references public.profiles(id) on delete cascade,
  id text not null check (id ~ '^[A-Za-z0-9_-]{1,100}$'),
  label text not null check (char_length(btrim(label)) between 1 and 32),
  url text not null check (afterglow_private.https_url(url)),
  position smallint not null check (position between 0 and 9),
  primary key (user_id,id)
);

alter table afterglow_private.accounts enable row level security;
alter table afterglow_private.telegram_redemptions enable row level security;
alter table afterglow_private.telegram_rate enable row level security;
alter table public.profiles enable row level security;
alter table public.profile_settings enable row level security;
alter table public.music_items enable row level security;
alter table public.featured_tracks enable row level security;
alter table public.social_links enable row level security;
revoke all on all tables in schema afterglow_private from public, anon, authenticated;
revoke all on public.profiles, public.profile_settings, public.music_items, public.featured_tracks, public.social_links from public, anon, authenticated;

-- Raw records remain inaccessible. Access is mediated by functions that use auth.uid()
-- for writes and project only the fields and blocks permitted on a public page.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('afterglow-images', 'afterglow-images', false, 5242880, array['image/webp','image/png','image/jpeg']);

-- Own files can be removed only through the verified service and read through short-lived URLs.
-- Bucket-specific restrictive policies also prevent unrelated permissive Storage policies
-- in a reused project from granting direct access to this bucket.
create policy afterglow_images_read on storage.objects as restrictive for select to anon, authenticated
  using (bucket_id <> 'afterglow-images');
create policy afterglow_images_insert on storage.objects as restrictive for insert to anon, authenticated
  with check (bucket_id <> 'afterglow-images');
create policy afterglow_images_update on storage.objects as restrictive for update to anon, authenticated
  using (bucket_id <> 'afterglow-images') with check (bucket_id <> 'afterglow-images');
create policy afterglow_images_delete on storage.objects as restrictive for delete to anon, authenticated
  using (bucket_id <> 'afterglow-images');

commit;
