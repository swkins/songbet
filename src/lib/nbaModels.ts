// NBA 외부 모델 3곳 예측 + 합친 추천 (2027-01-02 사용자 요청 — 배지 대신). 수집 supabase/nba_models.sql, 화면 NbaModelBox·NbaFlowChart·NbaScoreTag
import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { halfLine } from './flowPick'

export type Src = 'espn' | 'basketlog' | 'margin'
export interface ModelRow { src: Src; margin: number; p_home: number | null; fetched_at: string }
export const MODEL_SRC: { key: Src; name: string; url: string; k: number; color: string }[] = [
  { key: 'espn', name: 'ESPN BPI', url: 'https://www.espn.com/nba/bpi', k: 1, color: '#3987e5' },
  { key: 'basketlog', name: 'Basketlog', url: 'https://basketlog-app.com', k: 1, color: '#199e70' },
  { key: 'margin', name: 'The Margin', url: 'https://themarginsports.com/nba/games/', k: 1.15, color: '#c98500' },   // 점수차를 기준점의 87%로 작게 봐서 보정 (이번 시즌 491경기)
]

/** 저장된 예측 전부 (시간순, 바뀐 때만 한 줄). null = 불러오는 중 */
export function useNbaModels(gameId: string, on = true): ModelRow[] | null {
  const [st, setSt] = useState<{ id: string; rows: ModelRow[] } | null>(null)
  useEffect(() => {
    if (!on) return
    let off = false
    supabase.from('nba_model_preds').select('src,margin,p_home,fetched_at').eq('game_id', gameId).order('fetched_at')
      .then(r => { if (!off) setSt({ id: gameId, rows: ((r.data ?? []) as ModelRow[]).map(x => ({ ...x, margin: Number(x.margin), p_home: x.p_home == null ? null : Number(x.p_home) })) }) })
    return () => { off = true }
  }, [gameId, on])
  return st?.id === gameId ? st.rows : null
}

/** 여러 경기 예측 한꺼번에 (경기 목록 추천용) — 경기 id → 시간순 */
export async function loadNbaModels(ids: string[]): Promise<Record<string, ModelRow[]>> {
  const out: Record<string, ModelRow[]> = {}
  for (let i = 0; ids.length; i += 1000) {
    const { data, error } = await supabase.from('nba_model_preds').select('game_id,src,margin,p_home,fetched_at').in('game_id', ids).order('fetched_at').order('id').range(i, i + 999)
    if (error) throw error
    for (const r of data ?? []) (out[r.game_id] ??= []).push({ src: r.src, margin: Number(r.margin), p_home: r.p_home == null ? null : Number(r.p_home), fetched_at: r.fetched_at })
    if ((data ?? []).length < 1000) break
  }
  return out
}

export interface NbaModelPick { side: 'home' | 'away'; betLine: number; win: boolean; stars: 1 | 2 | 3; gap: number; verdict: string; why: string }
export const MODEL_BIG = 4   // 점 — ★★★ 기준 (The Margin 이번 시즌 기준점과 4점↑ 차이 32/45, 2~4점은 60/131)
/** 작은 플핸 추천은 역배 일반승 (2027-01-02 사용자 요청): +1.5·+2.5는 홈·원정 모두, +3.5는 원정만 (정수는 .5 올린 칸). 근거 scripts/nba_dog_ml_backtest.py (2011-21 마감, 플핸 1.91):
 *  +1.5·+2.5 1,949경기 승 -5.0% ≈ 플핸 -5.3% (1~2점 차로 져서 플핸만 맞는 경기 100경기 중 3~6) · 원정 +3.5 승 +7.4% vs +0.4% / 홈 +3.5는 승 -4.9% vs -4.2%라 플핸 그대로. 모의베팅 nba_m3w (supabase/nba_m3w.sql) — 고치면 같이 */
export const nbaDogWin = (side: 'home' | 'away', betLine: number) => betLine > 0 && betLine <= (side === 'away' ? 3.5 : 2.5)
/** 추천 = 모델들 예상 점수차 평균(똑같은 비중, The Margin ×1.15)이 지금 핸디 기준점보다 기우는 쪽. 두 곳 이상 있어야, 패스 없음.
 *  별: 3곳 모두 같은 쪽 & 평균 4점↑ ★★★ · 모두 같은 쪽 ★★ · 갈리거나 두 곳뿐 ★. 모의베팅 nba_m3 (supabase/nba_models.sql)가 같은 계산 — 고치면 같이
 *  line0 = 홈 기준 핸디 기준점 (-8.5 = 홈 마핸) */
export function nbaModelPick(rows: ModelRow[] | undefined, line0: number | null | undefined): NbaModelPick | null {
  if (!rows || line0 == null) return null
  const line = Number(line0)
  const v = MODEL_SRC.flatMap(s => { const r = rows.filter(x => x.src === s.key); return r.length ? [{ name: s.name, gap: Math.round((r[r.length - 1].margin * s.k + line) * 100) / 100 }] : [] })
  if (v.length < 2) return null
  const avg = v.reduce((a, x) => a + x.gap, 0) / v.length
  const side = avg >= 0 ? 'home' : 'away', s = side === 'home' ? 1 : -1
  const same = v.filter(x => x.gap * s > 0).length, gap = Math.abs(avg)
  const stars = v.length === 3 && same === 3 ? (gap >= MODEL_BIG ? 3 : 2) : 1
  const betLine = halfLine(line * s), win = nbaDogWin(side, betLine)
  return { side, betLine, win, stars, gap,
    verdict: `${win ? `작은 플핸(+${betLine}) → 일반승 · ` : ''}${v.length}곳 중 ${same}곳 같은 쪽 · 평균 ${gap.toFixed(1)}점 유리`,
    why: v.map(x => `${x.name}: ${x.gap * s > 0 ? '같은 쪽' : x.gap ? '반대쪽' : '기준점과 같음'} ${Math.abs(x.gap).toFixed(1)}점`).join('\n') }
}
