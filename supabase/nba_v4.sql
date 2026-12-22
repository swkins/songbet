-- NBA v4 (2026-12-22 사용자 요청 — 박빙은 핸디 말고 일반승, 소액 테스트). 화면 nbaV4(src/lib/flowPick.ts)와 같은 계산.
--  지금 피나클 기준점 3.5 이하: 처음 받은 기준점 대비 역배 쪽 1점↑ → 역배 승 · 그 밖 → 오버롤(결장 반영, predictions.raw) 높은 팀 승 / 그 밖 기준점 = v3 그대로
--  모의베팅 timing 'pick', 시점 = v1~v3와 같은 시작 12시간 전 (flow_pick 줄의 placed_at). 일반승 = market spread · line 0 · odds 승 배당
--  오버롤 예측이 아직 없으면 저장될 때까지 기다렸다가 넣는다 (10분마다). 비교: nba_cl_v3·nba_cl_flow·nba_cl_ov·nba_cl_drop = 박빙 경기만
insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('nba_v4', 'NBA v4 · v3 + 박빙 일반승 (실제 추천)', 'spread', 'pinnacle', '3.5 이하: 역배 쪽 1점↑ → 역배 승, 그 밖 오버롤 높은 팀 승 · 그 밖 기준점은 v3', 644),
 ('nba_cl_v4', '[박빙] v4 — 일반승', 'spread', 'pinnacle', '기준점 3.5 이하 경기만 v4', 645),
 ('nba_cl_v3', '[박빙] v3 — 정배 마핸 (비교)', 'spread', 'pinnacle', '기준점 3.5 이하 경기만 v3', 646),
 ('nba_cl_flow', '[박빙] 역배 쪽 1점↑ → 역배 승', 'spread', 'pinnacle', '2011-21 737건 47.4% +4.1%', 647),
 ('nba_cl_ov', '[박빙] 오버롤 높은 팀 승', 'spread', 'pinnacle', '박빙 경기 전부, 결장 반영 오버롤', 648),
 ('nba_cl_ov2', '[박빙] 오버롤 차 2점 이상 → 높은 팀 승', 'spread', 'pinnacle', '2026-12-23 경기부터 새로 기록 (소급 없음)', 648),
 ('nba_cl_ov0', '[박빙] 오버롤 차 2점 미만 → 높은 팀 승', 'spread', 'pinnacle', '2026-12-23 경기부터 새로 기록 (소급 없음)', 648),
 ('nba_cl_drop', '[박빙] 라인 그대로 · 배당 떨어진 쪽 승 (비교)', 'spread', 'pinnacle', '일반승 배당(없으면 핸디 배당) 처음 대비 조금이라도 하락', 649)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;
update public.mock_strategies set label = 'NBA v3 · v2 + 백투백' where key = 'nba_v3';

create or replace function public.run_nba_v4_mock() returns integer
language plpgsql security definer set search_path to 'public' as $$
declare
  b public.mock_bets; v3 public.mock_bets; r public.mock_bets; l0 record; l1 record; m0 record; m1 record; pr record;
  raw numeric; ov numeric; oh numeric; oa numeric; todog numeric; mv numeric; fs text; ds text; k text; sd text; z text; n int := 0; v numeric;
begin
  for b in select * from public.mock_bets x where x.league = 'NBA' and x.timing = 'pick' and x.strategy = 'flow_pick'
      and not exists (select 1 from public.mock_bets y where y.game_id = x.game_id and y.timing = 'pick' and y.strategy = 'nba_v4')
  loop
    select * into v3 from public.mock_bets where game_id = b.game_id and timing = 'pick' and strategy = 'nba_v3';
    if v3.game_id is null then continue; end if;
    select line, home_odds, away_odds into l1 from public.odds_lines where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at order by fetched_at desc limit 1;
    raw := l1.line;
    if raw is null or abs(raw) > 3.5 then
      r := v3; r.strategy := 'nba_v4';
      insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
      values (r.league, r.sport, r.game_id, r.game_date, r.start_at, r.home, r.away, r.timing, r.strategy, r.market, r.side, r.line, r.odds, r.placed_at, r.ctx, r.result_home, r.result_away, r.hit, r.push, r.profit, r.graded_at)
      on conflict (game_id, timing, strategy) do nothing;
      n := n + 1; continue;
    end if;
    select (p.raw->>'ovDiff')::numeric + coalesce((p.raw->>'injDiff')::numeric, 0) d, p.odds_home, p.odds_away into pr
      from public.predictions p where p.league = 'NBA' and p.game_id = b.game_id and p.created_at < p.start_at and p.raw ? 'ovDiff';
    if pr.d is null then continue; end if;                 -- 오버롤 저장 전 — 다음에 다시
    ov := pr.d;
    select line, home_odds, away_odds into l0 from public.odds_lines where game_id = b.game_id and market = 'spread' and source = 'pinnacle' and fetched_at <= b.placed_at order by fetched_at, id limit 1;
    select home_odds, away_odds into m0 from public.odds_snapshots where game_id = b.game_id and source = 'pinnacle' and fetched_at <= b.placed_at and home_odds > 1 and away_odds > 1 order by fetched_at limit 1;
    select home_odds, away_odds into m1 from public.odds_snapshots where game_id = b.game_id and source = 'pinnacle' and fetched_at <= b.placed_at and home_odds > 1 and away_odds > 1 order by fetched_at desc limit 1;
    oh := coalesce(m1.home_odds, pr.odds_home); oa := coalesce(m1.away_odds, pr.odds_away);
    if oh is null or oa is null then continue; end if;
    fs := case when raw < 0 then 'home' else 'away' end; ds := case when raw < 0 then 'away' else 'home' end;
    todog := case when raw = 0 then 0 when raw < 0 then raw - l0.line else l0.line - raw end;
    mv := null;
    if l0.line = raw then
      if m0.home_odds is not null then mv := (1/m1.home_odds)/(1/m1.home_odds + 1/m1.away_odds) - (1/m0.home_odds)/(1/m0.home_odds + 1/m0.away_odds);
      else mv := (1/l1.home_odds)/(1/l1.home_odds + 1/l1.away_odds) - (1/l0.home_odds)/(1/l0.home_odds + 1/l0.away_odds); end if;
    end if;
    foreach k in array array['nba_cl_v3', 'nba_cl_flow', 'nba_cl_ov', 'nba_cl_ov2', 'nba_cl_ov0', 'nba_cl_drop', 'nba_cl_v4', 'nba_v4'] loop
      if k = 'nba_cl_v3' then
        r := v3; r.strategy := k;
      else
        sd := case k when 'nba_cl_flow' then case when todog >= 1 then ds end
                     when 'nba_cl_drop' then case when mv > 0.0005 then 'home' when mv < -0.0005 then 'away' end
                     when 'nba_cl_ov' then case when ov > 0 then 'home' when ov < 0 then 'away' end
                     when 'nba_cl_ov2' then case when b.game_date >= '2026-12-23' and abs(round(ov, 1)) >= 2 then case when ov > 0 then 'home' else 'away' end end
                     when 'nba_cl_ov0' then case when b.game_date >= '2026-12-23' and abs(round(ov, 1)) < 2 then case when ov > 0 then 'home' when ov < 0 then 'away' end end
                     else case when todog >= 1 then ds when ov > 0 then 'home' when ov < 0 then 'away' else fs end end;
        if sd is null then continue; end if;
        z := case when k in ('nba_v4', 'nba_cl_v4') then case when todog >= 1 then 'close_flow' else 'close_ov' end else k end;
        r := b; r.strategy := k; r.market := 'spread'; r.side := sd; r.line := 0; r.odds := case when sd = 'home' then oh else oa end;
        r.ctx := jsonb_build_object('zone', z, 'raw', raw, 'open', l0.line, 'to_dog', todog, 'ov', round(ov, 1), 'win', true, 'df', case when raw = 0 then null when sd = fs then 'fav' else 'dog' end,
          'stars', case when todog >= 1 and r.odds >= 2.2 then 2 else 1 end, 'ml_src', case when m1.home_odds is null then 'pred' else 'pinnacle' end, 'drop', round(mv * 100, 2));
        r.push := null; r.hit := null; r.profit := null;
        if b.result_home is not null then
          v := b.result_home - b.result_away;
          r.push := false; r.hit := (v > 0) = (sd = 'home'); r.profit := case when r.hit then round(r.odds - 1, 3) else -1 end;
        end if;
      end if;
      insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
      values (r.league, r.sport, r.game_id, r.game_date, r.start_at, r.home, r.away, r.timing, r.strategy, r.market, r.side, r.line, r.odds, r.placed_at, r.ctx, r.result_home, r.result_away, r.hit, r.push, r.profit, r.graded_at)
      on conflict (game_id, timing, strategy) do nothing;
    end loop;
    n := n + 1;
  end loop;
  return n;
end $$;
select cron.schedule('mock-nba-v4', '3-59/10 * * * *', 'select public.run_nba_v4_mock()');
-- 오버롤(경기 전 예측) 저장: 19:35 KST (사용자 요청으로 당김 — EPM 19:13 → 부상 명단 19:25 뒤) · 20:50 (부상 명단 20:33 뒤 갱신) · 21:30은 그대로
select cron.schedule('collect-injuries-early', '25 10 * * *', 'select public.run_collect_injuries()');
select cron.schedule('snapshot-pred-nba-early', '35 10 * * *', 'select public.run_snapshot_predictions(''nba'')');
select cron.schedule('snapshot-pred-nba-mid', '50 11 * * *', 'select public.run_snapshot_predictions(''nba'')');
select public.run_nba_v4_mock();
