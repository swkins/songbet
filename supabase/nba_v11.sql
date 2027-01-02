-- NBA v11 = 지금 추천 (2027-01-02 사용자 요청): v10 + 큰 배지 2개(쪽을 정하는 점수 +1) + 작은 배지 7개(별만 조절). 화면 src/lib/nbaNotes.ts nbaStarPick과 같은 계산 — 고치면 둘 다.
--  별 = 배지 점수 차 2↑ ★★★ · 1 ★★ · 동점 ★, 2점 차 미만이면 추천 팀의 작은 배지가 상대보다 2↑ 유리 ★+1 · 2↑ 불리 ★−1 (1~3). 근거 scripts/nba_badge_search.py (SEARCH=joint V11=1)
--  기준점 기록 = nba_line_hist(오픈·마감 중간), 아직 없는 최근 경기는 main_lines 마지막 값
create or replace function public.nba_v11_badges(p_id text, p_home text, p_away text, p_start timestamptz, p_line numeric)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare res jsonb := '{}'; side text; tm text; ot_ text; ln numeric; r record; day date := (p_start at time zone 'Asia/Seoul')::date; sm jsonb; s int;
begin
  foreach side in array array['h', 'a'] loop
    tm := case when side = 'h' then p_home else p_away end; ot_ := case when side = 'h' then p_away else p_home end;
    ln := case when side = 'h' then p_line else -p_line end;
    with sch as (
      select distinct on (x->>'id') x->>'id' id, (x->>'start')::timestamptz st, x->'home'->>'name' h, x->'away'->>'name' a,
             (x->'home'->>'score')::numeric - (x->'away'->>'score')::numeric m
        from public.game_schedules g, jsonb_array_elements(g.games) x
       where g.sport = 'basketball' and g.league = 'NBA' and x->>'status' ~* '^final' and x->'home'->>'score' ~ '^\d+$' and x->'away'->>'score' ~ '^\d+$'
       order by x->>'id', g.game_date desc
    ), tg as (
      select t.game_id::text id, t.game_date d, (t.team_score - t.opp_score)::numeric m, t.is_home hm, t.opp o
        from public.v_team_games t
       where t.league = 'NBA' and t.team = tm and t.game_date >= make_date(extract(year from day - interval '8 months')::int, 10, 1)
    ), u as (
      select * from tg
      union all
      select id, (st at time zone 'Asia/Seoul')::date, case when h = tm then m else -m end, h = tm, case when h = tm then a else h end from sch where tm in (h, a) and id not in (select id from tg)
    ), v as (
      select u.*, row_number() over (order by d desc, id desc) k from u where m <> 0 and d < day and id <> p_id
    ), w as (
      select v.*, (select case when v.hm then z.l else -z.l end from (select coalesce((select (coalesce(h.op, h.cl) + h.cl) / 2 from public.nba_line_hist h where h.game_id = v.id),
          (select l.line from public.main_lines l where l.game_id = v.id and l.market = 'spread' and l.line is not null and l.fetched_at < coalesce((select st from sch where sch.id = v.id), 'infinity') order by l.fetched_at desc limit 1)) l) z) c from v
    ), e as (select avg(x.m + x.c) av, count(*) n from (select m, c from w where c is not null order by k limit 5) x),
    rv as (select count(*) n, count(*) filter (where x.m + x.c > 0) w from (select m, c from w where c is not null and hm = (side = 'h') and (c < 0) = (ln < 0) and m + c <> 0 order by k limit 10) x),
    lc as (select case when w.hm then tm else w.o end host, d, k from w where d >= day - 7),
    mv as (select coalesce(sum(public.bkc_km(x.host, x.nx)), 0) km from (select host, coalesce(lead(host) over (order by k desc), p_home) nx from lc) x)
    select count(*) n, avg(w.m) av, avg((w.m > 0)::int) wp, (array_agg(w.m order by k))[1] pm, (day - max(d)) - 1 rest, count(*) filter (where d >= day - 4) g4,
      coalesce(min(k) filter (where (w.m > 0) <> (select z.m > 0 from w z where z.k = 1)) - 1, count(*)) st, avg(w.m) filter (where k <= 5) l5,
      (array_agg(w.m order by k) filter (where w.o = ot_))[1] hh, count(*) filter (where abs(w.m) <= 5) cn, avg((w.m > 0)::int) filter (where abs(w.m) <= 5) cw,
      (select av from e) e5, (select n from e) en, (select n from rv) rn, (select rv.w from rv) rw, (select km from mv) km
      into r from w;
    if coalesce(r.n, 0) = 0 then return null; end if;
    sm := '[]'; s := 0;
    if r.hh < 0 then sm := sm || '"복수전"'; s := s + 1; end if;
    if r.rn = 10 and r.rw <= 3 then sm := sm || '"커버 부진"'; s := s + 1; end if;
    if r.n >= 15 and r.wp - 1 / (1 + exp(-r.av / 6.2)) <= -0.08 then sm := sm || '"운 없던 팀"'; s := s + 1; end if;
    if r.g4 >= 2 and r.rest >= 1 then sm := sm || '"5일 3경기"'; s := s - 1; end if;
    if r.km >= 5000 then sm := sm || '"이동 많음"'; s := s - 1; end if;
    if side = 'a' and p_home in ('Denver Nuggets', 'Utah Jazz') then sm := sm || '"고지대 원정"'; s := s - 1; end if;
    if r.n >= 15 and r.cn >= 6 and r.cw >= 0.7 then sm := sm || '"접전 운 좋음"'; s := s - 1; end if;
    res := res || jsonb_build_object(side || 's', s, side || '_small', sm, side || '_st', case when r.pm > 0 then r.st else -r.st end,
      side || '_low5', side = 'a' and r.en = 5 and r.e5 <= -8.6 and not (r.n >= 15 and r.l5 - r.av <= -8 and ln >= 7));
  end loop;
  return res || jsonb_build_object('a_mood', p_line > 0 and (res->>'a_st')::int - (res->>'h_st')::int <= -3);
end $$;

insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('nba_v11', 'NBA v11 · 배지 점수 + 작은 배지 (실제 추천)', 'spread', 'bet365', 'v10에 분위기 나쁜 원정 정배 +1 · 원정 최근 5경기 기준점 미달 +1, 작은 배지 7개는 별만 조절', 636, true)
on conflict (key) do update set label = excluded.label, source = excluded.source, note = excluded.note, sort = excluded.sort, active = true;
update public.mock_strategies set label = 'NBA v10 · 새 배지 9개 없이 (비교용)' where key = 'nba_v10';

create or replace function public.run_nba_v11_mock() returns integer language plpgsql security definer set search_path to 'public' as $$
declare b public.mock_bets; l record; sc jsonb; x jsonb; h int; a int; df int; sg int; fh boolean; zs text; sd text; ln numeric; nl numeric; od numeric; n int := 0;
begin
  for b in select * from public.mock_bets q where q.league = 'NBA' and q.timing = 'pick' and q.strategy = 'flow_pick' and q.game_date >= date '2027-01-03'
      and not exists (select 1 from public.mock_bets y where y.game_id = q.game_id and y.timing = 'pick' and y.strategy = 'nba_v11')
  loop
    select line, home_odds, away_odds into l from public.main_lines where game_id = b.game_id and market = 'spread' and line is not null and fetched_at <= b.placed_at order by fetched_at desc limit 1;
    if l.line is null then continue; end if;
    sc := public.nba_badge_score(b.game_id, b.home, b.away, b.start_at, l.line);
    x := public.nba_v11_badges(b.game_id, b.home, b.away, b.start_at, l.line);
    if sc is null or x is null then continue; end if;
    if sc->'h_badges' ? '홈 연전' then sc := sc || jsonb_build_object('h', (sc->>'h')::int + 1, 'h_badges', (sc->'h_badges') - '홈 연전'); end if;   -- v10부터 홈 연전은 안 셈
    if (x->>'a_mood')::boolean then sc := sc || jsonb_build_object('a', (sc->>'a')::int + 1, 'a_badges', (sc->'a_badges') || '"분위기 반등"'); end if;
    if (x->>'a_low5')::boolean then sc := sc || jsonb_build_object('a', (sc->>'a')::int + 1, 'a_badges', (sc->'a_badges') || '"원정 부진 반등"'); end if;
    h := (sc->>'h')::int; a := (sc->>'a')::int; df := abs(h - a); fh := l.line <= 0;
    zs := case when (not fh or abs(l.line) <= 6.5) = fh then 'home' else 'away' end;
    sd := case when h > a then 'home' when a > h then 'away' else zs end;
    sg := ((x->>'hs')::int - (x->>'as')::int) * case when sd = 'home' then 1 else -1 end;
    ln := case when sd = 'home' then l.line else -l.line end;
    nl := case when ln = trunc(ln) then ln + 0.5 else ln end;
    od := coalesce(case when nl = ln then case when sd = 'home' then l.home_odds else l.away_odds end end, 1.91);
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
    values (b.league, b.sport, b.game_id, b.game_date, b.start_at, b.home, b.away, 'pick', 'nba_v11', 'spread', sd, case when sd = 'home' then nl else -nl end, od, b.placed_at,
      sc || x || jsonb_build_object('raw', l.line, 'diff', df, 'small', sg, 'stars', case when df >= 2 then 3 else greatest(1, least(3, 1 + df + case when sg >= 2 then 1 when sg <= -2 then -1 else 0 end)) end, 'odds_est', nl <> ln, 'src', b.ctx->>'src'))
    on conflict (game_id, timing, strategy) do nothing;
    n := n + 1;
  end loop;
  return n;   -- 채점은 grade_flow_mock_bets
end $$;
select cron.schedule('mock-nba-v11', '9-59/10 * * * *', 'select public.run_nba_v11_mock()');
