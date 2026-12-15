begin;

create or replace function afterglow_private.document(owner uuid, visitor boolean) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'name',p.display_name, 'handle',p.username, 'bio',p.bio, 'mood',p.mood,
    'avatarId',p.avatar_path,'coverId',p.cover_path,'backgroundId',s.background_image_path,
    'theme',jsonb_build_object('name',s.theme,'accent',s.accent_color,'background',s.background_color),
    'visibility',s.visible_blocks,
    'trackOfDay',case when not visitor or (s.visible_blocks->>'track')::boolean then f.music_item_id end,
    'music',coalesce((
      select jsonb_agg(jsonb_build_object('id',m.id,'kind',m.type,'title',m.title,'artist',m.artist,
        'url',m.external_url,'imageId',m.artwork_path,'catalog',case when c.id is not null then afterglow_private.music_object(c) end) order by m.position,m.id)
      from public.music_items m left join public.music_catalog c on c.id=m.catalog_id where m.user_id=p.id
        and (not visitor or (s.visible_blocks->>m.type)::boolean)
    ),'[]'::jsonb),
    'socials',coalesce((
      select jsonb_agg(jsonb_build_object('id',l.id,'label',l.label,'url',l.url) order by l.position,l.id)
      from public.social_links l where l.user_id=p.id
    ),'[]'::jsonb)
  ))
  from public.profiles p join public.profile_settings s on s.user_id=p.id
  join afterglow_private.accounts a on a.user_id=p.id and a.deleting_at is null
  left join public.featured_tracks f on f.user_id=p.id
  where p.id=owner and (not visitor or p.is_public)
$$;

create or replace function public.afterglow_save_profile(payload jsonb, expected_revision integer, make_public boolean, import_local boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  owner uuid := auth.uid();
  existing public.profiles%rowtype;
  handle text := lower(btrim(payload->>'handle'));
begin
  perform 1 from afterglow_private.accounts a where a.user_id=owner and a.deleting_at is null for update;
  if not found then raise exception using message='account_required',errcode='42501'; end if;
  select * into existing from public.profiles p where p.id=owner;
  if import_local and existing.imported_at is not null then
    raise exception using message='already_imported',errcode='22023';
  end if;
  if coalesce(existing.revision,0) is distinct from expected_revision then
    raise exception using message='revision_conflict',errcode='40001';
  end if;
  if handle is null or not afterglow_private.valid_username(handle)
      or jsonb_typeof(payload->'music') is distinct from 'array'
      or jsonb_typeof(payload->'socials') is distinct from 'array'
      or jsonb_array_length(payload->'music')>120 or jsonb_array_length(payload->'socials')>10
      or make_public is null or import_local is null then
    raise exception using message='invalid_profile',errcode='22023';
  end if;
  -- Old imported entries may lack artist or link. Validate new or changed manual tracks.
  if not import_local and exists (
    select 1 from jsonb_array_elements(payload->'music') entry
    where entry->>'kind'='track' and entry#>>'{catalog,id}' is null
      and (coalesce(btrim(entry->>'artist'),'')='' or afterglow_private.https_url(entry->>'url') is distinct from true)
      and not exists (
        select 1 from public.music_items m where m.user_id=owner and m.id=entry->>'id'
          and m.type='track' and m.catalog_id is null and m.title=btrim(entry->>'title')
          and m.artist is not distinct from entry->>'artist' and m.external_url is not distinct from entry->>'url'
      )
  ) then
    raise exception using message='invalid_track',errcode='22023';
  end if;
  -- Reject client-supplied foreign paths before changing any records.
  insert into public.profiles (id,username,display_name,bio,mood,avatar_path,cover_path,is_public,was_public,imported_at)
    values (owner,handle,btrim(payload->>'name'),payload->>'bio',payload->>'mood',
      afterglow_private.require_image(owner,payload->>'avatarId',2097152),
      afterglow_private.require_image(owner,payload->>'coverId',5242880),
      make_public,make_public,case when import_local then now() end)
    on conflict (id) do update set username=excluded.username,display_name=excluded.display_name,bio=excluded.bio,
      mood=excluded.mood,avatar_path=excluded.avatar_path,cover_path=excluded.cover_path,is_public=excluded.is_public,
      was_public=public.profiles.was_public or excluded.is_public, revision=public.profiles.revision+1,
      imported_at=coalesce(public.profiles.imported_at,excluded.imported_at), updated_at=now();
  insert into public.profile_settings (user_id,theme,accent_color,background_color,background_image_path,visible_blocks)
    values (owner,payload#>>'{theme,name}',payload#>>'{theme,accent}',payload#>>'{theme,background}',
      afterglow_private.require_image(owner,payload->>'backgroundId',5242880),payload->'visibility')
    on conflict (user_id) do update set theme=excluded.theme,accent_color=excluded.accent_color,
      background_color=excluded.background_color,background_image_path=excluded.background_image_path,
      visible_blocks=excluded.visible_blocks,updated_at=now();

  delete from public.featured_tracks where user_id=owner;
  delete from public.music_items m where m.user_id=owner
    and not exists(select 1 from jsonb_array_elements(payload->'music') entry where entry->>'id'=m.id);
  insert into public.music_items (user_id,id,type,title,artist,artwork_path,external_url,position,catalog_id)
    select owner,entry->>'id',entry->>'kind',btrim(entry->>'title'),entry->>'artist',
      afterglow_private.require_image(owner,entry->>'imageId',2097152),entry->>'url',(pos-1)::smallint,(entry#>>'{catalog,id}')::uuid
    from jsonb_array_elements(payload->'music') with ordinality items(entry,pos)
    on conflict (user_id,id) do update set type=excluded.type,title=excluded.title,artist=excluded.artist,
      artwork_path=excluded.artwork_path,external_url=excluded.external_url,position=excluded.position,catalog_id=excluded.catalog_id,updated_at=now();
  if payload->>'trackOfDay' is not null then
    insert into public.featured_tracks(user_id,music_item_id) values(owner,payload->>'trackOfDay');
  end if;

  delete from public.social_links where user_id=owner;
  insert into public.social_links(user_id,id,label,url,position)
    select owner,entry->>'id',btrim(entry->>'label'),entry->>'url',(pos-1)::smallint
    from jsonb_array_elements(payload->'socials') with ordinality items(entry,pos);
  return public.afterglow_my_profile();
exception when unique_violation then
  if exists(select 1 from public.profiles p where p.username=handle and p.id<>owner) then
    raise exception using message='username_taken',errcode='23505';
  end if;
  if sqlerrm like '%afterglow_collection_catalog%' then
    raise exception using message='duplicate_music',errcode='23505';
  end if;
  raise;
end
$$;

commit;
