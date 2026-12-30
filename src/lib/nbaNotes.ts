// NBA 참고용 배지 (2026-12-30 사용자 요청 — 추천에는 안 씀, 베팅할 때 보려고): 3연승·3연패↑, 직전 신승, 부진 (핵심선수 결장은 같은 날 사용자 요청으로 뺌)
// 근거 `scripts/nba_situation_backtest.py` — 연승·연패는 유불리 신호 아님
import { supabase, fetchAllRows } from './supabase'
import { loadNbaRecent, type ScheduleGame } from './gameSchedule'

interface Res { id: string; date: string; m: number }
export interface NbaNoteData { res: Map<string, Res[]> }
export interface NbaNote { key: string; text: string; title: string; tone: 'win' | 'lose' | 'mute' }

export const STREAK_FROM = 3      // 2연승은 안 보임 (사용자 요청)
const kstDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10)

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
  const [tg, recent] = await Promise.all([
    fetchAllRows<{ team: string; game_id: string; game_date: string; team_score: number; opp_score: number }>((a, b) =>
      supabase.from('v_team_games').select('team,game_id,game_date,team_score,opp_score').eq('league', 'NBA').gte('game_date', `${y}-10-01`).order('game_id').order('team').range(a, b)),
    loadNbaRecent(),
  ])
  const res = new Map<string, Res[]>()
  const add = (t: string | undefined, r: Res) => { if (!t || !r.m) return; const v = res.get(t) ?? []; if (!v.some(x => x.id === r.id)) v.push(r); res.set(t, v) }
  for (const r of tg ?? []) add(r.team, { id: String(r.game_id), date: r.game_date, m: Number(r.team_score) - Number(r.opp_score) })
  // 선수 기록은 하루 한 번(저녁) 들어와서 그 전 경기는 일정의 최종 점수로 채운다
  for (const g of recent) if (/^final/i.test(g.status ?? '')) {
    const m = Number(g.home.score) - Number(g.away.score)
    if (Number.isFinite(m)) { add(g.home.name, { id: g.id, date: kstDay(g.start), m }); add(g.away.name, { id: g.id, date: kstDay(g.start), m: -m }) }
  }
  for (const v of res.values()) v.sort((a, b) => a.date.localeCompare(b.date))
  return { res }
}

/** 한 팀의 배지 */
export function nbaNotes(d: NbaNoteData | null, g: ScheduleGame, side: 'home' | 'away'): NbaNote[] {
  const team = g[side].name
  if (!d || !team) return []
  const out: NbaNote[] = []
  const day = kstDay(g.start)
  const v = (d.res.get(team) ?? []).filter(r => r.id !== g.id && r.date < day)
  if (!v.length) return out
  const prev = v[v.length - 1], win = prev.m > 0
  let k = 0
  for (let i = v.length - 1; i >= 0 && v[i].m > 0 === win; i--) k++
  if (k >= STREAK_FROM) out.push({ key: 'st', tone: win ? 'win' : 'lose', text: `${k}연${win ? '승' : '패'}`, title: '참고용 — 과거 10시즌 3연승·3연패↑ 핸디 적중은 약 50%' })
  if (win && prev.m <= 3) out.push({ key: 'close', tone: 'mute', text: '직전 신승', title: `직전 경기 ${prev.m}점 차 승 · 이런 팀의 다음 경기 핸디 적중 46.8% (2011~21, 1,733경기) · 39% (2025-26, 177경기)` })
  if (v.length >= 15) {
    const avg = (x: Res[]) => x.reduce((s, r) => s + r.m, 0) / x.length
    const a = avg(v), l5 = avg(v.slice(-5))
    if (l5 - a <= -8) out.push({ key: 'slump', tone: 'mute', text: '최근 부진', title: `최근 5경기 평균 ${l5.toFixed(1)}점 · 시즌 평균 ${a.toFixed(1)}점 · 7점↑ 역배일 때만 플핸 59.4% (2011~21, 411경기) · 55.4% (2025-26, 74경기)` })
  }
  return out
}
