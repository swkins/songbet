// 배구 추천 V3 = 늘 홈 + 포인트 언오버 (2027-01-02 사용자 요청 — 홈 위주, 금액은 사용자가 배지를 보고 직접 정함: 자동 금액 없음). 예전 V2(홈 배당이 오르면 원정)는 모의 키 vb_v3로 계속
//  홈 배당 1.30 미만 → 홈 -1.5세트 (남 1.56↑ · 여 1.30↑) / 여자 홈 배당 2.10 이상 → 홈 +2.5세트 (2.70 미만 1.30↑ · 그 위 1.47↑) / 그 밖 → 홈 승
//   최소 배당 = 0.98/과거 5시즌 적중률 (krMenGames·krWomenGames)
//  홈 배당이 처음보다 오른 경기(홈 승률 −2%p 이상)는 추천은 그대로 홈이고 빨간 배지로만 알린다 — 과거 99경기 홈 승 −29% (supabase/vb_v3.sql)
//  승률·본전 배당 = 과거 5시즌 1,245경기 홈정배/원정정배 따로 맞춘 로지스틱 곡선
//  포인트: 세트 수 곡선 × 세트 수별 실제 총득점 + 이번 시즌 득점 차이 (src/lib/volleySets.ts) — 사이트 기준점마다 확률 높은 쪽
//  DB 모의베팅 vb_place_home(supabase/home_rule_mock.sql)과 같은 계산 — 바꾸면 같이 바꾼다.
import { supabase } from './supabase'
import type { OddsSnap } from './odds'
import { KRMEN_GAMES } from '../data/krMenGames'
import { KRWOMEN_GAMES } from '../data/krWomenGames'
import { fitLogit, setCountProb, ptsShift, ptsFlip } from './volleySets'

export const VB_MIN_WIN = 1.30       // 1.30 미만 배당은 추천하지 않는다 (사용자 원칙)
export const VB_RISE = 2             // 홈 승률이 처음보다 이만큼(%p) 떨어지면 '홈 배당 오름'
export interface VbHcap { side: 'home'; line: -1.5 | 2.5; min: number; hit: number; n: number }   // min = 갈 만한 사이트 최소 배당
export interface VbPick { side: 'home'; h: number; a: number; pHome: number; n: number; dp: number; rise: boolean; why: string; hc: VbHcap | null }   // hc 없으면 홈 승

/** 승 대신 세트 핸디로 가는 구간 */
export function vbHcap(women: boolean, h: number): VbHcap | null {
  if (h < VB_MIN_WIN) return women ? { side: 'home', line: -1.5, min: 1.30, hit: 78, n: 126 } : { side: 'home', line: -1.5, min: 1.56, hit: 63, n: 73 }
  if (women && h >= 2.70) return { side: 'home', line: 2.5, min: 1.47, hit: 67, n: 163 }
  if (women && h >= 2.10) return { side: 'home', line: 2.5, min: 1.30, hit: 76, n: 86 }
  return null
}

let curves: Record<'home' | 'away', { c: [number, number]; n: number }> | null = null
function winCurves() {
  if (curves) return curves
  const all = [...KRMEN_GAMES, ...KRWOMEN_GAMES] as number[][]
  const f = (homeFav: boolean) => {
    const g = all.filter(x => (x[0] <= x[1]) === homeFav)
    return { c: fitLogit(g.map(x => Math.log(Math.max(x[0], x[1]) / Math.min(x[0], x[1]))), g.map(x => ((x[2] > x[3]) === homeFav ? 1 : 0))), n: g.length }
  }
  return (curves = { home: f(true), away: f(false) })
}

/** 곡선 홈 승 확률 */
export function vbHomeProb(h: number, a: number): { p: number; n: number } {
  const homeFav = h <= a, { c, n } = winCurves()[homeFav ? 'home' : 'away']
  const p = 1 / (1 + Math.exp(-c[0] - c[1] * Math.log(Math.max(h, a) / Math.min(h, a))))
  return { p: homeFav ? p : 1 - p, n }
}

/** 피나클 처음(24시간 전부터) → 지금(시작 전 마지막) 승패 배당으로 추천. 배당이 없으면 null */
export function vbHome(league: string, odds: OddsSnap[] | undefined, startAt?: string): VbPick | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const l = (odds ?? []).filter(x => x.source === 'pinnacle' && Date.parse(x.fetched_at) < cut && Number(x.home_odds) > 1 && Number(x.away_odds) > 1)
    .sort((a, b) => Date.parse(a.fetched_at) - Date.parse(b.fetched_at))
  if (!l.length) return null
  const ph = (o: OddsSnap) => 100 * Number(o.away_odds) / (Number(o.home_odds) + Number(o.away_odds)), now = l[l.length - 1]
  const h = Number(now.home_odds), a = Number(now.away_odds), dp = ph(now) - ph(l[0]), { p, n } = vbHomeProb(h, a)
  return { side: 'home', h, a, pHome: p, n, dp, rise: dp <= -VB_RISE + 1e-9, hc: vbHcap(league.includes('여자'), h),
    why: `승 배당 ${h.toFixed(2)}/${a.toFixed(2)} · 처음 대비 홈 승률 ${dp > 0 ? '+' : ''}${dp.toFixed(1)}%p · 과거 ${h <= a ? '홈정배' : '원정정배'} ${n}경기 곡선 홈 ${(p * 100).toFixed(0)}% · 본전 배당 ${(1 / p).toFixed(2)}` }
}

/** 이번 시즌 득점 차이 (남·여) — 30분 캐시 */
let shiftCache: { at: number; p: Promise<Record<string, number>> } | null = null
export function loadVbShift(): Promise<Record<string, number>> {
  if (shiftCache && Date.now() - shiftCache.at < 1800e3) return shiftCache.p
  const p = (async () => {
    const { data, error } = await supabase.from('vb_set_scores').select('league,home_sets,away_sets,home_pts,away_pts').not('home_sets', 'is', null).limit(1000)
    if (error) { shiftCache = null; throw new Error(error.message) }
    const rows = ((data ?? []) as Record<string, unknown>[]).map(r => ({ league: String(r.league), home_sets: Number(r.home_sets), away_sets: Number(r.away_sets), home_pts: Number(r.home_pts), away_pts: Number(r.away_pts) }))
    return Object.fromEntries(['V리그 남자', 'V리그 여자'].map(l => [l, ptsShift(l.includes('여자'), rows.filter(r => r.league === l))]))
  })()
  shiftCache = { at: Date.now(), p }
  return p
}

/** 포인트: 이 기준점까지 오버, 그 위는 언더 */
export function vbPtsFlip(league: string, h: number, a: number, shift: number) {
  const w = league.includes('여자'), d = setCountProb(w, h, a)
  return { women: w, dist: d, over: ptsFlip(w, d, shift) }
}
