// KBL 추천 V5 = 배당 흐름 → 역배 → 낮은 기준점은 원정 쪽 (2027-01-02 사용자 요청, 아래 kblMix). 별 없음, DB 모의베팅 kr_v5(supabase/kr_mix_mock.sql)가 같은 계산
//  ① 기준점이 처음보다 1점↑ 움직임 → 움직인 쪽 핸디 ② 승 배당이 처음보다 승률 2%p↑ 움직임 → 배당 떨어진 쪽 핸디 (역배 쪽이면 약함)
//  ③ 그대로 & 기준점 3.5↑ → 역배 플핸 ④ 그대로 & 2.5↓ → 원정정배면 원정 마핸, 홈정배면 패스
// WKBL 추천 V4 (KBL은 V5로 바뀌기 전 것 — 모의베팅 kr_v4로 비교) = 기준점 전환점 (2027-01-02 사용자 요청): 낮은 기준점은 정배 마핸, 높은 기준점은 역배 플핸 — 홈정배/원정정배 따로
//  ★★★ = 그 구간 과거 적중이 본전(52.6%, 배당 1.90 가정) 이상, ★ = 본전 미만이지만 한쪽은 골라야 하는 구간
//  배당 흐름 (같은 날 사용자 요청): 처음 → 지금 승률(마진 뺌)이 2%p↑ 움직였을 때 추천 쪽이면 ★+1 · 반대쪽이면 ★−1(최소 ★1) → ★4~★1. 추천 팀은 안 바뀐다
//  근거 scripts/kr_line_backtest.py. 별은 과거 성적 표시일 뿐 — 시즌 하나씩 빼고 검증하면 ★★★이 ★보다 낫지 않았다
//  DB 모의베팅 kr_v4(supabase/kr_line_mock.sql)가 같은 표 — 고치면 둘 다
import type { OddsLine, OddsSnap } from './odds'

type Lg = 'KBL' | 'WKBL'
type Fav = 'home' | 'away'
/** 이 기준점까지 정배 마핸, 그 위는 역배 플핸 */
export const KR_LINE_SWITCH: Record<Lg, Record<Fav, number>> = { KBL: { home: 4.5, away: 2.5 }, WKBL: { home: 7.5, away: 4.5 } }
/** 구간 시작 기준점 → [별, 적중, 경기] (추천한 쪽 기준, 7.5 = 7.5~8.5 (WKBL 홈정배는 여기서 플핸으로 바뀌어 나눔) · 9.5 = 9.5~11.5 · 12.5 = 12.5↑) */
const CELLS: Record<Lg, Record<Fav, [number, 1 | 3, number, number][]>> = {
  KBL: {
    home: [[1.5, 1, 88, 173], [2.5, 1, 49, 104], [3.5, 3, 61, 113], [4.5, 3, 65, 119], [5.5, 3, 75, 129], [6.5, 3, 46, 84], [7.5, 1, 48, 93], [9.5, 1, 20, 40], [12.5, 1, 8, 25]],
    away: [[1.5, 3, 85, 159], [2.5, 1, 57, 108], [3.5, 3, 45, 73], [4.5, 3, 31, 57], [5.5, 1, 34, 72], [6.5, 3, 24, 41], [7.5, 3, 21, 35], [9.5, 1, 4, 11], [12.5, 1, 6, 13]],
  },
  WKBL: {
    home: [[1.5, 3, 14, 21], [2.5, 1, 11, 25], [3.5, 3, 12, 22], [4.5, 3, 12, 20], [5.5, 3, 20, 35], [6.5, 1, 9, 18], [7.5, 3, 11, 20], [8.5, 3, 8, 14], [9.5, 1, 10, 27], [12.5, 3, 33, 48]],
    away: [[1.5, 1, 9, 25], [2.5, 3, 8, 14], [3.5, 3, 10, 18], [4.5, 3, 10, 18], [5.5, 3, 19, 28], [6.5, 1, 8, 20], [7.5, 1, 13, 32], [9.5, 3, 13, 24], [12.5, 3, 16, 27]],
  },
}

const FLOW_PP = 2   // 이보다 작은 움직임은 흐름 없음

export interface KrLine { league: Lg; side: Fav; win: boolean; betLine: number | null; lineNow: number; stars: number; base: 1 | 3; pass?: boolean; flow: { side: Fav; pp: number; same: boolean } | null; verdict: string; why: string; src: 'Bet365' | '피나클' }

const LINE_MOVE = 1, LOW = 2.5

function kblMix(lineNow: number, line0: number, dp: number, fav: Fav, src: KrLine['src']): KrLine {
  const abs = Math.max(1.5, Number.isInteger(lineNow) ? Math.abs(lineNow) + 0.5 : Math.abs(lineNow)), dog: Fav = fav === 'home' ? 'away' : 'home'
  const mv = lineNow - line0, pp = Math.round(Math.abs(dp) * 10) / 10, f = (v: number) => `${v > 0 ? '+' : ''}${v}`, kr = (s: Fav) => (s === 'home' ? '홈' : '원정')
  const byLine: Fav | null = Math.abs(mv) >= LINE_MOVE ? (mv < 0 ? 'home' : 'away') : null, byMl: Fav | null = Math.abs(dp) >= FLOW_PP ? (dp > 0 ? 'home' : 'away') : null
  const side: Fav = byLine ?? byMl ?? (abs > LOW ? dog : 'away')
  const win = lineNow === 0, pass = !byLine && !byMl && abs <= LOW && fav === 'home'   // 낮은 기준점 홈정배는 과거 어느 쪽도 마이너스
  const what = win ? (side === dog ? '역배 승' : '승') : side === fav ? '정배 마핸' : '역배 플핸', weak = !byLine && byMl === dog
  return {
    league: 'KBL', side, win, betLine: win ? null : side === fav ? -abs : abs, lineNow, stars: 0, base: 1, src, pass,
    flow: byMl ? { side: byMl, pp, same: byMl === side } : null,
    verdict: pass ? '패스' : `${what} · ${byLine ? '기준점 움직임' : byMl ? `배당 흐름${weak ? ' (역배 쪽 — 약함)' : ''}` : '안 움직임'}`,
    why: `기준점 홈 ${f(line0)} → ${f(lineNow)} · 승률 ${byMl ? `${kr(byMl)} +${pp}%p` : `움직임 ${pp}%p`} → ` + (byLine ? `① 기준점이 ${Math.abs(mv)}점 움직인 ${kr(byLine)} 쪽`
      : byMl ? `② 배당이 떨어진 ${kr(byMl)} 쪽` : abs > LOW ? '③ 그대로, 기준점 3.5↑ = 역배 플핸' : `④ 그대로, 기준점 2.5↓ ${pass ? '홈 정배 = 패스' : '원정 정배 = 원정 마핸'}`),
  }
}

export function krLine(league: Lg, lines: OddsLine[] | undefined, odds?: OddsSnap[], startAt?: string): KrLine | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const last = <T extends { fetched_at: string }>(a: T[]): T | undefined =>
    a.filter(x => Date.parse(x.fetched_at) < cut).reduce<T | undefined>((m, x) => (!m || Date.parse(x.fetched_at) >= Date.parse(m.fetched_at) ? x : m), undefined)
  const sp = last((lines ?? []).filter(l => l.market === 'spread' && l.line != null))
  if (!sp) return null
  const line = Number(sp.line)
  const ml = last((odds ?? []).filter(o => Number(o.home_odds) > 1 && Number(o.away_odds) > 1))
  // 기준점 0 = 정배 없음 → 승 배당 낮은 쪽, 핸디가 곧 일반승
  const fav: Fav = line !== 0 ? (line < 0 ? 'home' : 'away') : ml && Number(ml.away_odds) < Number(ml.home_odds) ? 'away' : 'home'
  const abs = Math.max(1.5, Number.isInteger(line) ? Math.abs(line) + 0.5 : Math.abs(line))   // 정수는 0.5 올린 칸, 최소 1.5
  const minus = abs <= KR_LINE_SWITCH[league][fav]
  const side: Fav = minus ? fav : fav === 'home' ? 'away' : 'home'
  const win = line === 0
  const [from, base, w, n] = CELLS[league][fav].filter(c => c[0] <= abs).pop()!
  const zone = from === 7.5 && !(league === 'WKBL' && fav === 'home') ? '7.5~8.5' : from === 9.5 ? '9.5~11.5' : from === 12.5 ? '12.5↑' : String(from)
  // 흐름 = 같은 출처의 첫 기록(Bet365는 맨 앞이 오픈배당) → 지금 홈 승률
  const hist = (odds ?? []).filter(o => o.source === ml?.source && Number(o.home_odds) > 1 && Number(o.away_odds) > 1 && Date.parse(o.fetched_at) < cut).sort((a, b) => Date.parse(a.fetched_at) - Date.parse(b.fetched_at))
  const ph = (o: OddsSnap) => 100 * Number(o.away_odds) / (Number(o.home_odds) + Number(o.away_odds))
  const dp = hist.length > 1 && ml ? ph(ml) - ph(hist[0]) : 0
  if (league === 'KBL') {
    const first = (lines ?? []).filter(l => l.market === 'spread' && l.line != null && l.source === sp.source && Date.parse(l.fetched_at) < cut).reduce((m, x) => (Date.parse(x.fetched_at) < Date.parse(m.fetched_at) ? x : m), sp)
    return kblMix(line, Number(first.line), dp, fav, sp.source === 'bet365' ? 'Bet365' : '피나클')
  }
  const to: Fav = dp > 0 ? 'home' : 'away'
  const flow = Math.abs(dp) >= FLOW_PP ? { side: to, pp: Math.round(Math.abs(dp) * 10) / 10, same: to === side } : null
  const stars = flow ? Math.max(1, base + (flow.same ? 1 : -1)) : base
  return {
    league, side, win, betLine: win ? null : minus ? -abs : abs, lineNow: line, stars, base, flow, src: sp.source === 'bet365' ? 'Bet365' : '피나클',
    verdict: win ? '일반승 (기준점 0)' : minus ? '정배 마핸' : '역배 플핸',
    why: `기준점 홈 ${line > 0 ? '+' : ''}${line} · ${fav === 'home' ? '홈' : '원정'} 정배 ${zone} 구간 과거 ${minus ? '마핸' : '플핸'} ${w}/${n} ${Math.round(w / n * 100)}%${base === 1 ? ' — 본전(53%) 미만' : ''} · 기본 ${'★'.repeat(base)} · ${flow ? `흐름 ${flow.side === 'home' ? '홈' : '원정'} +${flow.pp}%p ${flow.same ? '같은 방향' : '반대 방향'}${stars !== base ? ` → ${'★'.repeat(stars)}` : ' (이미 최저)'}` : '흐름 없음 (2%p 미만)'}`,
  }
}
