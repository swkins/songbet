-- 2026-12-22 사용자 요청으로 v_vb_tier가 이 표를 안 읽는다 (이번 시즌 기록만). 표는 백테스트용으로 남김.
-- 배구 체급 — 예전 시즌 기록 이어받기 (2026-12-03 사용자 요청: 국내 선수는 전 시즌부터 이어지는 게 있다, 팀이 바뀌어도·재계약 용병·
--   다른 리그에서 뛰다 돌아온 용병(비예나·아히)도 예전 V리그 기록이 있으면 가져오고 최근 것 위주로)
-- vb_tier_hist = 지난 시즌들의 선수별 균형 점수 z(세트 당김 전)와 세트 수. KOVO 선수 코드로 묶어서 팀이 바뀌어도 이어진다.
-- 출처: KOVO /stat/player-records?seasonCode=<012..>&gender=1|2&leagueCode=201&page=0&size=600 (시즌 전체 — 시도·성공·실패·범실 전부)
-- 계산은 v_vb_tier와 같은 능력치·포지션 (OP 공격 효율·서브·블로킹·범실 / OH + 리시브 효율·디그 / MB 공격 효율·블로킹·서브·범실 /
--   S 토스·디그·서브·블로킹·범실 / L 디그·리시브·범실, 범실 0.5배), 같은 리그·시즌·포지션 8세트 이상 선수로 평균·표준편차.
-- 2026-12-06: 포지션은 그 시즌 기록으로 추정(지금 KOVO 명단 포지션 안 씀 — 레오 OK 시절 아포짓 시즌이 아웃사이드로 채점됐다),
--   능력마다 무게 = 세트당 시도 ÷ 포지션 평균 (0.3~2배). v_vb_tier와 같은 방식 (근거는 vb_tier.sql).
-- 시즌이 끝나면 그 시즌을 넣는다: bt_kovo_raw에 'pr-<시즌코드>-<1|2>'로 받아 아래 insert를 그 시즌만 다시 (on conflict로 덮어씀).

create table if not exists public.vb_tier_hist (
  league text not null, season text not null, player_code text not null, pos text, sets numeric, z numeric,
  primary key (league, season, player_code)
);
alter table public.vb_tier_hist enable row level security;
create policy "read vb_tier_hist" on public.vb_tier_hist for select using (true);

-- 채우기 (bt_kovo_raw에 받아 둔 시즌 전체 기록에서)
with raw as (
  select (split_part(b.k,'-',2))::int s, split_part(b.k,'-',3) g, e
  from public.bt_kovo_raw b, jsonb_array_elements(b.body->'payload'->'content') e
  where b.k ~ '^pr-0\d\d-[12]$'
), v as (
  select case when g = '1' then 'VLEAGUE_M' else 'VLEAGUE_W' end lg,
    (s + 2003)::text || '-' || lpad(((s + 2004) % 100)::text, 2, '0') season, e->>'pcode' code, e->>'tcode' tc, p.position pos0,
    (e->>'s_count')::numeric sc, (e->>'bt')::numeric btry, (e->>'att')::numeric att, (e->>'ats')::numeric ats, (e->>'atf')::numeric atf, (e->>'ate')::numeric ate,
    (e->>'ss')::numeric ss, (e->>'bs')::numeric bs, (e->>'sets')::numeric sets_, (e->>'sett')::numeric sett, (e->>'ds')::numeric ds,
    (e->>'rt')::numeric rt, (e->>'rs')::numeric rs, (e->>'rf')::numeric rf, (e->>'err')::numeric err, (e->>'bt')::numeric bt, (e->>'point')::numeric pt, (e->>'st')::numeric st, (e->>'dt')::numeric dt
  from raw left join public.kovo_players p on p.player_code = e->>'pcode'
), r as (
  select v.*, case when att / sc < .3 and bt / sc < .3 and (rt + dt) / sc > .5 then 'L' when sett / sc > 3 then 'S'
    when rt / sc < .5 and bt / sc > .7 and att < 2 * bt then 'MB' when rt / sc > 1 then 'OH' else 'OP' end pos,
    jsonb_build_object('eff', case when att > 0 then (ats - atf - ate) / att * 100 end, 'srv', ss / sc, 'blk', bs / sc, 'st', sets_ / sc,
      'rcv', case when rt > 0 then (rs - rf) / rt * 100 end, 'dig', ds / sc, 'err', err / sc) m
  from v where sc > 0 and pt + att + st + dt + rt + sett + bt > 0
    and season < public.vb_season(current_date)   -- 지금 시즌은 v_vb_tier가 매일 기록으로
), x as (
  select r.lg, r.season, r.code, r.tc, r.pos, r.sc, sk.key, sk.dir, (r.m->>sk.key)::numeric val,
    case sk.key when 'eff' then att when 'srv' then st when 'blk' then btry when 'st' then sett when 'rcv' then rt when 'dig' then dt end / r.sc vv
  from r cross join lateral (select * from (values
      ('OP','eff',1),('OP','srv',1),('OP','blk',1),('OP','err',-1),
      ('OH','eff',1),('OH','srv',1),('OH','blk',1),('OH','rcv',1),('OH','dig',1),('OH','err',-1),
      ('MB','eff',1),('MB','blk',1),('MB','srv',1),('MB','err',-1),
      ('S','st',1),('S','dig',1),('S','srv',1),('S','blk',1),('S','err',-1),
      ('L','dig',1),('L','rcv',1),('L','err',-1)) t(pos, key, dir) where t.pos = r.pos) sk
), z as (
  select x.*, avg(val) filter (where sc >= 8) over w mu, stddev_pop(val) filter (where sc >= 8) over w sd, avg(vv) filter (where sc >= 8) over w mv
  from x window w as (partition by lg, season, pos, key)
), zw as (
  select z.*, case when key = 'err' then 0.5 when coalesce(mv, 0) = 0 then 1 else greatest(0.3, least(2, coalesce(vv, 0) / mv)) end wt from z
), t as (   -- 시즌 중 팀을 옮기면 팀마다 한 줄 → 세트로 가중 평균
  select lg, season, code, tc, pos, max(sc) sc,
    sum(coalesce(greatest(-3, least(3, dir * (val - mu) / nullif(sd, 0))), 0) * wt) / sum(wt) zz
  from zw group by lg, season, code, tc, pos
)
insert into public.vb_tier_hist (league, season, player_code, pos, sets, z)
select lg, season, code, (array_agg(pos order by sc desc))[1], sum(sc), round(sum(zz * sc) / sum(sc), 4)
from t group by lg, season, code
on conflict (league, season, player_code) do update set pos = excluded.pos, sets = excluded.sets, z = excluded.z;
