-- 해외 배구 V2 모의베팅 (2026-12-25 사용자 요청): 이탈리아·폴란드·터키·브라질 남녀 1부 — 모의베팅만(일정·추천 화면엔 안 넣음)
-- 365Scores 요청 한 번(30분마다)에 일정·결과·Bet365 처음/지금 승 배당이 다 온다 → 시작 4시간 30분 전부터 V2 룰(vbRule.ts vbV2·vbHcap과 같은 값)로 건다. timing 'vo'
-- 처음 배당 = Bet365 originalRate (한국 V2는 피나클 처음 기록). -1.5세트는 배당을 안 받아서 최소 배당에 걸었다고 가정(ctx.odds_src 'min')
create table if not exists public.vb_ov_league (comp int primary key, league text, on_ boolean default true);
create table if not exists public.vb_ov_team (en text primary key, ko text);
create table if not exists public.vb_ov_live_req (k int primary key, id bigint, at timestamptz);
create table if not exists public.vb_ov_live (id bigint primary key, comp int, start_at timestamptz, home text, away text, st int, st_text text, hs int, as_ int, oh numeric, oa numeric, ch numeric, ca numeric, updated_at timestamptz);
alter table public.vb_ov_league enable row level security; alter table public.vb_ov_team enable row level security;
alter table public.vb_ov_live_req enable row level security; alter table public.vb_ov_live enable row level security;
insert into public.vb_ov_league (comp, league) values (5723,'이탈리아 남자'),(5729,'이탈리아 여자'),(5772,'폴란드 남자'),(8093,'폴란드 여자'),(5766,'터키 남자'),(7897,'터키 여자'),(5710,'브라질 남자'),(5711,'브라질 여자') on conflict do nothing;

insert into public.mock_strategies (key, label, market, source, note, sort) values
 ('vo_v2', '해외 V2: 홈 승, 홈 배당이 오르면 원정 승', 'spread', '사용자 룰', 'Bet365 처음 대비 홈 승률 −2%p 이상이면 원정, 정배 1.30 이상 경기만', 10),
 ('vo_v2_m15', '해외 V2: 정배 1.30 미만 → 정배 -1.5세트', 'spread', '사용자 룰', '1.22~1.29 1.60 · 1.15~1.21 홈 정배만 1.40 (최소 배당에 걸었다고 가정)', 11)
on conflict (key) do update set label = excluded.label, note = excluded.note, sort = excluded.sort;

create or replace function public.vb_ov_request() returns bigint language plpgsql security definer set search_path = public as $$
declare r bigint; d date := (now() at time zone 'Asia/Seoul')::date; c text;
begin
  select string_agg(comp::text, ',') into c from vb_ov_league where on_;
  if c is null then return null; end if;
  select net.http_get('https://webws.365scores.com/web/games/?appTypeId=5&langId=1&timezoneName=Asia/Seoul&userCountryId=1&competitions=' || c || '&showOdds=true&startDate=' || to_char(d - 2, 'DD/MM/YYYY') || '&endDate=' || to_char(d + 1, 'DD/MM/YYYY'),
    headers := '{"User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36","Accept":"application/json"}'::jsonb, timeout_milliseconds := 50000) into r;
  insert into vb_ov_live_req values (1, r, now()) on conflict (k) do update set id = excluded.id, at = excluded.at;
  return r;
end $$;

create or replace function public.vb_ov_run() returns int language plpgsql security definer set search_path = public as $$
declare g record; t record; dp numeric; aw boolean; hf boolean; f numeric; mn numeric; n int := 0;
begin
  insert into vb_ov_live as l
  select distinct on (1) (x->>'id')::bigint, (x->>'competitionId')::int, (x->>'startTime')::timestamptz, x->'homeCompetitor'->>'name', x->'awayCompetitor'->>'name',
    (x->>'statusGroup')::int, x->>'statusText', (x->'homeCompetitor'->>'score')::numeric::int, (x->'awayCompetitor'->>'score')::numeric::int,
    (o1->'originalRate'->>'decimal')::numeric, (o2->'originalRate'->>'decimal')::numeric, (o1->'rate'->>'decimal')::numeric, (o2->'rate'->>'decimal')::numeric, now()
  from vb_ov_live_req q join net._http_response r on r.id = q.id and r.status_code = 200, jsonb_array_elements(r.content::jsonb->'games') x,
    lateral (select (select o from jsonb_array_elements(x->'odds'->'options') o where o->>'num' = '1' limit 1) o1, (select o from jsonb_array_elements(x->'odds'->'options') o where o->>'num' = '2' limit 1) o2) z
  on conflict (id) do update set start_at = excluded.start_at, st = excluded.st, st_text = excluded.st_text, hs = excluded.hs, as_ = excluded.as_, updated_at = excluded.updated_at,
    oh = coalesce(excluded.oh, l.oh), oa = coalesce(excluded.oa, l.oa),
    ch = case when excluded.st = 2 then coalesce(excluded.ch, l.ch) else l.ch end, ca = case when excluded.st = 2 then coalesce(excluded.ca, l.ca) else l.ca end;

  for g in select v.*, e.league, coalesce(a.ko, v.home) hk, coalesce(b.ko, v.away) ak from vb_ov_live v join vb_ov_league e on e.comp = v.comp and e.on_
      left join vb_ov_team a on a.en = v.home left join vb_ov_team b on b.en = v.away
    where v.st = 2 and v.start_at > now() and v.start_at <= now() + interval '4 hours 30 minutes' and v.updated_at > now() - interval '40 minutes' and v.ch > 1 and v.ca > 1 and v.oh > 1 and v.oa > 1
      and not exists (select 1 from mock_bets m where m.game_id = 'vo-' || v.id and m.timing = 'vo') loop
    t := null; mn := null;
    if least(g.ch, g.ca) < 1.30 then
      hf := g.ch <= g.ca; f := least(g.ch, g.ca);
      mn := case when f >= 1.22 then 1.60 when f >= 1.15 and hf then 1.40 end;
      if mn is null then continue; end if;
      select 'vo_v2_m15' k, case when hf then 'home' else 'away' end s, case when hf then -1.5 else 1.5 end l, mn o, 5000 stake into t;
    else
      dp := 100 * (g.ca / (g.ch + g.ca) - g.oa / (g.oh + g.oa)); aw := dp <= -2;
      select 'vo_v2' k, case when aw then 'away' else 'home' end s, 0.0 l, case when aw then g.ca else g.ch end o, case when aw then 7000 when g.ch >= 2.20 then 5000 else 10000 end stake into t;
    end if;
    insert into mock_bets (sport, league, game_id, game_date, start_at, home, away, timing, strategy, market, side, line, odds, ctx)
    values ('volleyball', g.league, 'vo-' || g.id, (g.start_at at time zone 'Asia/Seoul')::date, g.start_at, g.hk, g.ak, 'vo', t.k, 'spread', t.s, t.l, round(t.o, 2),
      jsonb_build_object('ml', jsonb_build_array(g.ch, g.ca), 'ml_open', jsonb_build_array(g.oh, g.oa), 'dp', round(100 * (g.ca / (g.ch + g.ca) - g.oa / (g.oh + g.oa)), 2), 'odds_src', case when mn is null then 'bet365' else 'min' end, 'stake', t.stake))
    on conflict (game_id, timing, strategy) do nothing;
    n := n + 1;
  end loop;

  update mock_bets b set result_home = v.hs, result_away = v.as_, graded_at = now(), push = false,
    hit = ((v.hs - v.as_) + b.line > 0) = (b.side = 'home'),
    profit = case when ((v.hs - v.as_) + b.line > 0) = (b.side = 'home') then round(b.odds - 1, 3) else -1 end
  from vb_ov_live v where b.timing = 'vo' and b.game_id = 'vo-' || v.id and v.st = 4 and v.st_text = 'Ended' and greatest(v.hs, v.as_) = 3
    and (b.graded_at is null or b.result_home <> v.hs or b.result_away <> v.as_);
  return n;
end $$;
revoke execute on function public.vb_ov_request(), public.vb_ov_run() from public, anon, authenticated;

select cron.schedule('vb-ov-request', '11,41 * * * *', 'select public.vb_ov_request()');
select cron.schedule('vb-ov-run', '13,43 * * * *', 'select public.vb_ov_run()');

-- 팀 한글 이름 (Claude 표기, 없는 팀은 영어 그대로 — 새 팀은 한 줄 추가)
insert into public.vb_ov_team (en, ko) values
('Azulim / Monte Carmelo','몬치카르멜루'),('Goias Vôlei','고이아스'),('Guarulhos','과룰류스'),('Itambe Minas','미나스'),('Montes Claros Volei','몬치스클라루스'),('Norde Vôlei','노르지'),('Praia Clube Uberlandia','프라이아 클루비'),('Sada Cruzeiro','사다 크루제이루'),('Sesi Bauru','세시 바우루'),('Suzano Vôlei','수자누'),('Viapol/Vôlei São José','상조제'),('Vôlei Renata/Campinas','캄피나스'),
('Abel Moda Volei (W)','아벨 모다'),('Batavo/Mackenzie (W)','마켄지'),('Brasília Vôlei (W)','브라질리아'),('Dentil Praia Clube (W)','프라이아 클루비'),('Fluminense (W)','플루미넨시'),('Gerdau Minas (W)','미나스'),('Osasco/Sao Cristovão (W)','오자스쿠'),('Paulistano Barueri (W)','바루에리'),('Pinheiros (W)','피녜이루스'),('Sancor/Londrina (W)','론드리나'),('Sesc/Flamengo (W)','플라멩구'),('Sesi Bauru (W)','세시 바우루'),
('Allianz Milano','밀라노'),('Cisterna Volley','치스테르나'),('Cuneo Volley','쿠네오'),('Lube Civitanova','루베 치비타노바'),('Pallavolo Modena','모데나'),('Pallavolo Padova','파도바'),('Pallavolo Piacenza','피아첸차'),('Prata di Pordenone','프라타 포르데노네'),('Trentino Volley','트렌티노'),('Verona Volley','베로나'),('Volley Monza','몬차'),('Volley Perugia','페루자'),
('Brescia (W)','브레시아'),('Chieri ''76 (W)','키에리'),('Conegliano (W)','코넬리아노'),('Consolini Volley (W)','콘솔리니'),('Cuneo (W)','쿠네오'),('Firenze (W)','피렌체'),('HR Macerata (W)','마체라타'),('Novara (W)','노바라'),('Scandicci (W)','스칸디치'),('UYBA Busto Arsizio (W)','부스토아르시치오'),('Vallefoglia (W)','발레폴리아'),('Vero Volley (W)','베로 발리'),('Volley Bergamo (W)','베르가모'),('Volley Talmassons (W)','탈마손스'),
('Akedaş Onikişubat','오니키슈바트'),('Alanya','알라니아'),('Altekma','알테크마'),('Fenerbahçe','페네르바흐체'),('Galatasaray','갈라타사라이'),('Gaziantep Gençlik','가지안테프'),('Gebze Bld.','게브제'),('Halkbank','할크방크'),('IBB Spor Kulübü','이스탄불 BBSK'),('Istanbul Gençlik','이스탄불 겐칠리크'),('Spor Toto','스포르 토토'),('Sultanbeyli Bld.','술탄베일리'),('Sungurlu Bld.','순구를루'),('Ziraat Bankasi','지라트 방카시'),
('AZS Olsztyn','올슈틴'),('Barkom','바르콤'),('CHKS Chelm','헤움'),('GKS Katowice','카토비체'),('Kędzierzyn-Koźle','켕지에진코질레'),('LUK Lublin','루블린'),('Norwid Czestochowa','쳉스토호바'),('Projekt Warszawa','바르샤바'),('Resovia Rzeszów','레소비아 제슈프'),('SKRA Bełchatów','스크라 베우하투프'),('Slepsk Suwalki','수바우키'),('Stilon Gorzow','스틸론 고주프'),('Trefl Gdańsk','트레플 그단스크'),('Zawiercie','자비에르치에'),
('Afyon Bld. Yüntaş (W)','아피온'),('Aras Kargo (W)','아라스 카르고'),('Besiktas (W)','베식타시'),('Eczacıbaşı (W)','엑자시바시'),('Fenerbahçe (W)','페네르바흐체'),('Galatasaray (W)','갈라타사라이'),('Goztepe (W)','괴즈테페'),('Ilbank (W)','일방크'),('Kuzeyboru (W)','쿠제이보루'),('Manisa BBSK (W)','마니사'),('Nilufer Bld (W)','닐뤼페르'),('THY (W)','튀르키예 항공'),('VakıfBank (W)','바키프방크'),('Zeren Spor (W)','제렌 스포르'),
('BKS Bielsko-Biała (W)','비엘스코비아와'),('Budowlani Łódź (W)','부도블라니 우치'),('Chemik Police (W)','헤미크 폴리체'),('Ks Rzeszow (W)','제슈프'),('LKS Lodz (W)','LKS 우치'),('Metalkas Palac Bydgoszcz (W)','비드고슈치'),('MKS Kalisz (W)','칼리시'),('Radomka Radom (W)','라돔카 라돔'),('Sokól & Hagric Mogilno (W)','모길노'),('Stal Mielec (W)','스탈 미엘레츠'),('UNI Opole (W)','오폴레'),('Volley Wroclaw (W)','브로츠와프')
on conflict (en) do update set ko = excluded.ko;
