-- Run as the database administrator against a disposable local Supabase database.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000011'),
  ('00000000-0000-4000-8000-000000000012'),
  ('00000000-0000-4000-8000-000000000013');
insert into video_queue.members (role, user_id) values
  ('owner', '00000000-0000-4000-8000-000000000011'),
  ('editor', '00000000-0000-4000-8000-000000000012'),
  ('worker', '00000000-0000-4000-8000-000000000013')
  on conflict (role) do update set user_id = excluded.user_id;

insert into public.news_archive (id, url, title, source, published_at, collection, category,
  location_name, latitude, longitude, severity, sentiment)
values
  ('editorial-test', 'https://example.com/editorial', 'Recent item', 'Test publisher',
    now() - interval '1 hour', 'live', 'Society', 'Test location', 10, 20, 0.5, -0.2),
  ('editorial-test-old', 'https://example.com/editorial-old', 'Old item', 'Test publisher',
    now() - interval '25 hours', 'live', 'Society', null, null, null, null, null),
  ('editorial-test-private', 'https://example.com/editorial-private', 'Other collection', 'Test publisher',
    now() - interval '1 hour', 'history', 'Society', null, null, null, null, null);

set local role anon;
do $$
begin
  perform public.read_video_editorial_candidates();
  raise exception 'Anonymous caller read editorial candidates';
exception when insufficient_privilege then null;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000013', true);
do $$
begin
  perform public.read_video_editorial_candidates();
  raise exception 'Worker read editorial candidates';
exception when insufficient_privilege then null;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000012', true);
do $$
declare
  snapshot jsonb := public.read_video_editorial_candidates();
  article jsonb;
begin
  select value into article from jsonb_array_elements(snapshot -> 'articles')
    where value ->> 'id' = 'editorial-test';
  assert article -> 'severity' = '0.5'::jsonb;
  assert article -> 'sentiment' = '-0.2'::jsonb;
  assert article -> 'latitude' = '10'::jsonb;
  assert article -> 'recently_planned' = 'false'::jsonb;
  assert not exists (select 1 from jsonb_array_elements(snapshot -> 'articles')
    where value ->> 'id' in ('editorial-test-old', 'editorial-test-private'));
  begin
    perform public.submit_editorial_video_job('editorial-test', '{}', true);
    raise exception 'Editor submitted a job';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000011', true);
do $$
declare
  plan jsonb := jsonb_build_object('schemaVersion', 1, 'type', 'daily_briefing', 'asOfUtc', now(),
    'scenes', jsonb_build_array(jsonb_build_object('kind', 'story', 'articleId', 'editorial-test', 'severity', 0.5,
      'location', '{"label":"Test location","lat":10,"lon":20}'::jsonb,
      'sources', jsonb_build_array(jsonb_build_object('url', 'https://example.com/editorial',
        'publisher', 'Test publisher', 'publishedAt', now() - interval '1 hour', 'evidence', 'Verified note')))));
  job jsonb;
begin
  begin
    perform public.manage_video_job('enqueue',
      payload => jsonb_build_object('key', 'editorial-bypass', 'plan', plan));
    raise exception 'Direct enqueue bypassed verification';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.submit_editorial_video_job('editorial-test', plan, false);
    raise exception 'Unverified job was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.submit_editorial_video_job('editorial-test',
      jsonb_set(plan, '{scenes,0,sources,0,url}', '"https://example.com/wrong"'), true);
    raise exception 'Incorrect source was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.submit_editorial_video_job('editorial-test',
      jsonb_set(plan, '{scenes,0,location,lat}', '11'), true);
    raise exception 'Incorrect location was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.submit_editorial_video_job('editorial-test',
      jsonb_set(plan, '{scenes,0,severity}', '0.9'), true);
    raise exception 'An invented severity score was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.submit_editorial_video_job('editorial-test',
      jsonb_set(plan, '{asOfUtc}', to_jsonb(now() - interval '25 hours')), true);
    raise exception 'Stale plan was accepted';
  exception when invalid_parameter_value then null;
  end;
  job := public.submit_editorial_video_job('editorial-test', plan, true);
  assert job ->> 'status' = 'queued';
  assert job ->> 'source_verified_by' = '00000000-0000-4000-8000-000000000011';
  assert job ->> 'source_verified_at' is not null;
  assert public.submit_editorial_video_job('editorial-test', plan, true) ->> 'id' = job ->> 'id';
  assert exists (select 1 from jsonb_array_elements(public.read_video_editorial_candidates() -> 'articles')
    where value ->> 'id' = 'editorial-test' and value -> 'recently_planned' = 'true'::jsonb);
end;
$$;

rollback;
