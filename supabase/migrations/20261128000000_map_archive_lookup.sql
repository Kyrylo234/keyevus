-- Support the bounded newest-first map query without scanning incomplete rows.
create index if not exists news_archive_live_map_window_idx
  on public.news_archive (published_at desc, id desc)
  where collection = 'live'
    and sentiment is not null
    and severity is not null
    and location_name is not null
    and location_country is not null
    and latitude is not null
    and longitude is not null;
