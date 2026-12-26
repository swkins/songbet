import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { loadSchedules, gameState, leagueLabel, koName } from '../lib/gameSchedule'
import { loadPinFair, type PinFair } from '../lib/fairOdds'
import { type DogPick } from '../lib/flowSignal'
import { PlusLineOdds, PlusMinTag, dogOfPin } from './FlowPickBox'
import type { RulebookBet } from './SoccerRulebook'

// ─── 역배 플핸 추천 목록 (2026-12-05 사용자 룰) ─────────────────────────────
// 2026-12-22 사용자 요청: 배당 흐름은 안 보고 정배 배당 구간 + 사이트 최소 배당으로만 (dogPick)
interface Row { id: string; league: string; start: string; home: string; away: string; f: PinFair | null; d: DogPick | null }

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
        const f = pin[g.id] ?? null
        return { id: g.id, league: g.league, start: g.start, home: koName(g.home.name), away: koName(g.away.name), f, d: dogOfPin(f, g.league) }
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
  const now = (x: Row) => { const n = x.f?.history[x.f.history.length - 1]; return n ? `${n.h.toFixed(2)} · ${n.d.toFixed(2)} · ${n.a.toFixed(2)}` : '' }

  return (
    <div className="card" style={{ padding: '12px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
        <span style={{ fontSize: 15, fontWeight: 800 }}>📈 역배 플핸 추천</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>오늘·내일 경기 전 · 정배 배당 구간으로만 (배당 흐름 안 봄) · 1.45~1.79 +1.5 · 1.10~1.29 +2.5 · 사이트 최소 배당 이상일 때만</span>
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
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}><PlusMinTag d={x.d!} /><PlusLineOdds f={x.f} side={x.d!.side} line={x.d!.line} /></div>
                  </td>
                  <td style={{ ...cell, fontSize: 11 }}><span style={num}>승무패 {now(x)}</span></td>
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
                      <td style={{ ...cell, fontSize: 11, color: 'var(--text-muted)' }}>{!x.f ? '해외 배당 없음' : `승무패 ${now(x)} — 정배 1.80 이상 · 정배 승 구간(1.30~1.44) · 1.10 미만 · 위험구간 · 2.5 오버 배당 없음 중 하나`}</td>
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
