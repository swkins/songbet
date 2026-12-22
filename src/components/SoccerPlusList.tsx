import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { loadSchedules, gameState, leagueLabel, koName } from '../lib/gameSchedule'
import { loadPinFair, mainAhOf, type PinFair } from '../lib/fairOdds'
import { plusPick, dogPick, type PlusPick, type DogPick } from '../lib/flowSignal'
import { PlusLineOdds, PlusMinTag } from './FlowPickBox'
import type { RulebookBet } from './SoccerRulebook'

// ─── 역배 플핸 추천 목록 (2026-12-05 사용자 룰) ─────────────────────────────
// 오늘·내일 경기 전 축구 전 경기 중 피나클 오픈 대비 정배 배당 ↑ · 역배 배당 ↓ (크기 상관없이) →
//   정배 1.80↑ = 역배 +0.5 · 정배 1.40~1.79 = 역배 +1.5 · 정배 1.10~1.39 = 역배 +2.5
interface Row { id: string; league: string; start: string; home: string; away: string; f: PinFair | null; r: PlusPick | null; d: DogPick | null }

export default function SoccerPlusList({ onGoBet }: { onGoBet?: (t: RulebookBet) => void }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [showRest, setShowRest] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let off = false
    setRows(null)
    ;(async () => {
      const sch = await loadSchedules('soccer')
      const now = Date.now()
      const games = sch.flatMap(s => s.games.map(g => ({ ...g, league: s.league })))
        .filter(g => gameState(g, now) === 'pre').sort((a, b) => a.start.localeCompare(b.start))
      const pin = await loadPinFair(games.map(g => g.id))
      if (off) return
      setRows(games.map(g => {
        const f = pin[g.id] ?? null, t = f?.total['2.5']
        return { id: g.id, league: g.league, start: g.start, home: koName(g.home.name), away: koName(g.away.name), f, r: f ? plusPick(f.history) : null, d: f ? dogPick(f.history, mainAhOf(f), t ? { o: t.over.odds, u: t.under.odds } : null) : null }
      }))
    })()
    return () => { off = true }
  }, [reload])

  const when = (iso: string) => { const d = dayjs(iso); return `${d.format('YYYY-MM-DD') === dayjs().format('YYYY-MM-DD') ? '오늘' : d.format('M/D')} ${d.format('HH:mm')}` }
  const cell: React.CSSProperties = { padding: '7px 6px', borderBottom: '1px solid var(--border)', fontSize: 12, verticalAlign: 'top' }
  const num: React.CSSProperties = { fontFamily: 'var(--font-num)' }
  const hits = (rows ?? []).filter(x => x.d)
  const rest = (rows ?? []).filter(x => !x.d)
  const nm = (x: Row, s: 'home' | 'away') => (s === 'home' ? x.home : x.away)
  const flow = (x: Row) => x.r && <span style={num}>
    정배 {x.r.favOpen.toFixed(2)} → <b>{x.r.favNow.toFixed(2)}</b> · 역배 {x.r.dogOpen.toFixed(2)} → <b>{x.r.dogNow.toFixed(2)}</b> · 역배 확률 {x.r.dogUp >= 0 ? '+' : ''}{x.r.dogUp.toFixed(1)}%p{x.r.drawUp != null ? ` · 무 ${x.r.drawUp >= 0 ? '+' : ''}${x.r.drawUp.toFixed(1)}%p` : ''}{x.r.recFav ? ' · 최근 정배 쪽' : ''}
  </span>

  return (
    <div className="card" style={{ padding: '12px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <span style={{ fontSize: 15, fontWeight: 800 }}>📈 역배 플핸 추천</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>오늘·내일 경기 전 · 피나클 오픈 대비 역배 쪽 흐름(정배 그대로·↑ & 역배 그대로·↓) 또는 정배 쪽 2%p↑ 쏠림의 반대 · 사이트 최소 배당 이상일 때만</span>
        <button type="button" className="btn" onClick={() => setReload(x => x + 1)} style={{ marginLeft: 'auto', fontSize: 11, padding: '3px 10px' }}>새로고침</button>
      </div>
      {!rows ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>찾는 중…</div> : <>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', margin: '4px 0 8px' }}>
          경기 {rows.length} · <b style={{ color: 'var(--green)' }}>추천 {hits.length}</b> · 해당 없음 {rest.length}
        </div>
        {hits.length > 0 && (
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <tbody>
              {hits.map(x => (
                <tr key={x.id}>
                  <td style={{ ...cell, whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>{when(x.start)}<div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{leagueLabel(x.league)}</div></td>
                  <td style={cell}>{x.home} vs {x.away}</td>
                  <td style={cell}>
                    <b style={{ color: 'var(--green)', fontSize: 13 }}>{nm(x, x.d!.side)} +{x.d!.line}</b>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}><PlusMinTag f={x.f} line={x.d!.line} /><PlusLineOdds f={x.f} side={x.d!.side} line={x.d!.line} /></div>
                  </td>
                  <td style={{ ...cell, fontSize: 11 }}>{x.d!.from === 'steam' && <b>정배 쪽 쏠림 반대 · </b>}{flow(x)}</td>
                  <td style={{ ...cell, textAlign: 'right' }}>
                    {onGoBet && <button type="button" className="btn" style={{ fontSize: 11, padding: '3px 10px' }}
                      onClick={() => onGoBet({ sport: 'soccer', league: x.league, gameId: x.id, preset: { side: x.d!.side, opt: `${x.d!.line} H`, odds: null } })}>베팅 →</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rest.length > 0 && (
          <div style={{ marginTop: 10 }}>
            <button type="button" className="btn" onClick={() => setShowRest(v => !v)} style={{ fontSize: 11, padding: '3px 10px' }}>해당 없음 {rest.length}경기 {showRest ? '▲' : '▼'}</button>
            {showRest && (
              <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 6, opacity: 0.75 }}>
                <tbody>
                  {rest.map(x => (
                    <tr key={x.id}>
                      <td style={{ ...cell, whiteSpace: 'nowrap', color: 'var(--text-secondary)' }}>{when(x.start)}<div style={{ fontSize: 10, color: 'var(--text-muted)' }}>{leagueLabel(x.league)}</div></td>
                      <td style={cell}>{x.home} vs {x.away}</td>
                      <td style={{ ...cell, fontSize: 11, color: 'var(--text-muted)' }}>{!x.f ? '피나클 배당 없음' : x.r ? `${x.r.line ? `구간 +${x.r.line} · ` : ''}${x.r.why}` : '–'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}
      </>}
    </div>
  )
}
