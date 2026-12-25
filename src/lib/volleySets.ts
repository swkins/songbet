// 배구 세트 수·총득점 추천 기준 (2026-12-20 사용자 요청, 2026-12-22 고침)
//  - 세트 수 확률 = 과거 V리그 5시즌(krMenGames·krWomenGames) 전체 배당대로 맞춘 곡선 (남녀 따로, 3세트·5세트 로지스틱, x = 마진 뺀 정배 확률의 logit)
//    예전 배당 구간별 비율은 표본이 작아 튀었다 (남자 1.75↑ 88경기 3세트 22.7% vs 바로 아래 구간 37.8%)
//  - 강추/약추·추천 배당 표시는 2026-12-25 사용자 요청으로 뺐다 — 옵션마다 과거 곡선 확률과 본전 배당(1/p)만
//  - 총득점 = 세트 수 확률 × 과거 5시즌 세트 수별 실제 총득점 분포(vbTotalHist) + 이번 시즌 득점 차이(적은 경기 수만큼 줄여서)
//    예전엔 이번 시즌 44경기 정규 근사만 써서 남자 189.5를 오버 55%로 봤다 (실제 5시즌 189.5 오버 35.6%)
//  DB 모의베팅 vb_place_rule(supabase/vb_rule_mock_v2.sql)과 같은 계산 — 바꾸면 같이 바꾼다.
import { KRMEN_GAMES } from '../data/krMenGames'
import { KRWOMEN_GAMES } from '../data/krWomenGames'
import { VB_TOTAL_HIST_M, VB_TOTAL_HIST_W } from '../data/vbTotalHist'

export interface SetDist { p3: number; p4: number; p5: number; n: number }
const logitFav = (a: number, b: number) => { const x = 1 / a, y = 1 / b; return Math.log(Math.max(x, y) / Math.min(x, y)) }

/** 로지스틱 회귀 (뉴턴) → [절편, 기울기] */
export function fitLogit(x: number[], y: number[]): [number, number] {
  let a = 0, b = 0
  for (let it = 0; it < 40; it++) {
    let g0 = 0, g1 = 0, h0 = 1e-9, h1 = 0, h2 = 1e-6
    x.forEach((v, i) => { const p = 1 / (1 + Math.exp(-a - b * v)), w = p * (1 - p); g0 += y[i] - p; g1 += (y[i] - p) * v; h0 += w; h1 += w * v; h2 += w * v * v })
    const d = h0 * h2 - h1 * h1
    a += (h2 * g0 - h1 * g1) / d; b += (h0 * g1 - h1 * g0) / d
  }
  return [a, b]
}
const cache: Record<string, { c3: [number, number]; c5: [number, number]; n: number }> = {}
export function setCurve(women: boolean) {
  const key = women ? 'W' : 'M'
  if (cache[key]) return cache[key]
  const games = (women ? KRWOMEN_GAMES : KRMEN_GAMES) as number[][]
  const x = games.map(g => logitFav(g[0], g[1]))
  const f = (k: number) => fitLogit(x, games.map(g => (g[2] + g[3] === k ? 1 : 0)))
  return (cache[key] = { c3: f(3), c5: f(5), n: games.length })
}
export function setCountProb(women: boolean, home: number, away: number): SetDist {
  const { c3, c5, n } = setCurve(women), v = logitFav(home, away)
  const p = (c: [number, number]) => 1 / (1 + Math.exp(-c[0] - c[1] * v))
  const p3 = p(c3), p5 = p(c5)
  return { p3, p4: 1 - p3 - p5, p5, n }
}

/** 세트 핸디 확률 (2026-12-25 사용자 요청 — 옵션마다 과거 곡선): 그 쪽이 line 핸디(±1.5·±2.5)를 이길 확률. 남녀·홈정배/원정정배 따로 */
const covCache: Record<string, { c: [number, number]; n: number }> = {}
export function setCoverProb(women: boolean, home: number, away: number, side: 'home' | 'away', line: number): { p: number; n: number } {
  if (line > 0) { const o = setCoverProb(women, home, away, side === 'home' ? 'away' : 'home', -line); return { p: 1 - o.p, n: o.n } }
  const k = Math.ceil(-line), homeFav = home <= away, key = `${women}|${homeFav}|${side}|${k}`
  const m = (covCache[key] ??= (() => {
    const g = ((women ? KRWOMEN_GAMES : KRMEN_GAMES) as number[][]).filter(x => (x[0] <= x[1]) === homeFav)
    return { c: fitLogit(g.map(x => logitFav(x[0], x[1])), g.map(x => ((side === 'home' ? x[2] - x[3] : x[3] - x[2]) >= k ? 1 : 0))), n: g.length }
  })())
  return { p: 1 / (1 + Math.exp(-m.c[0] - m.c[1] * logitFav(home, away))), n: m.n }
}

// 1세트 득점 (2026-12-25): DB vb_hist_games 5시즌 1,243경기 — [정배 logit(0.1 칸 평균), 경기 수, 42.5·43.5·44.5·45.5·46.5 넘은 경기 수]
const S1_M: number[][] = [[0.026,33,30,26,20,15,11],[0.105,65,54,49,46,39,33],[0.195,70,61,52,48,40,34],[0.298,48,46,42,38,32,22],[0.402,44,40,37,34,28,23],[0.496,68,56,52,47,36,26],[0.603,37,30,28,21,16,12],[0.705,51,47,46,40,34,24],[0.793,62,56,50,43,33,24],[0.894,30,25,22,15,13,13],[0.988,27,24,22,20,13,10],[1.096,24,22,21,18,17,14],[1.197,22,18,14,14,11,9],[1.306,17,14,13,10,7,6],[1.396,7,6,5,4,3,2],[1.5,9,4,3,3,2,2],[1.59,6,5,5,4,4,3],[1.703,6,4,3,3,1,1],[1.766,1,1,1,1,0,0],[1.891,2,2,2,2,2,2]]
const S1_W: number[][] = [[0.023,38,30,30,27,20,14],[0.102,38,30,30,29,24,19],[0.201,26,15,13,12,12,7],[0.305,43,32,28,25,21,16],[0.402,32,29,27,23,20,16],[0.503,38,31,30,27,22,14],[0.596,39,26,20,17,13,11],[0.7,27,23,22,18,14,14],[0.797,39,31,29,26,25,17],[0.901,46,39,37,31,26,19],[0.995,33,24,18,16,13,11],[1.091,23,17,16,13,10,6],[1.2,37,30,28,26,21,18],[1.29,32,23,21,18,12,10],[1.392,17,11,9,9,8,6],[1.496,15,10,10,10,8,7],[1.598,8,5,3,2,1,0],[1.701,21,15,13,9,8,4],[1.792,15,11,10,10,9,7],[1.893,9,8,7,4,4,2],[1.987,11,5,5,4,4,2],[2.099,10,6,6,5,4,2],[2.202,2,1,1,0,0,0],[2.312,6,2,2,1,0,0],[2.379,5,3,2,2,2,0],[2.607,4,1,0,0,0,0]]
export const S1_LINES = [42.5, 43.5, 44.5, 45.5, 46.5]
const s1Cache: Record<string, { c: [number, number]; avg: number }> = {}
/** 1세트 오버 확률 = 과거 곡선 + 이번 시즌 1세트 오버 비율 차이(n/(n+60)로 줄임). season = 이번 시즌 1세트 총점들 */
export function set1OverProb(women: boolean, home: number, away: number, line: number, season: number[]): number | null {
  const li = S1_LINES.indexOf(line); if (li < 0) return null
  const m = (s1Cache[`${women}|${line}`] ??= (() => {
    const x: number[] = [], y: number[] = []
    for (const r of women ? S1_W : S1_M) for (let i = 0; i < r[1]; i++) { x.push(r[0]); y.push(i < r[2 + li] ? 1 : 0) }
    return { c: fitLogit(x, y), avg: y.reduce((a, b) => a + b, 0) / y.length }
  })())
  const n = season.length, adj = n ? (season.filter(t => t > line).length / n - m.avg) * n / (n + PTS_K) : 0
  return Math.min(0.97, Math.max(0.03, 1 / (1 + Math.exp(-m.c[0] - m.c[1] * logitFav(home, away))) + adj))
}

// 이번 시즌 득점 차이 = 같은 세트 수 과거 평균 대비 평균 차이, 경기 수가 적으면 0 쪽으로 (n / (n + 60))
const PTS_K = 60
const histOf = (women: boolean) => (women ? VB_TOTAL_HIST_W : VB_TOTAL_HIST_M)
export function ptsShift(women: boolean, rows: { home_sets: number; away_sets: number; home_pts: number; away_pts: number }[]): number {
  const h = histOf(women)
  let dev = 0, n = 0
  for (const r of rows) {
    const k = r.home_sets + r.away_sets
    if (k !== 3 && k !== 4 && k !== 5) continue
    const mu = h[k].reduce((s, [t, c]) => s + t * c, 0) / h[k].reduce((s, [, c]) => s + c, 0)
    dev += r.home_pts + r.away_pts - mu; n++
  }
  return dev / (n + PTS_K)
}

/** 총득점 기준점 오버 확률 */
export function ptsOverProb(women: boolean, d: SetDist, shift: number, line: number): number {
  const h = histOf(women)
  const over = (k: 3 | 4 | 5) => { let a = 0, n = 0; for (const [t, c] of h[k]) { n += c; if (t + shift > line) a += c } return a / n }
  return d.p3 * over(3) + d.p4 * over(4) + d.p5 * over(5)
}

/** 확률 높은 쪽 */
export interface PtsPick { side: 'over' | 'under'; p: number }
export const ptsPick = (pOver: number): PtsPick => ({ side: pOver >= 0.5 ? 'over' : 'under', p: Math.max(pOver, 1 - pOver) })

/** 이 기준점까지 오버 쪽, 그 위는 언더 쪽 */
export function ptsFlip(women: boolean, d: SetDist, shift: number): number {
  let over = 140.5
  for (let l = 140.5; l <= 230.5; l++) if (ptsOverProb(women, d, shift, l) >= 0.5) over = l
  return over
}
