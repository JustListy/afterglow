begin;

create function afterglow_private.document(owner uuid, visitor boolean) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'name',p.display_name, 'handle',p.username, 'bio',p.bio, 'mood',p.mood,
    'avatarId',p.avatar_path,'coverId',p.cover_path,'backgroundId',s.background_image_path,
    'theme',jsonb_build_object('name',s.theme,'accent',s.accent_color,'background',s.background_color),
    'visibility',s.visible_blocks,
    'trackOfDay',case when not visitor or (s.visible_blocks->>'track')::boolean then f.music_item_id end,
    'music',coalesce((
      select jsonb_agg(jsonb_build_object('id',m.id,'kind',m.type,'title',m.title,'artist',m.artist,
        'url',m.external_url,'imageId',m.artwork_path) order by m.position,m.id)
      from public.music_items m where m.user_id=p.id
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

create function public.afterglow_my_profile() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when a.deleting_at is not null then jsonb_build_object('deleting',true)
    when p.id is not null then jsonb_build_object('profile',afterglow_private.document(p.id,false),
      'revision',p.revision,'isPublic',p.is_public,'imported',p.imported_at is not null,'createdAt',p.created_at)
    else null end
  from afterglow_private.accounts a left join public.profiles p on p.id=a.user_id
  where a.user_id=(select auth.uid())
$$;

create function public.afterglow_public_profile(handle text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case when p.is_public then jsonb_build_object('status','ok','profile',afterglow_private.document(p.id,true))
      when p.was_public then jsonb_build_object('status','private')
      else jsonb_build_object('status','missing') end
    from public.profiles p join afterglow_private.accounts a on a.user_id=p.id and a.deleting_at is null
    where afterglow_private.valid_username(lower(handle)) and p.username=lower(handle)
  ),jsonb_build_object('status','missing'))
$$;

create function public.afterglow_username_available(handle text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from afterglow_private.accounts a where a.user_id=(select auth.uid()) and a.deleting_at is null)
    and afterglow_private.valid_username(lower(handle)) and not exists(
      select 1 from public.profiles p where p.username=lower(handle) and p.id<>(select auth.uid())
    )
$$;

create function public.afterglow_discover(query text, after_handle text default '') returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('handle',p.username,'name',p.display_name,
    'bio',left(p.bio,120),'avatarId',p.avatar_path) order by p.username),'[]'::jsonb)
  from (
    select p.username,p.display_name,p.bio,p.avatar_path
    from public.profiles p join afterglow_private.accounts a on a.user_id=p.id and a.deleting_at is null
    where p.is_public and p.username>coalesce(after_handle,'')
      and char_length(coalesce(query,'')) between 2 and 40
      and (strpos(p.username,lower(query))=1 or strpos(lower(p.display_name),lower(query))>0)
    order by p.username limit 13
  ) p
$$;

create function afterglow_private.require_image(owner uuid, value text, maximum integer) returns text
language plpgsql stable set search_path = '' as $$
begin
  if value is not null and (not exists(select 1 from afterglow_private.accounts a where a.user_id=owner and afterglow_private.image_path(a.media_directory,value))
      or not exists(select 1 from storage.objects where bucket_id='afterglow-images' and name=value and (metadata->>'size')::bigint between 1 and maximum)) then
    raise exception using message='image_unavailable',errcode='22023';
  end if;
  return value;
end
$$;

create function public.afterglow_save_profile(payload jsonb, expected_revision integer, make_public boolean, import_local boolean default false)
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
  insert into public.music_items (user_id,id,type,title,artist,artwork_path,external_url,position)
    select owner,entry->>'id',entry->>'kind',btrim(entry->>'title'),entry->>'artist',
      afterglow_private.require_image(owner,entry->>'imageId',2097152),entry->>'url',(pos-1)::smallint
    from jsonb_array_elements(payload->'music') with ordinality items(entry,pos)
    on conflict (user_id,id) do update set type=excluded.type,title=excluded.title,artist=excluded.artist,
      artwork_path=excluded.artwork_path,external_url=excluded.external_url,position=excluded.position,updated_at=now();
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
  raise;
end
$$;

create function public.afterglow_redeem_telegram(identity bigint, proof text, expires timestamptz) returns text
language plpgsql security definer set search_path = '' as $$
declare bucket bigint := floor(extract(epoch from now())/60); attempts integer;
begin
  -- Transactional one-use replay guard across Edge isolates.
  delete from afterglow_private.telegram_redemptions where expires_at<now();
  delete from afterglow_private.telegram_rate where minute<bucket-2;
  insert into afterglow_private.telegram_rate values(identity,bucket,1)
    on conflict (telegram_id,minute) do update set hits=least(afterglow_private.telegram_rate.hits+1,1000)
    returning hits into attempts;
  if attempts>6 then return 'rate'; end if;
  insert into afterglow_private.telegram_redemptions values(proof,expires) on conflict do nothing;
  if not found then return 'replay'; end if;
  return 'ok';
end
$$;

create function public.afterglow_link_telegram(identity bigint, owner uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  insert into afterglow_private.accounts(user_id,telegram_id) values(owner,identity)
    on conflict do nothing;
  return exists(select 1 from afterglow_private.accounts a where a.user_id=owner
    and a.telegram_id=identity and a.deleting_at is null);
end
$$;

create function public.afterglow_account_state(owner uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select case when deleting_at is null then 'active' else 'deleting' end
    from afterglow_private.accounts where user_id=owner),'missing')
$$;

create function public.afterglow_media_directory(owner uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select a.media_directory from afterglow_private.accounts a where a.user_id=owner and a.deleting_at is null
$$;

create function public.afterglow_begin_delete(owner uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare directory uuid;
begin
  update afterglow_private.accounts set deleting_at=coalesce(deleting_at,now()),updated_at=now() where user_id=owner
    returning media_directory into directory;
  return directory;
end
$$;

create function public.afterglow_unused_images(owner uuid, candidates text[]) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(path),'{}'::text[]) from unnest(candidates) path
  where exists(select 1 from afterglow_private.accounts a where a.user_id=owner and afterglow_private.image_path(a.media_directory,path))
    and not exists(select 1 from public.profiles where id=owner and path in (avatar_path,cover_path))
    and not exists(select 1 from public.profile_settings where user_id=owner and path=background_image_path)
    and not exists(select 1 from public.music_items where user_id=owner and path=artwork_path)
$$;

revoke all on function public.afterglow_my_profile(), public.afterglow_username_available(text),
  public.afterglow_save_profile(jsonb,integer,boolean,boolean) from public,anon,authenticated;
grant execute on function public.afterglow_my_profile(), public.afterglow_username_available(text),
  public.afterglow_save_profile(jsonb,integer,boolean,boolean) to authenticated;
revoke all on function public.afterglow_public_profile(text), public.afterglow_discover(text,text) from public,anon,authenticated;
grant execute on function public.afterglow_public_profile(text), public.afterglow_discover(text,text) to anon,authenticated;
revoke all on function public.afterglow_redeem_telegram(bigint,text,timestamptz),public.afterglow_link_telegram(bigint,uuid),
  public.afterglow_account_state(uuid),public.afterglow_media_directory(uuid),public.afterglow_begin_delete(uuid),public.afterglow_unused_images(uuid,text[])
  from public,anon,authenticated;
grant execute on function public.afterglow_redeem_telegram(bigint,text,timestamptz),public.afterglow_link_telegram(bigint,uuid),
  public.afterglow_account_state(uuid),public.afterglow_media_directory(uuid),public.afterglow_begin_delete(uuid),public.afterglow_unused_images(uuid,text[])
  to service_role;

commit;
