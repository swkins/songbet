// V리그 경기력 — 최근 경기 세트 점수를 그때 배당 예상과 비교 (2027-01-02 사용자 요청). 근거 scripts/vleague_form_backtest.py (같은 계산 — 바꾸면 같이)
//  한 경기 = 세트당 점수차 − 배당이 예상한 세트당 점수차 → 큰 역배의 접전 패는 플러스, 약팀 상대 부진·13:25 대패 세트는 크게 마이너스
//  팀 경기력 = 이번 시즌 최근 4경기 4:3:2:1 (직전 경기가 가장 큼) 가중 평균 × 0.6, 배당 있는 3경기부터
import { supabase } from './supabase'

const W = [4, 3, 2, 1], SCALE = 0.6, K = 2.197, HCA = 0.185, MIN_GAMES = 3
const C_FORM = 0.110, C_TIRED = -0.410, C_CLOSE = -0.314   // 5시즌 + 이번 시즌 1,215경기로 맞춘 계수 (백테스트 스크립트 첫 줄)
export const VB_STRONG = 0.06, VB_MID = 0.02   // 모델 승률 − 배당 승률
export interface VbFormGame { date: string; opp: string; home: boolean; s: number; o: number; sets: [number, number][]; p: number; m: number; r: number; c: number }   // p 배당 예상 승률 · m 세트당 점수차 · r 예상 대비 · c 3점 차 이내 세트 (딴 수 − 잃은 수)/2
export type VbFormData = Map<string, VbFormGame[]>   // '리그|팀' → 오래된 것부터
export interface VbTeamForm { v: number; close: number; games: VbFormGame[]; tired: boolean }   // games = 최근 것부터
export interface VbForm { home: VbTeamForm; away: VbTeamForm; d: number }

let cache: { at: number; p: Promise<VbFormData> } | null = null
/** 이번 시즌 끝난 경기 (5분 캐시) */
export function loadVbForm(): Promise<VbFormData> {
  if (cache && Date.now() - cache.at < 290e3) return cache.p
  const p = (async () => {
    const { data, error } = await supabase.from('v_vb_form').select('*').order('game_date').order('game_id').limit(1000)
    if (error) throw new Error(error.message)
    const out: VbFormData = new Map()
    for (const g of data ?? []) {
      const h = Number(g.home_odds), a = Number(g.away_odds), sets = (g.sets ?? []) as [number, number][]
      if (!(h > 1) || !(a > 1) || !sets.length) continue   // 배당이 없는 경기는 예상과 비교할 수 없어 뺀다
      const p = a / (h + a), m = sets.reduce((x, s) => x + s[0] - s[1], 0) / sets.length, r = m - HCA - K * Math.log(p / (1 - p))
      const c = sets.filter(s => Math.abs(s[0] - s[1]) <= 3).reduce((x, s) => x + (s[0] > s[1] ? 0.5 : -0.5), 0)
      const add = (team: string, x: VbFormGame) => { const k = `${g.league}|${team}`; out.set(k, [...(out.get(k) ?? []), x]) }
      add(g.home, { date: g.game_date, opp: g.away, home: true, s: g.home_sets, o: g.away_sets, sets, p, m, r, c })
      add(g.away, { date: g.game_date, opp: g.home, home: false, s: g.away_sets, o: g.home_sets, sets: sets.map(s => [s[1], s[0]]), p: 1 - p, m: -m, r: -r, c: -c })
    }
    return out
  })()
  cache = { at: Date.now(), p }
  p.catch(() => { cache = null })
  return p
}

const kstDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10)
/** 두 팀 경기력. 한 팀이라도 3경기가 안 되면 null */
export function vbForm(d: VbFormData, league: string, home: string, away: string, start: string): VbForm | null {
  const day = kstDay(start)
  const of = (t: string): VbTeamForm | null => {
    const l = (d.get(`${league}|${t}`) ?? []).filter(x => x.date < day)
    if (l.length < MIN_GAMES) return null
    const games = l.slice(-W.length).reverse(), last = games[0]
    const avg = (f: (x: VbFormGame) => number) => games.reduce((s, x, i) => s + W[i] * f(x), 0) / games.reduce((s, _, i) => s + W[i], 0)
    return { games, v: SCALE * avg(x => x.r), close: avg(x => x.c),
      tired: last.sets.length === 5 && Date.parse(day) - Date.parse(last.date) <= 3 * 86400e3 }   // 풀세트 뒤 2일 이하 휴식
  }
  const h = of(home), a = of(away)
  return h && a ? { home: h, away: a, d: h.v - a.v } : null
}
/** 모델 홈 승률 = 시장 승률에 경기력·풀세트 피로·접전 세트 운을 더한 것 — 전 경기에 배당과의 차이가 나온다 */
export function vbModelHome(f: VbForm, market: number): number {
  const z = Math.log(market / (1 - market)) + C_FORM * f.d + C_TIRED * (Number(f.home.tired) - Number(f.away.tired)) + C_CLOSE * (f.home.close - f.away.close)
  return 1 / (1 + Math.exp(-z))
}
