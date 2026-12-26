// 베팅 모드 경기 카드에 마우스를 올리면 뜨는 배당 흐름 (2026-12-11 사용자 요청)
// 축구 = Bet365 승무패 (없으면 피나클, 2026-12-26) (오픈 = 경기 시작 72시간 전, pin_odds — 분석 칸 '승무패 흐름'과 같은 기록), 그 외 = 승패 (한 출처 — 피나클 있으면 피나클).
// 농구·배구는 그 아래 언오버 기준점 흐름도 (2026-12-25 사용자 요청): 농구 = 피나클 총점, 배구 = Bet365 경기 전체 포인트 (피나클엔 없음).
// 맨 위 = 지금, 맨 아래 = 오픈. 숫자 색 = 바로 전 기록 대비 (떨어지면 빨강 · 오르면 초록), 머리 줄 = 오픈 → 지금 마진 뺀 확률 변화.
import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { loadPinFair } from '../lib/fairOdds'
import { oneSource, loadTotalFlow, type OddsSnap, type TotalRow } from '../lib/odds'
import { eqOpen } from '../lib/b365Open'
import { trendColor } from './OddsHistory'

export interface FlowRow { t: string; h: number; d: number | null; a: number; b365?: boolean }   // b365 = Bet365 오픈배당 줄 (NBA)

const cache = new Map<string, FlowRow[] | null>()   // 축구 피나클 기록 (경기 id → 흐름), 5분 동안 다시 안 받음
const cacheAt = new Map<string, number>()

/** 비례 방식 마진 제거 → 확률 % */
const probs = (r: FlowRow) => {
  const inv = [1 / r.h, r.d ? 1 / r.d : 0, 1 / r.a], s = inv[0] + inv[1] + inv[2]
  return inv.map(x => (x / s) * 100)
}

export function useSoccerFlow(gameId: string | null, isSoccer: boolean) {
  const [rows, setRows] = useState<FlowRow[] | null | undefined>(undefined)
  useEffect(() => {
    if (!gameId || !isSoccer) { setRows(undefined); return }
    const at = cacheAt.get(gameId)
    if (at && Date.now() - at < 5 * 60000) { setRows(cache.get(gameId) ?? null); return }
    let dead = false
    setRows(undefined)
    loadPinFair([gameId]).then(m => {
      const h = m[gameId]?.history ?? []
      const v = h.length ? h.map(x => ({ t: x.t, h: x.h, d: x.d, a: x.a })) : null
      cache.set(gameId, v); cacheAt.set(gameId, Date.now())
      if (!dead) setRows(v)
    }).catch(() => { if (!dead) setRows(null) })
    return () => { dead = true }
  }, [gameId, isSoccer])
  return rows
}

const totCache = new Map<string, { at: number; v: TotalRow[] }>()
/** 농구·배구 언오버 기준점 기록 (마우스 올린 경기만, 5분 캐시) — undefined = 불러오는 중, null = 해당 없음·실패 */
export function useTotalFlow(gameId: string | null, sport: string | undefined, start: string | undefined) {
  const [rows, setRows] = useState<TotalRow[] | null | undefined>(undefined)
  useEffect(() => {
    if (!gameId || !start || (sport !== 'basketball' && sport !== 'volleyball')) { setRows(null); return }
    const c = totCache.get(gameId)
    if (c && Date.now() - c.at < 5 * 60000) { setRows(c.v); return }
    let dead = false
    setRows(undefined)
    loadTotalFlow(gameId, sport, start).then(v => { totCache.set(gameId, { at: Date.now(), v }); if (!dead) setRows(v) }).catch(() => { if (!dead) setRows(null) })
    return () => { dead = true }
  }, [gameId, sport, start])
  return rows
}

/** 승패 기록(odds_snapshots) → 흐름 줄 (한 출처, 바뀐 때만) */
export function snapRows(list: OddsSnap[] | undefined, start: string): FlowRow[] {
  const out: FlowRow[] = []
  for (const r of oneSource(list)) {
    if (r.home_odds == null || r.away_odds == null || r.fetched_at > start) continue
    const p = out[out.length - 1]
    if (p && p.h === r.home_odds && p.a === r.away_odds && p.d === (r.draw_odds ?? null)) continue
    out.push({ t: r.fetched_at, h: r.home_odds, d: r.draw_odds ?? null, a: r.away_odds, b365: r.b365 })
  }
  return out
}

const MAX = 12
const MAX_T = 8   // 언오버 기준점 줄 (넘으면 최근 7줄 + 오픈)

function TotalFlow({ rows, volley }: { rows: TotalRow[] | null | undefined; volley: boolean }) {
  const list = rows ?? []
  const shown = [...(list.length > MAX_T ? [list[0], ...list.slice(-(MAX_T - 1))] : list)].reverse()
  const open = list[0], now = list[list.length - 1]
  const mv = open && now ? Math.round((now.line - open.line) * 10) / 10 : 0
  const cols = '62px 1fr 1fr 1fr'
  const cell = (v: number | null, prev: number | null | undefined) => {
    const d = v != null && prev != null ? v - prev : 0
    return <span style={{ textAlign: 'center', color: trendColor(d) ?? 'var(--text-secondary)', fontWeight: d ? 800 : 600 }}>{v != null ? v.toFixed(2) : '–'}</span>
  }
  const muted = { color: 'var(--text-muted)', fontFamily: 'var(--font-body)' } as const
  return (
    <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--border)' }}>
      <div style={{ fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 11, marginBottom: 4, color: 'var(--text-primary)' }}>
        언오버 기준점 <span style={{ fontWeight: 400, fontSize: 10, color: 'var(--text-muted)' }}>{volley ? 'Bet365 포인트' : now?.src === 'bet365' ? 'Bet365' : '피나클'}{list.length > 1 ? ` · 오픈 대비 ${mv ? `${mv > 0 ? '+' : ''}${mv}점` : '그대로'}` : ''}</span>
      </div>
      {rows === undefined ? <div style={muted}>불러오는 중…</div>
        : rows === null ? <div style={muted}>불러오지 못함</div>
        : !list.length ? <div style={muted}>기준점 기록 없음</div>
        : <>
          <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 4, ...muted, fontWeight: 700, textAlign: 'center', marginBottom: 2 }}><span /><span>기준점</span><span>오버</span><span>언더</span></div>
          {shown.map(r => {
            const isOpen = r === open && list.length > 1
            const prev = list[list.indexOf(r) - 1]
            const same = prev && prev.line === r.line ? prev : null   // 배당 색은 기준점이 같을 때만 비교
            return (
              <div key={r.t}>
                {isOpen && list.length > MAX_T && <div style={{ textAlign: 'center', ...muted }}>… 중간 {list.length - MAX_T}줄 생략</div>}
                <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 4, lineHeight: '16px' }}>
                  <span style={{ color: isOpen ? 'var(--gold)' : 'var(--text-muted)', fontFamily: isOpen ? 'var(--font-body)' : undefined, fontWeight: isOpen ? 700 : 400 }}>
                    {isOpen ? `오픈 ${dayjs(r.t).format('HH:mm')}` : dayjs(r.t).format('M/D HH:mm')}
                  </span>
                  <span style={{ textAlign: 'center', fontWeight: prev && !same ? 800 : 600, color: prev && !same ? 'var(--gold)' : 'var(--text-primary)' }}>{r.line}</span>
                  {cell(r.over, same?.over)}
                  {cell(r.under, same?.under)}
                </div>
              </div>
            )
          })}
        </>}
    </div>
  )
}

export function HoverOddsFlow({ rows, soccer, home, away, rect, loading, total }: {
  rows: FlowRow[] | null | undefined; soccer: boolean; home: string; away: string; rect: DOMRect; loading?: boolean
  total?: { rows: TotalRow[] | null | undefined; volley: boolean }   // 농구·배구 언오버 기준점
}) {
  const W = soccer || total ? 250 : 210
  const left = rect.right + 8 + W > window.innerWidth ? Math.max(4, rect.left - W - 8) : rect.right + 8
  const list = rows ?? []
  // 최신 줄부터, 너무 길면 최근 MAX−1줄 + 오픈
  const shown = list.length > MAX ? [list[0], ...list.slice(-(MAX - 1))] : list
  const desc = [...shown].reverse()
  const skipped = list.length > MAX ? list.length - MAX : 0
  const open = list[0], now = list[list.length - 1]
  const dp = open && now && list.length > 1 ? probs(now).map((x, i) => x - probs(open)[i]) : null
  const pp = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`
  const cols = soccer ? '62px 1fr 1fr 1fr' : '62px 1fr 1fr'
  const cell = (v: number | null, prev: number | null | undefined) => {
    const d = v != null && prev != null ? v - prev : 0
    return <span style={{ textAlign: 'center', color: trendColor(d) ?? 'var(--text-secondary)', fontWeight: d ? 800 : 600 }}>{v != null ? v.toFixed(2) : '–'}</span>
  }
  const top = Math.min(rect.top, window.innerHeight - (desc.length + 4 + (total ? Math.min(total.rows?.length ?? 1, MAX_T) + 4 : 0)) * 17 - 40)
  return (
    <div style={{ position: 'fixed', left, top: Math.max(4, top), width: W, zIndex: 1000, pointerEvents: 'none',
      background: 'var(--bg-card, var(--bg))', border: '1px solid var(--border)', borderRadius: 8, boxShadow: '0 6px 20px rgba(0,0,0,.45)',
      padding: '8px 10px', fontSize: 10, fontFamily: 'var(--font-num)' }}>
      <div style={{ fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 11, marginBottom: 4, color: 'var(--text-primary)' }}>
        {soccer ? '승무패' : '승패'} 배당 흐름
      </div>
      {loading || rows === undefined ? <div style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-body)' }}>불러오는 중…</div>
        : !list.length ? <div style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-body)' }}>배당 기록 없음</div>
        : <>
          <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 4, fontFamily: 'var(--font-body)', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 2 }}>
            <span />
            <span style={{ textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{home}</span>
            {soccer && <span style={{ textAlign: 'center' }}>무</span>}
            <span style={{ textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{away}</span>
          </div>
          {dp && (
            <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 4, marginBottom: 3, paddingBottom: 3, borderBottom: '1px solid var(--border)' }}>
              <span style={{ fontFamily: 'var(--font-body)', color: 'var(--text-muted)' }}>오픈 대비</span>
              {[0, ...(soccer ? [1] : []), 2].map(i => (
                <span key={i} style={{ textAlign: 'center', fontWeight: 800, color: Math.abs(dp[i]) < 0.05 ? 'var(--text-muted)' : dp[i] > 0 ? 'var(--red)' : 'var(--green)' }}>{pp(dp[i])}%p</span>
              ))}
            </div>
          )}
          {desc.map((r, i) => {
            const isOpen = r === open && list.length > 1
            const prev0 = list[list.indexOf(r) - 1]
            const prev = prev0?.b365 ? { ...prev0, ...eqOpen(prev0.h, prev0.a, r.h, r.a) } : prev0   // Bet365 오픈과는 마진을 맞춰 비교
            return (
              <div key={i}>
                {isOpen && skipped > 0 && <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontFamily: 'var(--font-body)' }}>… 중간 {skipped}줄 생략</div>}
                <div style={{ display: 'grid', gridTemplateColumns: cols, columnGap: 4, lineHeight: '16px' }}>
                  <span style={{ color: isOpen ? 'var(--gold)' : 'var(--text-muted)', fontFamily: isOpen ? 'var(--font-body)' : undefined, fontWeight: isOpen ? 700 : 400 }}>
                    {r.b365 ? 'Bet365 오픈' : isOpen ? `오픈 ${dayjs(r.t).format('HH:mm')}` : dayjs(r.t).format('M/D HH:mm')}
                  </span>
                  {cell(r.h, prev?.h)}
                  {soccer && cell(r.d, prev?.d)}
                  {cell(r.a, prev?.a)}
                </div>
              </div>
            )
          })}
        </>}
      {total && <TotalFlow {...total} />}
    </div>
  )
}
