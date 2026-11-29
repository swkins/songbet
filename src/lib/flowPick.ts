// 배당 흐름 추천 (2026-11-28 사용자 요청 — NBA·축구는 배당 흐름만으로 추천, 국내 리그는 뉴스·오버롤로 직접 분석)
// 모델·결장·뉴스는 안 씀. 시장(피나클·미국 북)이 이미 다 반영한다고 보고, 돈이 어디로 움직였는지만 본다.
import type { OddsLine, OddsSnap } from './odds'

export type Stars = 0 | 1 | 2 | 3

// ─── NBA 핸디 기준점 이동 ───────────────────────────────
// 근거 (돈이 몰린 쪽을 마감 기준점으로 걸었을 때 적중, 손익분기 52.4%):
//               2011-22 (12,145경기)   2025-26 (1,230경기)
// 역배 쪽 2.5~3     57.4% (270)          55.6% (63)    ← 두 기간 모두 플러스 = 신호
// 역배 쪽 3.5+      55.0% (171)          54.9% (71)    ← 신호
// 역배 쪽 1.5~2     48.6% (995)          55.4% (83)    엇갈림 → 약함
// 정배 쪽 1.5~2     50.0% (1715)         55.9% (136)   엇갈림 → 약함
// 정배 쪽 2.5~3     50.6% (532)          48.8% (43)    없음
// 정배 쪽 3.5+      44.2% (269)          57.5% (40)    반대로 엇갈림 → 패스
// 0.5~1점           48.9~52.5%                         없음
// 오픈 기준점으로 걸었으면 돈 쪽이 55~70% — 사이트가 아직 오픈 근처 기준점을 주면 그만큼 유리.
// ─── 일반승 배당 흐름 (2026-11-29 사용자 요청 — 기준점이 그대로여도 일반승 배당 흐름을 보고 추천, 엇갈리면 경계) ───
// 승률 %p = 오픈 → 지금 마진 뺀 홈/원정 확률 변화 (같은 출처끼리). NBA는 핸디 1점 ≈ 승률 약 3%p.
// ⚠ 기준은 검증 전 값 — 과거 자료(2011-22·2025-26)에 일반승 배당 흐름이 없어 아직 백테스트 못 함, 쌓이면 확인.
export const ML_FOLLOW = 4.5      // %p — 기준점 1.5점 이동과 비슷한 크기 → ★
export const ML_STREAK_P = 2      // %p — 이 이상 + 연속 하락 3번+ → ★
export const ML_STREAK_N = 3
export const ML_CLASH = 2         // %p — 기준점과 반대쪽으로 이만큼 움직이면 엇갈림
export interface MlFlow {
  source: string; openH: number; openA: number; nowH: number; nowA: number
  dHome: number                    // 홈 승률 변화 %p (+ = 홈으로 돈)
  side: 'home' | 'away' | null; pp: number   // 확률이 오른 쪽, 크기 %p
  streak: number                   // 그쪽 배당이 마지막에 연속으로 떨어진 횟수
}
const prob = (h: number, a: number) => (1 / h) / (1 / h + 1 / a)
export function mlFlow(odds: OddsSnap[] | undefined): MlFlow | null {
  const rows0 = (odds ?? []).filter(r => r.home_odds && r.away_odds)
  if (!rows0.length) return null
  const source = rows0[rows0.length - 1].source
  const rows = rows0.filter(r => r.source === source)
  const first = rows[0], last = rows[rows.length - 1]
  const openH = Number(last.open_home ?? first.open_home ?? first.home_odds), openA = Number(last.open_away ?? first.open_away ?? first.away_odds)
  const nowH = Number(last.home_odds), nowA = Number(last.away_odds)
  if (!openH || !openA) return null
  const dHome = Math.round((prob(nowH, nowA) - prob(openH, openA)) * 1000) / 10
  const side = dHome > 0 ? 'home' : dHome < 0 ? 'away' : null
  let streak = 0
  if (side) {
    for (let i = rows.length - 1; i > 0; i--) {
      const k = side === 'home' ? 'home_odds' : 'away_odds'
      if (Number(rows[i][k]) < Number(rows[i - 1][k])) streak++
      else if (Number(rows[i][k]) > Number(rows[i - 1][k])) break
    }
  }
  return { source, openH, openA, nowH, nowA, dHome, side, pp: Math.abs(dHome), streak }
}

export interface NbaFlow {
  open: number | null; now: number | null; move: number   // 홈 기준점 (−5.5 = 홈 마핸 5.5), move = now − open
  side: 'home' | 'away' | null                       // 추천 쪽 (늘 정함 — 2026-11-29 사용자 요청: 라인이 그대로여도 추천)
  toward: 'fav' | 'dog' | null                       // 오픈 때 정배 쪽 / 역배 쪽
  stars: Stars
  verdict: string                                     // 한 줄 판정
  why: string                                         // 근거
  sideLineOpen: number | null; sideLineNow: number | null   // 추천 쪽 팀 기준 핸디 (오픈 / 지금)
  changes: number
  ml: MlFlow | null; clash: boolean                   // 일반승 흐름, 기준점과 엇갈림
}

export function nbaFlow(lines: OddsLine[] | undefined, odds?: OddsSnap[]): NbaFlow | null {
  const sp = (lines ?? []).filter(l => l.market === 'spread')
  const ml = mlFlow(odds)
  if (!sp.length && !ml) return null
  const first = sp[0], last = sp[sp.length - 1]
  const open = sp.length ? (first.open_line ?? last.open_line ?? first.line) : null
  const now = sp.length ? last.line : null
  const move = open != null && now != null ? Math.round((now - open) * 10) / 10 : 0
  const changes = Math.max(0, sp.length - 1)
  const lineSide: 'home' | 'away' | null = move < 0 ? 'home' : move > 0 ? 'away' : null
  // 오픈 정배: 기준점, 없으면 일반승 오픈 배당
  const fav: 'home' | 'away' | null = open != null && open !== 0 ? (open < 0 ? 'home' : 'away') : ml ? (ml.openH < ml.openA ? 'home' : ml.openH > ml.openA ? 'away' : null) : null
  const m = Math.abs(move)
  const mlTxt = ml?.side ? `일반승 ${ml.side === 'home' ? '홈' : '원정'} 쪽 +${ml.pp}%p${ml.streak ? ` (${ml.streak}번 연속 하락)` : ''}` : '일반승 배당 그대로'
  let side: 'home' | 'away' | null = null, stars: Stars = 0, verdict = '', why = ''
  let clash = false
  if (m >= 1.5 && lineSide) {
    side = lineSide
    const toward = fav === side ? 'fav' : 'dog'
    if (toward === 'dog' && m >= 2.5) { stars = 2; verdict = '따라가기'; why = `역배 쪽으로 ${m}점 이동 — 과거 두 기간 모두 돈 쪽 55~57% (2011-22 ${m >= 3.5 ? '55.0% · 171경기' : '57.4% · 270경기'}, 2025-26 ${m >= 3.5 ? '54.9% · 71경기' : '55.6% · 63경기'})` }
    else if (toward === 'dog') { stars = 1; verdict = '약하게 따라가기'; why = '역배 쪽 1.5~2점 이동 — 2025-26 55.4%(83경기)지만 2011-22는 48.6%로 엇갈림' }
    else if (m <= 2) { stars = 1; verdict = '약하게 따라가기'; why = '정배 쪽 1.5~2점 이동 — 2025-26 55.9%(136경기)지만 2011-22는 50.0%로 엇갈림' }
    else if (m <= 3) { stars = 0; verdict = '롤링'; why = '정배 쪽 2.5~3점 이동 — 과거 두 기간 모두 49~51% (이미 다 반영)' }
    else { stars = 0; verdict = '롤링 (엇갈림)'; why = '정배 쪽 3.5점+ 과하게 이동 — 2011-22는 반대(역배) 55.8%, 2025-26은 따라가기 57.5%(40경기)로 정반대' }
    if (ml?.side && ml.side !== side && ml.pp >= ML_CLASH) {
      clash = true
      stars = Math.max(0, stars - 1) as Stars
      verdict = stars ? `${verdict} · 엇갈림 주의` : '롤링 · 엇갈림 주의'
    }
    why += ` · ${mlTxt}`
  } else if (ml?.side && (ml.pp >= ML_FOLLOW || (ml.pp >= ML_STREAK_P && ml.streak >= ML_STREAK_N))) {
    side = ml.side; stars = 1; verdict = '일반승 흐름 따라가기'
    why = `기준점 ${m ? `${m}점만 이동` : '그대로'}인데 ${mlTxt} — 기준점 1.5점 이동과 비슷한 크기 (검증 전)`
    if (lineSide && lineSide !== side) { clash = true; stars = 0; verdict = '롤링 · 엇갈림 주의'; why += ` · 기준점은 반대쪽으로 ${m}점` }
  } else if (ml?.side && ml.pp >= 1) {
    side = ml.side; stars = 0; verdict = '롤링 — 돈이 조금 몰린 쪽'
    why = `기준점 ${m ? `${m}점 이동` : '그대로'} · ${mlTxt} — 신호는 약함`
    if (lineSide && lineSide !== side) { side = lineSide; verdict = '롤링 — 기준점 쪽 (일반승과 엇갈림)'; clash = true }
  } else {
    side = lineSide ?? 'home'; stars = 0
    verdict = lineSide ? '롤링 — 기준점이 조금 움직인 쪽' : '롤링 — 홈'
    why = `기준점 ${m ? `${m}점 이동` : '그대로'} · ${mlTxt} — 흐름 없음${lineSide ? '' : ', 홈 위주'}`
  }
  const toward: 'fav' | 'dog' | null = side && fav ? (fav === side ? 'fav' : 'dog') : null
  const sideLineOpen = open == null ? null : side === 'home' ? open : -open
  const sideLineNow = now == null ? null : side === 'home' ? now : -now
  return { open, now, move, side, toward, stars, verdict, why, sideLineOpen, sideLineNow, changes, ml, clash }
}
