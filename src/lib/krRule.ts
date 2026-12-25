import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { OddsLine, OddsSnap } from './odds'

// KBL·WKBL 고정 룰 (2026-12-25 사용자 요청 — 배당 흐름은 참고만, 패스 없이 기준점 × 홈정배/원정정배마다 한 가지)
//  기준점 = 피나클 시작 전 마지막 핸디. 정수는 0.5 올린 칸으로 본다 (3 → 3.5, 거는 기준점도 3.5).
//  추천은 언제나 핸디 (2026-12-25 사용자 요청). 승은 '배당이 이 이상이면 같은 팀 핸디보다 낫다'는 기준만 같이 보여 준다 (krWinOver)
//  KBL : 2.5까지 원정 핸디 · 3.5·4.5 홈 핸디 · 5.5 원정 +5.5 / 원정 −5.5 · 6.5↑ 역배 플핸
//  WKBL: 1.5 홈 핸디 · 2.5 원정 핸디 · 3.5 정배 마핸 · 4.5·5.5 홈 핸디 · 6.5 원정 핸디 · 7.5~8.5 정배 마핸 · 9.5~10.5 홈 핸디 · 11.5↑ 역배 플핸
//  근거: 과거 KBL 5시즌 1,350경기 · WKBL 5시즌 479경기 (승패 배당으로 추정한 기준점, 핸디 1.90 가정). `scripts/kr_rule_backtest.py`, 숫자는 CLAUDE.md
//  DB 모의베팅 kr_rule_kbl2·kr_rule_wkbl4(`supabase/kr_rule_mock.sql`)이 같은 표 — 고치면 둘 다.

// KBL·WKBL 구간 티어·금액 (2026-12-25 사용자 요청 — 패스 없이 금액으로 조절: S 15,000 · A 10,000 · B 7,000 · C·위험(9.5↑) 5,000)
//  티어·성적은 Supabase kr_tiers — 결과가 채점되면 성적만 과거에 더해 쌓이고(매시 58분) 티어는 시즌 끝나고 사용자가 직접 바꾼다 (`supabase/kr_tiers.sql`)
export const KR_MIN_WIN = 1.30
export type KrTier = 'S' | 'A' | 'B' | 'C' | 'X'
export const KR_STAKE: Record<KrTier, number> = { S: 15000, A: 10000, B: 7000, C: 5000, X: 5000 }
export const KR_TIER_KO: Record<KrTier, string> = { S: 'S', A: 'A', B: 'B', C: 'C', X: '위험' }
export interface KrTierRow { league: string; bucket: number; fav: string; base_n: number; base_w: number; be: number; tier: KrTier; new_n: number; new_w: number }
export type KrTiers = Record<string, KrTierRow>
const tierBucket = (league: string, b: number) => (league === 'WKBL' && b > 10.5 ? 11.5 : b > 8.5 ? 9.5 : b > 6.5 ? 7.5 : b)
export async function loadKrTiers(): Promise<KrTiers> {
  const { data, error } = await supabase.from('kr_tiers').select('league,bucket,fav,base_n,base_w,be,tier,new_n,new_w')
  if (error) throw error
  return Object.fromEntries((data ?? []).map(r => [`${r.league}|${Number(r.bucket)}|${r.fav}`, { ...r, bucket: Number(r.bucket), be: Number(r.be) } as KrTierRow]))
}
/** 5분마다 다시 받는 티어 표 */
export function useKrTiers(): KrTiers {
  const [m, setM] = useState<KrTiers>({})
  useEffect(() => { let off = false; const f = () => loadKrTiers().then(x => { if (!off) setM(x) }).catch(() => {}); f(); const t = setInterval(f, 300e3); return () => { off = true; clearInterval(t) } }, [])
  return m
}
/** 티어 금액 — 배당과 상관없이 그대로 (2026-12-25 사용자 요청: 1.85 미만이면 내리던 규칙 뺌). WKBL은 표본이 작아 S도 10,000 */
export function krStake(r: { league: 'KBL' | 'WKBL'; tier: KrTier | null }): number | null {
  return !r.tier ? null : r.league === 'WKBL' ? Math.min(KR_STAKE[r.tier], 10000) : KR_STAKE[r.tier]
}
// 핸디 vs 승 (2026-12-25 사용자 요청): 핸디 배당 × 핸디 적중 확률 = 승 배당 × 승 확률이 되는 승 배당 — 이 이상이면 승이 낫다
//  확률은 피나클 지금 배당(마진 뺀 값). 기준점이 피나클과 다르면 점수차 정규분포로 옮긴다 (σ = 과거 실제 점수차 KBL 12.2 · WKBL 11.0)
const KR_SD = { KBL: 12.2, WKBL: 11.0 }
export interface KrMarket { mu: number; pHome: number }   // 예상 홈 점수차 · 홈 승 확률
const cdf = (x: number): number => {   // Abramowitz-Stegun 26.2.17
  if (x < 0) return 1 - cdf(-x)
  const t = 1 / (1 + 0.2316419 * x)
  return 1 - 0.3989422804 * Math.exp(-x * x / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
}
const inv = (p: number) => { let a = -5, b = 5; for (let i = 0; i < 40; i++) { const m = (a + b) / 2; if (cdf(m) < p) a = m; else b = m } return (a + b) / 2 }
/** side 팀 핸디(line = 그 팀 기준, −3.5 마핸 · +3.5 플핸)와 견줄 승 배당. hOdds 없으면 마진 5%인 보통 핸디 배당으로 본다 */
export function krWinOver(league: 'KBL' | 'WKBL', m: KrMarket, side: 'home' | 'away', line: number, hOdds?: number | null): { hOdds: number; win: number } {
  const mu = side === 'home' ? m.mu : -m.mu, pw = side === 'home' ? m.pHome : 1 - m.pHome
  const pc = cdf((mu + line) / KR_SD[league]), o = hOdds && hOdds > 1 ? hOdds : 0.95 / pc
  return { hOdds: o, win: Math.max(KR_MIN_WIN, Math.ceil(o * pc / pw * 100 - 1e-9) / 100) }
}
/** 이 기준점이면 룰이 어디에 얼마 — 사이트 기준점이 피나클과 다를 때 베팅슬립에서 (2026-12-25 사용자 요청) */
export function krAt(league: 'KBL' | 'WKBL', line: number, fav: 'home' | 'away', tiers: KrTiers) {
  const abs = Math.abs(line), bucket = Math.max(1.5, Number.isInteger(abs) ? abs + 0.5 : abs)
  const p = krPick(league, bucket, fav), row = tiers[`${league}|${tierBucket(league, bucket)}|${fav}`] ?? null
  return { league, side: p.side, betLine: p.side === fav ? -bucket : bucket, bucket, tier: row?.tier ?? null }
}

export interface KrRule {
  league: 'KBL' | 'WKBL'
  tier: KrTier | null; row: KrTierRow | null
  side: 'home' | 'away'; betLine: number
  bucket: number; fav: 'home' | 'away'; lineNow: number
  mk: KrMarket; winOver: number | null   // 마핸 추천일 때만: 승 배당이 이 이상이면 핸디보다 승 (플핸은 그냥 플핸 — 2026-12-25 사용자 요청)
  stars: 1 | 2; verdict: string; why: string
}

/** 룰 표 — bucket(.5) · 정배 쪽 → 거는 쪽·종류 */
export function krPick(league: 'KBL' | 'WKBL', bucket: number, fav: 'home' | 'away'): { side: 'home' | 'away'; strong?: boolean } {
  const dog = fav === 'home' ? 'away' as const : 'home' as const
  if (league === 'KBL') {
    if (bucket <= 2.5) return { side: 'away' }
    if (bucket <= 4.5) return { side: 'home', strong: true }
    if (bucket <= 5.5) return { side: 'away', strong: fav === 'home' }
    return { side: dog }
  }
  if (bucket <= 1.5) return { side: 'home' }
  if (bucket <= 2.5) return { side: 'away' }
  if (bucket <= 3.5) return { side: fav }
  if (bucket <= 5.5) return { side: 'home' }
  if (bucket <= 6.5) return { side: 'away' }
  if (bucket <= 8.5) return { side: fav }
  if (bucket <= 10.5) return { side: 'home' }
  return { side: dog, strong: fav === 'home' }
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
  const row = tiers?.[`${league}|${tierBucket(league, bucket)}|${fav}`] ?? null
  const pct = (w: number, n: number) => Math.round((w / n) * 100)
  const past = row ? `적중 ${pct(row.base_w + row.new_w, row.base_n + row.new_n)}% (과거 ${row.base_n}경기 + 이번 시즌 ${row.new_n}경기, 본전 ${row.be}%)` : '과거 성적 불러오는 중'
  const betLine = p.side === fav ? -bucket : bucket
  const ho = Number(sp.home_odds), ao = Number(sp.away_odds), sd = KR_SD[league]
  const mu = -line + sd * inv(ho > 1 && ao > 1 ? (1 / ho) / (1 / ho + 1 / ao) : 0.5)
  const mk = { mu, pHome: h != null && a != null ? (1 / h) / (1 / h + 1 / a) : cdf(mu / sd) }
  return {
    league, side: p.side, betLine, bucket, fav, lineNow: line, mk, winOver: betLine < 0 ? krWinOver(league, mk, p.side, betLine).win : null, stars: p.strong ? 2 : 1, tier: row?.tier ?? null, row,
    verdict: p.side === fav ? '정배 마핸' : '역배 플핸',
    why: `${fav === 'home' ? '홈' : '원정'} 정배 ${bucket} 칸${bucket !== abs ? ` (지금 ${abs})` : ''} · ${past}`,
  }
}
