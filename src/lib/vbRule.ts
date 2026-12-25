// 배구 추천 V2 (2026-12-25 사용자 요청 — 일반승 + 포인트 언오버만). 비교용 '늘 홈 승'(모의 키 vb_v2)·V1(오버롤 룰)은 모의베팅으로만 계속. 지금 V2의 모의 키는 vb_v3
//  일반승: 홈 기본, 홈 배당이 오르면(처음 받은 피나클 대비 홈 승률 −2%p 이상) 원정 승(정배·역배 모두). 어느 쪽이든 정배 1.30 미만이면 승은 추천하지 않고(low) 포인트만
//   금액: 홈 10,000 · 홈 배당 2.20 이상 5,000 · 원정 7,000 (사용자 결정)
//   근거 supabase/vb_v3.sql — Bet365 처음→마감 377경기 (2024-12~, 마감 배당, 마진 7.7%): 늘 홈 -0.8% · 홈/오르면 원정 +9.6% (시즌 +18·+10·-6), 원정만 99경기 +11% (+37·-1·-24). 최근은 나빠지는 중, 롤링용
//  정배 1.30 미만 → 정배 -1.5세트 (vbHcap, 2026-12-25 사용자 요청 — 빈 구간 채우기, 롤링용 5,000): 1.22~1.29 홈·원정 정배 모두 1.60 이상 · 1.15~1.21 홈 정배만 1.40 이상 · 그 밖 포인트만
//   근거 5시즌 vb_hist_games 적중: 1.22~1.29 홈 61%(74)·원정 62%(64) · 1.15~1.21 홈 71%(58)·원정 60%(52, 본전 1.68이라 뺌) · 1.15 미만 86%(배당이 1.30을 못 넘음). 최소 배당 = 약 0.98/적중
//  승률·본전 배당 = 과거 5시즌 1,245경기 홈정배/원정정배 따로 맞춘 로지스틱 곡선 (쪽 고르기엔 안 씀)
//  포인트: 세트 수 곡선 × 세트 수별 실제 총득점 + 이번 시즌 득점 차이 (src/lib/volleySets.ts) — 사이트 기준점마다 확률 높은 쪽
//  DB 모의베팅 vb_place_v3(supabase/vb_v3.sql)와 같은 계산 — 바꾸면 같이 바꾼다.
import { supabase } from './supabase'
import type { OddsSnap } from './odds'
import { KRMEN_GAMES } from '../data/krMenGames'
import { KRWOMEN_GAMES } from '../data/krWomenGames'
import { fitLogit, setCountProb, ptsShift, ptsFlip } from './volleySets'

export const VB_MIN_WIN = 1.30       // 정배가 이보다 낮으면 승 추천 없음 (1.30 미만 배당은 추천하지 않는다 — 사용자 원칙)
export const VB_RISE = 2             // 홈 승률이 이만큼(%p) 떨어지면 원정
export const VB_HOME_HIGH = 2.20
export const VB_STAKE = { home: 10000, homeHigh: 5000, away: 7000 }   // 사용자가 정한 금액 (2026-12-25)
export interface VbV2 { side: 'home' | 'away'; h: number; a: number; pHome: number; n: number; dp: number; low: boolean; stake: number; verdict: string; why: string; hc: VbHcap | null }
export interface VbHcap { side: 'home' | 'away'; line: -1.5; stake: number; min: number; hit: number; n: number }   // min = 갈 만한 사이트 최소 배당

/** 정배 1.30 미만일 때 정배 -1.5세트 */
export function vbHcap(h: number, a: number): VbHcap | null {
  const f = Math.min(h, a), home = h <= a, side = home ? 'home' as const : 'away' as const
  if (f >= 1.22 && f < VB_MIN_WIN) return { side, line: -1.5, stake: 5000, min: 1.60, hit: home ? 61 : 62, n: home ? 74 : 64 }
  if (f >= 1.15 && f < 1.22 && home) return { side, line: -1.5, stake: 5000, min: 1.40, hit: 71, n: 58 }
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

/** V2 일반승: 홈 기본, 처음 받은 피나클 대비 홈 승률이 2%p 이상 떨어졌으면(홈 배당 오름) 원정. dp = 홈 승률 변화 %p */
export function vbWinPick(h: number, a: number, dp = 0): VbV2 {
  const { p, n } = vbHomeProb(h, a)
  const side = dp <= -VB_RISE + 1e-9 ? 'away' as const : 'home' as const
  const verdict = side === 'away' ? `홈 배당 오름 → 원정 ${a <= h ? '정배' : '역배'}` : `${h > a ? '홈 역배' : '홈 정배'} · 홈 배당 ${dp >= VB_RISE ? '떨어짐' : '그대로'}`
  const pc = (v: number) => `${(v * 100).toFixed(0)}%`
  return { side, h, a, pHome: p, n, dp, verdict, low: Math.min(h, a) < VB_MIN_WIN, hc: vbHcap(h, a), stake: side === 'away' ? VB_STAKE.away : h >= VB_HOME_HIGH ? VB_STAKE.homeHigh : VB_STAKE.home,
    why: `승 배당 ${h.toFixed(2)}/${a.toFixed(2)} · 처음 대비 홈 승률 ${dp > 0 ? '+' : ''}${dp.toFixed(1)}%p · 과거 ${h <= a ? '홈정배' : '원정정배'} ${n}경기 곡선 홈 ${pc(p)} · 원정 ${pc(1 - p)} · 본전 배당 홈 ${(1 / p).toFixed(2)} · 원정 ${(1 / (1 - p)).toFixed(2)}` }
}

/** 피나클 처음(24시간 전부터) → 지금(시작 전 마지막) 승패 배당으로 추천. 배당이 없으면 null */
export function vbV2(odds: OddsSnap[] | undefined, startAt?: string): VbV2 | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const l = (odds ?? []).filter(x => x.source === 'pinnacle' && Date.parse(x.fetched_at) < cut && Number(x.home_odds) > 1 && Number(x.away_odds) > 1)
    .sort((a, b) => Date.parse(a.fetched_at) - Date.parse(b.fetched_at))
  if (!l.length) return null
  const ph = (o: OddsSnap) => 100 * Number(o.away_odds) / (Number(o.home_odds) + Number(o.away_odds)), now = l[l.length - 1]
  return vbWinPick(Number(now.home_odds), Number(now.away_odds), ph(now) - ph(l[0]))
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
