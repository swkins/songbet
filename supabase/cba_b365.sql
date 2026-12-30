-- CBA 기준 배당 = Bet365 (2026-12-30 사용자 요청 — KBL과 같은 방식). Bet365 핸디가 있는 경기는 통째로 Bet365, 없으면 피나클. 룰(cbaRule.ts)은 그대로.
--  뷰 두 개의 지금 정의는 이 파일 (kbl_b365.sql 다음). 모의베팅 cba_rule은 ctx.src로 출처 구분, 이미 걸린 줄은 그대로.
create or replace view public.main_lines with (security_invoker = on) as
  select o.id, o.fetched_at, o.league, o.game_date, o.game_id, o.market, o.line, o.home_odds, o.away_odds, o.open_line, o.open_home, o.open_away, o.books, o.source, o.max_stake, false as b365
    from public.odds_lines o
   where o.source = 'pinnacle' and not (o.league in ('NBA', 'KBL', 'CBA') and exists (select 1 from public.b365_lines b where b.game_id = o.game_id and b.market = 'spread'))
  union all
  select l.id, l.fetched_at, l.league, l.game_date, l.game_id, l.market, l.line, l.home_odds, l.away_odds, null::numeric, null::numeric, null::numeric, l.books, 'bet365'::text, null::numeric, false
    from public.b365_lines l
   where l.league in ('NBA', 'KBL', 'CBA') and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread')
  union all   -- Bet365 오픈 기준점 (첫 기록 1분 전, b365 = true)
  select -l.id, l.fetched_at - interval '1 minute', l.league, l.game_date, l.game_id, l.market, l.open_line, l.open_home, l.open_away, null::numeric, null::numeric, null::numeric, l.books, 'bet365'::text, null::numeric, true
    from (select distinct on (game_id, market) * from public.b365_lines where league in ('NBA', 'KBL', 'CBA') order by game_id, market, fetched_at, id) l
   where l.open_line is not null and l.open_home > 1 and l.open_away > 1 and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread');
create or replace view public.main_odds with (security_invoker = on) as
  select o.id, o.fetched_at, o.league, o.game_date, o.game_id, o.source, o.home_odds, o.away_odds, o.match_name, false as b365
    from public.odds_snapshots o
   where o.source = 'pinnacle' and not (o.league in ('NBA', 'KBL', 'CBA') and exists (select 1 from public.b365_lines b where b.game_id = o.game_id and b.market = 'spread'))
  union all
  select l.id, l.fetched_at, l.league, l.game_date, l.game_id, 'bet365'::text, l.home_odds, l.away_odds, l.match_name, false
    from public.b365_odds l
   where l.league in ('NBA', 'KBL') and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread')
  union all
  select -l.id, l.fetched_at - interval '1 minute', l.league, l.game_date, l.game_id, 'bet365'::text, l.open_home, l.open_away, l.match_name, true
    from (select distinct on (game_id) * from public.b365_odds where league in ('NBA', 'KBL') order by game_id, fetched_at, id) l
   where l.open_home > 1 and l.open_away > 1 and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread')
  union all   -- CBA 승패는 odds_snapshots '365-bet365'에 쌓인다
  select l.id, l.fetched_at, l.league, l.game_date, l.game_id, 'bet365'::text, l.home_odds, l.away_odds, l.match_name, false
    from public.odds_snapshots l
   where l.league = 'CBA' and l.source = '365-bet365' and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread')
  union all
  select -l.id, l.fetched_at - interval '1 minute', l.league, l.game_date, l.game_id, 'bet365'::text, l.open_home, l.open_away, l.match_name, true
    from (select distinct on (game_id) * from public.odds_snapshots where league = 'CBA' and source = '365-bet365' order by game_id, fetched_at, id) l
   where l.open_home > 1 and l.open_away > 1 and exists (select 1 from public.b365_lines b where b.game_id = l.game_id and b.market = 'spread');

create or replace function public.cba_rule_place(p_gid text, p_start timestamptz, p_home text, p_away text, p_asof timestamptz)
returns int language plpgsql security definer set search_path = public as $$
declare sp record; b record; d numeric; heat boolean; sd text; fav text; ab numeric; bk numeric; od numeric;
begin
  if exists (select 1 from mock_bets where game_id = p_gid and timing = 'pick' and strategy = 'cba_rule') then return 0; end if;
  select line, home_odds, away_odds, source into sp from main_lines
    where game_id = p_gid and market = 'spread' and fetched_at <= p_asof order by fetched_at desc limit 1;
  if not found then return 0; end if;
  select home_odds h, away_odds a, open_home oh, open_away oa into b from odds_snapshots
    where game_id = p_gid and source = '365-bet365' and fetched_at <= p_asof and home_odds > 1 and away_odds > 1 and open_home > 1 and open_away > 1 order by fetched_at desc limit 1;
  if not found then return 0; end if;
  d := (1 / b.h) / (1 / b.h + 1 / b.a) - (1 / b.oh) / (1 / b.oh + 1 / b.oa);
  heat := d >= 0.08;
  sd := case when heat then 'away' else 'home' end;
  fav := case when sp.line < 0 then 'home' when sp.line > 0 then 'away' when b.h <= b.a then 'home' else 'away' end;
  ab := abs(sp.line); bk := case when ab = trunc(ab) then ab + 0.5 else ab end;
  od := case when sd = 'home' then sp.home_odds else sp.away_odds end;
  od := 1 / (1 / od + (bk - ab) * 2 * case when sd = fav then -0.0175 else 0.0175 end);
  insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx)
  values ('basketball', 'CBA', p_gid, (p_start at time zone 'Asia/Seoul')::date, p_start, p_home, p_away, 'pick', 'cba_rule', 'spread', sd,
    case when fav = 'home' then -bk else bk end, round(od, 2), p_asof,
    jsonb_build_object('heat', heat, 'move', round(d * 100, 1), 'pin_line', sp.line, 'src', sp.source, 'fav', fav, 'b365_open', jsonb_build_array(b.oh, b.oa), 'b365_now', jsonb_build_array(b.h, b.a), 'odds_est', bk <> ab));
  return 1;
end $$;
