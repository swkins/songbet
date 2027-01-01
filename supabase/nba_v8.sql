-- NBA v8 = 배지 점수 추천 (2027-01-01 사용자 요청): 버프 +1 · 디버프 -1, 점수 높은 팀 핸디. 동점이거나 그 팀이 7점↑ 마핸이면 추천 없음.
-- 화면 src/lib/nbaNotes.ts nbaScorePick과 같은 계산 — 배지를 고치면 둘 다 고칠 것.
-- 시점은 다른 NBA 버전과 같음(시작 12시간 전, flow_pick 줄), 2027-01-02(KST) 경기부터, 소급 없음.
create or replace function public.nba_badge_score(p_id text, p_home text, p_away text, p_start timestamptz, p_line numeric)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare res jsonb := '{}'; fat jsonb := public.nba_fat(p_id); side text; tm text; ln numeric; r record; day date := (p_start at time zone 'Asia/Seoul')::date; b jsonb; s int;
begin
  foreach side in array array['h', 'a'] loop
    tm := case when side = 'h' then p_home else p_away end;
    ln := case when side = 'h' then p_line else -p_line end;
    with sch as (   -- 선수 기록이 들어오기 전 경기는 일정의 최종 점수로
      select distinct on (x->>'id') x->>'id' id, (x->>'start')::timestamptz st, x->'home'->>'name' h, x->'away'->>'name' a,
             (x->'home'->>'score')::numeric - (x->'away'->>'score')::numeric m, x->>'status' ~* 'ot' ot
        from public.game_schedules g, jsonb_array_elements(g.games) x
       where g.sport = 'basketball' and g.league = 'NBA' and x->>'status' ~* '^final' and x->'home'->>'score' ~ '^\d+$' and x->'away'->>'score' ~ '^\d+$'
       order by x->>'id', g.game_date desc
    ), tg as (
      select t.game_id::text id, t.game_date d, (t.team_score - t.opp_score)::numeric m, t.is_home hm, round((coalesce(t.team_min, 0) / 5.0 - 48) / 5) > 0 ot
        from public.v_team_games t
       where t.league = 'NBA' and t.team = tm and t.game_date >= make_date(extract(year from day - interval '8 months')::int, 10, 1)
    ), u as (
      select * from tg
      union all
      select id, (st at time zone 'Asia/Seoul')::date, case when h = tm then m else -m end, h = tm, ot from sch where tm in (h, a) and id not in (select id from tg)
    ), v as (
      select u.*, row_number() over (order by d desc, id desc) k from u where m <> 0 and d < day and id <> p_id
    ), w as (
      select v.*, case when k <= 3 then (select case when v.hm then l.line else -l.line end from public.main_lines l
          where l.game_id = v.id and l.market = 'spread' and l.line is not null and l.fetched_at < coalesce((select st from sch where sch.id = v.id), 'infinity')
          order by l.fetched_at desc limit 1) end c from v
    ), t as (select max(m) filter (where k = 1) pm, bool_or(ot) filter (where k = 1) pot, max(c) filter (where k = 1) pc from w)
    select count(*) n, avg(w.m) av, avg(w.m) filter (where k <= 5) l5, t.pm, t.pot, t.pc,
      coalesce(min(k) filter (where (w.m > 0) <> (t.pm > 0)) - 1, count(*)) st, coalesce(min(k) filter (where not hm), count(*) + 1) stand,
      count(*) filter (where c >= 7 and w.m > 0) t1, count(*) filter (where c <= -7 and w.m <= -10) t3,
      count(*) filter (where c <= -7 and w.m between 1 and 5 and not (w.ot and k = 1)) t4,
      count(*) filter (where k = 1 and c <= -7 and w.m between 1 and 5 and not w.ot) t4l
      into r from w cross join t group by t.pm, t.pot, t.pc;
    if coalesce(r.n, 0) = 0 then return null; end if;
    b := '[]'; s := 0;
    if r.pm > 0 and r.st >= 4 and ln >= 7 then b := b || '"연승 과열"'; s := s - 1;
    elsif r.pm < 0 and r.st >= 4 and ln > 0 and ln <= 3.5 then b := b || '"연패 반등"'; s := s + 1; end if;
    if r.t1 >= 2 then b := b || '"강팀 잡음 x2"'; s := s - 1; end if;
    if r.t3 >= 1 then b := b || '"약팀에 대패"'; s := s - 1; end if;
    if r.t4 >= 2 or r.t4l = 1 then b := b || '"약팀에 겨우 이김"'; s := s - 1; end if;
    if r.pot then
      if r.pm > 0 then b := b || '"직전 연장승"'; s := s - 1; end if;
    elsif r.pm > 0 and r.pm <= 3 and not coalesce(r.pc <= -7, false) then b := b || '"직전 겨우 이김"'; s := s - 1; end if;
    if side = 'h' and ln <= -7 and r.stand >= 3 then b := b || '"홈 연전"'; s := s - 1; end if;
    if r.n >= 15 and r.l5 - r.av <= -8 and ln >= 7 then b := b || '"부진 반등"'; s := s + 1; end if;
    if coalesce((fat->side->>'b2b')::boolean, false) then b := b || '"백투백"'; s := s - 1; end if;
    res := res || jsonb_build_object(side, s, side || '_badges', b);
  end loop;
  return res;
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_v8', 'NBA v8 · 배지 점수 (실제 추천)', 'spread', 'bet365', '버프 +1 · 디버프 -1, 점수 높은 팀 핸디 — 동점이거나 7점↑ 마핸이면 추천 없음', 639, true)
on conflict (key) do update set label = excluded.label, source = excluded.source, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = 'NBA v7 · 7↑ 예외는 피로만 (비교용)' where key = 'nba_v7';

create or replace function public.run_nba_v8_mock() returns integer language plpgsql security definer set search_path to 'public' as $$
declare b public.mock_bets; l record; sc jsonb; h int; a int; sd text; ln numeric; nl numeric; od numeric; n int := 0;
begin
  for b in select * from public.mock_bets x where x.league = 'NBA' and x.timing = 'pick' and x.strategy = 'flow_pick' and x.game_date >= date '2027-01-02'
      and not exists (select 1 from public.mock_bets y where y.game_id = x.game_id and y.timing = 'pick' and y.strategy = 'nba_v8')
      and not exists (select 1 from public.mock_seen z where z.game_id = x.game_id and z.timing = 'nba_v8')
  loop
    select line, home_odds, away_odds into l from public.main_lines where game_id = b.game_id and market = 'spread' and line is not null and fetched_at <= b.placed_at order by fetched_at desc limit 1;
    if l.line is null then continue; end if;
    sc := public.nba_badge_score(b.game_id, b.home, b.away, b.start_at, l.line);
    if sc is null then continue; end if;
    h := (sc->>'h')::int; a := (sc->>'a')::int; sd := case when h > a then 'home' else 'away' end; ln := case when sd = 'home' then l.line else -l.line end;
    if h = a or ln <= -7 then   -- 추천 없음 — 다시 안 봄 (시점이 늦어지지 않게)
      insert into public.mock_seen (game_id, timing) values (b.game_id, 'nba_v8') on conflict do nothing; continue;
    end if;
    nl := case when ln = trunc(ln) then ln + 0.5 else ln end;
    od := coalesce(case when nl = ln then case when sd = 'home' then l.home_odds else l.away_odds end end, 1.91);
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
    values (b.league, b.sport, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'nba_v8', 'spread', sd, case when sd = 'home' then nl else -nl end, od, b.placed_at,
      sc || jsonb_build_object('raw', l.line, 'diff', abs(h - a), 'stars', least(3, abs(h - a)), 'weak', sd = 'home' and ln < 0, 'odds_est', nl <> ln, 'src', b.ctx->>'src'))
    on conflict (game_id, timing, strategy) do nothing;
    n := n + 1;
  end loop;
  return n;   -- 채점은 grade_flow_mock_bets
end $$;
select cron.schedule('mock-nba-v8', '7-59/10 * * * *', 'select public.run_nba_v8_mock()');
select public.run_nba_v8_mock();
