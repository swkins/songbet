// v27 (2026-12-11): 피나클 matchups가 막혀 HTML이 오면 한 번 더 시도, 리그 목록 예비 요청은 404일 때만 + JSON 실패도 오류 없이 (헝가리·이스라엘·이집트 첫 실행 오류)
// v26 (2026-12-11): 중국 슈퍼리그 추가 (사용자 요청 — 365 150·피나클 6417, 3월 재개)
// v25 (2026-12-11): 휴식기 리그 5개 미리 추가 — 러시아·스웨덴·노르웨이·아르헨티나·콜롬비아 (S365·PIN5, 이름표 supabase/soccer_365_names_add5.sql)
// v24 (2026-12-11): 리그 12개 추가 — 루마니아·잉글랜드 리그2·크로아티아·헝가리·슬로바키아·이스라엘·UAE·이집트·키프로스·우크라이나·태국·인도네시아 (S365·PIN5, 이름표 supabase/soccer_365_names_add12.sql)
// v23 (2026-12-06): pin_odds는 72시간 안 매번(화면 오픈 = 72시간 전, fairOdds OPEN_BEFORE_H — 오픈 값은 pin_odds에서 읽음), odds_snapshots·soccer_lines는 24시간 안만
// v22 (2026-12-06): 축구 오픈 = 72시간 전 (사용자 결정) — 72시간 안 경기는 모든 배당을 매번(바뀐 때만) 저장, 6시간 제한 없앰
// v21 (2026-12-06): 24~72시간 전 경기는 승무패·핸디·언오버(pin_odds만)를 6시간에 한 번 — 72시간 흐름 검증·모의베팅용 (화면 오픈은 24시간 기준 그대로)
// v20 (2026-12-06): 피나클 배당은 경기 시작 24시간 전부터만 저장 (오픈 = 24시간 전, 사용자 결정)
// 축구 일정·결과 + 피나클 배당 (2026-12-06 사용자 요청 — 일정·결과는 365Scores로 통일, 배당은 피나클만).
// body: { league: 리그 관리 이름, mode?: 'results' | 'full' }
// 리그마다 pg_cron 작업이 따로 부른다 (public.run_collect_soccer — 20~120분마다, 피나클 배당 흐름용) + 결과 확인 public.run_soccer_results (10분마다, 끝날 시간이 된 경기만).
// 일정·결과 = 365Scores (webws.365scores.com/web/games/?competitions=<id>&startDate=dd/mm/yyyy&endDate=… — 비공식, 브라우저 UA, userCountryId=1):
//   - 'full'(일정): 마지막 성공 뒤 10시간 넘었을 때만 (리그당 하루 2~3번) — 어제~5일 뒤 한 번에 (먼 경기는 피나클 연결용, 일정 표엔 어제·오늘·내일만).
//   - 'results'(결과·경기중 점수): run_soccer_results가 시작 40분 지났는데 안 끝난 경기가 있는 리그만 부른다 — 어제~내일, 피나클은 안 부름.
//   - 막히면(403·429) 2시간 365Scores를 쉬고, 그동안 결과는 예비 출처로 저장된 경기의 점수·상태만 채운다:
//     ESPN scoreboard(CODE) · K리그 공식 API(KLEAGUE) · J리그 데이터 사이트(J2). 경기 id·이름은 그대로.
//   경기 id = 's365-<365 id>'. 팀 이름 = soccer_team_names src '365:<365 이름>'(supabase/soccer_365_names.sql · soccer_365_names_more.sql) → 같은 이름의 예전 src → KO 표. 못 찾으면 영어 + 로그 unmatched.
// 배당 = 피나클만 (DraftKings·Action Network·BetExplorer는 2026-12-06에 뺌): guest.api.arcadia.pinnacle.com 리그 matchups + markets/straight (요청 2번)
//   → pin_matchups(경기, 우리 game_id 연결)·pin_odds(승무패·핸디 ±0.5·1.5·2.5·총골 1.5·2.5·3.5, 바뀐 때만)
//   + odds_snapshots(승무패, source pinnacle — 경기 목록 배당·▲▼) + soccer_lines(핸디·오버/언더 — 룰북 베팅 찾기).
// 저장: game_schedules(sport soccer, league = 리그 관리 이름, full = 365 영어 이름) · odds_fetch_log(매번, note.s365 = 365Scores를 불렀는지)
import { createClient } from 'npm:@supabase/supabase-js@2.45.0'

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', Accept: 'application/json' }
const KST = 9 * 3600000
const kstDate = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10)
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// 365Scores 리그 id (검색 /web/search/?query=)
const S365: Record<string, number> = {
  '프리미어리그': 7, '라리가': 11, '세리에A': 17, '분데스리가': 25, '리그1': 35, '챔피언스리그': 572, '유로파리그': 573, '네이션스 리그': 7016,
  '챔피언쉽': 1, '프리메이라리가': 73, '에레디비시': 57, '쥬필러리그': 98, '터키': 78, 'K리그1': 618, 'K리그2': 5557, 'J리그1': 147, 'J리그2': 148,
  '미국': 104, '브라질': 113,
  // 2026-12-06 사용자 요청으로 추가한 17개
  '덴마크': 119, '스위스': 95, '라리가2': 12, '세리에B': 18, '분데스리가2': 26, '리그2': 36, '잉글랜드 리그1': 2, '폴란드': 153, '오스트리아': 111,
  '그리스': 84, '체코': 117, '호주': 151, '멕시코': 141, '컨퍼런스리그': 7685, '아시아 챔피언스리그': 623, '사우디': 649, '스코틀랜드': 61,
  // 2026-12-11 사용자 요청으로 추가한 12개 (피나클 한도 300~600, 컵·2~3부 제외)
  '루마니아': 136, '잉글랜드 리그2': 3, '크로아티아': 158, '헝가리': 137, '슬로바키아': 145, '이스라엘': 42, 'UAE': 549, '이집트': 552,
  '키프로스': 160, '우크라이나': 129, '태국': 475, '인도네시아': 5431,
  // 2026-12-11 사용자 요청: 휴식기 리그 미리 추가 (재개 — 러시아 2월 말·아르헨티나·콜롬비아 1월 말·스웨덴·노르웨이 3~4월)
  '러시아': 89, '스웨덴': 122, '노르웨이': 131, '아르헨티나': 72, '콜롬비아': 620, '중국': 150,
  // 아직 안 켠 리그 (켜려면 cron·피나클 id·이름표): 에콰도르 5062(피나클 한도 100) · 핀란드 126 · 남아공 414
  //  · 세르비아 628 · 조지아 5628 · 웨일스 5577 · 북아일랜드 5511
}
// 예비 출처 (365Scores가 막혔을 때 저장된 경기의 점수·상태만 채움)
const CODE: Record<string, string> = {
  '프리미어리그': 'eng.1', '라리가': 'esp.1', '세리에A': 'ita.1', '분데스리가': 'ger.1', '리그1': 'fra.1',
  '챔피언쉽': 'eng.2', '잉글랜드 리그1': 'eng.3', '라리가2': 'esp.2', '세리에B': 'ita.2', '분데스리가2': 'ger.2', '리그2': 'fra.2',
  '에레디비시': 'ned.1', '프리메이라리가': 'por.1', '쥬필러리그': 'bel.1', '터키': 'tur.1', '그리스': 'gre.1', '덴마크': 'den.1', '오스트리아': 'aut.1', '스코틀랜드': 'sco.1', '스웨덴': 'swe.1',
  '미국': 'usa.1', '멕시코': 'mex.1', '브라질': 'bra.1', '아르헨티나': 'arg.1', 'J리그1': 'jpn.1', '호주': 'aus.1', '중국': 'chn.1',
  '챔피언스리그': 'uefa.champions', '유로파리그': 'uefa.europa', '컨퍼런스리그': 'uefa.europa.conf',
  '아시아 챔피언스리그': 'afc.champions', '아시아 챔피언스리그2': 'afc.cup', '네이션스 리그': 'uefa.nations', '국제 친선 경기': 'fifa.friendly',
}
const KLEAGUE: Record<string, string> = { 'K리그1': '1', 'K리그2': '2' }
const PIN_KEY = 'CmX2KcMrXuFmNg6YFbmTxE0y9CIrOi0R'
const PIN_URL = 'https://guest.api.arcadia.pinnacle.com/0.1'
// 피나클 리그 id (못 찾으면 이름으로 다시 찾음). J리그1 = 'Japan - J League' 2157.
const PIN5: Record<string, [number, RegExp]> = { '프리미어리그': [1980, /^England - Premier League$/], '라리가': [2196, /^Spain - La Liga$/],
  '세리에A': [2436, /^Italy - Serie A$/], '분데스리가': [1842, /^Germany - Bundesliga$/], '리그1': [2036, /^France - Ligue 1$/],
  '챔피언스리그': [2627, /^UEFA - Champions League$/], '유로파리그': [2630, /^UEFA - Europa League$/], '네이션스 리그': [302451, /^UEFA - Nations League$/],
  '프리메이라리가': [2386, /^Portugal - Primeira Liga$/], '에레디비시': [1928, /^Netherlands - Eredivisie$/], '쥬필러리그': [1817, /^Belgium - Pro League$/],
  '터키': [2592, /^Turkey - Super League$/], '챔피언쉽': [1977, /^England - Championship$/],
  'K리그1': [207551, /^Korea Republic - K League 1$/], 'K리그2': [207552, /^Korea Republic - K League 2$/],
  'J리그1': [2157, /^Japan - J1? League$/], 'J리그2': [2159, /^Japan - J2 League$/],
  '미국': [2663, /^USA - Major League Soccer$/], '브라질': [1834, /^Brazil - Serie A$/],
  '덴마크': [1913, /^Denmark - Superliga$/], '스위스': [2517, /^Switzerland - Super League$/], '라리가2': [2432, /^Spain - Segunda Division$/],
  '세리에B': [2438, /^Italy - Serie B$/], '분데스리가2': [1843, /^Germany - Bundesliga 2$/], '리그2': [2037, /^France - Ligue 2$/],
  '잉글랜드 리그1': [1957, /^England - League 1$/], '폴란드': [2374, /^Poland - Ekstraklasa$/], '오스트리아': [1792, /^Austria - Bundesliga$/],
  '그리스': [2081, /^Greece - Super League$/], '체코': [1891, /^Czech Republic - First Liga$/], '호주': [1766, /^Australia - A League$/],
  '멕시코': [2242, /^Mexico - Liga MX$/], '컨퍼런스리그': [214101, /^UEFA - Conference League$/], '아시아 챔피언스리그': [1708, /^AFC - Champions League Elite$/],
  '사우디': [10419, /^Saudi Arabia - Pro League$/], '스코틀랜드': [2421, /^Scotland - Premiership$/],
  '루마니아': [2395, /^Romania - Liga 1$/], '잉글랜드 리그2': [1958, /^England - League 2$/], '크로아티아': [1880, /^Croatia - HNL$/],
  '헝가리': [2095, /^Hungary - NB 1$/], '슬로바키아': [2453, /^Slovakia - Super Liga$/], '이스라엘': [2136, /^Israel - Premier League$/],
  'UAE': [8126, /^UAE - Pro League$/], '이집트': [9885, /^Egypt - Premier League$/], '키프로스': [1887, /^Cyprus - 1st Division$/],
  '우크라이나': [2650, /^Ukraine - Premier League$/], '태국': [6419, /^Thailand - League 1$/], '인도네시아': [199211, /^Indonesia - Super League$/],
  '러시아': [2406, /^Russia - Premier League$/], '스웨덴': [1728, /^Sweden - Allsvenskan$/], '노르웨이': [2333, /^Norway - Eliteserien$/],
  '아르헨티나': [210697, /^Argentina - Liga Pro$/], '콜롬비아': [5591, /^Colombia - Primera A$/],
  '중국': [6417, /^China - Super League$/] }
const PIN5_SPREAD = new Set([0.5, 1.5, 2.5]), PIN5_TOTAL = new Set([1.5, 2.5, 3.5])
const pinDec = (p: number) => Math.round((p > 0 ? 1 + p / 100 : 1 + 100 / -p) * 1000) / 1000
// ESPN 영어 이름 → 리그 관리에 등록된 한글 이름 (예비 출처 ESPN용 — 5대 리그)
const KO: Record<string, string> = {
  // 잉글랜드
  'AFC Bournemouth': '본머스 AFC', Arsenal: '아스날', 'Aston Villa': '애스턴 빌라', Brentford: '브렌트포드', 'Brighton & Hove Albion': '브라이튼 호브 알비언',
  Chelsea: '첼시', 'Coventry City': '코벤트리 시티', 'Crystal Palace': '크리스털 펠리스', Everton: '에버튼', Fulham: '풀럼', 'Hull City': '헐 시티',
  'Ipswich Town': '입스위치 타운', 'Leeds United': '리즈 유나이티드', Liverpool: '리버풀', 'Manchester City': '멘체스터 시티', 'Manchester United': '맨체스터 유나이티드',
  'Newcastle United': '뉴캐슬 유나이티드', 'Nottingham Forest': '노팅엄 포레스트', Sunderland: '선덜랜드', 'Tottenham Hotspur': '토트넘 핫스퍼',
  // 스페인
  'Alavés': '데포르티보 알라베스', 'Athletic Club': '아슬레틱 클럽', 'Atlético Madrid': '아틀레티코 마드리드', Barcelona: 'FC 바르셀로나', 'Celta Vigo': 'RC 셀타',
  Deportivo: '데포르티보 라코루냐', Elche: '엘체', Espanyol: 'RCD 에스파뇰 바르셀로나', Getafe: '헤타페', Levante: '레반테', 'Málaga': '말라가', Osasuna: 'CA 오사수나',
  'Racing Santander': '라싱 산탄데르', 'Rayo Vallecano': '라요 바예카노', 'Real Betis': '레알 베티스', 'Real Madrid': '레알 마드리드', 'Real Sociedad': '레알 소시에다드',
  Sevilla: '세비야 FC', Valencia: '발렌시아 CF', Villarreal: '비야레알 CF',
  // 이탈리아
  'AC Milan': 'AC 밀란', 'AS Roma': 'AS 로마', Atalanta: '아탈란타', Bologna: '볼로냐', Cagliari: '칼리아리', Como: '코모', Fiorentina: '피오렌티나', Frosinone: '프로시노네',
  Genoa: '제노아', Internazionale: '인테르 밀란', Juventus: '유벤투스', Lazio: '라치오', Lecce: '레체', Monza: '몬차', Napoli: '나폴리', Parma: '파르마', Sassuolo: '사수올로',
  Torino: '토리노', Udinese: '우디네세', Venezia: '베네치아',
  // 독일
  '1. FC Union Berlin': 'FC 우니온 베틀린', 'Bayer Leverkusen': '바이어 04 레버쿠젠', 'Bayern Munich': 'FC 바이에른 뮌헨', 'Borussia Dortmund': '보루시아 도르트문트',
  'Borussia Mönchengladbach': '보루시아 묀헨글라트바흐', 'Eintracht Frankfurt': '아인트라흐트 프랑크푸르트', 'FC Augsburg': 'FC 아우크스부르크', 'FC Cologne': 'FC 쾰른',
  'Hamburg SV': '함부르거 SV', Mainz: 'FSV 마인츠 05', 'RB Leipzig': 'RB 라이프치히', 'SC Freiburg': 'SC 프라이부르크', 'SC Paderborn 07': 'SC 파더본 07', 'Schalke 04': '샬케 04',
  'SV Elversberg': 'SV 엘버스베르크', 'TSG Hoffenheim': 'TSG 호펜하임', 'VfB Stuttgart': 'VfB 슈투트가르트', 'Werder Bremen': 'SV 베르더 브레멘',
  // 프랑스
  'AJ Auxerre': 'AJ 오세르', Angers: '앙제 SCO', 'AS Monaco': 'AS 모나코', Brest: '스타드 브레스투아 29', 'Le Havre AC': '아브르 아슬레틱 클럽', 'Le Mans': '르망', Lens: 'RC 랑스',
  Lille: 'LOSC 릴', Lorient: '로리앙', Lyon: '리옹', Marseille: '마르세유', Nice: 'OGC 니스', 'Paris FC': '파리 FC', 'Paris Saint-Germain': '파리 생제르망',
  'Stade Rennais': '스타드 렌 FC', Strasbourg: 'RC 스트라스부르 알자스', Toulouse: '툴루즈 FC', Troyes: '트루아 AC',
}

const nz = (s: string) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const tok = (s: string) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !['club', 'city', 'united'].includes(w))
const ddmmyyyy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`

// ESPN 'post'에는 연기·중단·취소도 들어 있다 — 정상 종료만 '종료' (예비 출처용)
const espnStatus = (t: any): string => {
  const n = String(t?.name ?? '')
  if (/POSTPON|DELAY/.test(n)) return '연기'
  if (/ABANDON|SUSPEND/.test(n)) return '중단'
  if (/CANCEL|FORFEIT/.test(n)) return '취소'
  if (/FULL_TIME|FINAL/.test(n) || (t?.completed && !n)) return '종료'
  return t?.shortDetail || n || '종료?'
}
// 365Scores 상태: statusGroup 2 경기 전 · 3 경기 중 · 4 끝 (+ statusText로 연기·중단·취소)
const s365Status = (g: any): string | null => {
  const t = `${g.statusText ?? ''} ${g.shortStatusText ?? ''}`.toLowerCase()
  if (/postpon|delay/.test(t)) return '연기'
  if (/abandon|suspend|interrupt/.test(t)) return '중단'
  if (/cancel|walkover/.test(t)) return '취소'
  if (g.statusGroup === 4) return '종료'
  if (g.statusGroup === 3) return g.gameTimeDisplay || g.shortStatusText || (g.gameTime > 0 ? `${Math.floor(g.gameTime)}'` : '경기 중')
  return null
}
const FINAL = new Set(['종료', '연기', '중단', '취소'])

interface Team { name?: string; full?: string | null; abbr?: string | null; record?: string | null; score?: string | number | null }
interface Game { id: string; start: string; home: Team; away: Team; venue?: string | null; status?: string | null; note?: string | null }

Deno.serve(async (req) => {
  let body: any = {}
  try { body = await req.json() } catch { /* 빈 body */ }
  const league: string = body.league
  const mode: string = body.mode ?? 'auto'
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const log = async (status: string, note: Record<string, unknown>) => { await db.from('odds_fetch_log').insert({ league, status, note }); return new Response(JSON.stringify({ league, status, ...note }), { headers: { 'Content-Type': 'application/json' } }) }
  if (!S365[league]) return log('error', { message: 'unknown league (365Scores id 없음)' })

  // 팀 이름 표: 365 이름 → 이 리그 '365:' → 어느 리그 '365:' → 같은 글자의 예전 src(이 리그 → 어느 리그) → KO 표
  const nm: { league: string; src: string; ko: string }[] = []
  for (let from = 0; ; from += 1000) { // 한 번에 1,000줄까지만 와서 나눠 받음
    const { data } = await db.from('soccer_team_names').select('league, src, ko').order('league').order('src').range(from, from + 999)
    nm.push(...(data ?? [])); if (!data || data.length < 1000) break
  }
  const mine = new Map<string, string>(), any = new Map<string, string>(), mineN = new Map<string, string>(), anyN = new Map<string, string>()
  for (const r of nm) {
    const plain = r.src.startsWith('365:') ? r.src.slice(4) : /^[a-z]{2}:/.test(r.src) ? null : r.src
    if (r.league === league) { mine.set(r.src, r.ko); if (plain) mineN.set(nz(plain), r.ko) }
    else { if (!any.has(r.src)) any.set(r.src, r.ko); if (plain && !anyN.has(nz(plain))) anyN.set(nz(plain), r.ko) }
  }
  const unknown = new Set<string>()
  const ko365 = (en: string): string => {
    const v = mine.get('365:' + en) ?? any.get('365:' + en) ?? mineN.get(nz(en)) ?? KO[en] ?? anyN.get(nz(en))
    if (!v) unknown.add(en)
    return v ?? en
  }
  const koEspn = (en: string): string => mine.get(en) ?? KO[en] ?? any.get(en) ?? en

  const now = Date.now()
  const yesterday = kstDate(now - 86400000), today = kstDate(now), tomorrow = kstDate(now + 86400000)
  const SHOW = new Set([yesterday, today, tomorrow])

  // 365Scores를 부를지: results 모드 · full 모드 · 마지막 성공(일정) 10시간 넘음 · 저장된 오늘 줄 없음. 2시간 안에 막혔으면 쉼.
  const { data: l365 } = await db.from('odds_fetch_log').select('status, fetched_at, note').eq('league', league).eq('note->>s365', 'true')
    .order('fetched_at', { ascending: false }).limit(20)
  const blockedRecently = (l365 ?? []).some(r => r.note?.s365blocked && Date.parse(r.fetched_at) > now - 2 * 3600000)
  const lastFull = (l365 ?? []).find(r => r.status === 'ok' && r.note?.s365mode === 'full')
  const { data: stored } = await db.from('game_schedules').select('game_date, games').eq('sport', 'soccer').eq('league', league).in('game_date', [yesterday, today, tomorrow])
  const storedBy = new Map<string, Game[]>((stored ?? []).map(r => [r.game_date, r.games as Game[]]))
  const want = mode === 'results' ? 'results'
    : mode === 'full' || !lastFull || Date.parse(lastFull.fetched_at) < now - 10 * 3600000 || !storedBy.has(today) || !storedBy.has(tomorrow) ? 'full' : null

  const byDate: Record<string, Game[]> = {}
  const farGames: Game[] = []
  let s365: Record<string, unknown> | null = null
  if (want && !blockedRecently) {
    s365 = { s365: true, s365mode: want }
    const end = want === 'full' ? kstDate(now + 5 * 86400000) : tomorrow
    try {
      const res = await fetch(`https://webws.365scores.com/web/games/?competitions=${S365[league]}&startDate=${ddmmyyyy(yesterday)}&endDate=${ddmmyyyy(end)}&appTypeId=5&langId=1&timezoneName=Asia/Seoul&userCountryId=1`, { headers: UA })
      if (res.status === 403 || res.status === 429) s365 = { ...s365, s365blocked: true, http: res.status }
      else if (!res.ok) s365 = { ...s365, s365error: res.status }
      else {
        const games: any[] = (await res.json()).games ?? []
        for (const d of [yesterday, today, tomorrow]) byDate[d] = []
        for (const g of games) {
          if ((g.sportId && g.sportId !== 1) || !g.homeCompetitor || !g.awayCompetitor) continue
          const start = new Date(Date.parse(g.startTime)).toISOString()
          const date = kstDate(Date.parse(start))
          const st = s365Status(g)
          let H = g.homeCompetitor, A = g.awayCompetitor
          if (g.isHomeAwayInverted) [H, A] = [A, H]
          const sc = (x: any) => st == null || st === '연기' || st === '취소' || x.score == null || Number(x.score) < 0 ? null : Number(x.score)
          const side = (x: any): Team => ({ name: ko365(x.name), full: x.name, abbr: x.symbolicName ?? null, score: sc(x) })
          const G: Game = { id: `s365-${g.id}`, start, home: side(H), away: side(A), venue: g.venue?.name ?? null, status: st,
            note: g.roundName && g.roundNum ? `${g.roundName} ${g.roundNum}` : (g.stageName ?? null) }
          if (SHOW.has(date)) byDate[date].push(G)
          else if (Date.parse(start) > now) farGames.push(G)
        }
        s365.games = games.length
      }
    } catch (e) { s365 = { ...s365, s365error: String(e).slice(0, 100) } }
  }
  const got365 = Object.keys(byDate).length > 0

  // 365Scores를 못 받았으면 저장된 줄 그대로 + (경기 중·끝날 시간인 경기가 있으면) 예비 출처로 점수·상태만 채움
  let fallback: Record<string, unknown> | null = null
  if (!got365) {
    for (const [d, gs] of storedBy) byDate[d] = gs.map(g => ({ ...g }))
    const need = Object.values(byDate).flat().filter(g => !FINAL.has(g.status ?? '') && Date.parse(g.start) < now - 40 * 60000)
    if (want && need.length) {
      fallback = { need: need.length, patched: 0 }
      const legacy: Game[] = []
      try {
        if (CODE[league]) {
          const days = [...new Set(need.map(g => g.start.slice(0, 10).replaceAll('-', '')))]
          for (const [i, d] of days.entries()) {
            if (i) await sleep(1500 + Math.random() * 2000)
            const r = await fetch(`https://site.api.espn.com/apis/site/v2/sports/soccer/${CODE[league]}/scoreboard?dates=${d}`, { headers: UA })
            if (!r.ok) { fallback.http = r.status; continue }
            for (const e of (await r.json()).events ?? []) {
              const c = e.competitions?.[0]; const state = c?.status?.type?.state ?? 'pre'
              const side = (s: string): Team => { const t = c?.competitors?.find((x: any) => x.homeAway === s); return { name: koEspn(t?.team?.displayName ?? '?'), score: state === 'pre' ? null : t?.score ?? null } }
              legacy.push({ id: '', start: new Date(Date.parse(e.date)).toISOString(), home: side('home'), away: side('away'),
                status: state === 'post' ? espnStatus(c?.status?.type) : state === 'in' ? (c?.status?.type?.shortDetail ?? '경기 중') : null })
            }
          }
        } else if (KLEAGUE[league]) {
          const months = [...new Set(need.map(g => kstDate(Date.parse(g.start)).slice(0, 7)))]
          for (const ym of months) {
            const r = await fetch('https://www.kleague.com/getScheduleList.do', { method: 'POST', headers: { ...UA, 'Content-Type': 'application/json' },
              body: JSON.stringify({ leagueId: KLEAGUE[league], year: ym.slice(0, 4), month: ym.slice(5, 7) }) })
            if (!r.ok) { fallback.http = r.status; continue }
            for (const x of (await r.json())?.data?.scheduleList ?? []) {
              const date = String(x.gameDate ?? '').replaceAll('.', '-')
              const ended = x.endYn === 'Y' || x.gameStatus === 'FE'
              const start = new Date(`${date}T${/^\d\d:\d\d$/.test(x.gameTime ?? '') ? x.gameTime : '00:00'}:00+09:00`).toISOString()
              const k = (id: string, short: string) => mine.get(`kl:${id}`) ?? any.get(`kl:${id}`) ?? short
              legacy.push({ id: '', start, home: { name: k(x.homeTeam, x.homeTeamName), score: ended ? x.homeGoal : null }, away: { name: k(x.awayTeam, x.awayTeamName), score: ended ? x.awayGoal : null }, status: ended ? '종료' : null })
            }
          }
        } else if (league === 'J리그2') {
          const year = Number(today.slice(5, 7)) >= 7 ? today.slice(0, 4) : String(Number(today.slice(0, 4)) - 1)
          const r = await fetch(`https://data.j-league.or.jp/SFMS01/search?competition_years=${year}&competition_frame_ids=2`, { headers: { ...UA, Accept: 'text/html' } })
          if (r.ok) {
            const html = await r.text()
            const txt = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
            for (const tr of html.split('<tr').slice(1)) {
              const tds = [...tr.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1])
              const di = tds.findIndex(t => /^\d\d\/\d\d\/\d\d/.test(txt(t)))
              if (di < 0 || tds.length < di + 5) continue
              const [yy, mm, dd] = txt(tds[di]).slice(0, 8).split('/')
              const date = `20${yy}-${mm}-${dd}`
              const time = txt(tds[di + 1]).match(/\d{1,2}:\d\d/)?.[0] ?? '00:00'
              const code = (t: string) => t.match(/\/club\/([a-z0-9]+)\//)?.[1] ?? ''
              const sc = txt(tds[di + 3]).match(/(\d+)\s*-\s*(\d+)/)
              const k = (c: string) => mine.get(`jl:${c}`) ?? any.get(`jl:${c}`) ?? c
              legacy.push({ id: '', start: new Date(`${date}T${time.padStart(5, '0')}:00+09:00`).toISOString(),
                home: { name: k(code(tds[di + 2])), score: sc ? sc[1] : null }, away: { name: k(code(tds[di + 4])), score: sc ? sc[2] : null }, status: sc ? '종료' : null })
            }
          } else fallback.http = r.status
        }
      } catch (e) { fallback.error = String(e).slice(0, 100) }
      for (const g of need) {
        const L = legacy.find(x => Math.abs(Date.parse(x.start) - Date.parse(g.start)) < 3 * 3600000 && (x.home.name === g.home.name || x.away.name === g.away.name))
        if (!L || (L.status == null && L.home.score == null)) continue
        g.status = L.status; g.home = { ...g.home, score: L.home.score }; g.away = { ...g.away, score: L.away.score }
        fallback.patched = Number(fallback.patched) + 1
      }
    }
  }

  // 일정 저장 (365Scores로 받은 날은 통째로, 예비 출처는 바뀐 날만)
  const rows = Object.entries(byDate).filter(([d]) => got365 || fallback).map(([game_date, games]) =>
    ({ sport: 'soccer', league, game_date, games: games.sort((a, b) => a.start.localeCompare(b.start)), fetched_at: new Date().toISOString() }))
  if (rows.length) {
    const { error: se } = await db.from('game_schedules').upsert(rows)
    if (se) return log('error', { ...(s365 ?? {}), message: `schedule ${se.message}` })
  }
  if (mode === 'results') return log(s365?.s365blocked ? 'blocked' : got365 || fallback ? 'ok' : 'error', { ...(s365 ?? {}), fallback, counts: Object.fromEntries(Object.entries(byDate).map(([d, g]) => [d, g.length])), unmatched: [...unknown] })

  const OPEN_H = 72   // pin_odds는 시작 72시간 전부터 (화면 오픈 = 72시간 전)
  const SHOW_H = 24   // odds_snapshots·soccer_lines는 24시간 안 경기만
  // ── 피나클 → pin_matchups·pin_odds + odds_snapshots(승무패) + soccer_lines(핸디·오버/언더)
  const pin: Record<string, unknown> = {}
  let changed = 0, lines = 0
  try {
    const H = { 'User-Agent': UA['User-Agent'], Accept: 'application/json', 'x-api-key': PIN_KEY, Referer: 'https://www.pinnacle.com/', Origin: 'https://www.pinnacle.com' }
    let [id] = PIN5[league] ?? [0, /^$/]
    if (!PIN5[league]) throw new Error('no pinnacle id')
    let mres = await fetch(`${PIN_URL}/leagues/${id}/matchups`, { headers: H })
    if (!mres.ok) {
      // v27: 가끔 막혀 HTML이 옴 → 잠깐 쉬고 한 번 더, 리그 목록도 JSON일 때만
      pin.firstHttp = mres.status
      await sleep(2000 + Math.random() * 2000)
      mres = await fetch(`${PIN_URL}/leagues/${id}/matchups`, { headers: H })
    }
    if (!mres.ok && mres.status === 404) {
      const lr = await fetch(`${PIN_URL}/sports/29/leagues?all=false`, { headers: H })
      const ls = lr.ok ? await lr.json().catch(() => []) : []
      const L = (ls as any[]).find(x => PIN5[league][1].test(x.name))
      if (L) { id = L.id; mres = await fetch(`${PIN_URL}/leagues/${id}/matchups`, { headers: H }) }
    }
    if (!mres.ok) pin.http = mres.status
    else {
      const mus: any[] = await mres.json().catch(() => [])
      await sleep(800 + Math.random() * 1200)
      const kres = await fetch(`${PIN_URL}/leagues/${id}/markets/straight`, { headers: H })
      const mks: any[] = kres.ok ? await kres.json().catch(() => []) : []
      if (!kres.ok) pin.marketsHttp = kres.status
      const nowIso = new Date().toISOString()
      const ours = [...Object.values(byDate).flat(), ...farGames]
      const dateOf = new Map<string, string>(Object.entries(byDate).flatMap(([d, gs]) => gs.map(g => [g.id, d] as [string, string])))
      const linked: any[] = [], unlinked: any[] = [], cand: any[] = []
      const snaps: { g: Game; date: string; h: number; d: number | null; a: number }[] = []
      const lineRows = new Map<string, any>()
      for (const m of mus) {
        if (m.parentId || (m.type ?? 'matchup') !== 'matchup' || m.participants?.length !== 2) continue
        const ph = m.participants.find((p: any) => p.alignment === 'home'), pa = m.participants.find((p: any) => p.alignment === 'away'); if (!ph || !pa) continue
        const t = Date.parse(m.startTime), th = tok(ph.name), ta = tok(pa.name)
        let best: Game | null = null, bs = 0
        for (const g of ours) {
          if (Math.abs(Date.parse(g.start) - t) > 30 * 60000) continue
          const sc = (tok(g.home.full ?? '').some(w => th.includes(w)) || nz(g.home.full ?? '') === nz(ph.name) ? 1 : 0)
            + (tok(g.away.full ?? '').some(w => ta.includes(w)) || nz(g.away.full ?? '') === nz(pa.name) ? 1 : 0)
          if (sc > bs) { bs = sc; best = g }
        }
        const row = { matchup_id: m.id, league, start_at: new Date(t).toISOString(), home: ph.name, away: pa.name, last_seen: nowIso }
        if (best) linked.push({ ...row, game_id: best.id }); else unlinked.push(row)
        // pin_odds는 경기 시작 72시간 전부터 (화면 오픈 = 72시간 전 — 2026-12-06 사용자 결정, 경기 연결(pin_matchups)은 그대로)
        if (!(t > now && t - now <= OPEN_H * 3600000)) continue
        const pre = best && !best.status && t > now && t - now <= SHOW_H * 3600000 && dateOf.has(best.id) && dateOf.get(best.id) !== yesterday
        for (const x of mks) {
          if (x.matchupId !== m.id || x.period !== 0) continue
          const pr = (d: string) => { const q = x.prices?.find((y: any) => y.designation === d); return q ? pinDec(q.price) : null }
          const pt = (d: string) => { const q = x.prices?.find((y: any) => y.designation === d); return q?.points != null ? Number(q.points) : null }
          if (x.type === 'moneyline') {
            cand.push({ matchup_id: m.id, market: 'ml', line: null, alt: false, p1: pr('home'), p2: pr('draw'), p3: pr('away') })
            if (pre && pr('home') && pr('away')) snaps.push({ g: best!, date: dateOf.get(best!.id)!, h: pr('home')!, d: pr('draw'), a: pr('away')! })
          } else if (x.type === 'spread') {
            const l = pt('home'); if (l == null) continue
            if (PIN5_SPREAD.has(Math.abs(l))) cand.push({ matchup_id: m.id, market: 'spread', line: l, alt: !!x.isAlternate, p1: pr('home'), p2: null, p3: pr('away') })
            if (pre) for (const [side, ln, o] of [['home', l, pr('home')], ['away', -l, pr('away')]] as [string, number, number | null][]) {
              const k = `${best!.id}|${side}|${ln}`; if (o && (!lineRows.has(k) || !x.isAlternate)) lineRows.set(k, { game_id: best!.id, league, side, line: ln, odds: o, books: 1, source: 'pinnacle', fetched_at: nowIso })
            }
          } else if (x.type === 'total') {
            const l = pt('over'); if (l == null) continue
            if (PIN5_TOTAL.has(l)) cand.push({ matchup_id: m.id, market: 'total', line: l, alt: !!x.isAlternate, p1: pr('over'), p2: null, p3: pr('under') })
            if (pre) for (const [side, o] of [['over', pr('over')], ['under', pr('under')]] as [string, number | null][]) {
              const k = `${best!.id}|${side}|${l}`; if (o && (!lineRows.has(k) || !x.isAlternate)) lineRows.set(k, { game_id: best!.id, league, side, line: l, odds: o, books: 1, source: 'pinnacle', fetched_at: nowIso })
            }
          }
        }
      }
      if (linked.length) await db.from('pin_matchups').upsert(linked, { defaultToNull: false })
      if (unlinked.length) await db.from('pin_matchups').upsert(unlinked, { defaultToNull: false })
      // pin_odds: 바뀐 것만 (시장·기준점마다 마지막 줄과 비교)
      const ids = [...new Set(cand.map(c => c.matchup_id))]
      const last = new Map<string, any>()
      if (ids.length) {
        const { data: prev } = await db.from('pin_odds').select('matchup_id,market,line,alt,p1,p2,p3,fetched_at').in('matchup_id', ids).order('fetched_at', { ascending: false }).limit(10000)
        for (const r of prev ?? []) { const k = `${r.matchup_id}|${r.market}|${r.line == null ? '' : Number(r.line)}`; if (!last.has(k)) last.set(k, r) }
      }
      const same = (a: any, b: number | null) => (a == null ? null : Number(a)) === b
      const uniq = new Map<string, any>()
      for (const c of cand) { const k = `${c.matchup_id}|${c.market}|${c.line == null ? '' : c.line}`; const u = uniq.get(k); if (!u || (u.alt && !c.alt)) uniq.set(k, c) }
      const ins = [...uniq.values()].filter(c => c.p1 && c.p3).filter(c => {
        const p = last.get(`${c.matchup_id}|${c.market}|${c.line == null ? '' : c.line}`)
        return !p || !same(p.p1, c.p1) || !same(p.p2, c.p2) || !same(p.p3, c.p3) || p.alt !== c.alt
      }).map(c => ({ ...c, fetched_at: nowIso }))
      if (ins.length) { const { error } = await db.from('pin_odds').insert(ins); if (error) pin.error = error.message }
      // odds_snapshots: 승무패 바뀐 것만 (같은 출처 마지막 줄과 비교)
      for (const o of snaps) {
        const { data: prev } = await db.from('odds_snapshots').select('home_odds, away_odds, draw_odds').eq('game_id', o.g.id).eq('source', 'pinnacle').order('fetched_at', { ascending: false }).limit(1)
        const p = prev?.[0]
        if (p && Number(p.home_odds) === o.h && Number(p.away_odds) === o.a && Number(p.draw_odds) === (o.d ?? 0)) continue
        const { error } = await db.from('odds_snapshots').insert({ league, game_date: o.date, game_id: o.g.id, source: 'pinnacle', home_odds: o.h, away_odds: o.a, draw_odds: o.d,
          books: 1, match_name: `${o.g.home.full} - ${o.g.away.full}` })
        if (!error) changed++
      }
      if (lineRows.size) { const { error } = await db.from('soccer_lines').upsert([...lineRows.values()]); if (!error) lines = lineRows.size }
      Object.assign(pin, { matchups: linked.length + unlinked.length, linked: linked.length, inserted: ins.length,
        unlinkedSoon: unlinked.filter(u => Date.parse(u.start_at) < now + 2 * 86400000).map(u => `${u.home} - ${u.away}`) })
    }
  } catch (e) { pin.error = String(e).slice(0, 120) }

  return log(s365?.s365blocked ? 'blocked' : 'ok', { ...(s365 ?? {}), fallback, pin, changed, lines, farGames: farGames.length,
    counts: Object.fromEntries(Object.entries(byDate).map(([d, g]) => [d, g.length])), unmatched: [...unknown] })
})
