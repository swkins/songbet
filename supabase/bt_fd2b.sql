-- 축구 Bet365 백테스트 자료 (2026-12-26) — fd2_raw(football-data 17개 리그 2021-22~2025-26 csv)에서 Bet365·피나클 배당만 뽑은 표 bt_fd2b (30,574경기).
-- oh·od·oa·oo·ou = Bet365 1~3일 전 승무패·2.5 오버/언더, ch·cd·ca·co·cu = Bet365 마감, ph·pd·pa·po·pu = 피나클 마감.
create table if not exists public.bt_fd2b as
with i as materialized (select league, season, string_to_array(replace(replace(split_part(csv,E'\n',1),E'\r',''),chr(65279),''),',') hd from fd2_raw),
p as materialized (select league, season, array(select array_position(hd,c) from unnest(array['FTHG','FTAG','B365H','B365D','B365A','B365CH','B365CD','B365CA','B365>2.5','B365<2.5','B365C>2.5','B365C<2.5','PSCH','PSCD','PSCA','PC>2.5','PC<2.5']) with ordinality q(c,o) order by o) k from i),
x as materialized (select p.league, p.season, n, p.k, string_to_array(replace(t,E'\r',''),',') v from fd2_raw r join p using(league,season), string_to_table(r.csv,E'\n') with ordinality s(t,n) where n>1 and length(t)>30),
y as (select league, season, array(select case when v[q] ~ '^[0-9]+(\.[0-9]+)?$' then v[q]::numeric end from unnest(k) with ordinality z(q,o) order by o) a from x)
select league, season, a[1]::int hg, a[2]::int ag, a[3] oh, a[4] od, a[5] oa, a[6] ch, a[7] cd, a[8] ca, a[9] oo, a[10] ou, a[11] co, a[12] cu, a[13] ph, a[14] pd, a[15] pa, a[16] po, a[17] pu from y;
