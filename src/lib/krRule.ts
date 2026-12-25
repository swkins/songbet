import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { OddsLine, OddsSnap } from './odds'

// KBL·WKBL 고정 룰 (2026-12-25 사용자 요청 — 배당 흐름은 참고만, 패스 없이 기준점 × 홈정배/원정정배마다 한 가지)
//  기준점 = 피나클 시작 전 마지막 핸디. 정수는 0.5 올린 칸으로 본다 (3 → 3.5, 거는 기준점도 3.5).
//  KBL : 2.5까지 원정(1.5 플핸 자리는 생역배) · 3.5·4.5 홈 핸디 · 5.5 원정 +5.5 / 원정 승 · 6.5↑ 역배 플핸
//  WKBL: 1.5 홈 승 · 2.5 홈 −2.5/홈 승 · 3.5 정배 승 · 4.5 홈 핸디 · 5.5 홈 승/홈 +5.5 · 6.5 정배 승 · 7.5~8.5 홈 마핸/원정 승 · 9.5~10.5 홈 핸디 · 11.5↑ 역배 플핸 (홈정배/원정정배)
//  근거: 과거 KBL 5시즌 1,350경기 · WKBL 4시즌 379경기 (승패 배당으로 추정한 기준점, 핸디 1.90 가정). `scripts/kr_rule_backtest.py`, 숫자는 CLAUDE.md
//  DB 모의베팅 kr_rule_kbl·kr_rule_wkbl2(`supabase/kr_rule_mock.sql`)이 같은 표 — 고치면 둘 다.

// KBL·WKBL 구간 티어·금액 (2026-12-25 사용자 요청 — 패스 없이 금액으로 조절: S 15,000 · A 10,000 · B 7,000 · C·위험(9.5↑) 5,000)
//  티어·성적은 Supabase kr_tiers — 결과가 채점되면 성적만 과거에 더해 쌓이고(매시 58분) 티어는 시즌 끝나고 사용자가 직접 바꾼다 (`supabase/kr_tiers.sql`)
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
/** 이 기준점이면 룰이 어디에 얼마 — 사이트 기준점이 피나클과 다를 때 베팅슬립에서 (2026-12-25 사용자 요청) */
export function krAt(league: 'KBL' | 'WKBL', line: number, fav: 'home' | 'away', tiers: KrTiers) {
  const abs = Math.abs(line), bucket = Math.max(1.5, Number.isInteger(abs) ? abs + 0.5 : abs)
  const p = krPick(league, bucket, fav), row = tiers[`${league}|${tierBucket(league, bucket)}|${fav}`] ?? null
  return { league, side: p.side, win: p.win, betLine: p.win ? null : p.side === fav ? -bucket : bucket, bucket, tier: row?.tier ?? null }
}

export interface KrRule {
  league: 'KBL' | 'WKBL'
  tier: KrTier | null; row: KrTierRow | null
  side: 'home' | 'away'; win: boolean; betLine: number | null
  bucket: number; fav: 'home' | 'away'; lineNow: number; favMl: number | null
  hcOdds: [number, number] | null   // 피나클 지금 핸디 배당 [홈, 원정]
  stars: 1 | 2; verdict: string; why: string
}

/** 룰 표 — bucket(.5) · 정배 쪽 → 거는 쪽·종류 */
export function krPick(league: 'KBL' | 'WKBL', bucket: number, fav: 'home' | 'away'): { side: 'home' | 'away'; win: boolean; past: string; strong?: boolean } {
  const homeFav = fav === 'home', dog = homeFav ? 'away' as const : 'home' as const
  if (league === 'KBL') {
    if (bucket <= 1.5) return homeFav ? { side: 'away', win: true, past: '과거 약 −2.5% (약함)' } : { side: 'away', win: false, past: '과거 약 +3%' }
    if (bucket <= 2.5) return homeFav ? { side: 'away', win: false, past: '과거 약 −3.5% (약함)' } : { side: 'away', win: false, past: '과거 약 −0.5%' }
    if (bucket <= 4.5) return { side: 'home', win: false, past: homeFav ? '과거 54% · 약 +3~4%' : '과거 55~58% · 약 +5~10%', strong: true }
    if (bucket <= 5.5) return homeFav ? { side: 'away', win: false, past: '과거 59% · 약 +11%', strong: true } : { side: 'away', win: true, past: '과거 75% · 약 +6%' }
    return { side: dog, win: false, past: bucket <= 6.5 ? '과거 약 +6% 이상' : '본전 근처 (소액)' }
  }
  // WKBL (2026-12-25 사용자 요청 — 조건 없이 과거 성적만으로 칸마다 가장 나은 쪽)
  const w = (side: 'home' | 'away', win = false) => ({ side, win, past: '과거 성적 불러오는 중' })
  if (bucket <= 1.5) return w('home', true)
  if (bucket <= 2.5) return homeFav ? w('home') : w('home', true)
  if (bucket <= 3.5) return w(fav, true)
  if (bucket <= 4.5) return w('home')
  if (bucket <= 5.5) return homeFav ? w('home', true) : w('home')
  if (bucket <= 6.5) return w(fav, true)
  if (bucket <= 8.5) return homeFav ? w('home') : w('away', true)
  if (bucket <= 10.5) return w('home')
  return w(dog)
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
  const favMl = fav === 'home' ? h : a
  const p = krPick(league, bucket, fav)
  const row = tiers?.[`${league}|${tierBucket(league, bucket)}|${fav}`] ?? null
  const pct = (w: number, n: number) => Math.round((w / n) * 100)
  const past = row ? `적중 ${pct(row.base_w + row.new_w, row.base_n + row.new_n)}% (과거 ${row.base_n}경기 + 이번 시즌 ${row.new_n}경기, 본전 ${row.be}%)` : p.past
  const betLine = p.win ? null : p.side === fav ? -bucket : bucket
  return {
    league, side: p.side, win: p.win, betLine, bucket, fav, lineNow: line, favMl, hcOdds: Number(sp.home_odds) > 1 && Number(sp.away_odds) > 1 ? [Number(sp.home_odds), Number(sp.away_odds)] : null, stars: p.strong ? 2 : 1, tier: row?.tier ?? null, row,
    verdict: p.win ? (p.side === fav ? '정배 승' : '생역배') : p.side === fav ? '정배 마핸' : '역배 플핸',
    why: `${fav === 'home' ? '홈' : '원정'} 정배 ${bucket} 칸${bucket !== abs ? ` (지금 ${abs})` : ''} · ${past}`,
  }
}

// ── 배당 가치 비교 (2026-12-25 사용자 요청 — 슬립 핸디 버튼 옆에 사이트 배당을 적으면 가장 가치 있는 것) ──
//  가치 = 피나클 지금 핸디 배당(마진 뺀 확률)으로 본 적중 확률 × 사이트 배당. 100% = 본전.
//  기준점이 다르면 점수차 정규분포로 옮긴다 — σ는 과거 실제 점수차(추정 기준점 대비) KBL 12.2 · WKBL 11.0
const KR_SD = { KBL: 12, WKBL: 11 }
/** 룰의 반대쪽 가치가 이만큼(%p) 이상 높으면 배당 쪽으로 — 티어가 높을수록 안 뒤집음 (과거 적중률을 경기 수만큼 깎은 추정, 검증 전) */
export const KR_FLIP: Record<KrTier, number> = { S: 10, A: 8, B: 5, C: 2, X: 2 }
const cdf = (x: number) => {   // 표준정규 누적 (Abramowitz-Stegun 26.2.17)
  const t = 1 / (1 + 0.2316419 * Math.abs(x)), d = 0.3989422804 * Math.exp(-x * x / 2)
  const q = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))))
  return x >= 0 ? 1 - q : q
}
/** 홈 핸디 homeLine(.5)이 적중할 확률 */
export function krHomeCover(r: KrRule, homeLine: number): number | null {
  if (!r.hcOdds) return null
  const [h, a] = r.hcOdds, q = (1 / h) / (1 / h + 1 / a), sd = KR_SD[r.league], L = r.lineNow, half = Number.isInteger(L) ? 0.5 : 0
  // 기준점 L에서 (적특 뺀) 홈 적중이 q가 되는 평균 점수차 찾기
  const at = (mu: number) => { const w = 1 - cdf((-L + half - mu) / sd), l = cdf((-L - half - mu) / sd); return w / (w + l) }
  let lo = -60, hi = 60
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (at(m) < q) lo = m; else hi = m }
  return 1 - cdf((-homeLine - (lo + hi) / 2) / sd)
}
export interface KrVal { side: 'home' | 'away'; line: number; odds: number; prob: number; value: number }   // line = 그 팀 기준 (마핸 −)
/** 적은 배당들 → 가치 순, 룰·티어까지 본 결론 */
export function krBestValue(r: KrRule, entries: { side: 'home' | 'away'; line: number; odds: number }[]): { vals: KrVal[]; best: KrVal; pick: KrVal; why: string } | null {
  const vals = entries.map(e => { const c = krHomeCover(r, e.side === 'home' ? e.line : -e.line); const prob = c == null ? 0 : e.side === 'home' ? c : 1 - c; return { ...e, prob, value: prob * e.odds * 100 } })
    .filter(v => v.prob > 0).sort((a, b) => b.value - a.value)
  if (!vals.length) return null
  const best = vals[0]
  if (r.win || !r.tier) return { vals, best, pick: best, why: r.win ? '룰의 픽은 핸디가 아니라 승이라, 핸디끼리만 비교' : '' }
  const mine = vals.find(v => v.side === r.side)
  if (!mine) return { vals, best, pick: best, why: '룰 쪽 배당을 적으면 룰까지 같이 비교' }
  if (mine === best) return { vals, best, pick: best, why: '룰과 배당이 같은 쪽' }
  const gap = best.value - mine.value, need = KR_FLIP[r.tier]
  return gap >= need ? { vals, best, pick: best, why: `배당 쪽이 ${gap.toFixed(1)}%p 좋아 룰을 뒤집음 (${KR_TIER_KO[r.tier]} 기준 ${need}%p)` }
    : { vals, best, pick: mine, why: `배당은 반대쪽이 ${gap.toFixed(1)}%p 좋지만 ${KR_TIER_KO[r.tier]} 기준 ${need}%p 미만 → 룰대로` }
}
