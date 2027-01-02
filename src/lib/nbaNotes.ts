// NBA 참고용 배지 (2026-12-30 사용자 요청 — 추천에는 안 씀, 베팅할 때 보려고): 3연승·3연패↑, 직전 신승, 부진 (핵심선수 결장은 같은 날 사용자 요청으로 뺌)
// 2026-12-31 사용자 요청: 버프(초록 — 연승·휴식) / 디버프(빨강 — 연패·직전 신승·직전 연장승, 백투백·피로는 B2bTag). 최근 5경기 vs 기준점은 같은 날 뺌, 대신 부진 반등·연패 반등·연승 과열·홈 연전
// 2027-01-01 사용자 요청: 신호가 아니던 배지(휴식·강팀 잡음 1번·강팀에 아깝게 짐·직전 연장패·최근 부진·2~3경기 전 신승)는 빼고 연승·연패는 회색, 남은 배지로 점수 추천(아래 nbaStarPick)
// 근거 `scripts/nba_score_backtest.py` (그 전 `nba_situation_backtest.py`·`nba_badge_backtest.py`)
import { supabase, fetchAllRows } from './supabase'
import { koName, loadNbaRecent, type ScheduleGame } from './gameSchedule'
import { nbaArenaKm, otCount } from './fatigue'
import { fmtLine, type OddsLine, type OddsSnap } from './odds'
import { oddsDir, DIR_MIN } from './oddsDir'
import { halfLine, type NbaFatPair } from './flowPick'
import { isMain } from './b365Open'

interface Res { id: string; date: string; m: number; opp: string; home: boolean; ot: boolean }
export interface NbaNoteData { res: Map<string, Res[]>; line: Map<string, number>; mid: Map<string, number> }   // line = 끝난 경기의 시작 전 마지막 핸디 (홈 기준) · mid = 오픈·마감 중간 (nba_line_hist, 시즌 처음부터)
export interface NbaNote { key: string; text: string; title: string; tone: 'buff' | 'debuff' | 'mute'; pts?: 1 | -1; small?: 1 | -1 }   // pts = 추천 점수에 들어가는 배지 (버프 +1 · 디버프 -1) · small = 별만 조절하는 작은 배지

export const BIG_MINUS = 7        // 마핸 7점↑ = '큰 마핸' 디버프 (2027-01-01 사용자 요청)
export const STREAK_FROM = 3      // 2연승은 안 보임 (사용자 요청)
export const TIER_GAMES = 3       // 강팀·약팀 배지는 최근 3경기 (사용자 요청)
export const TIER_LINE = 7        // 그 경기 역배 7↑ = 강팀 상대 · 정배 7↑ = 약팀 상대
const kstDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10)

// 끝난 경기 기준점은 안 바뀌니 한 번 받은 경기는 다시 안 받는다
const lineOf = new Map<string, number>()
async function loadLines(ids: string[], games: ScheduleGame[]) {
  const need = ids.filter(id => !lineOf.has(id)), start = new Map(games.map(g => [g.id, Date.parse(g.start)]))
  if (!need.length) return
  const rows = await fetchAllRows<{ game_id: string; line: number | null; fetched_at: string }>((a, b) =>
    supabase.from('main_lines').select('game_id,line,fetched_at').eq('market', 'spread').in('game_id', need).order('fetched_at').order('id').range(a, b))
  // 일정에서 빠진 며칠 전 경기는 시작 시각을 모르지만, 배당은 시작하면 안 받아서 마지막 줄이 시작 전 값이다
  for (const r of rows ?? []) if (r.line != null && Date.parse(r.fetched_at) < (start.get(r.game_id) ?? Infinity)) lineOf.set(r.game_id, Number(r.line))
}

let cache: { at: number; p: Promise<NbaNoteData> } | null = null
export function loadNbaNotes(): Promise<NbaNoteData> {
  if (cache && Date.now() - cache.at < 300e3) return cache.p
  const p = load()
  cache = { at: Date.now(), p }
  p.catch(() => { cache = null })
  return p
}
async function load(): Promise<NbaNoteData> {
  const now = new Date(), y = now.getUTCFullYear() - (now.getUTCMonth() < 8 ? 1 : 0)
  const [tg, recent, lh] = await Promise.all([
    fetchAllRows<{ team: string; opp: string; is_home: boolean | null; game_id: string; game_date: string; team_score: number; opp_score: number; team_min: number | null }>((a, b) =>
      supabase.from('v_team_games').select('team,opp,is_home,game_id,game_date,team_score,opp_score,team_min').eq('league', 'NBA').gte('game_date', `${y}-10-01`).order('game_id').order('team').range(a, b)),
    loadNbaRecent(),
    fetchAllRows<{ game_id: string; op: number | null; cl: number }>((a, b) => supabase.from('nba_line_hist').select('game_id,op,cl').not('cl', 'is', null).order('game_id').range(a, b)).catch(() => null),
  ])
  const mid = new Map((lh ?? []).map(r => [r.game_id, (Number(r.op ?? r.cl) + Number(r.cl)) / 2]))
  const res = new Map<string, Res[]>()
  const add = (t: string | undefined, r: Res) => { if (!t || !r.m) return; const v = res.get(t) ?? []; if (!v.some(x => x.id === r.id)) v.push(r); res.set(t, v) }
  for (const r of tg ?? []) add(r.team, { id: String(r.game_id), date: r.game_date, m: Number(r.team_score) - Number(r.opp_score), opp: r.opp, home: !!r.is_home, ot: otCount('NBA', r.team_min) > 0 })
  // 선수 기록은 하루 한 번(저녁) 들어와서 그 전 경기는 일정의 최종 점수로 채운다
  for (const g of recent) if (/^final/i.test(g.status ?? '')) {
    const ot = /ot/i.test(g.status ?? '')   // 'Final/OT'
    const m = Number(g.home.score) - Number(g.away.score)
    if (Number.isFinite(m)) { add(g.home.name, { id: g.id, date: kstDay(g.start), m, opp: g.away.name ?? '', home: true, ot }); add(g.away.name, { id: g.id, date: kstDay(g.start), m: -m, opp: g.home.name ?? '', home: false, ot }) }
  }
  for (const v of res.values()) v.sort((a, b) => a.date.localeCompare(b.date))
  await loadLines([...new Set([...res.values()].flatMap(v => v.slice(-(TIER_GAMES + 1)).map(x => x.id)))], recent).catch(() => {})   // 기준점을 못 받아도 다른 배지는 보인다
  return { res, line: lineOf, mid }
}

const nowLine = (g: ScheduleGame, lines?: OddsLine[]) => {   // 지금 핸디 기준점 (홈 기준)
  const cut = Date.parse(g.start)
  const sp = (lines ?? []).filter(l => l.market === 'spread' && l.line != null && isMain(l.source) && Date.parse(l.fetched_at) < cut)
  return sp.length ? Number(sp.reduce((a, b) => (b.fetched_at >= a.fetched_at ? b : a)).line) : null
}

// 새 배지 (2027-01-02 사용자 요청, v11 — `scripts/nba_badge_search.py` SEARCH=joint V11=1, 기준점은 오픈·마감 중간)
//  큰 배지 2개(점수 +1): 분위기 반등 · 원정 부진 반등 / 작은 배지 7개(별만 조절): 혼자서는 약하고 지금 배지에 더했을 때만 조금 보탬
const gap = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
const streak = (v: Res[]) => { const w = v[v.length - 1].m > 0; let k = 0; for (let i = v.length - 1; i >= 0 && v[i].m > 0 === w; i--) k++; return w ? k : -k }
function newNotes(d: NbaNoteData, g: ScheduleGame, side: 'home' | 'away', v: Res[], ln: number | null, slump: boolean): NbaNote[] {
  const out: NbaNote[] = [], day = kstDay(g.start), host = g.home.name ?? '', home = side === 'home', team = g[side].name ?? '', foe = g[home ? 'away' : 'home'].name ?? ''
  const c = (x: Res) => { const h = d.mid.get(x.id) ?? d.line.get(x.id); return h == null ? null : x.home ? h : -h }   // 그 경기 이 팀 쪽 기준점
  const lined = v.flatMap(x => { const z = c(x); return z == null ? [] : [{ ...x, c: z, e: x.m + z }] })
  const big = (key: string, text: string, title: string) => out.push({ key, tone: 'buff', pts: 1, text, title })
  const small = (key: string, sign: 1 | -1, text: string, title: string) => out.push({ key, tone: sign > 0 ? 'buff' : 'debuff', small: sign, text, title: `${title}\n작은 배지 — 추천 팀은 안 바꾸고 별만 조절` })
  const pct = (x: number) => `${Math.round(x * 100)}%`
  const ov = (d.res.get(foe) ?? []).filter(r => r.id !== g.id && r.date < day)
  if (!home && ln != null && ln < 0 && ov.length) {
    const a = streak(v), b = streak(ov), t = (k: number) => `${Math.abs(k)}연${k > 0 ? '승' : '패'}`
    if (a - b <= -3) big('mood', '분위기 반등', `원정인데도 정배 · 최근 분위기는 홈팀보다 나쁨 (이 팀 ${t(a)} · 홈팀 ${t(b)})\n이런 팀 핸디 적중 60.6% (2011~21 중간 기준점, 343경기) · 39승 26패 (2025-26)`)
  }
  const l5 = lined.slice(-5)
  if (!home && !slump && l5.length === 5) { const e = l5.reduce((s, x) => s + x.e, 0) / 5; if (e <= -8.6) big('low5', '원정 부진 반등', `최근 5경기를 핸디 기준점보다 평균 ${Math.abs(e).toFixed(1)}점 못함 — 원정에선 오히려 저평가\n이런 팀 핸디 적중 56.1% (2011~21 중간 기준점, 478경기) · 48승 30패 (2025-26)`) }
  const hh = v.filter(x => x.opp === foe).pop()
  if (hh && hh.m < 0) small('rev', 1, '복수전', `이번 시즌 ${koName(foe)}와 직전 맞대결(${hh.date.slice(5).replace('-', '/')})에서 ${-hh.m}점 차 패`)
  if (ln != null) {
    const rv = lined.filter(x => x.home === home && (x.c < 0) === (ln < 0) && x.e !== 0).slice(-10), w = rv.filter(x => x.e > 0).length
    if (rv.length === 10 && w <= 3) small('cov', 1, `커버 부진 ${w}/10`, `오늘과 같은 상황(${home ? '홈' : '원정'} ${ln < 0 ? '마핸' : '플핸'}) 최근 10경기 중 ${w}번만 커버 — 기준점이 유리하게 나오는 편`)
  }
  const n = v.length, wp = v.filter(x => x.m > 0).length / n
  if (n >= 15) {
    const av = v.reduce((s, x) => s + x.m, 0) / n, ex = 1 / (1 + Math.exp(-av / 6.2)), cl = v.filter(x => Math.abs(x.m) <= 5), cw = cl.filter(x => x.m > 0).length
    if (wp - ex <= -0.08) small('unl', 1, '운 없던 팀', `승률 ${pct(wp)}인데 득실로 보면 ${pct(ex)}쯤 이겼어야 할 팀`)
    if (cl.length >= 6 && cw / cl.length >= 0.7) small('clu', -1, '접전 운 좋음', `5점 차 이하 경기 ${cl.length}번 중 ${cw}번 승 — 오래 가기 어려운 승률`)
  }
  const seq = v.filter(x => gap(x.date, day) <= 7)
  if (v.filter(x => gap(x.date, day) <= 4).length >= 2 && gap(v[n - 1].date, day) > 1) small('d5', -1, '5일 3경기', '오늘까지 5일 동안 3경기째 (백투백은 아님)')
  const at = [...seq.map(x => (x.home ? team : x.opp)), host], km = at.slice(1).reduce((s, x, i) => s + (nbaArenaKm(at[i], x) ?? 0), 0)
  if (km >= 5000) small('km', -1, '이동 많음', `최근 7일 이동 ${Math.round(km).toLocaleString()}km`)
  if (!home && /^(Denver Nuggets|Utah Jazz)$/.test(host)) small('alt', -1, '고지대 원정', `${koName(host)} 홈은 해발 1,300m가 넘음`)
  return out
}

/** 한 팀의 배지 */
/** NBA 배지·배지 점수 추천을 화면에 보일지 (2027-01-02 사용자 요청으로 끔 — 모의베팅 nba_v8~v11은 DB에서 따로 계산해 계속). 다시 켜려면 true */
export const NBA_BADGE: boolean = false

export function nbaNotes(d: NbaNoteData | null, g: ScheduleGame, side: 'home' | 'away', lines?: OddsLine[], odds?: OddsSnap[]): NbaNote[] {
  const team = g[side].name
  if (!d || !team) return []
  const out: NbaNote[] = []
  // 오늘 핸디 기준점 (이 팀 쪽, 플러스 = 역배) — 반등 배지는 기준점이 있어야 뜬다
  const hl = nowLine(g, lines)
  const ln = hl == null ? null : side === 'home' ? hl : -hl
  // 배당 하락 = 오픈 대비 배당이 떨어진 팀 (시각 옆 방향 배지와 같은 계산) · 큰 마핸 = 7점↑ 정배 (2027-01-01 사용자 요청)
  const dir = oddsDir(lines, odds, g.start)
  if (dir?.side === side) {
    const o = dir.ml && (side === 'home' ? [dir.ml.openH, dir.ml.nowH] : [dir.ml.openA, dir.ml.nowA])
    const moved = dir.lineOpen != null && dir.lineNow != null && dir.lineOpen !== dir.lineNow
    const byLine = dir.pp < DIR_MIN   // 승 배당은 거의 그대로, 핸디 기준점만 이 팀 쪽으로
    out.push({ key: 'dir', tone: 'buff', text: byLine ? '기준점 이동' : `배당 하락 ${dir.pp.toFixed(1)}%p`,
      title: `오픈 대비 이 팀 쪽으로 움직임${o ? ` · 승 배당 ${o[0].toFixed(2)}→${o[1].toFixed(2)}` : ''}${moved ? ` · 기준점 ${fmtLine(dir.lineOpen!)}→${fmtLine(dir.lineNow!)}` : ''}${dir.split ? ' · 승 배당과 기준점이 반대로 움직임' : ''}\n참고용(점수에 안 들어감) — 이번 시즌 따라가면 핸디 적중 12시간 전 52/102 · 6시간 전 79/163 (2026-12-03~2027-01-01)` })
  }
  if (ln != null && ln <= -BIG_MINUS) out.push({ key: 'big', tone: 'debuff', text: `큰 마핸 ${fmtLine(ln)}`,
    title: `${Math.abs(ln)}점 넘게 이겨야 적중 · 7점↑ 마핸 적중: 이번 시즌 ${side === 'home' ? '홈 18/51' : '원정 9/25'} (12/3~, 10시간 전 기준점) · 2011~21 마감 ${side === 'home' ? '홈 48.3%' : '원정 52.0%'}\n참고용(점수에 안 들어감)` })
  const day = kstDay(g.start)
  const v = (d.res.get(team) ?? []).filter(r => r.id !== g.id && r.date < day)
  if (!v.length) return out
  const prev = v[v.length - 1], win = prev.m > 0
  let k = 0
  for (let i = v.length - 1; i >= 0 && v[i].m > 0 === win; i--) k++
  // 의미 있던 자리 (2026-12-31 사용자 요청, `scripts/nba_reversal_badge_backtest.py`) — 연패는 이 자리에선 뜻이 반대라 색을 바꿔 하나만 띄운다
  // '연승 과열'(4연승↑ + 7점↑ 역배 -1)은 2027-01-01 사용자 요청으로 뺌 — 34.5%(110건)지만 3연승·4~6.5점 역배는 53~55%라 우연일 수 있고, 빼도 점수 추천 53.4 → 53.3%
  if (!win && k >= 4 && ln != null && ln > 0 && ln <= 3.5) out.push({ key: 'st', tone: 'buff', pts: 1, text: `${k}연패 반등`, title: `${k}연패 중인데 오늘 ${fmtLine(ln)} 작은 역배 · 이런 팀 핸디 적중 56.4% (2011~21 중간 기준점, 266경기)` })
  else if (k >= STREAK_FROM) out.push({ key: 'st', tone: 'mute', text: `${k}연${win ? '승' : '패'}`, title: '참고용(점수에 안 들어감) — 과거 10시즌 3연승·3연패↑ 핸디 적중은 약 50%' })
  // 최근 3경기 상대 수준 (2026-12-31 사용자 요청, `scripts/nba_quality3_backtest.py`): 강팀·약팀 = 그 경기 핸디 기준점, 여러 번이면 x2·x3
  const last = v.slice(-TIER_GAMES).reverse().map(x => { const h = d.line.get(x.id); return { ...x, ln: h == null ? null : x.home ? h : -h } })
  const tier = (key: string, text: string, f: (l: number, m: number, x: Res) => boolean, note: (n: number) => string, show: (n: number, latest: boolean) => boolean = () => true) => {
    const hit = last.filter(x => x.ln != null && f(x.ln, x.m, x)), n = hit.length
    if (n && show(n, hit[0].id === prev.id)) out.push({ key, tone: 'debuff', pts: -1, text: n > 1 ? `${text} x${n}` : text,
      title: `최근 ${TIER_GAMES}경기 중 ${n}번\n${hit.map(x => `${x.date.slice(5).replace('-', '/')} ${koName(x.opp)}전 기준점 ${fmtLine(x.ln!)} · ${Math.abs(x.m)}점 차 ${x.m > 0 ? '승' : '패'}`).join('\n')}\n${note(n)} (2011~21 중간 기준점)` })
  }
  tier('t1', '강팀 잡음', (l, m) => l >= TIER_LINE && m > 0, () => '두 번 이상이면 오히려 과대평가 — 다음 경기 핸디 적중 35.3% · 139경기', n => n > 1)   // 한 번은 차이 없음 (50.9%)
  tier('t3', '약팀에 대패', (l, m) => l <= -TIER_LINE && m <= -10, () => '다음 경기 핸디 적중 48.6% · 671경기 (약한 신호)')
  // 직전 경기가 연장승이면 그 경기는 '직전 연장승'으로만 센다. 2~3경기 전에 한 번뿐이면 차이가 없어(51%) 안 띄움
  tier('t4', '약팀에 겨우 이김', (l, m, x) => l <= -TIER_LINE && m > 0 && m <= 5 && !(x.ot && x.id === prev.id),
    n => n > 1 ? '다음 경기 핸디 적중 37.7% · 61경기, 표본 작음' : '직전 경기였음 — 다음 경기 핸디 적중 46.0% · 494경기', (n, latest) => n > 1 || latest)
  const pl = last[0].ln, weakClose = pl != null && pl <= -TIER_LINE && win && prev.m <= 5
  // 직전 연장 (2026-12-31 사용자 요청): 이긴 팀만 디버프 (진 팀은 50.8%로 차이 없음). 연장승이면 신승은 따로 안 띄움
  if (prev.ot) { if (win) out.push({ key: 'ot', tone: 'debuff', pts: -1, text: '직전 연장승', title: `직전 경기 연장 ${prev.m}점 차 승 · 이런 팀의 다음 경기 핸디 적중 43.8% (2011~21 오픈·마감 중간 기준점, 687경기)` }) }
  else if (win && prev.m <= 3 && !weakClose) out.push({ key: 'close', tone: 'debuff', pts: -1, text: '직전 겨우 이김', title: `직전 경기 ${prev.m}점 차 승 · 이런 팀의 다음 경기 핸디 적중 47.7% (2011~21 오픈·마감 중간 기준점, 1,474경기) · 39% (2025-26 마감 기준점, 177경기)` })
  // '홈 연전 n경기째'(3경기째↑ & 홈 정배 7↑ -1)는 2027-01-02 사용자 요청으로 뺌 — 홈 정배 7~10.5에서만 낮고 그 밖은 차이가 없음 (`scripts/nba_home_stand_backtest.py`)
  let slump = false
  if (v.length >= 15) {
    const avg = (x: Res[]) => x.reduce((s, r) => s + r.m, 0) / x.length
    const a = avg(v), l5 = avg(v.slice(-5))
    slump = l5 - a <= -8 && ln != null && ln >= 7
    if (slump && ln != null) out.push({ key: 'slump', tone: 'buff', pts: 1, text: '부진 반등', title: `최근 5경기 평균 ${l5.toFixed(1)}점 · 시즌 평균 ${a.toFixed(1)}점인데 오늘 ${fmtLine(ln)} 큰 역배 · 이런 팀 핸디 적중 58.9% (2011~21 중간 기준점, 382경기) · 55.4% (2025-26 마감 기준점, 74경기)` })
  }
  out.push(...newNotes(d, g, side, v, ln, slump))
  return out
}

/** NBA 추천 v11 (2027-01-02 사용자 요청 — 롤링용, 패스 없이 모든 경기 한쪽, 별 3단계 · v10에 새 배지 9개)
 *  쪽: 배지 점수(버프 +1 · 디버프 -1, 백투백 -1) 높은 팀 → 같으면 기준점 구간에서 과거에 나았던 쪽(NBA_ZONES)
 *  별: 배지 점수 차 2↑ ★★★ · 1 ★★ · 동점 ★ (구간은 동점일 때 쪽만 정함), 2점 차 미만이면 추천 팀의 작은 배지가 상대보다 2개↑ 유리 ★+1 · 2개↑ 불리 ★−1
 *  근거 `scripts/nba_badge_search.py` (SEARCH=joint V11=1). 모의베팅 nba_v11 (`supabase/nba_v11.sql`)이 같은 계산 — 배지·구간을 고치면 같이 고칠 것 */
const NBA_ZONES: Record<'home' | 'away', { max: number; fav: boolean; past: string }[]> = {   // 정배 쪽별 — fav = 정배 마핸이 나았음
  home: [{ max: 3.5, fav: true, past: '51.0%' }, { max: 6.5, fav: true, past: '50.5%' }, { max: 9.5, fav: false, past: '50.7%' }, { max: 99, fav: false, past: '51.5%' }],
  away: [{ max: 3.5, fav: true, past: '51.7%' }, { max: 6.5, fav: true, past: '51.7%' }, { max: 9.5, fav: true, past: '53.1%, 뒤 5시즌만 50.4%' }, { max: 99, fav: true, past: '50.4%' }],
}
const STAR_PAST = { 3: '56.8% (1,205경기)', 2: '54.0% (4,165경기)', 1: '51.1% (6,222경기)' }
export interface NbaStarPick { side: 'home' | 'away'; betLine: number; diff: number; stars: 1 | 2 | 3; verdict: string; why: string }
export function nbaStarPick(d: NbaNoteData | null, g: ScheduleGame, fat: NbaFatPair | null, lines?: OddsLine[]): NbaStarPick | null {
  const hl = nowLine(g, lines)
  if (!d || !fat || hl == null || !d.res.get(g.home.name ?? '')?.length || !d.res.get(g.away.name ?? '')?.length) return null   // 자료를 덜 받았으면 추천하지 않는다
  const of = (side: 'home' | 'away') => {
    const all = nbaNotes(d, g, side, lines), sm = all.filter(n => n.small)
    const v = all.filter(n => n.pts).map(n => ({ t: n.text, p: n.pts as number }))
    if (fat[side]?.b2b) v.push({ t: '백투백', p: -1 })
    return { sum: v.reduce((s, x) => s + x.p, 0), txt: v.map(x => `${x.t} ${x.p > 0 ? '+1' : '−1'}`).join(', ') || '없음', sm: sm.reduce((s, x) => s + x.small!, 0), smTxt: sm.map(x => `${x.text} ${x.small! > 0 ? '▲' : '▼'}`).join(', ') || '없음' }
  }
  const h = of('home'), a = of('away'), diff = Math.abs(h.sum - a.sum)
  const fav = hl <= 0 ? 'home' : 'away', z = NBA_ZONES[fav].find(x => Math.abs(hl) <= x.max)!
  const zSide = z.fav === (fav === 'home') ? 'home' : 'away'
  const side = h.sum > a.sum ? 'home' : a.sum > h.sum ? 'away' : zSide
  const sg = (x: number) => (x > 0 ? `+${x}` : x < 0 ? `−${-x}` : '0')
  const sm = side === 'home' ? h.sm - a.sm : a.sm - h.sm, adj = diff >= 2 ? 0 : sm >= 2 ? 1 : sm <= -2 ? -1 : 0
  const stars = Math.max(1, Math.min(3, 1 + diff + adj)) as 1 | 2 | 3
  return { side, betLine: halfLine(side === 'home' ? hl : -hl), diff, stars,
    verdict: `${diff ? `배지 ${diff}점 차` : '배지 동점 — 구간으로 고름'}${adj ? ` · 작은 배지 ${Math.abs(sm)}개 ${adj > 0 ? '유리 ★+1' : '불리 ★−1'}` : ''}`,
    why: `홈 ${koName(g.home.name)} ${sg(h.sum)}: ${h.txt}\n원정 ${koName(g.away.name)} ${sg(a.sum)}: ${a.txt}\n작은 배지(별만 조절) — 홈: ${h.smTxt} / 원정: ${a.smTxt}\n구간(동점일 때만 씀): ${fav === 'home' ? '홈' : '원정'} 정배 ${Math.abs(hl)} — 과거 나았던 쪽 ${koName(g[zSide].name)} ${z.fav ? '마핸' : '플핸'} ${z.past}\n과거(2011~21) ${'★'.repeat(stars)} 적중 ${STAR_PAST[stars]} · 본전 52.4%` }
}
