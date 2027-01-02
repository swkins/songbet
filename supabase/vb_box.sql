-- V리그 경기별 선수 기록 (KOVO /stat/game-schedule/<경기번호>, 2021-22~) — 용병 홈/원정 검증용 (2027-01-02)
-- cron 'vb-box' 1분마다 15경기 (이번 시즌 먼저), 다 받으면 스스로 꺼진다. 시즌 안에서 경기번호는 남녀 공용.
create table if not exists public.vb_box (
  season text, gnum int, d date, hcode text, acode text, tcode text, pcode text, pname text, pos text,
  pt int, att int, ats int, atf int, ate int, st int, ss int, sf int, bt int, bs int, dt int, ds int, rt int, rs int, rf int, err int,
  primary key (season, gnum, pcode));
create table if not exists public.vb_box_req (season text, gnum int, ord int, req bigint, tries int default 0, done boolean default false, n int, primary key (season, gnum));
alter table public.vb_box enable row level security;
alter table public.vb_box_req enable row level security;
insert into public.vb_box_req (season, gnum, ord)
  select s, g, (23 - s::int) * 1000 + g from unnest(array['023','022','021','020','019','018']) s, generate_series(1, 252) g where s <> '023' or g <= 108
  on conflict do nothing;

create or replace function public.vb_box_step() returns void language plpgsql security definer set search_path = public, net as $$
declare r record; p jsonb; blocked boolean := false;
begin
  for r in select q.season, q.gnum, h.status_code, h.content from vb_box_req q join net._http_response h on h.id = q.req where not q.done and q.req is not null loop
    if r.status_code = 200 then
      p := r.content::jsonb -> 'payload';
      insert into vb_box
        select r.season, r.gnum, (p->'game'->>'gdate')::date, p->'game'->>'hcode', p->'game'->>'acode', x->>'tcode', x->>'pcode', x->>'pname', x->>'position',
          (x->>'point')::int, (x->>'att')::int, (x->>'ats')::int, (x->>'atf')::int, (x->>'ate')::int, (x->>'st')::int, (x->>'ss')::int, (x->>'sf')::int,
          (x->>'bt')::int, (x->>'bs')::int, (x->>'dt')::int, (x->>'ds')::int, (x->>'rt')::int, (x->>'rs')::int, (x->>'rf')::int, (x->>'err')::int
        from jsonb_array_elements(case when jsonb_typeof(p->'player') = 'array' then p->'player' else '[]'::jsonb end) x
        on conflict do nothing;
      update vb_box_req set done = true, n = (select count(*) from vb_box b where b.season = r.season and b.gnum = r.gnum) where season = r.season and gnum = r.gnum;
    else
      blocked := blocked or coalesce(r.status_code, 0) in (403, 429);
      update vb_box_req set req = null, done = tries >= 3 where season = r.season and gnum = r.gnum;
    end if;
  end loop;
  -- 막히면(403·429) 이번엔 쉼
  if blocked then return; end if;
  update vb_box_req q set tries = tries + 1, req = net.http_get('https://user-api.kovo.co.kr/stat/game-schedule/' || q.gnum || '?gcode=001&seasonCode=' || q.season || '&lang=ko', headers := '{"User-Agent":"Mozilla/5.0"}'::jsonb)
    where (q.season, q.gnum) in (select season, gnum from vb_box_req where not done and req is null order by ord limit 15);
  if not exists (select 1 from vb_box_req where not done) then
    perform cron.alter_job((select jobid from cron.job where jobname = 'vb-box'), active := false);
  end if;
end $$;
revoke all on function public.vb_box_step() from public, anon, authenticated;
select cron.schedule('vb-box', '* * * * *', 'select public.vb_box_step()');

-- 매일 04:40 KST: 새로 끝난 경기(vb_games)를 목록에 넣고 수집을 켠다 (기록이 비어 있던 경기는 3번까지 다시) — 2027-01-02 사용자 요청
create or replace function public.vb_box_daily() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into vb_box_req (season, gnum, ord)
    select split_part(game_key, '-', 1), split_part(game_key, '-', 3)::int, split_part(game_key, '-', 3)::int
    from vb_games where greatest(home_sets, away_sets) = 3 and game_date < (now() at time zone 'Asia/Seoul')::date
    on conflict do nothing;
  update vb_box_req q set done = false, req = null where q.done and coalesce(q.n, 0) = 0 and q.tries < 3;
  select count(*) into n from vb_box_req where not done;
  if n > 0 then perform cron.alter_job((select jobid from cron.job where jobname = 'vb-box'), active := true); end if;
  return n;
end $$;
revoke all on function public.vb_box_daily() from public, anon, authenticated;
select cron.schedule('vb-box-daily', '40 19 * * *', 'select public.vb_box_daily()');
