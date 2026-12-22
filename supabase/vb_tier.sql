-- 배구 체급 = 포지션별 여러 능력의 균형 (2026-11-25 사용자 요청 — 하나만 잘하는 게 아니라 이것저것 고르고 범실 적어야 체급이 높다)
-- 예전: 득점 + 0.15 세트 + 0.3 디그 + 0.3 리시브 − 0.5 범실 (경기당 양) → 공격수·많이 뛴 선수 위주.
-- 지금: 같은 리그·시즌·포지션 선수들 안에서 능력마다 z점수(±3까지)를 내고 평균 — 범실(세트당)은 낮을수록 좋게, 다른 능력과 같은 무게.
--   OP: 공격성공률·세트당 득점·서브·블로킹·범실 / OH: + 리시브 효율·디그 / MB: 공격성공률·블로킹·득점·서브·범실
--   S: 세트(토스)·디그·서브·블로킹·범실 / L: 디그·리시브 효율·범실
-- 근거 (scripts/vleague_tier_backtest.py, KOVO 선수 시즌 기록 2021-22~2025-26, 지난 시즌 체급 → 다음 시즌 경기, 1,008경기 시즌 하나씩 빼고):
--   (KOVO 선수 기록에 섞인 감독·코치 — 기록 전부 0 — 를 뺀 뒤) 팀 전력만 LL 예전 0.6713 → 균형(범실 0.5배) 0.6628, 팀 레이팅과 합치면 0.6356 → 0.6344.
--   약점 감점(평균 아래 능력 추가 감점)은 0.5배 0.6654·1배 0.6659로 나빠짐, 범실 1배 0.6642·2배 0.6730·빼기 0.6638.
-- v_player_season의 배구 gmsc = 이 균형 점수(z 평균). 화면은 리그 안 백분위로 100점 (농구와 같은 눈금).
-- 지난 시즌(2025-26) 체급은 player_base에 같은 점수로 넣었다 (KOVO 선수 시즌 기록, scripts/vleague_base_insert.py) — 이번 시즌 경기가 적을 때 섞인다.

-- 2026-12-03 (사용자 요청 — 많이 뛰고 많이 때린 선수가 유리하지 않게, 시도 대비 성공으로): 공격 성공률 → 공격 효율((득점 − 막힘 − 범실) ÷ 시도), 세트당 득점 뺌.
--   근거 scripts/vleague_rate_backtest.py (KOVO /stat/player-records 2020-21~2026-27, 지난 시즌 체급 → 다음 시즌 경기, 앞 2시즌으로 계수·뒤 3시즌 560경기 확인):
--   팀 전력만 LL 지금 0.6592 → 0.6579, 레이팅과 합치면 0.6380 → 0.6378 (차이는 작음). 서브·디그·블로킹까지 전부 시도 대비로 바꾸면 0.6789로 나빠짐 —
--   서브는 모두 돌아가며 해서 세트당이 곧 기회당이고, 블로킹 시도는 상대가 정해서 세트당이 낫다. 그래서 그 셋은 세트당 그대로.

create or replace function public.vb_rates(s jsonb) returns jsonb language sql immutable as $$
  with v as (select nullif((s->>'setCount')::numeric, 0) as sets,
                    coalesce((s->>'attackSuccess')::numeric,0) as atks, coalesce((s->>'blockSuccess')::numeric,0) as blks, coalesce((s->>'serveSuccess')::numeric,0) as srvs,
                    coalesce((s->>'setSuccess')::numeric,0) as sts, coalesce((s->>'digSuccess')::numeric,0) as digs,
                    coalesce((s->>'attackError')::numeric,0) + coalesce((s->>'serveError')::numeric,0) + coalesce((s->>'blockError')::numeric,0) + coalesce((s->>'setError')::numeric,0) as errs,
                    coalesce((s->>'attackSuccessPercent')::numeric,0) as atk, coalesce((s->>'receiveSuccessPercent')::numeric,0) as rcv,
                    coalesce((s->>'attackTry')::numeric,0) as att, coalesce((s->>'attackFail')::numeric,0) as atf, coalesce((s->>'attackError')::numeric,0) as ate)
  select case when sets is null then null else jsonb_build_object('sets', sets, 'pts', (atks+blks+srvs)/sets, 'atk', atk, 'blk', blks/sets, 'srv', srvs/sets,
    -- 공격 효율 = (득점 − 막힘 − 범실) ÷ 시도 (2026-12-03)
    'eff', case when att > 0 then (atks - atf - ate) / att * 100 end,
    'st', sts/sets, 'rcv', rcv, 'dig', digs/sets, 'err', errs/sets) end from v
$$;

-- 2026-12-06 (사용자 요청 — 레오가 정지석보다 낮게 나왔다: OK 시절 아포짓 시즌을 지금 KOVO 포지션(아웃사이드)으로 채점해 리시브·디그 0점이 깎았다,
--   "각 횟수별로 비중이 높은 것을 많이 반영하고 적게 한 것은 조금"):
--   ① 포지션 = 그 시즌 기록으로 추정 (세트당: 공격 0.3 미만 & 블로킹 시도 0.3 미만 & 리시브+디그 0.5↑ L · 토스 3↑ S ·
--      리시브 0.5 미만 & 블로킹 시도 0.7↑ & 공격 시도 < 블로킹 시도 × 2 MB · 리시브 1↑ OH · 나머지 OP
--      — 2026-27 KOVO 명단으로 확인: 리베로는 블로킹 0, 미들은 공격이 블로킹 시도의 0.7~0.8배, 아포짓은 4.5배 (남녀 같음))
--      — KOVO 명단 포지션 대신. 이번 시즌도 예전 시즌(vb_tier_hist)도 같은 방식.
--   ② 능력마다 무게 = 그 선수 세트당 시도 수 ÷ 같은 포지션 평균 (0.3~2배): 공격 효율 ← 공격 시도, 리시브 ← 리시브 시도, 디그 ← 디그 시도,
--      블로킹 ← 블로킹 시도, 서브 ← 서브 시도, 토스 ← 토스 시도. 범실은 0.5배 그대로.
--   근거: bt_vb_* (KOVO 라운드별 기록, 이번 시즌 1~R−1라운드 + 예전 시즌으로 R라운드 예측, 2024-25·2025-26 420경기, k는 2022-23·2023-24로):
--     레이팅+팀 전력 LL 지금 0.6301 → 0.6289 (2024-25 0.6175 → 0.6157 · 2025-26 0.6427 → 0.6422, 2~3라운드 0.5839 → 0.5792).
--     무게만 0.6297 · KOVO 포지션(S·L·MB)+OH/OP만 추정 0.6298 · 무게 √비율 0.6290. 블로킹 2.2↑ = MB 같은 단순 규칙(0.6276~0.6282)은
--     조금 더 좋았지만 여자부 아포짓(실바·메가·모마)을 MB로, 리베로(임명옥)를 세터로 잡아서 안 씀.

-- 2026-12-22 (사용자 승인 — 네 가지 한꺼번에): 근거는 KOVO 라운드별 기록 과거 4시즌 840경기 오버롤 높은 팀 승 62.9% → 64.0% (앞 2시즌 61.2 → 62.9 · 뒤 64.5 → 65.2,
--   남 60.2 → 62.1 · 여 65.5 → 66.0), 팀 전력만 LL 앞 0.6714 → 0.6671 · 뒤 0.6435 → 0.6356
--   ① 아포짓·아웃사이드는 한데 모아 비교 (기준은 세트당 공격 2번 이상인 선수만 — 원포인트 서버·백업 세터가 섞여 아포짓 공격이 평균으로 나왔다: 마미 > 실바)
--   ② 득점 비중 0.3 → 0.5  ③ 미들 판정 리시브 기준 세트당 0.5 → 1 (박창성·진지위·최정민이 아포짓으로 잡혔다)
--   ④ 최근 6경기(한 라운드)를 3배로 — 시즌 누적 + 2 × 최근 6경기 (player_game_stats 경기별 기록), 팀이 6경기 이하면 그대로
--   안 넣은 것: 범실 감점 바꾸기·세터 토스 성공률(앞 시즌 나빠짐)·디그 성공률·당김 15/60세트

-- 경기별 배구 기록에 빠진 항목(공격 막힘·리시브 실패·블로킹/토스 범실)을 날짜별 누적 사본 차이로 채움 (사본은 14일 뒤 정리돼서 저장할 때 바로)
create or replace function public.vb_fill_game_extra() returns trigger language plpgsql set search_path = public as $$
declare a jsonb; b jsonb; k text;
begin
  if new.league not like 'VLEAGUE%' or new.extra->>'from_snapshot' is null or new.extra ? 'attackFail' then return new; end if;
  select stats into a from public.kovo_player_snapshots where player_code = new.player_id and snapshot_date = (new.extra->>'from_snapshot')::date;
  select stats into b from public.kovo_player_snapshots where player_code = new.player_id and snapshot_date = new.game_date + 1;
  if a is null or b is null then return new; end if;
  foreach k in array array['attackFail','receiveFail','blockError','setError'] loop
    new.extra := new.extra || jsonb_build_object(k, coalesce((b->>k)::numeric, 0) - coalesce((a->>k)::numeric, 0));
  end loop;
  return new;
end $$;
create or replace trigger vb_fill_game_extra before insert or update on public.player_game_stats for each row execute function public.vb_fill_game_extra();
-- 이미 저장된 경기 채우기 (사본이 남아 있는 것만, 나머지는 아래 뷰가 그 선수 시즌 비율로 추정)
update public.player_game_stats set extra = extra where league like 'VLEAGUE%' and game_date >= current_date - 20 and not extra ? 'attackFail';

create or replace view public.v_vb_tier with (security_invoker = on) as
with k0 as (
  select distinct on (player_code, public.vb_season(snapshot_date)) snapshot_date, gender, player_code, player_name, team_name, game_count, stats,
    public.vb_season(snapshot_date) as season, case when gender = 'MALE' then 'VLEAGUE_M' else 'VLEAGUE_W' end as lg
  from public.kovo_player_snapshots order by player_code, public.vb_season(snapshot_date), snapshot_date desc
), tgd as (
  select league, season, team, game_date, count(*) over (partition by league, season, team) n, row_number() over (partition by league, season, team order by game_date desc) rn
  from (select league, season, home as team, game_date from public.vb_games union all select league, season, away, game_date from public.vb_games) g
), tg as (
  select distinct league, season, team, n from tgd
), rec as (
  -- 최근 6경기 합 (팀 경기 6개, 그 선수가 뛴 것만). 빠진 항목은 그 선수 시즌 비율로 추정
  select k0.player_code, k0.season, e.key, sum(coalesce((g.extra->>e.key)::numeric,
      case e.key when 'attackFail' then coalesce((k0.stats->>'attackFail')::numeric,0) / nullif((k0.stats->>'attackTry')::numeric,0) * (g.extra->>'attackTry')::numeric
                 when 'receiveFail' then coalesce((k0.stats->>'receiveFail')::numeric,0) / nullif((k0.stats->>'receiveTry')::numeric,0) * (g.extra->>'receiveTry')::numeric
                 else coalesce((k0.stats->>e.key)::numeric,0) / nullif((k0.stats->>'setCount')::numeric,0) * (g.extra->>'setCount')::numeric end, 0)) as v
  from k0 join tgd t on t.league = k0.lg and t.season = k0.season and t.team = k0.team_name and t.rn <= 6 and t.n > 6
    join public.player_game_stats g on g.league = k0.lg and g.player_id = k0.player_code and g.game_date = t.game_date
    cross join unnest(array['setCount','attackTry','attackSuccess','attackFail','attackError','blockTry','blockSuccess','blockError','serveTry','serveSuccess','serveError',
      'setTry','setSuccess','setError','receiveTry','receiveSuccess','receiveFail','digTry','digSuccess']) e(key)
  group by 1, 2, 3
), wj as (
  select k0.player_code, k0.season, jsonb_object_agg(rec.key, coalesce((k0.stats->>rec.key)::numeric,0) + 2 * rec.v) as j
  from k0 join rec on rec.player_code = k0.player_code and rec.season = k0.season group by 1, 2
), k as (
  select k0.snapshot_date, k0.gender, k0.player_code, k0.player_name, k0.team_name, k0.game_count, k0.season, k0.lg, (k0.stats->>'setCount')::numeric as real_sets,
    case when wj.j is null then k0.stats else k0.stats || wj.j || jsonb_build_object('receiveSuccessPercent',
      coalesce(((wj.j->>'receiveSuccess')::numeric - (wj.j->>'receiveFail')::numeric) / nullif((wj.j->>'receiveTry')::numeric,0) * 100, 0)) end as stats
  from k0 left join wj on wj.player_code = k0.player_code and wj.season = k0.season
), r0 as (
  select k.*, public.vb_rates(k.stats) as m, nullif((k.stats->>'setCount')::numeric, 0) sc,
    coalesce((k.stats->>'attackTry')::numeric,0) att, coalesce((k.stats->>'serveTry')::numeric,0) stry, coalesce((k.stats->>'blockTry')::numeric,0) btry,
    coalesce((k.stats->>'setTry')::numeric,0) settry, coalesce((k.stats->>'receiveTry')::numeric,0) rtry, coalesce((k.stats->>'digTry')::numeric,0) dtry
  from k left join tg on tg.league = k.lg and tg.season = k.season and tg.team = k.team_name
  where (tg.n is null or k.game_count <= tg.n + 1) and public.vb_rates(k.stats) is not null
    -- 감독·코치(기록 전부 0)는 뺀다
    and coalesce((k.stats->>'attackTry')::numeric,0) + coalesce((k.stats->>'serveTry')::numeric,0) + coalesce((k.stats->>'digTry')::numeric,0)
      + coalesce((k.stats->>'receiveTry')::numeric,0) + coalesce((k.stats->>'setTry')::numeric,0) + coalesce((k.stats->>'blockTry')::numeric,0) > 0
), r as (
  -- 포지션 = 이번 시즌 기록으로 추정 (2026-12-06)
  select r0.*, case when att / sc < .3 and btry / sc < .3 and (rtry + dtry) / sc > .5 then 'L' when settry / sc > 3 then 'S'
    when rtry / sc < 1 and btry / sc > .7 and att < 2 * btry then 'MB' when rtry / sc > 1 then 'OH' else 'OP' end as pos
  from r0
), x as (
  select r.*, (m->>'sets')::numeric as sets, sk.key, sk.dir, (m->>sk.key)::numeric as val,
    -- 그 능력의 세트당 시도 수 (무게용, 2026-12-06)
    case sk.key when 'eff' then att when 'srv' then stry when 'blk' then btry when 'st' then settry when 'rcv' then rtry when 'dig' then dtry end / r.sc as vv
  from r cross join lateral (select * from (values
      ('OP','eff',1),('OP','srv',1),('OP','blk',1),('OP','dig',1),('OP','err',-1),
      ('OH','eff',1),('OH','srv',1),('OH','blk',1),('OH','rcv',1),('OH','dig',1),('OH','err',-1),
      ('MB','eff',1),('MB','blk',1),('MB','srv',1),('MB','dig',1),('MB','err',-1),
      ('S','st',1),('S','dig',1),('S','srv',1),('S','blk',1),('S','err',-1),
      ('L','dig',1),('L','rcv',1),('L','err',-1)) t(pos, key, dir) where t.pos = r.pos) sk
), z as (
  -- 평균·표준편차는 같은 리그·시즌·포지션(아포짓·아웃사이드는 합쳐서, 세트당 공격 2번↑)에서 8세트 이상 뛴 선수로
  select x.*, avg(val) filter (where base) over w as mu, stddev_pop(val) filter (where base) over w as sd,
    sum(vv) over me as tot, count(*) filter (where key <> 'err') over me as cnt
  from (select x.*, case when pos in ('OP','OH') then 'W' else pos end as pool,
      sets >= 8 and (pos not in ('OP','OH') or att / sc >= 2) and (key <> 'rcv' or rtry / sc >= 1) as base from x) x
  window w as (partition by lg, season, pool, key), me as (partition by lg, season, player_code)
), zw as (
  -- 무게 = 본인이 많이 하는 능력일수록 크게 (2026-12-22 사용자 요청): 그 능력의 세트당 시도 ÷ 본인 전체 시도 × 능력 개수 (최소 0.1), 범실 0.5.
  --  아포짓·미들의 디그도 넣음. 예전(12-06)은 같은 포지션 평균 시도 대비 0.3~2배라 드물게 하는 것도 공격과 같은 무게였다.
  --  과거 4시즌 840경기(이번 시즌만 + 득점 비중) 오버롤 높은 팀 승 59.6% → 62.4%, 팀 전력 LL 뒤 0.6550 → 0.6449 · 앞 0.6863 → 0.6725
  select z.*, case when key = 'err' then 0.5 else greatest(0.1, coalesce(vv, 0) / coalesce(nullif(tot, 0), 1) * cnt) end as wt
  from z
), cur as (
  -- 범실은 0.5배 무게 (코치 뺀 재검증: 범실 빼기 0.6638 · 0.5배 0.6628 · 1배 0.6642 · 2배 0.6730 — 주포일수록 범실이 늘어서 세게 깎으면 틀린다)
  select lg, season, player_code, player_name, team_name, game_count, snapshot_date, pos, max(sets) n, max(real_sets) real_sets,
    sum(coalesce(greatest(-3, least(3, dir * (val - mu) / nullif(sd, 0))), 0) * wt) / sum(wt) zc
  from zw group by lg, season, player_code, player_name, team_name, game_count, snapshot_date, pos
), pr as (
  -- 득점 비중 (2026-12-22 사용자 요청 — 리베로 문정원 84 > 아포짓 모마 75가 이상하다, 득점 맡는 용병이 너무 낮다): 포지션 안에서만 비교하던 점수에
  --   세트당 순득점(공격 득점 − 막힘 − 공격 범실 + 서브 + 블로킹)을 전 포지션 합친 리그 평균·표준편차로 z(±3) 내서 0.5배 더함 (처음 0.3). 세트가 적으면 × 세트/(세트+15)
  select r0.lg, r0.season, r0.player_code, r0.sc,
    (coalesce((r0.stats->>'attackSuccess')::numeric,0) - coalesce((r0.stats->>'attackFail')::numeric,0) - coalesce((r0.stats->>'attackError')::numeric,0)
      + coalesce((r0.stats->>'serveSuccess')::numeric,0) + coalesce((r0.stats->>'blockSuccess')::numeric,0)) / r0.sc as np
  from r0
), pz as (
  select lg, season, player_code, greatest(-3, least(3, (np - avg(np) filter (where sc >= 8) over w)
      / nullif(stddev_pop(np) filter (where sc >= 8) over w, 0))) * sc / (sc + 15) as p
  from pr window w as (partition by lg, season)
)
select c.lg as league, c.season, c.player_code as player_id, c.player_name, c.team_name as team, c.game_count as gp, c.snapshot_date as last_date, c.pos,
  -- 이번 시즌 기록만 (2026-12-22 사용자 요청 — 예전 기록이 있는 선수와 없는 선수가 같은 조건이어야 한다). 예전 시즌 이어받기(vb_tier_hist, 2026-12-03~12-22)는 뺌.
  --   세트가 적으면 모두 똑같이 −0.6 쪽으로 30세트분 당김 (거의 안 뛴 후보가 주전 슬롯을 차지하지 않게)
  --   과거 4시즌 840경기(2~6라운드, 직전까지 기록) 오버롤 높은 팀 승: 이어받기 62.4% → 이번 시즌만 + 득점 비중 59.6% (본인 비중 무게로 바꾼 뒤 62.4%),
  --   박빙(정배 1.60↑) 229경기 +5.9% → +0.9% → +1.8%. 예측은 나빠지는 걸 알고 고른 것 (40세트까지만 이어받기 + 득점 비중은 63.6% · +11.4%)
  round((c.zc * c.n - 0.6 * 30) / (c.n + 30) + 0.5 * coalesce(pz.p, 0), 3) as tier,
  c.real_sets as cur_sets, 0::numeric as hist_sets,   -- hist_sets는 칸만 남김 (이어받기 없음)
  c.n as use_sets   -- 최근 6경기를 3배로 센 세트 (주전 고르기용 — volleyLineup, 2026-12-22)
from cur c left join pz on pz.lg = c.lg and pz.season = c.season and pz.player_code = c.player_code;

create or replace view public.v_player_season with (security_invoker = on) as
select league, season, player_id,
  (array_agg(player_name order by game_date desc))[1] as player_name,
  (array_agg(team order by game_date desc))[1] as team,
  count(*)::int as gp, round(avg(minutes), 1) as min, round(avg(gmsc), 2) as gmsc, max(game_date) as last_date
from public.v_player_games where league not like 'VLEAGUE%'
group by league, season, player_id
union all
select league, season, player_id, player_name, team, gp, null::numeric, round(coalesce(tier, 0), 2), last_date
from public.v_vb_tier;
