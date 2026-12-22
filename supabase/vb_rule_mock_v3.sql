-- 배구 세트 수 추천 배당 완화 (2026-12-22 사용자 요청 — 롤링용): 1.03/p·0.05 올림 → 0.98/p·0.01 올림, 최소 1.30
--  src/lib/volleySets.ts recOdds와 같은 계산. 이미 걸린 모의베팅은 그대로, 새 줄은 ctx.v = 3
create or replace function public.vb_rec_odds(p numeric) returns numeric language sql immutable as $$
  select greatest(1.30, ceil(0.98 / p * 100 - 0.000001) / 100)
$$;
do $do$ begin
  execute replace(pg_get_functiondef('public.vb_place_rule(text,text,timestamptz,text,text,timestamptz)'::regprocedure), $q$'v', 2$q$, $q$'v', 3$q$);
end $do$;
update public.mock_strategies set note = '세트 수 곡선 확률, 추천 배당 = 0.98/p (2026-12-22까지는 1.03/p)' where key in ('vb_u45_rule', 'vb_o35_rule');
