// 배구 세트 수·총득점 추천 기준 (2026-12-20 사용자 요청)
//  - 세트 수 확률 = 과거 V리그 5시즌(krMenGames·krWomenGames, BetExplorer 평균 배당)을 정배 배당 구간으로 나눈 실제 비율
//  - 추천 배당(갈 만한 배당) = 본전(1/p)보다 3% 높게, 0.05 단위 올림, 최소 1.30
//  - 총득점 = 위 세트 수 확률 × 이번 시즌 세트 수별 총득점 분포(vb_set_scores, 정규분포로 근사)
import { KRMEN_GAMES } from '../data/krMenGames'
import { KRWOMEN_GAMES } from '../data/krWomenGames'

export const VB_BANDS = [1.25, 1.50, 1.75]   // 1.25 미만 · 1.25~1.49 · 1.50~1.74 · 1.75↑
export function vbBand(fav: number): number { return VB_BANDS.filter(b => fav >= b).length }
export function vbBandLabel(fav: number): string {
  return ['1.25 미만', '1.25~1.49', '1.50~1.74', '1.75↑'][vbBand(fav)]
}

export interface SetDist { p3: number; p4: number; p5: number; n: number }
const cache: Record<string, SetDist> = {}
export function setCountProb(women: boolean, fav: number): SetDist {
  const b = vbBand(fav), key = `${women ? 'W' : 'M'}${b}`
  if (cache[key]) return cache[key]
  const games = (women ? KRWOMEN_GAMES : KRMEN_GAMES) as number[][]
  const s = games.filter(g => vbBand(Math.min(g[0], g[1])) === b)
  const n = s.length || 1
  const c = (k: number) => s.filter(g => g[2] + g[3] === k).length / n
  return (cache[key] = { p3: c(3), p4: c(4), p5: c(5), n: s.length })
}

/** 갈 만한 배당 = 본전보다 3% 높게, 0.05 단위 올림, 최소 1.30 */
export function recOdds(p: number): number {
  if (!(p > 0)) return 99
  return Math.max(1.30, Math.ceil((1.03 / p) * 20 - 1e-9) / 20)
}

// 이번 시즌 세트 수별 총득점 (평균·표준편차·경기 수)
export type PtsStats = Record<3 | 4 | 5, { mu: number; sd: number; n: number }>
export function ptsStats(rows: { home_sets: number; away_sets: number; home_pts: number; away_pts: number }[]): PtsStats | null {
  const out: Partial<PtsStats> = {}
  for (const k of [3, 4, 5] as const) {
    const v = rows.filter(r => r.home_sets + r.away_sets === k).map(r => r.home_pts + r.away_pts)
    if (v.length < 3) return null
    const mu = v.reduce((a, b) => a + b, 0) / v.length
    const sd = Math.sqrt(v.reduce((a, b) => a + (b - mu) ** 2, 0) / (v.length - 1))
    // 표본이 적으면 표준편차를 넉넉히 (최소 6 · 8경기 미만이면 최소 10)
    out[k] = { mu, sd: Math.max(sd, v.length < 8 ? 10 : 6), n: v.length }
  }
  return out as PtsStats
}

function normCdf(z: number): number {
  // Abramowitz-Stegun 7.1.26
  const t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2)
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2)
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2
}

/** 총득점 기준점 오버 확률 */
export function ptsOverProb(d: SetDist, st: PtsStats, line: number): number {
  const over = (k: 3 | 4 | 5) => 1 - normCdf((line - st[k].mu) / st[k].sd)
  return d.p3 * over(3) + d.p4 * over(4) + d.p5 * over(5)
}

/** 배당 1.85 가정: 오버 54%↑ 오버 추천, 46%↓ 언더 추천 (본전 54.05%) */
export const PTS_ASSUME = 1.85
export function ptsPick(pOver: number): 'over' | 'under' | null {
  const be = 1 / PTS_ASSUME
  return pOver >= be ? 'over' : 1 - pOver >= be ? 'under' : null
}
