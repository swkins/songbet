// 국내 리그(V리그 남녀·KBL·WKBL) 참고용 배지 (2026-12-31 사용자 요청 — NBA처럼, 우리카드 3연패를 모르고 걸었다). 추천에는 안 씀, 버프 = 초록 · 디버프 = 빨강 · 회색 = 차이 없음
// 근거: 배구 = DB vb_hist_games 5시즌 1,245경기 마감 배당(`scripts/vleague_badge_backtest.sql`), KBL = `scripts/kbl_badge_backtest.py` 2024-25 시즌 이후 약 280경기뿐이라 표본 작음, WKBL = 배당 있는 과거 자료가 없어 검증 못 함
import { supabase, fetchAllRows } from './supabase'
import { koName, loadSchedules, type ScheduleGame } from './gameSchedule'
import { fmtLine } from './odds'
import { isMain } from './b365Open'
import type { NbaNote } from './nbaNotes'
import dayjs from 'dayjs'

export const KR_NOTE_LEAGUES = ['V리그 남자', 'V리그 여자']   // KBL·WKBL 배지는 숨김 (2027-01-02 사용자 요청) — 다시 켜려면 'KBL', 'WKBL' 추가
const VB: Record<string, string> = { VLEAGUE_M: 'V리그 남자', VLEAGUE_W: 'V리그 여자' }
const isVb = (l: string) => l.startsWith('V리그')
// s·o = 세트(배구) 또는 점수(농구), id = 일정 id(배당·기준점 찾기)
interface Res { id: string; date: string; s: number; o: number; opp: string; home: boolean }
export interface KrNoteData { res: Map<string, Res[]>; sched: { k: string; id: string; date: string }[]; line: Map<string, number>; odds: Map<string, [number, number]> }
const kstDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10)
const TIER_GAMES = 3, TIER_LINE = 4.5, TIER_ODDS = 2.5   // 강팀 상대 = 농구 +4.5↑ · 배구 승 배당 2.50↑
const FAV_ODDS = 1.4                                     // 배구 약팀 상대 = 1.40↓

let cache: { at: number; p: Promise<KrNoteData> } | null = null
export function loadKrNotes(): Promise<KrNoteData> {
  if (cache && Date.now() - cache.at < 300e3) return cache.p
  const p = load()
  cache = { at: Date.now(), p }
  p.catch(() => { cache = null })
  return p
}
async function load(): Promise<KrNoteData> {
  const now = new Date(), y = now.getUTCFullYear() - (now.getUTCMonth() < 8 ? 1 : 0), from = `${y}-10-01`
  const since = dayjs().subtract(6, 'day').format('YYYY-MM-DD')
  const [bk, vb, s1, s2] = await Promise.all([
    fetchAllRows<{ league: string; team: string; opp: string; game_id: string; game_date: string; team_score: number; opp_score: number }>((a, b) =>
      supabase.from('v_team_games').select('league,team,opp,game_id,game_date,team_score,opp_score').in('league', ['KBL', 'WKBL']).eq('is_home', true).gte('game_date', from).order('game_id').range(a, b)),
    fetchAllRows<{ game_key: string; league: string; game_date: string; home: string; away: string; home_sets: number; away_sets: number }>((a, b) =>
      supabase.from('vb_games').select('game_key,league,game_date,home,away,home_sets,away_sets').gte('game_date', from).order('game_key').range(a, b)),
    loadSchedules('basketball', since), loadSchedules('volleyball', since),
  ])
  const res = new Map<string, Res[]>()
  // 기록 쪽과 일정 쪽은 경기 id가 다를 수 있어 날짜·상대로 겹침을 뺀다
  const add = (lg: string, date: string, id: string, h: string, a: string, x: number, z: number) => {
    if (!h || !a || !Number.isFinite(x) || !Number.isFinite(z) || x === z) return
    for (const [t, opp, s, o, home] of [[h, a, x, z, true], [a, h, z, x, false]] as [string, string, number, number, boolean][]) {
      const k = `${lg}|${t}`, v = res.get(k) ?? []
      if (!v.some(r => r.date === date && r.opp === opp)) v.push({ id, date, s, o, opp, home })
      res.set(k, v)
    }
  }
  // 일정 먼저 (id가 배당 표와 같고 가장 빠름) → 나머지는 기록에서
  const games = [...s1, ...s2].filter(r => KR_NOTE_LEAGUES.includes(r.league)).flatMap(r => (r.games ?? []).map(g => ({ ...g, league: r.league })))
  for (const g of games) if (g.status === '종료') add(g.league, kstDay(g.start), g.id, g.home.name ?? '', g.away.name ?? '', Number(g.home.score), Number(g.away.score))
  for (const g of vb ?? []) add(VB[g.league] ?? g.league, g.game_date, g.game_key.replace(/^(\d+)-001-/, 'kovo-$1-201-'), g.home, g.away, Number(g.home_sets), Number(g.away_sets))
  // WKBL 일정 id = 'wkbl-날짜-그날 순번', 기록 id = 'wkbl-047-경기번호' → 그날 경기번호 순서로 맞춘다
  const no = (id: string) => Number(id.split('-').pop())
  for (const g of bk ?? []) {
    const id = g.league === 'WKBL' ? `wkbl-${g.game_date.replace(/-/g, '')}-${bk!.filter(x => x.league === 'WKBL' && x.game_date === g.game_date && no(x.game_id) < no(g.game_id)).length}` : g.game_id
    add(g.league, g.game_date, id, g.team, g.opp, Number(g.team_score), Number(g.opp_score))
  }
  for (const v of res.values()) v.sort((a, b) => a.date.localeCompare(b.date))
  const sched = games.filter(g => !/연기|취소|중단/.test(g.status ?? '')).flatMap(g => [g.home.name, g.away.name].map(t => ({ k: `${g.league}|${t}`, id: g.id, date: kstDay(g.start) })))
  // 강팀·약팀 배지용 — 최근 경기의 시작 전 마지막 배당 (시작하면 배당을 안 받아서 마지막 줄 = 시작 전). 못 받아도 다른 배지는 보인다
  const ids = (vball: boolean) => [...new Set([...res].filter(([k]) => isVb(k) === vball).flatMap(([, v]) => v.slice(-(TIER_GAMES + 1)).map(x => x.id)))]
  const line = new Map<string, number>(), odds = new Map<string, [number, number]>()
  await Promise.all([
    fetchAllRows<{ game_id: string; line: number | null; source: string }>((a, b) => supabase.from('main_lines').select('game_id,line,source').eq('market', 'spread').in('game_id', ids(false)).order('fetched_at').order('id').range(a, b))
      .then(rs => { for (const r of rs ?? []) if (r.line != null && isMain(r.source)) line.set(r.game_id, Number(r.line)) }),
    fetchAllRows<{ game_id: string; home_odds: number | null; away_odds: number | null; source: string }>((a, b) => supabase.from('main_odds').select('game_id,home_odds,away_odds,source').in('game_id', ids(true)).order('fetched_at').order('id').range(a, b))
      .then(rs => { for (const r of rs ?? []) if (r.home_odds && r.away_odds && isMain(r.source)) odds.set(r.game_id, [Number(r.home_odds), Number(r.away_odds)]) }),
  ].map(p => p.catch(() => {})))
  return { res, sched, line, odds }
}

const VBN = '(V리그 5시즌, 마감 배당)', KBN = '(KBL 최근 두 시즌 — 표본 작음)', WKN = 'WKBL은 과거 배당 자료가 없어 검증 못 함 — KBL 결과를 참고로 표시'
/** 한 팀의 배지 */
const VB_BADGE = false   // V리그 배지 숨김 (2027-01-02 사용자 요청 — 송모델로만 판단). KBL·WKBL은 그대로
export function krNotes(d: KrNoteData | null, g: ScheduleGame & { league?: string }, side: 'home' | 'away'): NbaNote[] {
  const lg = g.league ?? '', team = g[side].name
  if (!d || !team || !KR_NOTE_LEAGUES.includes(lg)) return []
  if (isVb(lg) && !VB_BADGE) return []
  const day = kstDay(g.start), vball = isVb(lg), key = `${lg}|${team}`
  const past = (k: string) => (d.res.get(k) ?? []).filter(r => r.id !== g.id && r.date < day)
  const v = past(key)
  if (!v.length) return []
  const out: NbaNote[] = [], prev = v[v.length - 1], win = prev.s > prev.o, pm = prev.s - prev.o
  const kb = (t: string) => `${t} ${KBN}${lg === 'WKBL' ? `\n${WKN}` : ''}`
  const put = (k: string, tone: NbaNote['tone'], text: string, title: string) => out.push({ key: k, tone, text, title })
  let k = 0
  for (let i = v.length - 1; i >= 0 && v[i].s > v[i].o === win; i--) k++
  const recent = v.slice(-Math.min(k, 6)).reverse().map(r => `${r.date.slice(5).replace('-', '/')} ${koName(r.opp)}전 ${r.s}:${r.o} ${win ? '승' : '패'}`).join('\n')
  if (k >= 3) put('st', win ? 'buff' : 'debuff', `${k}연${win ? '승' : '패'}`, `${recent}\n` + (vball
    ? win ? (k === 3 ? `참고용 — 3연승 팀 다음 경기 승률 54.1% (배당 예상 59.1%) · 135건 ${VBN}` : `4연승↑ 팀 다음 경기 승률 71.1% (배당 예상 65.7%) · 242건 ${VBN}`)
      : (k === 3 ? `3연패 팀 다음 경기 승률 32.3% (배당 예상 40.8%) · 130건 — 배당보다 더 짐 ${VBN}` : `4연패↑ 팀 다음 경기 승률 32.8% (배당 예상 33.9%) · 262건 — 배당에 이미 반영 ${VBN}`)
    : kb(win ? '참고용 — 3연승↑ 핸디 적중 45.9% · 74건' : '참고용 — 3연패↑ 핸디 적중 51.6% · 64건')))
  const restOf = (kk: string, p: Res[]) => { const x = d.sched.reduce((m, r) => (r.k === kk && r.id !== g.id && r.date < day && r.date > m ? r.date : m), p[p.length - 1].date); return Math.round((Date.parse(day) - Date.parse(x)) / 86400000) - 1 }
  const rest = restOf(key, v), ok = `${lg}|${g[side === 'home' ? 'away' : 'home'].name}`, ov = past(ok), orest = ov.length ? restOf(ok, ov) : null
  if (vball) {
    if (prev.s + prev.o === 5 && rest <= 2) put('five', 'debuff', '풀세트 피로', `${prev.date.slice(5).replace('-', '/')} ${koName(prev.opp)}전 5세트(${prev.s}:${prev.o}) 뒤 ${rest}일만 쉼 · 이런 팀 승률 40.3% (배당 예상 50.8%) · 186건, 5시즌 모두 배당보다 못 이김 ${VBN}`)
  } else {
    if (rest === 0 && orest !== 0) put('b2b', 'debuff', '백투백', kb('어제 경기, 상대는 아님 · 핸디 적중 43.9% · 41건'))
    if (side === 'away') {
      let h = 1
      for (let i = v.length - 1; i >= 0 && !v[i].home; i--) h++
      if (h >= 3) put('road', 'debuff', `원정 연전 ${h}경기째`, kb('원정 3연전째↑ 핸디 적중 42.3% · 71건'))
    }
  }
  // 최근 3경기 상대 수준 — 두 번 이상이면 x2·x3
  const last = v.slice(-TIER_GAMES).reverse().map(r => {
    const l = d.line.get(r.id), o = d.odds.get(r.id)
    const val = vball ? (o ? o[r.home ? 0 : 1] : null) : l == null ? null : r.home ? l : -l
    return { ...r, val, strong: val != null && (vball ? val >= TIER_ODDS : val >= TIER_LINE), weak: val != null && (vball ? val <= FAV_ODDS : val <= -TIER_LINE) }
  })
  const tier = (kk: string, text: string, f: (r: typeof last[number]) => boolean, toneOf: (n: number, latest: boolean) => NbaNote['tone'], note: (n: number) => string) => {
    const hit = last.filter(f), n = hit.length
    if (n) put(kk, toneOf(n, hit[0].id === prev.id), n > 1 ? `${text} x${n}` : text,
      `최근 ${TIER_GAMES}경기 중 ${n}번\n${hit.map(r => `${r.date.slice(5).replace('-', '/')} ${koName(r.opp)}전 ${vball ? `승 배당 ${r.val!.toFixed(2)}` : `기준점 ${fmtLine(r.val!)}`} · ${r.s}:${r.o} ${r.s > r.o ? '승' : '패'}`).join('\n')}\n${note(n)}`)
    return n > 0 && hit[0].id === prev.id
  }
  if (vball) {
    tier('t1', '강팀 잡음', r => r.strong && r.s > r.o, () => 'buff', n => n > 1 ? `두 번 이상인 팀 다음 경기 승률 56.5% (배당 예상 44.0%) · 62건, 표본 작음 ${VBN}` : `참고용 — 다음 경기 승률 47.2% (배당 예상 45.4%) · 428건 ${VBN}`)
    tier('t2', '강팀에 아깝게 짐', r => r.strong && r.s === 2, () => 'mute', () => `풀세트 패 · 다음 경기 승률 42.1% (배당 예상 40.5%) · 242건, 차이 없음 ${VBN}`)
    tier('t3', '약팀에 짐', r => r.weak && r.s < r.o, () => 'mute', () => `다음 경기 승률 55.4% (배당 예상 55.8%) · 345건, 차이 없음 ${VBN}`)
  } else {
    tier('t1', '강팀 잡음', r => r.strong && r.s > r.o, () => 'buff', () => kb('참고용 — 다음 경기 핸디 적중 55.1% · 78건'))
    const a = tier('t2', '강팀에 아깝게 짐', r => r.strong && r.s < r.o && r.o - r.s <= 5, () => 'buff', () => kb('참고용 — 다음 경기 핸디 적중 57.8% · 45건'))
    tier('t3', '약팀에 짐', r => r.weak && r.s < r.o, () => 'mute', () => kb('다음 경기 핸디 적중 53.9% · 76건, 차이 없음'))
    const c = tier('t4', '약팀에 겨우 이김', r => r.weak && r.s > r.o && r.s - r.o <= 5, () => 'debuff', () => kb('다음 경기 핸디 적중 35.9% · 39건'))
    if (win && pm <= 3 && !c) put('close', 'debuff', '직전 겨우 이김', kb(`직전 경기 ${pm}점 차 승 · 3점↓로 이긴 팀 다음 경기 핸디 적중 47.1% · 68건`))
    if (!win && pm >= -3 && !a) put('near', 'buff', '직전 아깝게 짐', kb(`직전 경기 ${-pm}점 차 패 · 3점↓로 진 팀 다음 경기 핸디 적중 58.7% · 63건`))
  }
  return out
}
