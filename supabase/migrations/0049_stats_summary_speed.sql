
--
-- 1. plays had no index on played_at, so even "Semana" read the whole table.
-- 2. stats_summary kept every matching play in a CTE and read it six times;
--    with every play ever (over 270 000) that list no longer fits in memory
--    and goes to disk. Now it is two plain passes over plays: one for the
--    totals, one for the busiest day. Same columns, same results.
--
-- Safe to run more than once.

create index if not exists plays_played_at_idx on public.plays (played_at);

create or replace function public.stats_summary(period text default 'week')
returns table (
  total_plays      bigint,
  unique_songs     bigint,
  unique_artists   bigint,
  biggest_day      date,
  biggest_day_count bigint,
  total_seconds    bigint,
  total_devices    bigint,
  total_users      bigint
)
language sql
stable
security definer
set search_path = public
as $$
  with bounds as (
    select public.stats_period_start(period) as start_ts
  ),
  totals as (
    select
      count(*)::bigint                                              as plays,
      count(distinct p.song_id)::bigint                             as songs,
      count(distinct p.artist) filter (where p.artist <> '')::bigint as artists,
      coalesce(sum(p.duration_seconds), 0)::bigint                  as seconds
    from public.plays p
    where p.played_at >= (select start_ts from bounds)
  ),
  by_day as (
    select date_trunc('day', p.played_at)::date as day, count(*)::bigint as c
    from public.plays p
    where p.played_at >= (select start_ts from bounds)
    group by 1
    order by c desc
    limit 1
  )
  select
    t.plays,
    t.songs,
    t.artists,
    (select day from by_day),
    (select c   from by_day),
    t.seconds,
    (select count(*)::bigint from public.active_devices
       where is_playing = true
         and last_seen_at >= now() - interval '30 seconds'),
    (select count(*)::bigint from public.profiles)
  from totals t;
$$;
grant execute on function public.stats_summary(text) to anon, authenticated;
