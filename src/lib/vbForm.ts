// V리그 경기력 — 최근 경기 세트 점수를 그때 배당 예상과 비교 (2027-01-02 사용자 요청). 근거 scripts/vleague_form_backtest.py (같은 계산 — 바꾸면 같이)
//  한 경기 = 세트당 점수차 − 배당이 예상한 세트당 점수차 → 큰 역배의 접전 패는 플러스, 약팀 상대 부진·13:25 대패 세트는 크게 마이너스
//  팀 경기력 = 이번 시즌 최근 4경기 4:3:2:1 (직전 경기가 가장 큼) 가중 평균 × 0.6, 배당 있는 3경기부터
import { supabase } from './supabase'

const W = [4, 3, 2, 1], SCALE = 0.6, K = 2.197, HCA = 0.185, MIN_GAMES = 3
const C_FORM = 0.110, C_TIRED = -0.410, C_CLOSE = -0.314   // 5시즌 + 이번 시즌 1,215경기로 맞춘 계수 (백테스트 스크립트 첫 줄)
const C_IMP = 0.30, C_OUT = -0.53, IMP_CAP = 0.65   // 용병 (2027-01-02 사용자 요청): 세트당 득점 홈/원정 차이의 반 · 주공격 용병 직전 경기 결장, 상한 = 팀마다 약 ±5%p. 근거 scripts/vleague_import_backtest.py
export const VB_STRONG = 0.06, VB_MID = 0.02   // 모델 승률 − 배당 승률
export interface VbFormGame { date: string; opp: string; home: boolean; s: number; o: number; sets: [number, number][]; p: number; m: number; r: number; c: number }   // p 배당 예상 승률 · m 세트당 점수차 · r 예상 대비 · c 3점 차 이내 세트 (딴 수 − 잃은 수)/2
export interface VbImpGame { date: string; home: boolean; ppt: number; att: Record<string, number> }   // 용병 세트당 득점 · 선수별 공격 시도
export type VbFormData = Map<string, VbFormGame[]> & { imp?: Map<string, VbImpGame[]> }   // '리그|팀' → 오래된 것부터
export interface VbImp { h: number | null; a: number | null; v: number; out: string | null }   // 이번 시즌 용병 세트당 득점 홈·원정 · v = 오늘 장소 이점(상한 적용) · out = 직전 경기에 빠진 주공격 용병
export interface VbTeamForm { v: number; close: number; games: VbFormGame[]; tired: boolean; imp: VbImp }   // games = 최근 것부터
export interface VbForm { home: VbTeamForm; away: VbTeamForm; d: number }

let cache: { at: number; p: Promise<VbFormData> } | null = null
/** 이번 시즌 끝난 경기 (5분 캐시) */
export function loadVbForm(): Promise<VbFormData> {
  if (cache && Date.now() - cache.at < 290e3) return cache.p
  const p = (async () => {
    const [{ data, error }, im] = await Promise.all([
      supabase.from('v_vb_form').select('*').order('game_date').order('game_id').limit(1000),
      supabase.from('v_vb_import').select('*').order('game_date').order('game_id').limit(1000)])
    if (error ?? im.error) throw new Error((error ?? im.error)!.message)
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
    out.imp = new Map()
    for (const g of im.data ?? []) {
      const k = `${g.league}|${g.team}`
      out.imp.set(k, [...(out.imp.get(k) ?? []), { date: g.game_date, home: g.home, ppt: g.fpt / g.sets, att: g.fa ?? {} }])
    }
    return out
  })()
  cache = { at: Date.now(), p }
  p.catch(() => { cache = null })
  return p
}

/** 용병: 오늘 뛰는 장소(홈/원정)에서 세트당 득점이 더 나은지 + 주공격 용병(최근 5경기 공격 시도 최다)이 직전 경기에 거의 안 뛰었는지 */
function impOf(l: VbImpGame[], atHome: boolean): VbImp {
  const mean = (x: VbImpGame[]) => (x.length ? x.reduce((s, g) => s + g.ppt, 0) / x.length : null)
  const H = l.filter(g => g.home), A = l.filter(g => !g.home), h = mean(H), a = mean(A), n = Math.min(H.length, A.length)
  const d = h == null || a == null ? 0 : (h - a) / 2 * n / (n + 4) * (atHome ? 1 : -1)
  const last5 = l.slice(-5), tot: Record<string, number> = {}
  for (const g of last5) for (const [p, v] of Object.entries(g.att)) tot[p] = (tot[p] ?? 0) + v
  const top = Object.entries(tot).sort((x, y) => y[1] - x[1])[0]
  const out = top && top[1] >= 60 && (last5[last5.length - 1].att[top[0]] ?? 0) < 0.15 * top[1] / last5.length ? top[0] : null
  return { h, a, v: Math.max(-IMP_CAP, Math.min(IMP_CAP, d)), out }
}

const kstDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10)
/** 두 팀 경기력. 한 팀이라도 3경기가 안 되면 null */
export function vbForm(d: VbFormData, league: string, home: string, away: string, start: string): VbForm | null {
  const day = kstDay(start)
  const of = (t: string, atHome: boolean): VbTeamForm | null => {
    const l = (d.get(`${league}|${t}`) ?? []).filter(x => x.date < day)
    if (l.length < MIN_GAMES) return null
    const games = l.slice(-W.length).reverse(), last = games[0]
    const avg = (f: (x: VbFormGame) => number) => games.reduce((s, x, i) => s + W[i] * f(x), 0) / games.reduce((s, _, i) => s + W[i], 0)
    return { games, imp: impOf((d.imp?.get(`${league}|${t}`) ?? []).filter(x => x.date < day), atHome), v: SCALE * avg(x => x.r), close: avg(x => x.c),
      tired: last.sets.length === 5 && Date.parse(day) - Date.parse(last.date) <= 3 * 86400e3 }   // 풀세트 뒤 2일 이하 휴식
  }
  const h = of(home, true), a = of(away, false)
  return h && a ? { home: h, away: a, d: h.v - a.v } : null
}
/** 모델 홈 승률 = 시장 승률에 경기력·풀세트 피로·접전 세트 운·용병(홈/원정 차이, 직전 경기 결장)을 더한 것 — 전 경기에 배당과의 차이가 나온다 */
export function vbModelHome(f: VbForm, market: number): number {
  return 1 / (1 + Math.exp(-vbParts(f).reduce((s, x) => s + x.z, Math.log(market / (1 - market)))))
}
export type VbPartKey = 'form' | 'tired' | 'close' | 'venue' | 'out'
/** 요소별로 더해지는 값 (홈 승률 logit) — 분석 칸 그래프도 같은 값을 쓴다 */
export function vbParts(f: VbForm): { key: VbPartKey; z: number }[] {
  return [
    { key: 'form', z: C_FORM * f.d },
    { key: 'tired', z: C_TIRED * (Number(f.home.tired) - Number(f.away.tired)) },
    { key: 'close', z: C_CLOSE * (f.home.close - f.away.close) },
    { key: 'venue', z: C_IMP * (f.home.imp.v - f.away.imp.v) },
    { key: 'out', z: C_OUT * (Number(!!f.home.imp.out) - Number(!!f.away.imp.out)) },
  ]
}
