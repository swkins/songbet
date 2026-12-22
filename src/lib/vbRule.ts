// 배구 추천 = 오버롤 룰 (2026-12-22 사용자 요청 — 배당 흐름 추천 대신, 소액 테스트)
//  ① 오버롤 높은 팀이 역배 & 차 2점 이상 → 역배 일반승  ② 오버롤 높은 팀이 정배 & 정배 1.60~1.99 → 정배 일반승  ③ 그 밖 = 추천 없음
//  근거 V리그 과거 4시즌 836경기 (평균배당, 오버롤 방식·기준을 같은 자료로 골라서 부풀려졌을 수 있음):
//   ① 65경기 35승 +23% (남 47경기 +37% · 여 18경기 −12%)  ② 141경기 60% +3.5%
//   같은 팀이어도 정배 1.30~1.49는 −6.9%, 엇갈릴 때 3.5 오버는 58%(배당 예상 64%)라 추천 안 함
//  DB 모의베팅 run_ov_mock(supabase/vb_ov_rule.sql)과 같은 기준 — 바꾸면 같이 바꾼다.
import dayjs from 'dayjs'
import { supabase } from './supabase'
import type { OddsSnap } from './odds'

export const VB_OV_GAP = 2, VB_FAV_MIN = 1.6, VB_FAV_MAX = 2
export interface VbOv { diff: number; home: number; away: number; at: string }
export interface VbOvRule { side: 'home' | 'away' | null; kind: 'dog' | 'fav' | null; odds: number | null; verdict: string; why: string }

/** 배구 팀 오버롤 (결장 반영) — 매시 25분 저장되는 ov_now. 5분 캐시 */
let cache: { at: number; p: Promise<Record<string, VbOv>> } | null = null
export function loadVbOv(): Promise<Record<string, VbOv>> {
  if (cache && Date.now() - cache.at < 290e3) return cache.p
  const p = (async () => {
    const { data, error } = await supabase.from('ov_now').select('game_id,home_ov,away_ov,diff,updated_at').gte('game_date', dayjs().subtract(2, 'day').format('YYYY-MM-DD'))
    if (error) { cache = null; throw new Error(error.message) }
    return Object.fromEntries(((data ?? []) as { game_id: string; home_ov: number; away_ov: number; diff: number; updated_at: string }[])
      .map(x => [x.game_id, { diff: Number(x.diff), home: Number(x.home_ov), away: Number(x.away_ov), at: x.updated_at }]))
  })()
  cache = { at: Date.now(), p }
  return p
}

/** 피나클 지금(시작 전 마지막) 승패 배당과 오버롤로 추천. 배당이나 오버롤이 없으면 null */
export function vbOvRule(ov: VbOv | null | undefined, odds: OddsSnap[] | undefined, startAt?: string): VbOvRule | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const o = (odds ?? []).filter(x => x.source === 'pinnacle' && Date.parse(x.fetched_at) < cut && Number(x.home_odds) > 1 && Number(x.away_odds) > 1)
    .sort((a, b) => Date.parse(a.fetched_at) - Date.parse(b.fetched_at)).pop()
  if (!ov || !o) return null
  const h = Number(o.home_odds), a = Number(o.away_odds), gap = Math.abs(ov.diff)
  const side = ov.diff > 0 ? 'home' as const : 'away' as const
  const mine = side === 'home' ? h : a, other = side === 'home' ? a : h
  const base = `오버롤 홈 ${ov.home.toFixed(1)} : 원정 ${ov.away.toFixed(1)} (차 ${gap.toFixed(1)}) · 승 배당 ${h.toFixed(2)}/${a.toFixed(2)}`
  if (gap > 0 && mine > other && gap >= VB_OV_GAP) return { side, kind: 'dog', odds: mine, verdict: '오버롤 높은 역배', why: base }
  if (gap > 0 && mine < other && mine >= VB_FAV_MIN && mine < VB_FAV_MAX) return { side, kind: 'fav', odds: mine, verdict: '오버롤 높은 정배', why: base }
  const no = !gap || mine === other ? '오버롤 또는 배당이 같음'
    : mine > other ? `오버롤 높은 팀이 역배지만 차 ${VB_OV_GAP}점 미만` : mine < VB_FAV_MIN ? `오버롤 높은 정배지만 배당 ${VB_FAV_MIN.toFixed(2)} 미만` : '기준 밖'
  return { side: null, kind: null, odds: null, verdict: '승 추천 없음', why: `${no} · ${base}` }
}
