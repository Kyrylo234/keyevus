create schema if not exists video_queue;
revoke all on schema video_queue from public, anon, authenticated;

create table video_queue.members (
  role text primary key check (role in ('owner', 'worker')),
  user_id uuid not null unique references auth.users(id) on delete cascade
);

create table video_queue.jobs (
  id uuid primary key default gen_random_uuid(),
  idempotency_key text not null unique,
  plan jsonb not null,
  status text not null default 'queued'
    check (status in ('queued', 'claimed', 'rendering', 'ready_for_review', 'failed', 'approved', 'rejected')),
  attempts integer not null default 0,
  lease_owner uuid,
  lease_token uuid,
  lease_expires_at timestamptz,
  output_manifest jsonb,
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_at timestamptz
);

alter table video_queue.members enable row level security;
alter table video_queue.jobs enable row level security;
create index video_jobs_claim_idx on video_queue.jobs (created_at, id)
  where status in ('queued', 'claimed', 'rendering');

create function public.manage_video_job(
  operation text,
  job_id uuid default null,
  token uuid default null,
  payload jsonb default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  required_role text;
  job video_queue.jobs%rowtype;
  job_key text;
  frozen_plan jsonb;
begin
  required_role := case
    when operation in ('enqueue', 'inspect', 'approve', 'reject') then 'owner'
    when operation in ('claim', 'start', 'renew', 'complete', 'fail') then 'worker'
  end;
  if required_role is null or not exists (
    select 1 from video_queue.members m where m.role = required_role and m.user_id = caller
  ) then
    raise exception 'Video queue access denied' using errcode = '42501';
  end if;

  if operation = 'enqueue' then
    job_key := payload ->> 'key';
    frozen_plan := payload -> 'plan';
    if job_key is null or length(job_key) not between 1 and 200
      or jsonb_typeof(frozen_plan) is distinct from 'object'
      or frozen_plan -> 'schemaVersion' is distinct from '1'::jsonb
      or octet_length(frozen_plan::text) > 65536 then
      raise exception 'Invalid video job' using errcode = '22023';
    end if;
    insert into video_queue.jobs (idempotency_key, plan)
      values (job_key, frozen_plan)
      on conflict (idempotency_key) do nothing;
    select * into strict job from video_queue.jobs where idempotency_key = job_key;
    if job.plan is distinct from frozen_plan then
      raise exception 'Video job key is already associated with a different plan' using errcode = '23505';
    end if;
  elsif operation = 'claim' then
    update video_queue.jobs set status = 'failed', error = 'Final lease expired',
      updated_at = clock_timestamp(), lease_expires_at = null
      where status in ('claimed', 'rendering') and attempts >= 3
        and lease_expires_at <= clock_timestamp();
    select * into job from video_queue.jobs
      where attempts < 3 and (status = 'queued' or
        (status in ('claimed', 'rendering') and lease_expires_at <= clock_timestamp()))
      order by created_at, id limit 1 for update skip locked;
    if not found then return null; end if;
    update video_queue.jobs set status = 'claimed', attempts = attempts + 1,
      lease_owner = caller, lease_token = gen_random_uuid(),
      lease_expires_at = clock_timestamp() + interval '2 minutes',
      updated_at = clock_timestamp(), error = null
      where id = job.id returning * into job;
  else
    select * into job from video_queue.jobs where id = job_id for update;
    if not found then return null; end if;

    if required_role = 'owner' then
      if operation in ('approve', 'reject') then
        if job.status <> 'ready_for_review' then
          raise exception 'Video job is not ready for review' using errcode = '55000';
        end if;
        update video_queue.jobs set status = case when operation = 'approve' then 'approved' else 'rejected' end,
          reviewed_at = clock_timestamp(), updated_at = clock_timestamp()
          where id = job_id returning * into job;
      end if;
    else
      if token is null or job.lease_token is distinct from token or job.lease_owner is distinct from caller then
        raise exception 'Video job lease lost' using errcode = '55000';
      end if;
      if operation = 'complete' and job.status in ('ready_for_review', 'approved', 'rejected')
        and job.output_manifest = payload then
        return to_jsonb(job);
      end if;
      if job.lease_expires_at is null or job.lease_expires_at <= clock_timestamp()
        or job.status not in ('claimed', 'rendering') then
        raise exception 'Video job lease lost' using errcode = '55000';
      end if;

      case operation
        when 'start' then
          update video_queue.jobs set status = 'rendering', updated_at = clock_timestamp()
            where id = job_id returning * into job;
        when 'renew' then
          update video_queue.jobs set lease_expires_at = clock_timestamp() + interval '2 minutes',
            updated_at = clock_timestamp() where id = job_id returning * into job;
        when 'complete' then
          if job.status <> 'rendering' or jsonb_typeof(payload) is distinct from 'object'
            or octet_length(payload::text) > 16384 then
            raise exception 'Invalid render completion' using errcode = '22023';
          end if;
          update video_queue.jobs set status = 'ready_for_review', output_manifest = payload,
            lease_expires_at = null, updated_at = clock_timestamp()
            where id = job_id returning * into job;
        when 'fail' then
          update video_queue.jobs set
            status = case when attempts < 3 and payload -> 'retryable' = 'true'::jsonb
              then 'queued' else 'failed' end,
            error = left(coalesce(payload ->> 'error', 'Render failed'), 1000),
            lease_expires_at = null, updated_at = clock_timestamp()
            where id = job_id returning * into job;
      end case;
    end if;
  end if;

  if required_role = 'owner' then return to_jsonb(job) - 'lease_token'; end if;
  return to_jsonb(job);
end;
$$;

revoke all on function public.manage_video_job(text, uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.manage_video_job(text, uuid, uuid, jsonb) to authenticated;
