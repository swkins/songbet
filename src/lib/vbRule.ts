// 송모델 = 배구 추천 V5 (2027-01-02 사용자 요청 — 전 경기에 배당과의 차이를 만든다, 홈 위주 안 함, 금액은 직접): 모델 승률(최근 경기력 + 풀세트 피로 + 접전 세트 운, src/lib/vbForm.ts)이 배당 승률보다 높은 쪽. 차이 6%p↑ 강 · 2~6 중 · 2 미만 미세, 모두 추천(전 경기 한쪽) (포인트 언오버 추천은 같은 날 뺌)
//  예전 V3(늘 홈)는 모의베팅 vb_home·vb_home_hc로 계속 (supabase/vb_form.sql vb_place_home). 배당 = 피나클, 없으면 Bet365 (피나클이 자주 막힘)
//  추천 팀 승 대신 세트 핸디로 가는 구간: 1.30 미만 → -1.5세트 (홈 남 1.56↑·여 1.30↑, 원정 1.58↑) / 여자 2.10 이상 → +2.5세트 (2.70 미만 1.30↑ · 그 위 1.47↑)
//   최소 배당 = 0.98/과거 5시즌 적중률 (krMenGames·krWomenGames)
//  홈 배당이 처음보다 오른 경기(홈 승률 −2%p 이상)는 추천은 그대로 홈이고 빨간 배지로만 알린다 — 과거 99경기 홈 승 −29% (supabase/vb_v3.sql)
//  승률·본전 배당 = 과거 5시즌 1,245경기 홈정배/원정정배 따로 맞춘 로지스틱 곡선
//  포인트: 세트 수 곡선 × 세트 수별 실제 총득점 + 이번 시즌 득점 차이 (src/lib/volleySets.ts) — 사이트 기준점마다 확률 높은 쪽
import { supabase } from './supabase'
import type { OddsSnap } from './odds'
import { KRMEN_GAMES } from '../data/krMenGames'
import { KRWOMEN_GAMES } from '../data/krWomenGames'
import { vbModelHome, VB_STRONG, VB_MID, type VbForm } from './vbForm'
import { fitLogit, setCountProb, ptsShift, ptsFlip } from './volleySets'

export const VB_MIN_WIN = 1.30       // 1.30 미만 배당은 추천하지 않는다 (사용자 원칙)
export const VB_RISE = 2             // 홈 승률이 처음보다 이만큼(%p) 떨어지면 '홈 배당 오름'
export interface VbHcap { side: 'home' | 'away'; line: -1.5 | 2.5; min: number; hit: number; n: number }   // min = 갈 만한 사이트 최소 배당
export interface VbPick { side: 'home' | 'away'; lv: 0 | 1 | 2; tag: string; none: boolean; pSide: number; qSide: number; h: number; a: number; src: string; pHome: number; n: number; dp: number; rise: boolean; why: string; hc: VbHcap | null }   // hc 없으면 승

/** 승 대신 세트 핸디로 가는 구간 (o = 추천 팀 승 배당) */
export function vbHcap(women: boolean, side: 'home' | 'away', o: number): VbHcap | null {
  if (o < VB_MIN_WIN) {
    if (side === 'away') return { side, line: -1.5, min: 1.58, hit: 62, n: 63 }   // 남녀 합친 값 (각 23·40경기)
    return women ? { side, line: -1.5, min: 1.30, hit: 78, n: 126 } : { side, line: -1.5, min: 1.56, hit: 63, n: 73 }
  }
  if (women && o >= 2.70) return { side, line: 2.5, min: 1.47, hit: 67, n: 163 }
  if (women && o >= 2.10) return { side, line: 2.5, min: 1.30, hit: 76, n: 86 }
  return null
}

let curves: Record<'home' | 'away', { c: [number, number]; n: number }> | null = null
function winCurves() {
  if (curves) return curves
  const all = [...KRMEN_GAMES, ...KRWOMEN_GAMES] as number[][]
  const f = (homeFav: boolean) => {
    const g = all.filter(x => (x[0] <= x[1]) === homeFav)
    return { c: fitLogit(g.map(x => Math.log(Math.max(x[0], x[1]) / Math.min(x[0], x[1]))), g.map(x => ((x[2] > x[3]) === homeFav ? 1 : 0))), n: g.length }
  }
  return (curves = { home: f(true), away: f(false) })
}

/** 곡선 홈 승 확률 */
export function vbHomeProb(h: number, a: number): { p: number; n: number } {
  const homeFav = h <= a, { c, n } = winCurves()[homeFav ? 'home' : 'away']
  const p = 1 / (1 + Math.exp(-c[0] - c[1] * Math.log(Math.max(h, a) / Math.min(h, a))))
  return { p: homeFav ? p : 1 - p, n }
}

/** 처음 → 지금(시작 전 마지막) 승패 배당 + 경기력으로 추천. 배당이 없으면 null */
export function vbPick(league: string, odds: OddsSnap[] | undefined, startAt: string | undefined, form: VbForm | null): VbPick | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const all = (odds ?? []).filter(x => Date.parse(x.fetched_at) < cut && Number(x.home_odds) > 1 && Number(x.away_odds) > 1)
    .sort((a, b) => Date.parse(a.fetched_at) - Date.parse(b.fetched_at))
  const pin = all.filter(x => x.source === 'pinnacle'), l = pin.length ? pin : all.filter(x => x.source === 'bet365')
  if (!l.length) return null
  const ph = (o: OddsSnap) => 100 * Number(o.away_odds) / (Number(o.home_odds) + Number(o.away_odds)), now = l[l.length - 1]
  const h = Number(now.home_odds), a = Number(now.away_odds), dp = ph(now) - ph(l[0]), { p, n } = vbHomeProb(h, a)
  const src = pin.length ? '피나클' : 'Bet365', q = ph(now) / 100
  const pm = form ? vbModelHome(form, q) : q, side = pm > q ? 'home' as const : 'away' as const, edge = Math.abs(pm - q)
  const lv = !form ? 0 : edge >= VB_STRONG ? 2 : edge >= VB_MID ? 1 : 0, tag = !form ? '자료 부족' : lv === 2 ? '강' : lv ? '중' : '미세'
  const pSide = side === 'home' ? pm : 1 - pm, qSide = side === 'home' ? q : 1 - q
  return { side, lv, tag, none: !form, pSide, qSide, h, a, src, pHome: p, n, dp, rise: !!form && side === 'home' && dp <= -VB_RISE + 1e-9, hc: !form ? null : vbHcap(league.includes('여자'), side, side === 'home' ? h : a),
    why: `${form ? `모델 승률 ${(pSide * 100).toFixed(1)}% vs 배당 ${(qSide * 100).toFixed(1)}% (+${(edge * 100).toFixed(1)}%p) · 승 본전 배당 ${(1 / pSide).toFixed(2)}` : '이번 시즌 3경기 미만'} · ${src} 승 배당 ${h.toFixed(2)}/${a.toFixed(2)} · 처음 대비 홈 승률 ${dp > 0 ? '+' : ''}${dp.toFixed(1)}%p` }
}
export const sgn = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`

/** 이번 시즌 득점 차이 (남·여) — 30분 캐시 */
let shiftCache: { at: number; p: Promise<Record<string, number>> } | null = null
export function loadVbShift(): Promise<Record<string, number>> {
  if (shiftCache && Date.now() - shiftCache.at < 1800e3) return shiftCache.p
  const p = (async () => {
    const { data, error } = await supabase.from('vb_set_scores').select('league,home_sets,away_sets,home_pts,away_pts').not('home_sets', 'is', null).limit(1000)
    if (error) { shiftCache = null; throw new Error(error.message) }
    const rows = ((data ?? []) as Record<string, unknown>[]).map(r => ({ league: String(r.league), home_sets: Number(r.home_sets), away_sets: Number(r.away_sets), home_pts: Number(r.home_pts), away_pts: Number(r.away_pts) }))
    return Object.fromEntries(['V리그 남자', 'V리그 여자'].map(l => [l, ptsShift(l.includes('여자'), rows.filter(r => r.league === l))]))
  })()
  shiftCache = { at: Date.now(), p }
  return p
}

/** 포인트: 이 기준점까지 오버, 그 위는 언더 */
export function vbPtsFlip(league: string, h: number, a: number, shift: number) {
  const w = league.includes('여자'), d = setCountProb(w, h, a)
  return { women: w, dist: d, over: ptsFlip(w, d, shift) }
}
