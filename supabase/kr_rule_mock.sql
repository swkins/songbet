-- KBL·WKBL 고정 룰 모의베팅 (2026-12-25 사용자 요청 — 앱 추천 src/lib/krRule.ts와 같은 표, 고치면 둘 다)
--  시작 4시간 전 피나클 마지막 핸디 기준점. 정수는 0.5 올린 칸(3 → 3.5)이고 거는 기준점도 그 칸.
--  정수를 .5로 옮기면 배당은 반 점 = 1.75%p로 고쳐 추정 (ctx.odds_est). 승 = line 0 + 피나클 승패 배당(없으면 안 넣음).
--  timing 'pick', strategy kr_rule_kbl · kr_rule_wkbl3 — 채점은 grade_flow_mock_bets
insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('kr_rule_kbl', 'KBL 룰 (지금 추천): 2.5까지 원정 · 3.5~4.5 홈 핸디 · 5.5부터 플핸', 'spread', '사용자 룰', '시작 4시간 전 피나클 기준점, 흐름 안 봄, 패스 없음', 1),
 ('kr_rule_wkbl3', 'WKBL 룰 (지금 추천): 5시즌 과거 성적이 나은 쪽 (승은 1.30 이상)', 'spread', '사용자 룰', '시작 4시간 전 피나클 기준점, 흐름 안 봄, 패스 없음', 1)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;
update public.mock_strategies set label = 'WKBL 예전 룰: 역배 +2.5↑ 플핸 · +2 이하 생역배' where key = 'wkbl_rule';
-- 처음 WKBL 룰(2026-12-25 오전, 15경기 7승 −13.1%)은 kr_rule_wkbl — 기록만 남기고 끔
update public.mock_strategies set active = false where key in ('kr_rule_wkbl', 'kr_rule_wkbl2');   -- wkbl2 = 4시즌으로 고른 표

create or replace function public.kr_rule_place(p_league text, p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql security definer set search_path = public as $$
declare sp record; ml record; fav text; dog text; ab numeric; bk numeric; sd text; win boolean := false; od numeric; ln numeric; fm numeric; key text := case when p_league = 'KBL' then 'kr_rule_kbl' else 'kr_rule_wkbl3' end;
begin
  if exists (select 1 from mock_bets where game_id = p_gid and timing = 'pick' and strategy = key) then return 0; end if;
  select line, home_odds, away_odds into sp from odds_lines
    where game_id = p_gid and market = 'spread' and source = 'pinnacle' and fetched_at <= p_asof order by fetched_at desc limit 1;
  if not found then return 0; end if;
  select home_odds, away_odds into ml from odds_snapshots
    where game_id = p_gid and source = 'pinnacle' and fetched_at <= p_asof and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
  fav := case when sp.line < 0 then 'home' when sp.line > 0 then 'away' when ml.away_odds < ml.home_odds then 'away' else 'home' end;
  dog := case when fav = 'home' then 'away' else 'home' end;
  ab := abs(sp.line); bk := greatest(1.5, case when ab = trunc(ab) then ab + 0.5 else ab end);
  fm := case when fav = 'home' then ml.home_odds else ml.away_odds end;
  if p_league = 'KBL' then
    if bk <= 1.5 then sd := 'away'; win := fav = 'home';
    elsif bk <= 2.5 then sd := 'away';
    elsif bk <= 4.5 then sd := 'home';
    elsif bk <= 5.5 then sd := 'away'; win := fav = 'away';
    else sd := dog; end if;
  else
    if bk <= 1.5 then sd := 'home'; win := true;
    elsif bk <= 2.5 then sd := 'away'; win := true;
    elsif bk <= 3.5 then sd := fav; win := true;
    elsif bk <= 4.5 then sd := 'home'; win := fav = 'away';
    elsif bk <= 5.5 then sd := 'home'; win := fav = 'home';
    elsif bk <= 6.5 then sd := fav; win := true;
    elsif bk <= 8.5 then sd := fav; win := coalesce(fm >= 1.30, bk <= 7.5);   -- 정배 승 1.30 미만이면 정배 마핸
    elsif bk <= 10.5 then sd := 'home';
    else sd := dog; end if;
  end if;
  if win then
    if ml.home_odds is null then return 0; end if;
    ln := 0; od := case when sd = 'home' then ml.home_odds else ml.away_odds end;
  else
    ln := case when (sd = 'home') = (sd = fav) then -bk else bk end;   -- 홈 기준 (홈 마핸·원정 플핸 = 음수)
    od := case when sd = 'home' then sp.home_odds else sp.away_odds end;
    od := 1 / (1 / od + (bk - ab) * 2 * case when sd = fav then -0.0175 else 0.0175 end);
  end if;
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values ('basketball', p_league, p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'pick', key, 'spread', sd, ln, round(od, 2), p_asof,
    jsonb_build_object('bucket', bk, 'fav', fav, 'pin_line', sp.line, 'fav_ml', fm, 'kind', case when win then 'win' when sd = fav then 'minus' else 'plus' end, 'odds_est', (not win and bk <> ab)));
  return 1;
end $$;

create or replace function public.run_kr_rule_mock() returns int language plpgsql security definer set search_path = public as $$
declare g record; n int := 0;
begin
  for g in
    select distinct on (x->>'id') s.league, x->>'id' gid, (x->>'start')::timestamptz st, x->'home'->>'name' home, x->'away'->>'name' away
    from game_schedules s, jsonb_array_elements(s.games) x
    where s.league in ('KBL', 'WKBL') and coalesce(x->>'start', '') <> ''
      and (x->>'start')::timestamptz between now() and now() + interval '4 hours'
    order by x->>'id', s.game_date desc
  loop
    n := n + public.kr_rule_place(g.league, g.gid, g.st, g.home, g.away, now());
  end loop;
  return n;
end $$;
revoke all on function public.kr_rule_place(text, text, timestamptz, text, text, timestamptz) from public, anon, authenticated;
revoke all on function public.run_kr_rule_mock() from public, anon, authenticated;
select cron.schedule('mock-kr-rule', '*/10 * * * *', 'select public.run_kr_rule_mock()');

-- 소급 (한 번): 2026-12-03~ 이미 끝난 경기, 시작 4시간 전 시점 + 채점
select sum(public.kr_rule_place(b.league, b.game_id, b.start_at, b.home, b.away, b.start_at - interval '4 hours'))
from (select distinct on (game_id) league, game_id, start_at, home, away from mock_bets where league in ('KBL', 'WKBL') and result_home is not null order by game_id) b;
update mock_bets b set result_home = r.hs, result_away = r.aws, graded_at = now(), push = false,
  hit = ((r.hs - r.aws) + b.line > 0) = (b.side = 'home'),
  profit = case when ((r.hs - r.aws) + b.line > 0) = (b.side = 'home') then round(b.odds - 1, 3) else -1 end
from (select game_id, max(result_home) hs, max(result_away) aws from mock_bets where league in ('KBL', 'WKBL') and result_home is not null group by 1) r
where b.strategy like 'kr_rule_%' and b.game_id = r.game_id and b.graded_at is null;
