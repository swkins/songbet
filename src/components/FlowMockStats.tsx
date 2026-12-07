import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { supabase } from '../lib/supabase'
import { koName } from '../lib/gameSchedule'

// ─── 예측 보고서 '배당 흐름 모의베팅' (2026-12-05 사용자 요청) ─────────────────────────────────
// mock_bets timing 'h5' = 경기 시작 5시간 전 피나클 기록으로 방법(fl_*)마다 자동 모의 베팅 (supabase/flow_mock_bets.sql).
// timing 'ov' = 농구 체급 방법(ov_tier) — 예측 저장 시각 피나클 기준점 (supabase/tier_flow_mock_bets.sql, 2026-12-07).
// 종목 탭 → 방법별 합계, 줄을 누르면 리그별 성적 + 최근 베팅.

interface Stat { league: string; sport: string | null; strategy: string; timing: string; market: 'spread' | 'total'; label: string | null; note: string | null; source: string | null; sort: number | null
  n: number; hits: number; pushes: number; profit: number | null; n7: number; hits7: number; pending: number }
interface Bet { id: number; league: string; game_date: string; home: string; away: string; side: string; line: number; odds: number; hit: boolean | null; push: boolean | null; result_home: number | null; result_away: number | null }

const SPORTS = [['soccer', '축구'], ['basketball', '농구'], ['volleyball', '배구']] as const
type Sport = typeof SPORTS[number][0]
const pct = (h: number, n: number) => n ? `${Math.round(h / n * 1000) / 10}%` : '–'
const roi = (p: number, n: number) => n ? Math.round(p / n * 1000) / 10 : null

function sideText(b: Bet, sport: Sport) {
  if (b.side === 'over' || b.side === 'under') return `${b.side === 'over' ? '오버' : '언더'} ${b.line}`
  const l = Number(b.line), home = b.side === 'home', mine = home ? l : -l
  return `${koName(home ? b.home : b.away)} ${mine > 0 ? '+' : ''}${mine}${sport === 'volleyball' ? '세트' : ''}`
}

export default function FlowMockStats() {
  const [sport, setSport] = useState<Sport>('soccer')
  const [stats, setStats] = useState<Stat[]>([])
  const [open, setOpen] = useState<string | null>(null)
  const [bets, setBets] = useState<Bet[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    supabase.from('v_mock_bet_stats').select('*').in('timing', ['h5', 'ov', 'pick', 'cba']).then(({ data }) => { setStats((data ?? []) as Stat[]); setLoading(false) })
  }, [])
  useEffect(() => {
    setBets([])
    if (!open) return
    supabase.from('mock_bets').select('id,league,game_date,home,away,side,line,odds,hit,push,result_home,result_away')
      .in('timing', ['h5', 'ov', 'pick', 'cba']).eq('strategy', open).eq('sport', sport).order('start_at', { ascending: false }).limit(50).then(({ data }) => setBets((data ?? []) as Bet[]))
  }, [open, sport])

  const rows = useMemo(() => {
    const m = new Map<string, { key: string; label: string; note: string | null; market: string; sort: number; n: number; h: number; pu: number; p: number; n7: number; h7: number; pend: number; lg: Stat[] }>()
    stats.filter(s => s.sport === sport).forEach(s => {
      if (!m.has(s.strategy)) m.set(s.strategy, { key: s.strategy, label: s.label ?? s.strategy, note: s.note, market: s.market, sort: s.sort ?? 999, n: 0, h: 0, pu: 0, p: 0, n7: 0, h7: 0, pend: 0, lg: [] })
      const r = m.get(s.strategy)!
      r.n += s.n; r.h += s.hits; r.pu += s.pushes; r.p += Number(s.profit ?? 0); r.n7 += s.n7; r.h7 += s.hits7; r.pend += s.pending; r.lg.push(s)
    })
    return [...m.values()].sort((a, b) => (roi(b.p, b.n + b.pu) ?? -999) - (roi(a.p, a.n + a.pu) ?? -999) || a.sort - b.sort)
  }, [stats, sport])

  const th: React.CSSProperties = { textAlign: 'left', fontWeight: 600, color: 'var(--text-muted)', padding: '3px 6px', fontSize: 10, borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
  const td: React.CSSProperties = { padding: '5px 6px', borderBottom: '1px solid var(--border)', fontSize: 12, verticalAlign: 'top' }
  const roiCell = (p: number, n: number) => { const r = roi(p, n); return <span style={{ fontWeight: 800, color: r == null ? 'var(--text-muted)' : r > 0 ? 'var(--green)' : 'var(--red)' }}>{r == null ? '–' : `${r > 0 ? '+' : ''}${r}%`}</span> }

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '12px 14px', background: 'var(--bg-elevated)', marginBottom: 10 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 14, fontWeight: 800 }}>배당 흐름 모의베팅 · 방법별</span>
        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>경기 시작 5시간 전 피나클 기록(오픈 = 시작 24시간 전, 축구 [72h] 방법은 72시간 전 → 그 시점)으로 자동 베팅 · 흐름 = 마진 뺀 확률 변화 · 미세 0.5%p · 강함 2%p · 과함 5%p · 배당 = 그 시점 피나클 · 수익률 = 1씩 걸었을 때 · 농구 '체급 높은 팀' 방법은 예측 저장 시각(NBA 21:30 · KBL·WKBL 경기 1시간쯤 전) 기준점 · 축구 '→ 승'은 승무패 정배 배당(무 = 실패) · 표본 100건 전엔 참고만</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
          {SPORTS.map(([k, t]) => (
            <button key={k} onClick={() => { setSport(k); setOpen(null) }} style={{ fontSize: 11, padding: '2px 8px', borderRadius: 4, cursor: 'pointer', border: `1px solid ${sport === k ? 'var(--gold-border)' : 'var(--border)'}`, background: sport === k ? 'var(--gold-bg)' : 'none', color: sport === k ? 'var(--gold)' : 'var(--text-secondary)' }}>{t}</button>
          ))}
        </div>
      </div>
      {loading ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>불러오는 중…</div> : !rows.length ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>아직 모의베팅이 없어요 (경기 5시간 전에 피나클 배당이 있으면 자동으로 걸어요)</div> : (
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr><th style={th}>방법</th><th style={th}>시장</th><th style={th}>적중</th><th style={th}>수익률</th><th style={th}>최근 7일</th><th style={th}>대기</th></tr></thead>
          <tbody>{rows.map(r => [
            <tr key={r.key} onClick={() => setOpen(open === r.key ? null : r.key)} style={{ cursor: 'pointer', background: open === r.key ? 'var(--gold-bg)' : undefined }}>
              <td style={{ ...td, fontWeight: 700 }}>{r.label}{r.note && <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400 }}>{r.note}</div>}</td>
              <td style={{ ...td, color: 'var(--text-secondary)' }}>{r.market === 'spread' ? '핸디' : '언오버'}</td>
              <td style={td}>{r.n ? `${r.h}/${r.n} (${pct(r.h, r.n)})` : '–'}{r.pu > 0 && <span style={{ fontSize: 10, color: 'var(--text-muted)' }}> 적특 {r.pu}</span>}</td>
              <td style={td}>{roiCell(r.p, r.n + r.pu)}</td>
              <td style={{ ...td, color: 'var(--text-secondary)' }}>{r.n7 ? `${r.h7}/${r.n7} (${pct(r.h7, r.n7)})` : '–'}</td>
              <td style={{ ...td, color: 'var(--text-muted)' }}>{r.pend || ''}</td>
            </tr>,
            open === r.key && (
              <tr key={r.key + '-x'}><td colSpan={6} style={{ ...td, background: 'var(--bg)' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
                  {r.lg.filter(s => s.n || s.pending).sort((a, b) => b.n - a.n).map(s => (
                    <span key={s.league} style={{ fontSize: 11, border: '1px solid var(--border)', borderRadius: 4, padding: '1px 6px' }}>
                      {s.league} {s.hits}/{s.n} {roiCell(Number(s.profit ?? 0), s.n + s.pushes)}
                    </span>
                  ))}
                </div>
                {!bets.length ? <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>불러오는 중…</span> : (
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr><th style={th}>날짜</th><th style={th}>리그</th><th style={th}>경기 (홈 - 원정)</th><th style={th}>픽</th><th style={th}>배당</th><th style={th}>결과</th></tr></thead>
                    <tbody>{bets.map(b => (
                      <tr key={b.id}>
                        <td style={td}>{dayjs(b.game_date).format('M/D')}</td>
                        <td style={{ ...td, color: 'var(--text-muted)' }}>{b.league}</td>
                        <td style={td}>{koName(b.home)} - {koName(b.away)}</td>
                        <td style={{ ...td, fontWeight: 700 }}>{sideText(b, sport)}</td>
                        <td style={{ ...td, fontFamily: 'var(--font-num)' }}>{Number(b.odds).toFixed(2)}</td>
                        <td style={td}>{b.result_home == null ? <span style={{ color: 'var(--text-muted)' }}>대기</span> : b.push ? '적특' : <span style={{ color: b.hit ? 'var(--green)' : 'var(--red)', fontWeight: 700 }}>{b.hit ? '✓' : '✗'} {b.result_home}-{b.result_away}</span>}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                )}
              </td></tr>
            ),
          ])}</tbody>
        </table>
      )}
    </div>
  )
}
