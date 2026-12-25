import type { OddsLine, OddsSnap } from './odds'

// KBL·WKBL 고정 룰 (2026-12-25 사용자 요청 — 배당 흐름은 참고만, 패스 없이 기준점 × 홈정배/원정정배마다 한 가지)
//  기준점 = 피나클 시작 전 마지막 핸디. 정수는 0.5 올린 칸으로 본다 (3 → 3.5, 거는 기준점도 3.5).
//  KBL : 2.5까지 원정(1.5 플핸 자리는 생역배) · 3.5·4.5 홈 핸디 · 5.5 원정 +5.5 / 원정 승 · 6.5↑ 역배 플핸
//  WKBL: 2.5까지 홈 승 · 3.5·4.5 홈 핸디 · 5.5 홈정배 홈 승 / 홈역배 홈 +5.5 · 6.5↑ 정배 승 (정배 배당 1.30 미만이면 역배 플핸)
//  근거: 과거 KBL 5시즌 1,350경기 · WKBL 4시즌 379경기 (승패 배당으로 추정한 기준점, 핸디 1.90 가정). `scripts/kr_rule_backtest.py`, 숫자는 CLAUDE.md
//  DB 모의베팅 kr_rule_kbl·kr_rule_wkbl(`supabase/kr_rule_mock.sql`)이 같은 표 — 고치면 둘 다.
export const KR_MIN_WIN = 1.30
export interface KrRule {
  side: 'home' | 'away'; win: boolean; betLine: number | null
  bucket: number; fav: 'home' | 'away'; lineNow: number; favMl: number | null
  stars: 1 | 2; verdict: string; why: string
}

/** 룰 표 — bucket(.5) · 정배 쪽 · 정배 승 배당 → 거는 쪽·종류 */
export function krPick(league: 'KBL' | 'WKBL', bucket: number, fav: 'home' | 'away', favMl: number | null): { side: 'home' | 'away'; win: boolean; past: string; strong?: boolean } {
  const homeFav = fav === 'home', dog = homeFav ? 'away' as const : 'home' as const
  if (league === 'KBL') {
    if (bucket <= 1.5) return homeFav ? { side: 'away', win: true, past: '과거 약 −2.5% (약함)' } : { side: 'away', win: false, past: '과거 약 +3%' }
    if (bucket <= 2.5) return homeFav ? { side: 'away', win: false, past: '과거 약 −3.5% (약함)' } : { side: 'away', win: false, past: '과거 약 −0.5%' }
    if (bucket <= 4.5) return { side: 'home', win: false, past: homeFav ? '과거 54% · 약 +3~4%' : '과거 55~58% · 약 +5~10%', strong: true }
    if (bucket <= 5.5) return homeFav ? { side: 'away', win: false, past: '과거 59% · 약 +11%', strong: true } : { side: 'away', win: true, past: '과거 75% · 약 +6%' }
    return { side: dog, win: false, past: bucket <= 6.5 ? '과거 약 +6% 이상' : '본전 근처 (소액)' }
  }
  if (bucket <= 2.5) return { side: 'home', win: true, past: '과거 61% · 약 +16% (74경기)' }
  if (bucket <= 4.5) return { side: 'home', win: false, past: '과거 57% (58경기)' }
  if (bucket <= 5.5) return homeFav ? { side: 'home', win: true, past: '과거 85% (27경기)' } : { side: 'home', win: false, past: '과거 약 62% (19경기)' }
  if (favMl != null ? favMl >= KR_MIN_WIN : bucket <= 7.5) return { side: fav, win: true, past: '과거 약 80%' }
  return { side: dog, win: false, past: `정배 승 ${KR_MIN_WIN.toFixed(2)} 미만 → 플핸 (소액)` }
}

export function krRule(league: 'KBL' | 'WKBL', lines: OddsLine[] | undefined, odds?: OddsSnap[], startAt?: string): KrRule | null {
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
  const p = krPick(league, bucket, fav, favMl)
  const betLine = p.win ? null : p.side === fav ? -bucket : bucket
  return {
    side: p.side, win: p.win, betLine, bucket, fav, lineNow: line, favMl, stars: p.strong ? 2 : 1,
    verdict: p.win ? (p.side === fav ? '정배 승' : '생역배') : p.side === fav ? '정배 마핸' : '역배 플핸',
    why: `${fav === 'home' ? '홈' : '원정'} 정배 ${bucket} 칸${bucket !== abs ? ` (지금 ${abs})` : ''} · ${p.past}`,
  }
}
