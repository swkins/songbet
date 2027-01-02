// KBL·WKBL·V리그 추천 V3 = 늘 홈 (2027-01-02 사용자 요청 — 홈 위주, 금액은 사용자가 배지를 보고 직접 정함: 등급·자동 금액 없음)
//  홈 배당 구간마다 과거 5시즌에 덜 잃은 쪽 하나 (일반승 vs 핸디, 숫자는 CLAUDE.md '국내 리그 추천 V3'). 별은 안 붙인다 — 시즌 하나씩 빼고 검증하면 별 높은 구간이 더 낫지 않았다
//  DB 모의베팅 kr_v3·vb_home(`supabase/home_rule_mock.sql`)이 같은 표 — 고치면 둘 다
import type { OddsLine, OddsSnap } from './odds'

export interface KrHome { league: 'KBL' | 'WKBL'; side: 'home'; win: boolean; betLine: number | null; lineNow: number | null; h: number | null; stars: 0; verdict: string; why: string; src: 'Bet365' | '피나클' }

/** 홈 배당 → 일반승이면 true, 핸디면 false */
export function krHomeWin(league: 'KBL' | 'WKBL', h: number): boolean {
  return league === 'KBL' ? h >= 1.30 && h < 1.50 : (h >= 1.30 && h < 1.50) || (h >= 1.75 && h < 2.70)
}

export function krHome(league: 'KBL' | 'WKBL', lines: OddsLine[] | undefined, odds?: OddsSnap[], startAt?: string): KrHome | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const last = <T extends { fetched_at: string }>(a: T[]): T | undefined =>
    a.filter(x => Date.parse(x.fetched_at) < cut).reduce<T | undefined>((m, x) => (!m || Date.parse(x.fetched_at) >= Date.parse(m.fetched_at) ? x : m), undefined)
  const sp = last((lines ?? []).filter(l => l.market === 'spread' && l.line != null))
  const ml = last((odds ?? []).filter(o => Number(o.home_odds) > 1 && Number(o.away_odds) > 1))
  if (!sp && !ml) return null
  const line = sp ? Number(sp.line) : null, h = ml ? Number(ml.home_odds) : null
  // 기준점 0이면 핸디가 곧 일반승
  const win = line === 0 || (h != null && krHomeWin(league, h))
  // 정수는 0.5 올린 칸, 최소 1.5
  const abs = line == null ? null : Math.max(1.5, Number.isInteger(line) ? Math.abs(line) + 0.5 : Math.abs(line))
  const betLine = win || abs == null ? null : line! < 0 ? -abs : abs
  return {
    league, side: 'home', win, betLine, lineNow: line, h, stars: 0, src: (sp ?? ml)!.source === 'bet365' ? 'Bet365' : '피나클',
    verdict: win ? '홈 일반승' : betLine == null ? '홈 핸디 (기준점 아직 없음)' : betLine < 0 ? '홈 마핸' : '홈 플핸',
    why: `${h != null ? `홈 배당 ${h.toFixed(2)}` : '승 배당 아직 없음'}${line != null ? ` · 기준점 홈 ${line > 0 ? '+' : ''}${line}` : ''} — 이 구간은 과거에 ${win ? '일반승' : '핸디'} 쪽이 덜 잃음`,
  }
}
