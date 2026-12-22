-- 모의베팅 정리 (2026-12-23 사용자 요청 — 583개 → 65개, 목록은 active 칸). 방법을 켜고 끄기 = mock_strategies.active
-- 꺼진 방법은 새로 안 걸림 (mock_gate — 넣기 직전에 막음). 방법 줄 자체는 지우지 말 것: 줄이 없으면 켜진 것으로 본다.
alter table public.mock_strategies add column if not exists active boolean not null default true;
insert into public.mock_strategies (key, label, market, sort) values ('flow_pick_sx_st0', '배당 흐름 추천 (실제 추천) · ★0', 'spread', 999) on conflict (key) do nothing;
update public.mock_strategies set active = (key ~ '^fl_s_zn_' or key = any(string_to_array('fl_s_o25_up2_72,fl_s_o25_up4_72,fl_s_plus_rule_72,fl_fade2_sx_dog_72,fl_reversal_sx_dog_72,fl_s_sg_dog_0,nba_v1,nba_v3,nba_v4,nba_cl_v4,nba_cl_flow,nba_cl_ov,nba_cl_ov2,nba_cl_ov0,bkc_home,bkc_away,flow_pick,flow_pick_ou,wkbl_rule,fl_follow2,nba_dog3_ml,nba_steam_minus,nba_weak_b2b,kbl_flow_or_dog,vbo_rule,vbo_dog,vbo_fav,vbo_fav14_m,vbo_split_o35,vbo_split_u45,vb_u45_rule,vb_o35_rule,vb_pts_rec,vb_home_win,vb_fav_win,vb_dog_win,vb_dog_p15,vb_o35,vb_u45,vb_pts_over,vb_s1_o455,ovb_ml,ovb_hc',',')));

-- 막힌 줄이 있던 경기·시점 — '이 경기는 이미 봤다' 표시. 없으면 조건이 맞을 때까지 10분마다 다시 봐서 거는 시점이 늦어진다
create table if not exists public.mock_seen (game_id text not null, timing text not null, at timestamptz not null default now(), primary key (game_id, timing));
alter table public.mock_seen enable row level security;

create or replace function public.mock_gate() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.mock_strategies s where s.key = new.strategy and not s.active) then return new; end if;
  insert into public.mock_seen (game_id, timing) values (new.game_id, new.timing) on conflict do nothing;
  -- 부모는 껐지만 나눈 것(역배 쪽)은 남긴 방법: 부모 대신 나눈 줄만 넣음
  if new.strategy in ('fl_fade2_72', 'fl_reversal_72') and pg_trigger_depth() = 1 then
    insert into public.mock_bets (league, sport, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, placed_at, ctx, result_home, result_away, hit, push, profit, graded_at)
    select d.league, d.sport, d.game_id, d.game_date, d.start_at, d.home, d.away, d.timing, d.strategy, d.market, d.side, d.line, d.odds, d.placed_at, d.ctx, d.result_home, d.result_away, d.hit, d.push, d.profit, d.graded_at
    from public.mock_derive_rows(new) d on conflict (game_id, timing, strategy) do nothing;
  end if;
  return null;
end $$;
create or replace trigger mock_bets_gate before insert on public.mock_bets for each row execute function public.mock_gate();

-- run_flow_mock_bets: 이미 본 경기 판단을 '_72 줄이 있나' → 'h5 줄이나 mock_seen이 있나'로
do $do$ declare src text; a text := $q$and not exists (select 1 from public.mock_bets b where b.game_id = x->>'id' and b.timing = 'h5' and (s.sport <> 'soccer' or b.strategy like 'fl\_%\_72'))$q$;
begin
  src := pg_get_functiondef('public.run_flow_mock_bets'::regproc);
  if position('mock_seen' in src) > 0 then return; end if;
  if position(a in src) = 0 then raise exception 'anchor not found'; end if;
  execute replace(src, a, $q$and not exists (select 1 from public.mock_bets b where b.game_id = x->>'id' and b.timing = 'h5')
      and not exists (select 1 from public.mock_seen b where b.game_id = x->>'id' and b.timing = 'h5')$q$);
end $do$;

-- 결과 화면은 켜진 방법만 읽음
create or replace view public.v_mock_bet_stats as
select b.strategy, b.timing, b.market, s.label, s.source, s.note, s.sort,
  count(*) filter (where b.graded_at is not null and not coalesce(b.push, false)) as n,
  count(*) filter (where b.hit) as hits,
  count(*) filter (where b.push) as pushes,
  round(sum(b.profit) filter (where b.graded_at is not null), 2) as profit,
  count(*) filter (where b.graded_at is not null and not coalesce(b.push, false) and b.game_date >= current_date - 7) as n7,
  count(*) filter (where b.hit and b.game_date >= current_date - 7) as hits7,
  count(*) filter (where b.graded_at is null) as pending,
  max(b.game_date) as last_date, b.league, max(b.sport) as sport, coalesce(s.active, true) as active
from public.mock_bets b left join public.mock_strategies s on s.key = b.strategy
group by b.strategy, b.timing, b.market, s.label, s.source, s.note, s.sort, b.league, s.active;

-- 통째로 꺼진 묶음의 자동 실행 끔 (NBA 예전 방법 · 체급). NBA 픽 채점은 grade_flow_mock_bets가 함
select cron.alter_job(jobid, active := false) from cron.job where jobname in ('mock-nba-pre22', 'mock-nba-close', 'mock-nba-grade', 'mock-tier');
