import type { OddsLine, OddsSnap } from './odds'
import { isMain } from './b365Open'

// CBA 룰 (2026-12-25 사용자 요청): 배당이 홈으로 심하게 움직인 경기를 잡는 것이 핵심
//  Bet365(365Scores) 처음 → 지금 홈 승률(마진 뺀 비례)이 8%p 이상 오르면 과열 → 원정 핸디, 그 밖은 홈 핸디. 패스 없음, 5,000원 고정.
//  움직임 = Bet365 (피나클은 시작 24시간 전부터만 받아 처음 배당이 없고, 과거 검증도 Bet365), 거는 기준점 = Bet365 지금 (2026-12-30 사용자 요청 — 없는 경기만 피나클, 정수는 .5 올린 칸).
//  근거: 365Scores 처음·마감 배당 791경기 (2024-12~2026-05 + 2026-12-07~), 기준점은 승패 배당으로 추정, 마감에 1.90 가정 (본전 52.6%):
//   과열 → 원정 92/163 56.4% · 그 밖 → 홈 347/628 55.3% · 합쳐 +5.5% (늘 홈 +0.4%). 홈 쪽 8~13%p 원정 63% · 13%p↑ 49%, 홈 쪽 3~8%p는 홈 53%로 본전.
//  DB 모의베팅 cba_rule (supabase/cba_rule.sql)이 같은 식 — 고치면 둘 다.
export const CBA_HEAT = 0.08
export const CBA_STAKE = 5000
export interface CbaRule {
  side: 'home' | 'away'; betLine: number | null; lineNow: number | null; lineSrc: string   // 기준점이 아직 없으면 null
  heat: boolean; move: number                                              // 과열(원정으로) · 홈 승률 변화 %p
  open: [number, number]; now: [number, number]; at: string
  stars: 1; verdict: string; why: string
}
export function cbaRule(lines: OddsLine[] | undefined, odds: OddsSnap[] | undefined, startAt?: string): CbaRule | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const last = <T extends { fetched_at: string }>(a: T[]) => a.filter(x => Date.parse(x.fetched_at) < cut)
    .reduce<T | undefined>((m, x) => (!m || Date.parse(x.fetched_at) >= Date.parse(m.fetched_at) ? x : m), undefined)
  const ok = (odds ?? []).filter(o => Number(o.home_odds) > 1 && Number(o.away_odds) > 1)
  // Bet365 기준점이 있는 경기는 뷰 main_odds(source 'bet365', 맨 앞 b365 줄 = 처음 배당)로 바뀌어 온다, 없으면 원본('365-bet365')
  const op = ok.find(o => o.source === 'bet365' && o.b365), nowB = last(ok.filter(o => o.source === 'bet365' && !o.b365))
  const b = op && nowB ? { ...nowB, open_home: op.home_odds, open_away: op.away_odds }
    : last(ok.filter(o => o.source === '365-bet365' && Number(o.open_home) > 1 && Number(o.open_away) > 1))
  if (!b) return null
  const p = (h: number, a: number) => (1 / h) / (1 / h + 1 / a)
  const open: [number, number] = [Number(b.open_home), Number(b.open_away)], now: [number, number] = [Number(b.home_odds), Number(b.away_odds)]
  const d = p(...now) - p(...open), heat = d >= CBA_HEAT - 1e-9, move = Math.round(d * 1000) / 10
  const side = heat ? 'away' as const : 'home' as const
  const sp = last((lines ?? []).filter(l => l.market === 'spread' && isMain(l.source) && l.line != null))
  const lineNow = sp ? Number(sp.line) : null
  const lineSrc = sp?.source === 'pinnacle' ? '피나클' : 'Bet365'
  let betLine: number | null = null
  if (lineNow != null) {
    const abs = Math.abs(lineNow), bk = Number.isInteger(abs) ? abs + 0.5 : abs   // KBL 룰과 같이 정수는 .5 올림 (적특 없음)
    const favHome = lineNow < 0 || (lineNow === 0 && now[0] <= now[1])
    betLine = (side === 'home') === favHome ? -bk : bk
  }
  return {
    side, betLine, lineNow, lineSrc, heat, move, open, now, at: b.fetched_at, stars: 1,
    verdict: heat ? '홈 과열 → 원정 핸디' : '홈 핸디',
    why: `Bet365 홈 승 ${open[0].toFixed(2)} → ${now[0].toFixed(2)} · 홈 승률 ${move > 0 ? '+' : ''}${move}%p (기준 +${CBA_HEAT * 100}%p)`,
  }
}
