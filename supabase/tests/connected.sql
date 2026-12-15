begin;

insert into auth.users (id, email) values
  ('d9110587-b49c-497d-b7e6-22864ae53316', 'one@test.invalid'),
  ('5d6143de-57db-4a57-a2c0-fa5ae3fa3aaa', 'two@test.invalid');
insert into afterglow_private.accounts(user_id,telegram_id) values
  ('d9110587-b49c-497d-b7e6-22864ae53316', 9000001),
  ('5d6143de-57db-4a57-a2c0-fa5ae3fa3aaa', 9000002);

set local role authenticated;
select set_config('request.jwt.claim.sub','d9110587-b49c-497d-b7e6-22864ae53316',true);

do $$
declare payload jsonb := '{
  "name":"Test One","handle":"test-one","bio":"Visibility test","mood":"Спокойствие",
  "theme":{"name":"Void"},"visibility":{"track":false,"album":true,"artist":false},"socials":[],
  "music":[{"id":"x","kind":"track","title":"Private track","artist":"Example","url":"https://example.org/private-track"},{"id":"y","kind":"album","title":"Published album"}],
  "trackOfDay":"x"}';
begin
  if public.afterglow_save_profile(payload,0,true,true)->>'revision' <> '1' then
    raise exception 'save or version failed';
  end if;
  begin
    perform public.afterglow_save_profile(payload,1,true,true);
    raise exception 'second import unexpectedly succeeded';
  exception when invalid_parameter_value then
    if sqlerrm <> 'already_imported' then raise; end if;
  end;
  begin
    perform public.afterglow_save_profile(payload || '{"trackOfDay":"y"}',1,true,false);
    raise exception 'album unexpectedly became featured track';
  exception when foreign_key_violation then null;
  end;
  perform set_config('request.jwt.claim.sub','5d6143de-57db-4a57-a2c0-fa5ae3fa3aaa',true);
  if public.afterglow_my_profile() is not null then raise exception 'other account profile leaked'; end if;
  if public.afterglow_username_available('TEST-ONE') then raise exception 'case-insensitive handle check failed'; end if;
  begin
    perform public.afterglow_save_profile(payload || '{"name":"Changed by outsider"}',0,true,false);
    raise exception 'the existing handle was claimed by a second account';
  exception when unique_violation then null;
  end;
  begin
    update public.profiles set display_name='Changed by outsider' where username='test-one';
    raise exception 'direct table mutation unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end
$$;

set local role anon;
do $$
declare data jsonb := public.afterglow_public_profile('test-one');
begin
  if data->>'status' <> 'ok' or data#>>'{profile,name}' <> 'Test One' then raise exception 'public profile missing'; end if;
  if jsonb_array_length(data#>'{profile,music}') <> 1 or data#>>'{profile,music,0,title}' <> 'Published album' then
    raise exception 'hidden track exposed';
  end if;
  if data#>>'{profile,trackOfDay}' is not null or data::text like '%9000001%' then raise exception 'private data exposed'; end if;
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub','d9110587-b49c-497d-b7e6-22864ae53316',true);
select public.afterglow_save_profile(public.afterglow_my_profile()->'profile',1,false,false)->>'revision' as changed_revision;

set local role anon;
do $$
begin
  if public.afterglow_public_profile('test-one') <> '{"status":"private"}'::jsonb then
    raise exception 'private profile leaked';
  end if;
  if public.afterglow_discover('test','') <> '[]'::jsonb then raise exception 'private search result leaked'; end if;
end
$$;
rollback;
