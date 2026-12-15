begin;

create table public.music_catalog (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('itunes','manual')),
  external_id text not null,
  type text not null check (type in ('track','artist','album')),
  owner_id uuid references public.profiles(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  artist_name text check (char_length(btrim(artist_name)) between 1 and 100),
  album_name text check (char_length(album_name) <= 200),
  external_url text not null check (external_url ~ '^https://[^[:space:]@/]+([/?#][^[:space:]]*)?$' and length(external_url)<=2048),
  duration_ms integer check (duration_ms between 1 and 86400000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((provider='itunes' and external_id ~ '^[0-9]{1,18}$' and owner_id is null)
      or (provider='manual' and type='track' and owner_id is not null and artist_name is not null)),
  unique(provider,type,external_id),
  unique(id,type)
);

create table public.posts (
  id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  content text not null default '' check (char_length(content)<=2000),
  image_path text,
  track_id uuid not null,
  track_type text generated always as ('track') stored,
  visibility text not null check (visibility in ('public','private')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  foreign key(track_id,track_type) references public.music_catalog(id,type) on delete cascade,
  check (content ~ '[^[:space:]]' or image_path is not null),
  check (image_path is null or image_path ~ ('^'||user_id::text||'/'||id::text||'/[0-9a-f-]{36}[.](jpeg|png|webp)$'))
);

create index afterglow_wall_order on public.posts(user_id,created_at desc,id desc);
create unique index afterglow_post_image on public.posts(image_path) where image_path is not null;
alter table public.music_items add column catalog_id uuid;
alter table public.music_items add foreign key (catalog_id,type) references public.music_catalog(id,type);
create unique index afterglow_collection_catalog on public.music_items(user_id,catalog_id) where catalog_id is not null;

alter table public.posts enable row level security;
alter table public.music_catalog enable row level security;
revoke all on public.posts, public.music_catalog from public, anon, authenticated, service_role;
grant select on public.posts to service_role;
grant select, insert, update on public.music_catalog to service_role;

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('afterglow-moments','afterglow-moments',false,5242880,array['image/jpeg','image/png','image/webp']);

create policy afterglow_moments_read on storage.objects as restrictive for select to anon, authenticated using (bucket_id <> 'afterglow-moments');
create policy afterglow_moments_insert on storage.objects as restrictive for insert to anon, authenticated with check (bucket_id <> 'afterglow-moments');
create policy afterglow_moments_update on storage.objects as restrictive for update to anon, authenticated
  using (bucket_id <> 'afterglow-moments') with check (bucket_id <> 'afterglow-moments');
create policy afterglow_moments_delete on storage.objects as restrictive for delete to anon, authenticated using (bucket_id <> 'afterglow-moments');

create table afterglow_private.moment_rate (
  owner uuid not null references public.profiles(id) on delete cascade,
  minute bigint not null,
  hits integer not null,
  primary key(owner,minute)
);
create table afterglow_private.music_rate (
  scope text not null,
  minute bigint not null,
  hits integer not null,
  primary key(scope,minute)
);
create table afterglow_private.moment_garbage (
  path text primary key,
  queued_at timestamptz not null default now()
);
alter table afterglow_private.moment_rate enable row level security;
alter table afterglow_private.music_rate enable row level security;
alter table afterglow_private.moment_garbage enable row level security;

create function public.afterglow_music_quota(owner uuid, request_type text) returns boolean
language plpgsql security definer set search_path='' as $$
declare
  slot bigint := floor(extract(epoch from now())/60);
  attempts integer;
begin
  if request_type not in ('search','lookup','portrait') then return false; end if;
  if owner is not null and not exists(select 1 from afterglow_private.accounts a where a.user_id=owner and a.deleting_at is null) then
    return false;
  end if;
  delete from afterglow_private.music_rate where minute<slot-2;
  insert into afterglow_private.music_rate values(coalesce(owner::text,'visitor')||':'||request_type,slot,1)
    on conflict(scope,minute) do update set hits=least(afterglow_private.music_rate.hits+1,1000)
    returning hits into attempts;
  if attempts > (case when owner is null then 8 else 12 end) then return false; end if;
  perform pg_advisory_xact_lock(231593037);
  if (select coalesce(sum(hits),0)>=20 from afterglow_private.music_rate where scope='total' and minute>=slot-1) then
    return false;
  end if;
  insert into afterglow_private.music_rate values('total',slot,1)
    on conflict(scope,minute) do update set hits=least(afterglow_private.music_rate.hits+1,1000)
    returning hits into attempts;
  return true;
end
$$;

create function afterglow_private.music_object(item public.music_catalog) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_strip_nulls(jsonb_build_object('id',item.id,'provider',item.provider,'externalId',item.external_id,
    'kind',item.type,'title',item.title,'artist',item.artist_name,'album',item.album_name,'url',item.external_url,
    'durationMs',item.duration_ms))
$$;

create function afterglow_private.collection_music_guard() returns trigger
language plpgsql set search_path='' as $$
declare item public.music_catalog%rowtype;
begin
  if new.catalog_id is null then return new; end if;
  select * into item from public.music_catalog where id=new.catalog_id and type=new.type and provider='itunes';
  if not found then raise exception using message='invalid_catalog_item',errcode='22023'; end if;
  new.title := item.title;
  new.artist := item.artist_name;
  new.external_url := item.external_url;
  new.artwork_path := null;
  return new;
end
$$;
create trigger afterglow_collection_music_guard before insert or update on public.music_items
for each row execute function afterglow_private.collection_music_guard();

create function afterglow_private.wall_item(post public.posts) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_strip_nulls(jsonb_build_object('id',post.id,'content',post.content,'visibility',post.visibility,
    'hasImage',post.image_path is not null,'createdAt',post.created_at,'updatedAt',post.updated_at,
    'owned',coalesce(post.user_id=(select auth.uid()),false),'track',afterglow_private.music_object(m),
    'author',jsonb_build_object('name',p.display_name,'handle',p.username,'hasAvatar',p.avatar_path is not null,
      'theme',jsonb_build_object('name',s.theme,'accent',s.accent_color,'background',s.background_color))))
  from public.music_catalog m join public.profiles p on p.id=post.user_id
    join public.profile_settings s on s.user_id=p.id where m.id=post.track_id
$$;

create function afterglow_private.can_read_moment(owner uuid, visibility text, viewer uuid) returns boolean
language sql stable set search_path='' as $$
  select exists(select 1 from public.profiles p join afterglow_private.accounts a on p.id=a.user_id
    where p.id=owner and a.deleting_at is null and (viewer=p.id or (p.is_public and visibility='public')))
$$;

create function public.afterglow_wall(profile_handle text, before_time timestamptz default null, before_id uuid default null)
returns jsonb language sql stable security definer set search_path='' as $$
  select coalesce(jsonb_agg(afterglow_private.wall_item(item.post) order by item.created_at desc,item.id desc),'[]'::jsonb)
  from (
    select post,post.created_at,post.id from public.posts post join public.profiles p on p.id=post.user_id
    where ((profile_handle is null and p.id=(select auth.uid())) or p.username=lower(profile_handle))
      and afterglow_private.can_read_moment(post.user_id,post.visibility,(select auth.uid()))
      and (before_time is null or (post.created_at,post.id)<(before_time,before_id))
    order by post.created_at desc,post.id desc limit 12
  ) item
$$;

create function public.afterglow_moment(post_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select afterglow_private.wall_item(p) from public.posts p where p.id=post_id
    and afterglow_private.can_read_moment(p.user_id,p.visibility,(select auth.uid()))
$$;

create function public.afterglow_moment_images(viewer uuid, post_ids uuid[])
returns table(id uuid, photo text, avatar text)
language sql stable security definer set search_path='' as $$
  select post.id,post.image_path,p.avatar_path from public.posts post join public.profiles p on post.user_id=p.id
  where cardinality(post_ids)<=12 and post.id=any(post_ids)
    and afterglow_private.can_read_moment(post.user_id,post.visibility,viewer)
$$;

create function public.afterglow_moment_write(
  owner uuid, post_id uuid, operation text, body text, visibility_value text, catalog uuid,
  manual jsonb, photo text, expected_at timestamptz
) returns void
language plpgsql security definer set search_path='' as $$
declare
  previous public.posts%rowtype;
  chosen uuid := catalog;
  slot bigint := floor(extract(epoch from now())/60);
  attempts integer;
  changed_at timestamptz;
begin
  perform 1 from afterglow_private.accounts a join public.profiles p on p.id=a.user_id
    where a.user_id=owner and a.deleting_at is null for update of a;
  if not found then raise exception using message='account_unavailable',errcode='42501'; end if;
  select * into previous from public.posts p where p.id=post_id and p.user_id=owner;
  if operation in ('update','delete') and (previous.id is null or expected_at is distinct from previous.updated_at) then
    raise exception using message='moment_conflict',errcode='40001';
  end if;
  if operation='delete' then
    delete from public.posts where id=post_id and user_id=owner;
  elsif operation in ('create','update') then
    if operation='create' then
      delete from afterglow_private.moment_rate where minute<slot-2;
      insert into afterglow_private.moment_rate values(owner,slot,1)
        on conflict on constraint moment_rate_pkey do update set hits=afterglow_private.moment_rate.hits+1
        returning hits into attempts;
      if attempts>4 then raise exception using message='moment_rate',errcode='22023'; end if;
    end if;
    if photo is not null and (photo is distinct from previous.image_path or operation='create') then
      if not exists(select 1 from storage.objects o where o.bucket_id='afterglow-moments' and o.name=photo
          and (o.metadata->>'size')::bigint between 1 and 5242880)
          or exists(select 1 from afterglow_private.moment_garbage g where g.path=photo) then
        raise exception using message='image_unavailable',errcode='22023';
      end if;
    end if;
    if chosen is not null and manual is not null then
      raise exception using message='invalid_track',errcode='22023';
    end if;
    if chosen is null and manual is not null then
      if manual->>'url' is null or position(chr(92) in manual->>'url')>0 then
        raise exception using message='invalid_track',errcode='22023';
      end if;
      insert into public.music_catalog(provider,external_id,type,owner_id,title,artist_name,external_url)
        values('manual',gen_random_uuid()::text,'track',owner,btrim(manual->>'title'),btrim(manual->>'artist'),manual->>'url')
        returning id into chosen;
    end if;
    if chosen is null or not exists(select 1 from public.music_catalog m where m.id=chosen and m.type='track'
        and (m.provider='itunes' or (m.owner_id=owner and chosen=previous.track_id))) then
      if chosen is null or manual is null or not exists(select 1 from public.music_catalog m
          where m.id=chosen and m.type='track' and m.owner_id=owner and m.provider='manual' and catalog is null) then
        raise exception using message='invalid_track',errcode='22023';
      end if;
    end if;
    changed_at := clock_timestamp();
    if operation='create' then
      insert into public.posts(id,user_id,content,image_path,track_id,visibility,created_at,updated_at)
        values(post_id,owner,btrim(body),photo,chosen,visibility_value,changed_at,changed_at);
    else
      update public.posts set content=btrim(body),image_path=photo,track_id=chosen,visibility=visibility_value,
        updated_at=changed_at where id=post_id and user_id=owner;
    end if;
  else
    raise exception using message='invalid_operation',errcode='22023';
  end if;
  if previous.image_path is not null and (operation='delete' or previous.image_path is distinct from photo) then
    insert into afterglow_private.moment_garbage(path) values(previous.image_path) on conflict do nothing;
  end if;
  if previous.track_id is not null and (operation='delete' or previous.track_id is distinct from chosen) then
    delete from public.music_catalog m where m.id=previous.track_id and m.provider='manual' and m.owner_id=owner
      and not exists(select 1 from public.posts p where p.track_id=m.id);
  end if;
end
$$;

create function public.afterglow_moment_cleanup(owner uuid, candidate text default null) returns text[]
language plpgsql security definer set search_path='' as $$
begin
  -- Serialize with writes, including a write whose HTTP response was lost.
  perform 1 from afterglow_private.accounts a where a.user_id=owner for update;
  if candidate like owner::text||'/%' and not exists(select 1 from public.posts p where p.image_path=candidate) then
    insert into afterglow_private.moment_garbage(path) values(candidate) on conflict do nothing;
  end if;
  return array(select path from afterglow_private.moment_garbage where path like owner::text||'/%' order by queued_at limit 100);
end
$$;

create function public.afterglow_moment_cleaned(paths text[]) returns void
language sql security definer set search_path='' as $$
  delete from afterglow_private.moment_garbage where path=any(paths)
    and not exists(select 1 from storage.objects o where o.bucket_id='afterglow-moments' and o.name=path)
$$;

revoke all on function public.afterglow_wall(text,timestamptz,uuid),public.afterglow_moment(uuid)
  from public,anon,authenticated;
grant execute on function public.afterglow_wall(text,timestamptz,uuid),public.afterglow_moment(uuid) to anon,authenticated;
revoke all on function public.afterglow_music_quota(uuid,text),public.afterglow_moment_images(uuid,uuid[]),
  public.afterglow_moment_write(uuid,uuid,text,text,text,uuid,jsonb,text,timestamptz),
  public.afterglow_moment_cleanup(uuid,text),public.afterglow_moment_cleaned(text[]) from public,anon,authenticated;
grant execute on function public.afterglow_music_quota(uuid,text),public.afterglow_moment_images(uuid,uuid[]),
  public.afterglow_moment_write(uuid,uuid,text,text,text,uuid,jsonb,text,timestamptz),
  public.afterglow_moment_cleanup(uuid,text),public.afterglow_moment_cleaned(text[]) to service_role;

commit;
