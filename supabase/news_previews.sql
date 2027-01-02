-- 뉴스핌 프리뷰·부상 기사 수집 (2027-01-02 사용자 요청 — KBL·WKBL·V리그 남녀 부상 소식을 매일 뉴스 칸에)
-- 농구·배구 목록(robots.txt 허용)에서 [AI프리뷰]와 제목에 부상·결장·복귀가 든 기사를 찾아 한 번씩만 읽는다.
-- 본문은 예약 작업 '출전확률-국내'가 부상·출전 정보를 뽑는 데만 쓰고(화면에 본문을 보이지 않음), 7일 뒤 비운다.
create table if not exists public.news_previews (
  id text primary key, kind text not null, sport text, title text, url text, pub timestamptz, game_day date,
  body text, req_id bigint, tries int not null default 0, created_at timestamptz not null default now());
create table if not exists public.news_preview_req (req_id bigint primary key, sport text, at timestamptz not null default now(), done boolean not null default false, note text);
alter table public.news_previews enable row level security;
alter table public.news_preview_req enable row level security;

create or replace function public.np_text(t text) returns text language sql immutable as $$
  select btrim(regexp_replace(regexp_replace(replace(replace(replace(replace(replace(replace(replace(
    regexp_replace(regexp_replace(t, '<(script|style)[^>]*>.*?</(script|style)>', '', 'g'), '<[^>]+>', E'\n', 'g'),
    '&nbsp;', ' '), '&hellip;', '…'), '&middot;', '·'), '&quot;', '"'), '&#39;', ''''), '&lt;', '<'), '&amp;', '&'), '[ \t\r]+', ' ', 'g'), '( ?\n ?)+', E'\n', 'g')) $$;

create or replace function public.news_preview_list() returns void language plpgsql security definer set search_path = public as $$
begin
  insert into news_preview_req (req_id, sport)
  select net.http_get('https://www.newspim.com/news/lists?category_cd=' || c, timeout_milliseconds := 20000), s
  from (values ('111060', 'basketball'), ('111070', 'volleyball')) v(c, s);
end $$;

create or replace function public.news_preview_step() returns jsonb language plpgsql security definer set search_path = public as $$
declare r record; m text[]; p int; q int; b text; ti text; dd int; gd date; today date := (now() at time zone 'Asia/Seoul')::date; n_new int := 0; n_body int := 0; k int;
begin
  -- 1. 목록
  for r in select a.req_id, a.sport, h.status_code, h.content from news_preview_req a join net._http_response h on h.id = a.req_id where not a.done loop
    k := 0;
    if r.status_code = 200 then
      for m in select distinct x from regexp_matches(r.content, 'class="subject"><a href="/news/view/(\d{14})"[^>]*>\s*([^<]{6,200})<', 'g') x loop
        ti := np_text(m[2]); gd := null;
        if left(m[1], 8) < to_char(today - 2, 'YYYYMMDD') or ti ~ '^\[(NBA|AI그래픽|AI상보|AI 영상)' then continue; end if;
        if ti like '[AI프리뷰]%' then
          dd := (regexp_match(ti, '(\d{1,2})일'))[1]::int;
          select d::date into gd from generate_series(today, today + 2, interval '1 day') d where extract(day from d) = dd limit 1;
          if gd is null or ti !~ '(KBL|KOVO)' then continue; end if;
          insert into news_previews (id, kind, sport, title, url, game_day) values (m[1], 'preview', r.sport, ti, 'https://www.newspim.com/news/view/' || m[1], gd) on conflict (id) do nothing;
        elsif ti ~ '(부상|결장|이탈|복귀|수술|통증|시즌 아웃|교체|방출)' then
          insert into news_previews (id, kind, sport, title, url) values (m[1], 'news', r.sport, ti, 'https://www.newspim.com/news/view/' || m[1]) on conflict (id) do nothing;
        else continue; end if;
        if found then k := k + 1; end if;
      end loop;
    end if;
    n_new := n_new + k;
    update news_preview_req set done = true, note = r.status_code || ' · 새 기사 ' || k where req_id = r.req_id;
  end loop;
  -- 2. 기사 본문
  for r in select a.id, a.kind, h.status_code, h.content from news_previews a join net._http_response h on h.id = a.req_id where a.body is null and a.req_id is not null loop
    if r.status_code = 200 then
      p := strpos(r.content, '*AI를 활용해 해당 경기를 예상');
      if p = 0 then p := strpos(r.content, 'id="news-contents"'); end if;
      if p = 0 then q := strpos(r.content, '<body'); p := q - 1 + strpos(substr(r.content, greatest(q, 1)), '=뉴스핌]'); end if;
      b := substr(r.content, greatest(p, 1));
      q := strpos(b, '*위 내용은 생성형'); if q = 0 then q := strpos(b, '저작권자'); end if;
      b := left(np_text(case when q > 0 then left(b, q - 1) else left(b, 30000) end), 6000);
      update news_previews set body = b, req_id = null, pub = (regexp_match(r.content, 'article:published_time" content="([^"]+)"'))[1]::timestamptz where id = r.id;
      n_body := n_body + 1;
    else update news_previews set req_id = null where id = r.id; end if;
  end loop;
  -- 3. 아직 안 읽은 기사 요청 (한 번에 8개, 두 번까지)
  with w as (select id, url from news_previews where body is null and req_id is null and tries < 2 and created_at > now() - interval '1 day' order by kind desc, id limit 8)
  update news_previews t set req_id = net.http_get(w.url, timeout_milliseconds := 20000), tries = t.tries + 1 from w where t.id = w.id;
  update news_previews set body = '' where created_at < now() - interval '7 days' and body <> '';
  return jsonb_build_object('new', n_new, 'body', n_body);
end $$;
revoke all on function public.news_preview_list() from public, anon, authenticated;
revoke all on function public.news_preview_step() from public, anon, authenticated;

-- 프리뷰는 오전 9시에 올라온다 → 09:02·09:25 목록 (평일은 13:02에 한 번 더), 3분마다 읽기 (할 일이 없으면 요청 없음)
select cron.schedule('news-preview-list', '2,25 0 * * *', 'select public.news_preview_list()');
select cron.schedule('news-preview-list-wd', '2 4 * * 1-5', 'select public.news_preview_list()');
select cron.schedule('news-preview-step', '4-46/3 0 * * *', 'select public.news_preview_step()');
select cron.schedule('news-preview-step-wd', '4-15/3 4 * * 1-5', 'select public.news_preview_step()');

-- 예약 작업이 부르는 것: 부상·출전 문장만 (본문 전체를 읽지 않게)
create or replace function public.news_injury_lines() returns table(kind text, title text, url text, pub timestamptz, game_day date, lines text) language sql stable security definer set search_path = public as $$
  select n.kind, n.title, n.url, n.pub, n.game_day, (select string_agg(l, E'\n' order by o) from regexp_split_to_table(n.body, E'\n') with ordinality t(l, o)
    where length(l) > 20 and l ~ '(부상|결장|이탈|복귀|수술|통증|불편|시즌 아웃|출전 시간|출전 여부|명단|컨디션|몸 상태|빠진|빠져|공백|교체|방출|대행|경질|감기|독감)')
  from news_previews n where n.body <> '' and (n.game_day >= (now() at time zone 'Asia/Seoul')::date or (n.kind = 'news' and n.pub > now() - interval '2 days'))
  order by n.kind desc, n.id $$;
revoke all on function public.news_injury_lines() from public, anon, authenticated;

-- 리그를 'V리그 남자'처럼 넣어도 코드(VLEAGUE_M)로 저장 (2027-01-02 — 아침 작업이 이름으로 넣어 배구 뉴스가 화면에 안 나왔다)
create or replace function public.league_code_fix() returns trigger language plpgsql as $$
begin
  new.league := case new.league when 'V리그 남자' then 'VLEAGUE_M' when 'V리그 여자' then 'VLEAGUE_W' else new.league end;
  return new;
end $$;
create or replace trigger league_code_fix before insert on public.game_news for each row execute function public.league_code_fix();
create or replace trigger league_code_fix before insert on public.player_status for each row execute function public.league_code_fix();
create or replace trigger league_code_fix before insert on public.player_long_out for each row execute function public.league_code_fix();
