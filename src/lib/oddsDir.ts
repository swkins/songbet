// NBA 오픈 대비 배당 방향 (2026-12-31 사용자 요청 — 추천은 끄고 사용자가 직접 판단, 배당이 어느 팀으로 갔는지만 표시). 추천이 아니다
//  방향 = 일반승 확률(마진 뺀 값)이 오픈보다 오른 팀, 0.5%p 미만이면 핸디 기준점이 유리하게 움직인 팀, 둘 다 없으면 '오픈 그대로'
import { nbaFlow } from './flowPick'
import type { OddsLine, OddsSnap } from './odds'
import { isMain } from './b365Open'

export const DIR_MIN = 0.5   // %p — 이보다 작으면 안 움직인 것으로
export const DIR_BIG = 2     // %p — 진하게 표시 (기준점은 1점)

export interface OddsDir {
  side: 'home' | 'away' | null                       // 배당이 떨어진(확률이 오른) 팀, null = 오픈 그대로
  pp: number                                         // 그 팀 확률 변화 %p
  lineOpen: number | null; lineNow: number | null    // 그 팀 기준 핸디 (side null이면 홈 기준)
  fav: boolean | null                                // 오픈 때 그 팀이 정배였나
  big: boolean; split: boolean                       // split = 일반승과 기준점이 반대로 움직임
  ml: { openH: number; openA: number; nowH: number; nowA: number } | null
}

export function oddsDir(lines?: OddsLine[], odds?: OddsSnap[], start?: string): OddsDir | null {
  const f = nbaFlow(lines?.filter(l => isMain(l.source)), odds?.filter(o => isMain(o.source)), start)
  if (!f) return null
  const d = f.ml?.dHome ?? 0
  const mv = f.open != null && f.now != null ? f.open - f.now : 0   // + = 홈 쪽으로 (홈 기준점이 내려감)
  const mSide = Math.abs(d) >= DIR_MIN ? (d > 0 ? 'home' : 'away') : null
  const lSide = mv ? (mv > 0 ? 'home' : 'away') : null
  const side = mSide ?? lSide
  const s = side === 'away' ? -1 : 1
  const flip = (x: number | null) => (x == null ? null : x * s || 0)
  const homeFav = f.ml && f.ml.openH !== f.ml.openA ? f.ml.openH < f.ml.openA : f.open ? f.open < 0 : null
  return {
    side, pp: Math.round(d * s * 10) / 10, lineOpen: flip(f.open), lineNow: flip(f.now),
    fav: side && homeFav != null ? (side === 'home') === homeFav : null,
    big: Math.abs(d) >= DIR_BIG || Math.abs(mv) >= 1, split: !!mSide && !!lSide && mSide !== lSide,
    ml: f.ml ? { openH: f.ml.openH, openA: f.ml.openA, nowH: f.ml.nowH, nowA: f.ml.nowA } : null,
  }
}
