-- One consistent snapshot. No dynamic SQL or privilege elevation.
begin;
create function public.forge_v1(owner_id uuid, resource text, filters jsonb)
returns jsonb language sql stable security invoker
set search_path = pg_catalog set timezone = 'UTC'
as $$
with accounts as (
 select u.platform, u.handle, u.last_synced_at, d.updated_at, d.solved_count,
        d.easy, d.medium, d.hard, d.rating, d.max_rating
 from public.user_platforms u left join public.user_platform_data d
 on d.user_id = owner_id and d.platform = u.platform
 where u.user_id = owner_id and u.platform in ('leetcode','codeforces','atcoder','cses')
), firsts as (
 select s.platform, s.problem_id, min(s.solved_at::timestamptz) as instant
 from public.solved_problems s join accounts a using(platform)
 where s.user_id = owner_id
 group by s.platform, s.problem_id
), solves as (
 select f.*, (instant at time zone 'Asia/Kolkata')::date as day,
 p.title, p.tags, case when lower(p.difficulty) in ('easy','medium','hard','very hard')
 then lower(p.difficulty) else 'unclassified' end as difficulty
 from firsts f left join public.problems p using(platform,problem_id)
), runs as (
 select max(day) as ending, count(*) as length from (
   select day, day - (row_number() over(order by day))::int as island
   from (select distinct day from solves where day <= (filters->>'today')::date) days
 ) numbered group by island
), contests as (
 select c.platform, c.contest_id as "contestId", c.date::timestamptz as instant,
 (c.date::timestamptz at time zone 'Asia/Kolkata')::date as day,
 nullif(c.rank,0) as rank, nullif(c.rating,0) as "newRating",
 case when c.date is not null then lag(nullif(c.rating,0)) over
 (partition by c.platform order by c.date, c.contest_id) end as "previousRating"
 from public.user_contest c join accounts a using(platform)
 where c.user_id = owner_id and c.platform <> 'cses'
), daily as (
 select platform, day, difficulty, count(*) as n from solves
 where day between (filters->>'from')::date and (filters->>'to')::date
 group by platform, day, difficulty
 union all
 select platform, day, 'contest', count(*) from contests
 where day between (filters->>'from')::date and (filters->>'to')::date
 group by platform, day
), history as (
 select platform, instant, problem_id as id, day,
 jsonb_build_object('platform',platform,'problemId',problem_id,'title',title,
 'tags',tags,'difficulty',difficulty,'firstSolvedAt',instant,'date',day) as item
 from solves where resource='problems'
 and (filters->>'difficulty' is null or difficulty=filters->>'difficulty')
 and (filters->>'tag' is null or filters->>'tag'=any(tags))
 union all
 select platform, instant, "contestId", day,
 (to_jsonb(c) - 'instant' - 'day') || jsonb_build_object('date',day,
 'ratingChange',"newRating"-"previousRating")
 from contests c where resource='contests'
), page as (
 select item from history
 where (filters->>'platform' is null or platform=filters->>'platform')
 and (filters->>'from' is null or day >= (filters->>'from')::date)
 and (filters->>'to' is null or day <= (filters->>'to')::date)
 order by instant desc nulls last, platform, id
 limit least(101,(filters->>'limit')::int+1)
 offset (filters->>'offset')::int
)
select jsonb_build_object(
 'accounts', coalesce((select jsonb_agg(to_jsonb(a) || jsonb_build_object('recorded', (select count(*) from firsts f where f.platform=a.platform)) order by a.platform) from accounts a),'[]'),
 'days', case when resource in ('activity','stats') then
 coalesce((select jsonb_agg(d) from daily d),'[]') end,
 'runs', case when resource='stats' then (select jsonb_build_object(
 'longestStreak',coalesce(max(length),0),
 'currentStreak',coalesce(max(length) filter(where ending >= (filters->>'today')::date-1),0)
 ) from runs) end,
 'items', case when resource in ('problems','contests') then
 coalesce((select jsonb_agg(item) from page),'[]') end)
$$;
revoke all on function public.forge_v1(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.forge_v1(uuid,text,jsonb) to service_role;
commit;
