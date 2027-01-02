import type { OddsLine, OddsSnap } from './odds'
import { isMain } from './b365Open'

// CBA 룰 V2 (2027-01-02 사용자 승인): 배당이 움직인 방향·크기로 홈/원정 핸디를 고른다. 패스 없음, 5,000원 고정.
//  움직임 = Bet365(365Scores) 처음 → 지금 홈 승률(마진 뺀 비례), 거는 기준점 = Bet365 지금 (없는 경기만 피나클, 정수는 .5 올린 칸).
//  ① 과열 8~12%p → 원정 · ② 과열 12%p↑ → 홈 (홈 마핸 9점 이상이면 원정) · ③ 처음부터 원정정배인데 원정 쪽 5%p↑ 더 움직임 → 원정 · ④ 그 밖 → 홈
//  근거 scripts/cba_flow_backtest.py·cba_rule_search.py (실제 마감 기준점 752경기 2025-01~, 1.90 가정, 본전 52.6%): ① 45/73 61.6% · ② 홈 42/74 56.8%·원정 15/23 65.2% · ③ 29/47 61.7% · 전체 57.8% (예전 룰 55.1%)
//  ⑤ 홈 추천이 +4.5 이하 작은 플핸이면 홈 일반승(생역배) (2027-01-02 사용자 요청): 85경기 승 +18.8% ≈ 플핸 +18.5%, 옛 5시즌 홈 역배 승 1.85~2.8배 294경기 +14.7%. 원정은 작은 플핸도 그대로 플핸 (원정 역배 승은 옛 5시즌 -14~-27%). scripts/cba_dog_ml_backtest.py
//  DB 모의베팅 cba_v3 (지금 추천)·cba_v2 (⑤ 없이 핸디만) (supabase/cba_v2.sql)가 같은 식 — 고치면 같이. 예전 룰(8%p↑ 전부 원정) = cba_rule로 계속 비교.
export const CBA_HEAT = 0.08, CBA_HOT = 0.12, CBA_DROP = 0.05, CBA_BIG = 9, CBA_WIN_MAX = 4.5
export const CBA_STAKE = 5000
export interface CbaRule {
  side: 'home' | 'away'; betLine: number | null; lineNow: number | null; lineSrc: string   // 기준점이 아직 없으면 null
  heat: boolean; drop: boolean; move: number                                              // 홈 과열 · 원정 배당 하락(원정으로) · 홈 승률 변화 %p
  open: [number, number]; now: [number, number]; at: string
  win: boolean                                                             // 작은 홈 플핸 → 홈 일반승 (betLine은 비교용 플핸)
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
  const sp = last((lines ?? []).filter(l => l.market === 'spread' && isMain(l.source) && l.line != null))
  const lineNow = sp ? Number(sp.line) : null
  // 홈 마핸 9점 이상인가 — 기준점이 아직 없으면 홈 승률 77%(= 기준점 약 -9)로 본다
  const big = lineNow != null ? lineNow <= -CBA_BIG : p(...now) >= 0.77
  const hot = d >= CBA_HOT - 1e-9, drop = p(...open) < 0.5 && d <= -CBA_DROP + 1e-9
  const side = (heat && (!hot || big)) || drop ? 'away' as const : 'home' as const
  const lineSrc = sp?.source === 'pinnacle' ? '피나클' : 'Bet365'
  let betLine: number | null = null
  if (lineNow != null) {
    const abs = Math.abs(lineNow), bk = Number.isInteger(abs) ? abs + 0.5 : abs   // KBL 룰과 같이 정수는 .5 올림 (적특 없음)
    const favHome = lineNow < 0 || (lineNow === 0 && now[0] <= now[1])
    betLine = (side === 'home') === favHome ? -bk : bk
  }
  const win = side === 'home' && betLine != null && betLine > 0 && betLine <= CBA_WIN_MAX
  return {
    side, win, betLine, lineNow, lineSrc, heat, drop, move, open, now, at: b.fetched_at, stars: 1,
    verdict: win ? `${hot ? '홈 과열 12%p↑ · ' : ''}작은 플핸(+${betLine}) → 홈 일반승` : drop ? '원정정배 + 원정 배당 하락 → 원정 핸디' : !heat ? '홈 핸디' : !hot ? '홈 과열 8~12%p → 원정 핸디' : big ? '홈 과열 12%p↑ · 큰 마핸 → 원정 핸디' : '홈 과열 12%p↑ → 홈 핸디',
    why: `Bet365 홈 승 ${open[0].toFixed(2)} → ${now[0].toFixed(2)} · 홈 승률 ${move > 0 ? '+' : ''}${move}%p`,
  }
}
