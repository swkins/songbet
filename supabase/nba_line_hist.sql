-- NBA 지난 경기 핸디 기준점 오픈·마감 (2027-01-02 사용자 요청 — v11 배지: 같은 상황 커버율·최근 5경기 기준점 미달은 시즌 처음부터 기준점이 있어야 함).
-- 우리 배당 기록은 12월부터라 ESPN(DraftKings) 지난 경기 배당 주소에서 경기마다 한 번만 받는다. 홈 기준(−5.5 = 홈 정배), 오픈을 못 받으면 마감만.
create table if not exists public.nba_line_hist (game_id text primary key, op numeric, cl numeric, req bigint, tries int not null default 0, updated_at timestamptz not null default now());
alter table public.nba_line_hist enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where tablename = 'nba_line_hist') then
    create policy nba_line_hist_read on public.nba_line_hist for select using (true);
  end if;
end $$;
create or replace function public.nba_line_hist_step() returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare r record; j jsonb; o jsonb; op_ numeric; cl_ numeric; got int := 0; asked int := 0; num text := '^[+-]?\d+(\.\d+)?$';
begin
  for r in select h.game_id, x.content, x.status_code from public.nba_line_hist h join net._http_response x on x.id = h.req where h.cl is null loop   -- 앞서 부른 것 읽기
    if r.status_code = 200 then
      j := r.content::jsonb;
      for o in select i from jsonb_array_elements(coalesce(j->'items', '[]')) i where i->'provider'->>'id' = '100' loop
        op_ := case when o#>>'{homeTeamOdds,open,pointSpread,american}' ~ num then (o#>>'{homeTeamOdds,open,pointSpread,american}')::numeric when o#>>'{homeTeamOdds,open,pointSpread,american}' ~* '^(pk|even)' then 0 end;
        cl_ := coalesce(case when o#>>'{homeTeamOdds,close,pointSpread,american}' ~ num then (o#>>'{homeTeamOdds,close,pointSpread,american}')::numeric end, (o->>'spread')::numeric);
        if cl_ is not null then
          update public.nba_line_hist set op = case when abs(op_ - cl_) <= 8 then op_ end, cl = cl_, updated_at = now() where game_id = r.game_id; got := got + 1;
        end if;
      end loop;
    end if;
    update public.nba_line_hist set req = null where game_id = r.game_id;
  end loop;
  for r in select distinct t.game_id::text id, t.game_date from public.v_team_games t left join public.nba_line_hist h on h.game_id = t.game_id::text
            where t.league = 'NBA' and t.game_date >= make_date(extract(year from now() - interval '8 months')::int, 10, 1)
              and (h.game_id is null or (h.cl is null and h.tries < 3 and (h.req is null or h.updated_at < now() - interval '30 minutes')))
            order by t.game_date desc limit 40 loop
    insert into public.nba_line_hist (game_id, req, tries) values (r.id,
      net.http_get('https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/' || r.id || '/competitions/' || r.id || '/odds',
        headers := '{"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"}'::jsonb, timeout_milliseconds := 15000), 1)
    on conflict (game_id) do update set req = excluded.req, tries = nba_line_hist.tries + 1, updated_at = now();
    asked := asked + 1;
  end loop;
  return jsonb_build_object('got', got, 'asked', asked);
end $$;
-- 선수 기록(v_team_games)이 저녁에 들어온 뒤: 매시 11·16분 (받을 경기가 없으면 요청 0)
select cron.schedule('nba-line-hist', '11,16 * * * *', 'select public.nba_line_hist_step()');
