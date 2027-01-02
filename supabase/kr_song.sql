-- 농구 송모델 (KBL·WKBL 시험, 2027-01-02 사용자 요청) — 계산은 여기 한 곳, 화면(src/lib/krSong.ts)과 모의베팅이 같이 씀
--  logit 모델 = logit 배당 승률 + 0.018×(두 팀 경기력 차) − 0.19×백투백 차 − 0.59×주공격 외국인 직전 경기 결장 차(KBL)
--  경기력 = 실제 점수차 − 마감 기준점 예상 점수차, 이번 시즌 최근 4경기 4:3:2:1 가중 평균(기준점 있는 3경기부터)
--  V2 (같은 날 사용자 요청): − 0.3×시즌 접전 운 차(5점 이내 승−패 ÷ (접전 수+4)) − 0.02×3점슛 운 차(최근 2경기, 리그 평균 성공률보다 더 넣은 점수, 내 팀 − 상대)
--  0.018 = 배구 송모델 크기를 점수로 옮긴 값 (KBL 과거로 맞추면 0에 가까움 — scripts/kr_song_backtest.py), 백투백·결장은 KBL로 맞춘 값. 최근 4경기 접전 운은 배구와 달리 안 통해 뺌. 3점은 KBL 2시즌으로 맞춘 값을 WKBL에도 씀
create or replace view public.v_kr_form as
with a as (
  select t.league, t.game_date, t.team home, t.opp away, t.team_score hs, t.opp_score ascore,
    case when t.league = 'WKBL' then 'wkbl-' || to_char(t.game_date, 'YYYYMMDD') || '-' || (row_number() over (partition by t.league, t.game_date order by substring(t.game_id from '\d+$')::int) - 1) else t.game_id end gid
  from (select distinct on (league, game_id) * from v_team_games where league in ('KBL', 'WKBL') and is_home and game_date >= '2026-10-01') t
), s as (   -- 오늘 끝난 경기 (기록은 다음 날 새벽에 들어온다)
  select g.league, (((e->>'start')::timestamptz) at time zone 'Asia/Seoul')::date game_date, e->'home'->>'name' home, e->'away'->>'name' away, (e->'home'->>'score')::numeric hs, (e->'away'->>'score')::numeric ascore, e->>'id' gid
  from game_schedules g, jsonb_array_elements(g.games) e
  where g.league in ('KBL', 'WKBL') and e->>'status' = '종료' and e->'home'->>'score' ~ '^\d+$' and e->'away'->>'score' ~ '^\d+$'
), u as (select * from a union all select * from s where not exists (select 1 from a where a.gid = s.gid))
select u.league, u.gid, u.game_date, u.home, u.away, u.hs, u.ascore, l.line, l.source
from u left join lateral (select line, source from main_lines m where m.game_id = u.gid and m.market = 'spread' and m.line is not null order by m.fetched_at desc limit 1) l on true
where u.hs <> u.ascore;
revoke all on public.v_kr_form from anon, authenticated;

create or replace function public.kr_song_team(p_league text, p_team text, p_day date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r record; n int := 0; sw numeric := 0; sv numeric := 0; w numeric; x numeric; e numeric; js jsonb := '[]'; lastd date; o text := null; k record; i int := 0; cw int; cl int; three numeric; av numeric;
begin
  for r in select *, home = p_team h from v_kr_form where league = p_league and p_team in (home, away) and game_date < p_day order by game_date desc limit 12 loop
    i := i + 1; if i = 1 then lastd := r.game_date; end if;
    if r.line is null or n >= 4 then continue; end if;
    n := n + 1; w := 5 - n; e := case when r.h then -r.line else r.line end; x := case when r.h then r.hs - r.ascore else r.ascore - r.hs end;
    sw := sw + w; sv := sv + w * (x - e);
    js := js || jsonb_build_object('d', r.game_date, 'opp', case when r.h then r.away else r.home end, 'h', r.h, 'm', x, 'e', e);
  end loop;
  if p_league = 'KBL' then   -- 최근 5경기(직전 빼고)에서 가장 많이 뛴 외국인이 직전 경기에 5분도 안 뜀
    with g as (select distinct game_date from player_game_stats where league = 'KBL' and team = p_team and game_date < p_day order by game_date desc limit 6),
    t as (select p.player_id, p.player_name, sum(p.minutes) filter (where p.game_date < (select max(game_date) from g)) m, coalesce(sum(p.minutes) filter (where p.game_date = (select max(game_date) from g)), 0) l, (select count(*) from g) - 1 c
      from player_game_stats p join player_kinds kk on kk.league = 'KBL' and kk.player_id = p.player_id and kk.kind = '외국인' where p.league = 'KBL' and p.team = p_team and p.game_date in (select game_date from g) group by 1, 2)
    select * into k from t where m is not null order by m desc limit 1;
    if found and k.c >= 3 and k.m / k.c >= 18 and k.l < 5 then o := k.player_name; end if;
  end if;
  select count(*) filter (where mg > 0), count(*) filter (where mg < 0) into cw, cl from (select case when home = p_team then hs - ascore else ascore - hs end mg from v_kr_form where league = p_league and p_team in (home, away) and game_date < p_day) q where abs(mg) <= 5;
  select sum(tpm)::numeric / nullif(sum(tpa), 0) into av from player_game_stats where league = p_league and game_date >= '2026-10-01' and game_date < p_day;
  select avg(q.l) into three from (select 3 * sum((s.tpm - av * s.tpa) * case when s.team = p_team then 1 else -1 end) l from player_game_stats s
    where s.league = p_league and s.game_id in (select game_id from player_game_stats where league = p_league and team = p_team and game_date >= '2026-10-01' and game_date < p_day group by game_id order by max(game_date) desc limit 2) group by s.game_id) q;
  return jsonb_build_object('cw', cw, 'cl', cl, 'three', round(coalesce(three, 0), 1), 'v', case when n >= 3 then round(sv / sw, 1) end, 'n', n, 'games', js, 'b2b', coalesce(p_day - lastd = 1, false), 'out', o);
end $$;
revoke all on function public.kr_song_team(text, text, date) from public, anon, authenticated;

create or replace function public.kr_song_calc(p_league text, p_gid text, p_home text, p_away text, p_start timestamptz, p_asof timestamptz) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare h jsonb; a jsonb; m record; l record; z numeric; f numeric; b numeric; o numeric; c numeric; t numeric; day date := (p_start at time zone 'Asia/Seoul')::date; pm numeric; p numeric;
begin
  h := kr_song_team(p_league, p_home, day); a := kr_song_team(p_league, p_away, day);
  select home_odds ho, away_odds ao into m from main_odds where game_id = p_gid and home_odds > 1 and away_odds > 1 and fetched_at <= p_asof and fetched_at < p_start order by fetched_at desc limit 1;
  select line, home_odds ho, away_odds ao into l from main_lines where game_id = p_gid and market = 'spread' and line is not null and fetched_at <= p_asof and fetched_at < p_start order by fetched_at desc limit 1;
  if h->>'v' is null or a->>'v' is null or m.ho is null then return jsonb_build_object('gid', p_gid, 'home', h, 'away', a, 'p', null); end if;
  p := m.ao / (m.ho + m.ao);
  f := 0.018 * ((h->>'v')::numeric - (a->>'v')::numeric);
  b := -0.19 * ((h->>'b2b')::boolean::int - (a->>'b2b')::boolean::int);
  o := -0.59 * ((h->>'out' is not null)::int - (a->>'out' is not null)::int);
  c := -0.3 * (((h->>'cw')::numeric - (h->>'cl')::numeric) / ((h->>'cw')::numeric + (h->>'cl')::numeric + 4) - ((a->>'cw')::numeric - (a->>'cl')::numeric) / ((a->>'cw')::numeric + (a->>'cl')::numeric + 4));
  t := -0.02 * ((h->>'three')::numeric - (a->>'three')::numeric);
  z := ln(p / (1 - p)) + f + b + o + c + t; pm := 1 / (1 + exp(-z));
  return jsonb_build_object('gid', p_gid, 'home', h, 'away', a, 'p', round(p, 4), 'pm', round(pm, 4), 'z', jsonb_build_array(round(f, 4), round(b, 4), round(o, 4), round(c, 4), round(t, 4)),
    'ho', m.ho, 'ao', m.ao, 'line', l.line, 'lh', l.ho, 'la', l.ao, 'side', case when pm >= p then 'home' else 'away' end, 'd', round(100 * abs(pm - p), 1), 'lv', case when abs(pm - p) >= 0.06 then '강' when abs(pm - p) >= 0.02 then '중' else '미세' end);
end $$;
revoke all on function public.kr_song_calc(text, text, text, text, timestamptz, timestamptz) from public, anon, authenticated;

-- 화면용: 어제~내일 경기 전부 (공개 경기 자료만)
create or replace function public.kr_song_now() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(kr_song_calc(league, gid, home, away, st, now())), '[]') from (
    select distinct on (e->>'id') s.league, e->>'id' gid, e->'home'->>'name' home, e->'away'->>'name' away, (e->>'start')::timestamptz st
    from game_schedules s, jsonb_array_elements(s.games) e where s.league in ('KBL', 'WKBL') and coalesce(e->>'start', '') <> '' and (e->>'start')::timestamptz > now() - interval '12 hours' order by e->>'id', s.game_date desc) q
$$;
revoke all on function public.kr_song_now() from public;
grant execute on function public.kr_song_now() to anon, authenticated;

-- 모의베팅: 시작 4시간~4시간 30분 전, 전 경기 — 핸디(kr_song, 정수는 .5로)와 승(kr_song_ml, 1.30 이상)
insert into public.mock_strategies (key, label, market, source, note, sort, active) values
 ('kr_song', '송모델(농구 시험) — 배당보다 높은 쪽 핸디', 'spread', '사용자 모델', '시작 4시간 전, 2027-01-03 경기부터 · ctx.lv 강/중/미세', -4, true),
 ('kr_song_ml', '송모델(농구 시험) — 배당보다 높은 쪽 승', 'spread', '사용자 모델', '승 배당 1.30 이상만, 2027-01-03 경기부터', -3, true)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort, active = true;
create or replace function public.run_kr_song_mock() returns int language plpgsql security definer set search_path = public as $$
declare g record; c jsonb; h boolean; l numeric; bl numeric; od numeric; x jsonb; n int := 0;
begin
  for g in
    select distinct on (e->>'id') s.sport, s.league, e->>'id' gid, (e->>'start')::timestamptz st, e->'home'->>'name' home, e->'away'->>'name' away
    from game_schedules s, jsonb_array_elements(s.games) e
    where s.league in ('KBL', 'WKBL') and coalesce(e->>'start', '') <> '' and (e->>'start')::timestamptz between now() + interval '4 hours' and now() + interval '4 hours 30 minutes'
      and not exists (select 1 from mock_bets b where b.game_id = e->>'id' and b.strategy in ('kr_song', 'kr_song_ml')) order by e->>'id', s.game_date desc
  loop
    c := kr_song_calc(g.league, g.gid, g.home, g.away, g.st, now());
    if c->>'pm' is null then continue; end if;
    h := c->>'side' = 'home'; l := (c->>'line')::numeric; x := jsonb_build_object('lv', c->'lv', 'd', c->'d', 'p', c->'p', 'pm', c->'pm', 'z', c->'z', 'fh', c->'home'->'v', 'fa', c->'away'->'v', 'line', l);
    if l <> 0 then
      bl := case when l = trunc(l) then l + 0.5 * sign(l) else l end;
      od := 1 / (1 / (case when h then c->>'lh' else c->>'la' end)::numeric + (bl - l) * (case when h then 1 else -1 end) * 2 * 0.0175);
      insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
      values (g.sport, g.league, g.gid, (g.st at time zone 'Asia/Seoul')::date, g.st, g.home, g.away, 'pick', 'kr_song', 'spread', c->>'side', bl, round(od, 2), now(), x) on conflict (game_id, timing, strategy) do nothing;
      n := n + 1;
    end if;
    od := (case when h then c->>'ho' else c->>'ao' end)::numeric;
    if od >= 1.30 then
      insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
      values (g.sport, g.league, g.gid, (g.st at time zone 'Asia/Seoul')::date, g.st, g.home, g.away, 'pick', 'kr_song_ml', 'spread', c->>'side', 0, od, now(), x) on conflict (game_id, timing, strategy) do nothing;
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.run_kr_song_mock() from public, anon, authenticated;
select cron.schedule('mock-kr-song', '4-59/10 * * * *', 'select public.run_kr_song_mock()');
