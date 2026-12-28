import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { OddsLine, OddsSnap } from './odds'

// KBL·WKBL 고정 룰 (2026-12-25 사용자 요청 — 배당 흐름은 참고만, 패스 없이 기준점 × 홈정배/원정정배마다 한 가지)
//  기준점 = 시작 전 마지막 핸디 — KBL은 Bet365(없는 경기만 피나클, 2026-12-29 사용자 요청), WKBL은 피나클. 정수는 0.5 올린 칸으로 본다 (3 → 3.5, 거는 기준점도 3.5).
//  핸디가 기본, 피나클 정배 승 배당이 기준(krWinOver, 최소 1.30) 이상이면 정배 일반승 추천 (2026-12-25 사용자 요청 — 마핸이면 같은 팀 승, 플핸이면 반대편 정배 승과 비교)
//  전환점 하나 (2026-12-25 사용자 요청): 그 기준점까지 정배 마핸, 넘으면 역배 플핸 — 아래 KR_SWITCH (`scripts/kr_switch_backtest.py`, 비슷하면 플핸 쪽으로)
//  근거: 과거 KBL 5시즌 1,350경기 · WKBL 5시즌 479경기 (승패 배당으로 추정한 기준점, 핸디 1.90 가정). `scripts/kr_rule_backtest.py`, 숫자는 CLAUDE.md
//  DB 모의베팅 kr_rule_kbl4·kr_rule_wkbl6(핸디만은 kbl3·wkbl5, `supabase/kr_rule_mock.sql`)이 같은 표 — 고치면 둘 다.

// KBL·WKBL 구간 티어·금액 (2026-12-25 사용자 요청 — 패스 없이 금액으로 조절: S 15,000 · A 10,000 · B 7,000 · C·위험(9.5↑) 5,000)
//  티어·성적은 Supabase kr_tiers — 결과가 채점되면 성적만 과거에 더해 쌓이고(매시 58분) 티어는 시즌 끝나고 사용자가 직접 바꾼다 (`supabase/kr_tiers.sql`)
export const KR_MIN_WIN = 1.30
export type KrTier = 'S' | 'A' | 'B' | 'C' | 'X'
export const KR_STAKE: Record<KrTier, number> = { S: 15000, A: 10000, B: 7000, C: 5000, X: 5000 }
export const KR_TIER_KO: Record<KrTier, string> = { S: 'S', A: 'A', B: 'B', C: 'C', X: '위험' }
export interface KrTierRow { league: string; bucket: number; fav: string; base_n: number; base_w: number; be: number; tier: KrTier; new_n: number; new_w: number; fav_n: number; fav_w: number; fav_mkt: number }   // fav_* = 그 칸 과거 정배 일반승 (경기·승·시장 승률 평균)
export type KrTiers = Record<string, KrTierRow>
const tierBucket = (league: string, b: number) => (league === 'WKBL' && b > 10.5 ? 11.5 : b > 8.5 ? 9.5 : b > 6.5 ? 7.5 : b)
export async function loadKrTiers(): Promise<KrTiers> {
  const { data, error } = await supabase.from('kr_tiers').select('league,bucket,fav,base_n,base_w,be,tier,new_n,new_w,fav_n,fav_w,fav_mkt')
  if (error) throw error
  return Object.fromEntries((data ?? []).map(r => [`${r.league}|${Number(r.bucket)}|${r.fav}`, { ...r, bucket: Number(r.bucket), be: Number(r.be), fav_mkt: Number(r.fav_mkt) } as KrTierRow]))
}
/** 5분마다 다시 받는 티어 표 */
export function useKrTiers(): KrTiers {
  const [m, setM] = useState<KrTiers>({})
  useEffect(() => { let off = false; const f = () => loadKrTiers().then(x => { if (!off) setM(x) }).catch(() => {}); f(); const t = setInterval(f, 300e3); return () => { off = true; clearInterval(t) } }, [])
  return m
}
export const KR_WIN_STAKE = 10000   // 일반승은 늘 10,000 (2026-12-25 사용자 요청) — 티어는 핸디 성적이라 승에는 안 쓴다
/** 티어 금액 — 배당과 상관없이 그대로 (2026-12-25 사용자 요청: 1.85 미만이면 내리던 규칙 뺌). WKBL은 표본이 작아 S도 10,000 */
export function krStake(r: { league: 'KBL' | 'WKBL'; tier: KrTier | null; win?: boolean }): number | null {
  return r.win ? KR_WIN_STAKE : !r.tier ? null : r.league === 'WKBL' ? Math.min(KR_STAKE[r.tier], 10000) : KR_STAKE[r.tier]
}
// 핸디 vs 정배 일반승 (2026-12-25 사용자 요청): 핸디 배당 × 핸디 확률 = 승 배당 × 승 확률이 되는 정배 승 배당 — 이 이상이면 승
//  확률 = 피나클 지금 확률 + (그 칸 과거 실제 − 과거 시장) × 경기 수/(경기 수 + 50). 승 기대수익 −2%(0.98/확률)와 1.30보다 낮은 배당은 안 됨
//  기준점이 피나클과 다르면 점수차 정규분포로 옮긴다 (σ = 과거 실제 점수차 KBL 12.2 · WKBL 11.0). 검증 `scripts/kr_win_vs_hcap_backtest.py`
const KR_PAST_K = 50
const KR_SD = { KBL: 12.2, WKBL: 11.0 }
export interface KrMarket { mu: number; pHome: number }   // 예상 홈 점수차 · 홈 승 확률
const cdf = (x: number): number => {   // Abramowitz-Stegun 26.2.17
  if (x < 0) return 1 - cdf(-x)
  const t = 1 / (1 + 0.2316419 * x)
  return 1 - 0.3989422804 * Math.exp(-x * x / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
}
const inv = (p: number) => { let a = -5, b = 5; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (cdf(m) < p) a = m; else b = m } return (a + b) / 2 }
/** 칸 하나의 티어·과거 성적 */
export const krRow = (league: 'KBL' | 'WKBL', bucket: number, fav: 'home' | 'away', tiers?: KrTiers): KrTierRow | null => tiers?.[`${league}|${tierBucket(league, bucket)}|${fav}`] ?? null
/** side 팀 핸디(line = 그 팀 기준, −3.5 마핸 · +3.5 플핸)와 견줄 정배(fav) 승 배당. hOdds 없으면 마진 5%인 보통 핸디 배당으로 본다 */
export function krWinOver(league: 'KBL' | 'WKBL', m: KrMarket, fav: 'home' | 'away', side: 'home' | 'away', line: number, row: KrTierRow | null, hOdds?: number | null): { hOdds: number; win: number } {
  const mu = side === 'home' ? m.mu : -m.mu, mkt = cdf((mu + line) / KR_SD[league])
  const o = hOdds && hOdds > 1 ? hOdds : 0.95 / mkt
  const edge = (w: number, n: number, p: number) => (n ? (w / n - p) * n / (n + KR_PAST_K) : 0)
  const ruled = krPick(league, Math.abs(line), fav).side === side
  const pc = mkt + (row ? edge(row.base_w, row.base_n, 0.5) * (ruled ? 1 : -1) : 0)
  const pw = (fav === 'home' ? m.pHome : 1 - m.pHome) + (row?.fav_n ? edge(row.fav_w, row.fav_n, row.fav_mkt) : 0)
  return { hOdds: o, win: Math.max(KR_MIN_WIN, Math.ceil(Math.max(0.98, o * pc) / pw * 100 - 1e-9) / 100) }
}
/** 이 기준점이면 룰이 어디에 얼마 — 사이트 기준점이 피나클과 다를 때 베팅슬립에서 (2026-12-25 사용자 요청) */
export function krAt(league: 'KBL' | 'WKBL', line: number, fav: 'home' | 'away', tiers: KrTiers) {
  const abs = Math.abs(line), bucket = Math.max(1.5, Number.isInteger(abs) ? abs + 0.5 : abs)
  const p = krPick(league, bucket, fav), row = krRow(league, bucket, fav, tiers)
  return { league, side: p.side, betLine: p.side === fav ? -bucket : bucket, bucket, row, tier: row?.tier ?? null }
}

export interface KrRule {
  league: 'KBL' | 'WKBL'
  tier: KrTier | null; row: KrTierRow | null
  side: 'home' | 'away'; win: boolean      // 추천 쪽 · 정배 일반승 추천이면 true
  hSide: 'home' | 'away'; betLine: number  // 핸디로 갈 때의 쪽·기준점
  bucket: number; fav: 'home' | 'away'; lineNow: number
  mk: KrMarket; winOver: number | null; favOdds: number | null   // 정배 승 배당이 winOver 이상이면 승 · 피나클 지금 정배 승 배당
  stars: 1 | 2; verdict: string; why: string
  src: 'Bet365' | '피나클'   // 기준점 출처
}

/** Bet365 KBL 승 배당은 마진이 7.7%라 그대로 견주면 승 추천이 줄어든다 → 피나클 KBL 평균 마진(4.2%)으로 맞춘 값 (DB kr_win_place와 같이) */
export const KR_ML_MARGIN = 1.0423

/** 룰 표 — bucket(.5) · 정배 쪽 → 거는 쪽·종류 */
export const KR_SWITCH = { KBL: { home: 4.5, away: 2.5 }, WKBL: { home: 4.5, away: 0 } }   // 정배 쪽별 마핸 상한 (0 = 늘 플핸)
export function krPick(league: 'KBL' | 'WKBL', bucket: number, fav: 'home' | 'away'): { side: 'home' | 'away'; strong?: boolean } {
  return { side: bucket <= KR_SWITCH[league][fav] ? fav : fav === 'home' ? 'away' : 'home' }
}

export function krRule(league: 'KBL' | 'WKBL', lines: OddsLine[] | undefined, odds?: OddsSnap[], startAt?: string, tiers?: KrTiers): KrRule | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const last = <T extends { fetched_at: string }>(a: T[]): T | undefined =>
    a.filter(x => Date.parse(x.fetched_at) < cut).reduce<T | undefined>((m, x) => (!m || Date.parse(x.fetched_at) >= Date.parse(m.fetched_at) ? x : m), undefined)
  const sp = last((lines ?? []).filter(l => l.market === 'spread' && l.line != null))
  const ml = last((odds ?? []).filter(o => Number(o.home_odds) > 1 && Number(o.away_odds) > 1))
  if (!sp) return null
  const line = Number(sp.line), h = ml ? Number(ml.home_odds) : null, a = ml ? Number(ml.away_odds) : null
  const fav = line < 0 ? 'home' : line > 0 ? 'away' : h != null && a != null && a < h ? 'away' : 'home'
  const abs = Math.abs(line), bucket = Math.max(1.5, Number.isInteger(abs) ? abs + 0.5 : abs)
  const p = krPick(league, bucket, fav)
  const row = krRow(league, bucket, fav, tiers)
  const pct = (w: number, n: number) => Math.round((w / n) * 100)
  const past = row ? `핸디 적중 ${pct(row.base_w + row.new_w, row.base_n + row.new_n)}% (과거 ${row.base_n}경기 + 이번 시즌 ${row.new_n}경기, 본전 ${row.be}%)${row.fav_n ? ` · 정배 승 ${pct(row.fav_w, row.fav_n)}% (과거 ${row.fav_n}경기)` : ''}` : '과거 성적 불러오는 중'
  const betLine = p.side === fav ? -bucket : bucket
  const ho = Number(sp.home_odds), ao = Number(sp.away_odds), sd = KR_SD[league]
  const mu = -line + sd * inv(ho > 1 && ao > 1 ? (1 / ho) / (1 / ho + 1 / ao) : 0.5)
  const mk = { mu, pHome: h != null && a != null ? (1 / h) / (1 / h + 1 / a) : cdf(mu / sd) }
  const winOver = row ? krWinOver(league, mk, fav, p.side, betLine, row).win : null, rawFav = fav === 'home' ? h : a
  const favOdds = rawFav != null && ml?.source === 'bet365' ? 1 / ((fav === 'home' ? mk.pHome : 1 - mk.pHome) * KR_ML_MARGIN) : rawFav
  const win = winOver != null && favOdds != null && favOdds >= winOver - 1e-9
  return {
    league, side: win ? fav : p.side, win, hSide: p.side, betLine, bucket, fav, lineNow: line, mk, winOver, favOdds, stars: p.strong ? 2 : 1, tier: row?.tier ?? null, row, src: sp.source === 'bet365' ? 'Bet365' : '피나클',
    verdict: win ? '정배 일반승' : p.side === fav ? '정배 마핸' : '역배 플핸',
    why: `${fav === 'home' ? '홈' : '원정'} 정배 ${bucket} 칸${bucket !== abs ? ` (지금 ${abs})` : ''} · ${past}`,
  }
}
