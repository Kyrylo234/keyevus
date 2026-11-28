alter table video_queue.members drop constraint members_role_check;
alter table video_queue.members add constraint members_role_check
  check (role in ('owner', 'worker', 'editor'));

alter table video_queue.jobs add column source_verified_by uuid;
alter table video_queue.jobs add column source_verified_at timestamptz;

create function public.read_video_editorial_candidates()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  snapshot_at timestamptz := statement_timestamp();
begin
  if not exists (
    select 1 from video_queue.members
    where role in ('owner', 'editor') and user_id = auth.uid()
  ) then
    raise exception 'Editorial archive access denied' using errcode = '42501';
  end if;
  return jsonb_build_object('asOfUtc', snapshot_at, 'articles', coalesce((
    select jsonb_agg(to_jsonb(article) order by article.published_at desc, article.id)
    from (
      select archive.id, archive.url, archive.title, left(archive.description, 500) as description,
        archive.source, archive.published_at, archive.category, archive.sentiment, archive.severity,
        archive.location_name, archive.location_country, archive.latitude, archive.longitude,
        exists (
          select 1 from video_queue.jobs job
          where job.created_at >= snapshot_at - interval '7 days'
            and job.source_verified_at is not null
            and job.status in ('queued', 'claimed', 'rendering', 'ready_for_review', 'approved')
            and job.plan -> 'scenes' @> jsonb_build_array(jsonb_build_object('articleId', archive.id))
        ) as recently_planned
      from public.news_archive archive
      where archive.collection = 'live'
        and archive.published_at between snapshot_at - interval '24 hours' and snapshot_at
      order by archive.published_at desc, archive.id limit 60
    ) article
  ), '[]'::jsonb));
end;
$$;

create function video_queue.require_editorial_verification()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.plan -> 'testOnly' is distinct from 'true'::jsonb and
    (new.source_verified_by is null or new.source_verified_at is null) then
    raise exception 'Production plans require editorial submission and source verification'
      using errcode = '22023';
  end if;
  return new;
end;
$$;

create trigger verify_video_editorial_insert before insert on video_queue.jobs
  for each row execute function video_queue.require_editorial_verification();

create function public.submit_editorial_video_job(
  job_key text, frozen_plan jsonb, sources_verified boolean
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  caller uuid := auth.uid();
  snapshot_at timestamptz := statement_timestamp();
  plan_date timestamptz;
  scene jsonb;
  article public.news_archive%rowtype;
  article_ids text[] := '{}';
  job video_queue.jobs%rowtype;
begin
  if not exists (select 1 from video_queue.members where role = 'owner' and user_id = caller) then
    raise exception 'Editorial submission access denied' using errcode = '42501';
  end if;
  if sources_verified is distinct from true or job_key is null or length(btrim(job_key)) not between 1 and 200
    or jsonb_typeof(frozen_plan) is distinct from 'object'
    or frozen_plan -> 'schemaVersion' is distinct from '1'::jsonb
    or frozen_plan ->> 'type' is distinct from 'daily_briefing'
    or frozen_plan -> 'testOnly' = 'true'::jsonb
    or octet_length(frozen_plan::text) > 65536
    or jsonb_typeof(frozen_plan -> 'scenes') is distinct from 'array' then
    raise exception 'Invalid editorial submission or missing source verification' using errcode = '22023';
  end if;

  select * into job from video_queue.jobs where idempotency_key = job_key;
  if found then
    if job.plan is distinct from frozen_plan then
      raise exception 'Video job key is already associated with a different plan' using errcode = '23505';
    end if;
    if job.source_verified_at is null then
      raise exception 'Existing job predates source verification. Use a new job key.'
        using errcode = '22023';
    end if;
    return to_jsonb(job) - 'lease_token';
  end if;

  plan_date := (frozen_plan ->> 'asOfUtc')::timestamptz;
  if plan_date is null or plan_date < snapshot_at - interval '24 hours' or plan_date > snapshot_at then
    raise exception 'Editorial plan is stale or future-dated' using errcode = '22023';
  end if;
  for scene in select value from jsonb_array_elements(frozen_plan -> 'scenes')
    where value ->> 'kind' = 'story'
  loop
    select * into article from public.news_archive where id = scene ->> 'articleId'
      and collection = 'live' and published_at between snapshot_at - interval '24 hours' and plan_date;
    if not found or article.id = any(article_ids) then
      raise exception 'Story requires a unique, recent archive article' using errcode = '22023';
    end if;
    article_ids := array_append(article_ids, article.id);

    if scene ? 'severity' and scene -> 'severity' is distinct from to_jsonb(article.severity) then
      raise exception 'Story severity must match the cached archive score' using errcode = '22023';
    end if;

    if jsonb_typeof(scene -> 'sources') is distinct from 'array' or not exists (
      select 1 from jsonb_array_elements(scene -> 'sources') source
      where source ->> 'url' = article.url and source ->> 'publisher' = article.source
        and (source ->> 'publishedAt')::timestamptz = article.published_at
        and length(btrim(source ->> 'evidence')) > 0
    ) then
      raise exception 'Story source must match the archive URL, publisher and timestamp'
        using errcode = '22023';
    end if;

    if scene ? 'location' then
      if scene -> 'noLocation' = 'true'::jsonb or article.latitude is null or article.longitude is null
        or scene -> 'location' -> 'lat' is distinct from to_jsonb(article.latitude)
        or scene -> 'location' -> 'lon' is distinct from to_jsonb(article.longitude)
        or scene -> 'location' ->> 'label' is null
        or (scene -> 'location' ->> 'label' is distinct from article.location_name and
          scene -> 'location' ->> 'label' is distinct from concat_ws(', ', article.location_name, article.location_country)) then
        raise exception 'Story location must match the cached archive location' using errcode = '22023';
      end if;
    elsif scene -> 'noLocation' is distinct from 'true'::jsonb
      or scene -> 'camera' ->> 'mode' is distinct from 'overview' then
      raise exception 'Story without a verified location requires an overview camera' using errcode = '22023';
    end if;
  end loop;
  if cardinality(article_ids) not between 1 and 3 then
    raise exception 'Editorial plans require one to three stories' using errcode = '22023';
  end if;

  insert into video_queue.jobs (idempotency_key, plan, source_verified_by, source_verified_at)
    values (job_key, frozen_plan, caller, snapshot_at)
    on conflict (idempotency_key) do nothing;
  select * into strict job from video_queue.jobs where idempotency_key = job_key;
  if job.plan is distinct from frozen_plan then
    raise exception 'Video job key is already associated with a different plan' using errcode = '23505';
  end if;
  return to_jsonb(job) - 'lease_token';
end;
$$;

revoke all on function public.read_video_editorial_candidates() from public, anon, authenticated;
grant execute on function public.read_video_editorial_candidates() to authenticated;
revoke all on function public.submit_editorial_video_job(text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.submit_editorial_video_job(text, jsonb, boolean) to authenticated;
