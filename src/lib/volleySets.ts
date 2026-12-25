// 배구 세트 수·총득점 추천 기준 (2026-12-20 사용자 요청, 2026-12-22 고침)
//  - 세트 수 확률 = 과거 V리그 5시즌(krMenGames·krWomenGames) 전체 배당대로 맞춘 곡선 (남녀 따로, 3세트·5세트 로지스틱, x = 마진 뺀 정배 확률의 logit)
//    예전 배당 구간별 비율은 표본이 작아 튀었다 (남자 1.75↑ 88경기 3세트 22.7% vs 바로 아래 구간 37.8%)
//  - 추천 배당(갈 만한 배당) = 기대수익 −2%까지(0.98/p), 0.01 단위 올림, 최소 1.30 (2026-12-22 사용자 요청 — 롤링용 완화, 예전 1.03/p·0.05 올림)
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

/** 갈 만한 배당 = 기대수익 −2%까지(롤링용), 0.01 단위 올림, 최소 1.30 */
export function recOdds(p: number): number {
  if (!(p > 0)) return 99
  return Math.max(1.30, Math.ceil((0.98 / p) * 100 - 1e-9) / 100)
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

/** 무조건 한쪽 추천 (2026-12-22 사용자 요청): 확률 높은 쪽, 배당 1.85 본전(54.05%) 이상이면 강한 추천 · 아니면 약한 추천(롤링용, 기대 손해) */
export const PTS_ASSUME = 1.85
export interface PtsPick { side: 'over' | 'under'; strong: boolean; p: number }
export function ptsPick(pOver: number): PtsPick {
  const side = pOver >= 0.5 ? 'over' : 'under', p = Math.max(pOver, 1 - pOver)
  return { side, strong: p >= 1 / PTS_ASSUME, p }
}

/** 경계: 강한 오버는 어디까지 · 오버는 어디까지(그다음부터 언더) · 강한 언더는 어디부터 */
export function ptsBounds(women: boolean, d: SetDist, shift: number): { strongOver: number; over: number; strongUnder: number } {
  let strongOver = 140.5, over = 140.5, strongUnder = 230.5
  for (let l = 140.5; l <= 230.5; l++) {
    const r = ptsPick(ptsOverProb(women, d, shift, l))
    if (r.side === 'over') { over = l; if (r.strong) strongOver = l }
    else if (r.strong && strongUnder === 230.5) strongUnder = l
  }
  return { strongOver, over, strongUnder }
}
