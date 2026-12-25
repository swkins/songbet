// 배구 추천 V2 (2026-12-25 사용자 요청 — 일반승 + 포인트 언오버만으로 전 경기, 패스 없음). 그 전 추천(오버롤 룰) = V1은 모의베팅으로만 계속
//  일반승: 과거 5시즌 1,245경기에서 홈정배/원정정배 따로 "정배 확률(마진 뺀 값) → 정배 승" 로지스틱 곡선 → 승률·본전 배당 표시
//   추천 쪽 = 홈 (곡선이 배당 대비 유리하다고 본 쪽이 사실상 늘 홈), 어느 쪽이든 정배 1.30 미만이면 승은 추천하지 않고(low) 포인트만
//   시즌 하나씩 빼고 검증(사이트 마진 7.7%): 이 룰 886경기 -2.4% · 곡선이 고른 쪽 그대로 -7.2% · 늘 정배 -8.6% (scripts/vleague_v2_ml_points.py). 롤링용이지 이기는 룰은 아니다
//  포인트: 세트 수 곡선 × 세트 수별 실제 총득점 + 이번 시즌 득점 차이 (src/lib/volleySets.ts) — 사이트 기준점마다 확률 높은 쪽
//  DB 모의베팅 vb_place_v2(supabase/vb_versions.sql)와 같은 계산 — 바꾸면 같이 바꾼다.
import { supabase } from './supabase'
import type { OddsSnap } from './odds'
import { KRMEN_GAMES } from '../data/krMenGames'
import { KRWOMEN_GAMES } from '../data/krWomenGames'
import { fitLogit, setCountProb, ptsShift, ptsBounds } from './volleySets'

export const VB_MIN_WIN = 1.30       // 정배가 이보다 낮으면 승 추천 없음 (1.30 미만 배당은 추천하지 않는다 — 사용자 원칙)
export interface VbV2 { side: 'home' | 'away'; h: number; a: number; pHome: number; n: number; low: boolean; verdict: string; why: string }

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

/** 배당 두 개로 일반승 추천 (low = 승은 패스, 포인트만) */
export function vbWinPick(h: number, a: number): VbV2 {
  const { p, n } = vbHomeProb(h, a)
  const verdict = h > a ? '홈 역배' : '홈 정배'
  const pc = (v: number) => `${(v * 100).toFixed(0)}%`
  return { side: 'home', h, a, pHome: p, n, verdict, low: Math.min(h, a) < VB_MIN_WIN,
    why: `승 배당 ${h.toFixed(2)}/${a.toFixed(2)} · 과거 ${h <= a ? '홈정배' : '원정정배'} ${n}경기 곡선 홈 ${pc(p)} · 원정 ${pc(1 - p)} · 본전 배당 홈 ${(1 / p).toFixed(2)} · 원정 ${(1 / (1 - p)).toFixed(2)}` }
}

/** 피나클 지금(시작 전 마지막) 승패 배당으로 추천. 배당이 없으면 null */
export function vbV2(odds: OddsSnap[] | undefined, startAt?: string): VbV2 | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const o = (odds ?? []).filter(x => x.source === 'pinnacle' && Date.parse(x.fetched_at) < cut && Number(x.home_odds) > 1 && Number(x.away_odds) > 1)
    .sort((a, b) => Date.parse(a.fetched_at) - Date.parse(b.fetched_at)).pop()
  return o ? vbWinPick(Number(o.home_odds), Number(o.away_odds)) : null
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
  return { women: w, dist: d, ...ptsBounds(w, d, shift) }
}
