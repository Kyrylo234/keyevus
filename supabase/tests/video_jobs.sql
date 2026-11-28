-- Run as the database administrator against a local Supabase database.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');
insert into video_queue.members (role, user_id) values
  ('owner', '00000000-0000-4000-8000-000000000001'),
  ('worker', '00000000-0000-4000-8000-000000000002');

set local role anon;
do $$
begin
  perform public.manage_video_job('claim');
  raise exception 'Anonymous caller claimed a job';
exception when insufficient_privilege then null;
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', true);
do $$
begin
  perform public.manage_video_job('claim');
  raise exception 'Unrelated caller claimed a job';
exception when insufficient_privilege then null;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$
declare
  args jsonb := '{"key":"fixture","plan":{"schemaVersion":1,"testOnly":true}}';
  job jsonb;
begin
  job := public.manage_video_job('enqueue', payload => args);
  assert public.manage_video_job('enqueue', payload => args) ->> 'id' = job ->> 'id';
  assert not job ? 'lease_token';
  begin
    perform public.manage_video_job('enqueue',
      payload => '{"key":"fixture","plan":{"schemaVersion":1,"testOnly":true,"changed":true}}');
    raise exception 'Conflicting duplicate was accepted';
  exception when unique_violation then null;
  end;
  begin
    perform public.manage_video_job('claim');
    raise exception 'Owner can claim jobs';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
do $$
declare
  job jsonb := public.manage_video_job('claim');
  job_id uuid := (job ->> 'id')::uuid;
  token uuid := (job ->> 'lease_token')::uuid;
begin
  assert job ->> 'status' = 'claimed';
  assert public.manage_video_job('claim') is null;
  assert public.manage_video_job('start', job_id, token) ->> 'status' = 'rendering';
  assert public.manage_video_job('renew', job_id, token) ->> 'status' = 'rendering';
  perform set_config('sitrep.test_token', token::text, true);
end;
$$;

reset role;
update video_queue.jobs set lease_expires_at = clock_timestamp() - interval '1 second'
  where idempotency_key = 'fixture';
set local role authenticated;

do $$
declare
  old_token uuid := current_setting('sitrep.test_token')::uuid;
  job jsonb := public.manage_video_job('claim');
  job_id uuid := (job ->> 'id')::uuid;
  token uuid := (job ->> 'lease_token')::uuid;
  manifest jsonb := '{"output":"briefing.mp4"}';
begin
  assert job ->> 'attempts' = '2';
  assert token <> old_token;
  begin
    perform public.manage_video_job('renew', job_id, old_token);
    raise exception 'An expired token renewed a later attempt';
  exception when object_not_in_prerequisite_state then null;
  end;
  assert public.manage_video_job('fail', job_id, token, '{"retryable":true}') ->> 'status' = 'queued';
  job := public.manage_video_job('claim');
  token := (job ->> 'lease_token')::uuid;
  assert job ->> 'attempts' = '3';
  assert public.manage_video_job('fail', job_id, token, '{"retryable":true}') ->> 'status' = 'failed';
  assert public.manage_video_job('claim') is null;

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
  perform public.manage_video_job('enqueue', payload => '{"key":"review","plan":{"schemaVersion":1,"testOnly":true}}');
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
  job := public.manage_video_job('claim');
  job_id := (job ->> 'id')::uuid;
  token := (job ->> 'lease_token')::uuid;
  perform public.manage_video_job('start', job_id, token);
  assert public.manage_video_job('complete', job_id, token, manifest) ->> 'status' = 'ready_for_review';
  assert public.manage_video_job('complete', job_id, token, manifest) ->> 'status' = 'ready_for_review';
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
  assert public.manage_video_job('approve', job_id) ->> 'status' = 'approved';
end;
$$;

rollback;
