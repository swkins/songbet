import dayjs from 'dayjs'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fmtLine } from '../lib/odds'
import { MODEL_SRC, nbaModelPick, type ModelRow, type Src } from '../lib/nbaModels'

// NBA 외부 모델 예측 3곳 (2027-01-02 사용자 요청 — 2027-01-02부터 추천도 이걸로). 수집·성적 supabase/nba_models.sql (3시간마다, 바뀐 때만 한 줄)
interface Rec { src: Src; n: number; w: number }
/** line = 홈 기준 핸디 기준점 (-8.5 = 홈 마핸) */
export default function NbaModelBox({ rows, line, hName, aName }: { rows: ModelRow[] | null; line: number | null; hName: string; aName: string }) {
  const [rec, setRec] = useState<Rec[]>([])
  useEffect(() => {
    let off = false
    supabase.from('v_nba_model_record').select('src,n,w').then(r => { if (!off) setRec((r.data ?? []) as Rec[]) })
    return () => { off = true }
  }, [])

  const win = (m: number) => (Math.abs(m) < 0.05 ? '동점' : `${m > 0 ? hName : aName} ${Math.abs(m).toFixed(1)}점 승`)
  const pick = (gap: number) => (line == null ? '' : gap > 0 ? `${hName} ${fmtLine(line)}` : `${aName} ${fmtLine(-line || 0)}`)
  const list = MODEL_SRC.map(s => {
    const r = (rows ?? []).filter(x => x.src === s.key)
    if (!r.length) return { ...s, now: null, open: null, last: null, gap: null }
    const open = r[0].margin * s.k, last = r[r.length - 1]
    const now = last.margin * s.k
    return { ...s, now, open, last, gap: line == null ? null : now + line }   // + = 홈 핸디 쪽
  })
  const got = list.filter(x => x.now != null)
  const pk = nbaModelPick(rows ?? [], line)
  const mv = got.length ? got.reduce((a, x) => a + (x.now! - x.open!), 0) / got.length : 0
  // 시각마다 세 곳 값 (그 시각까지 마지막 값, 바뀐 칸만 굵게) — 배당 변동표처럼 맨 위가 최신
  const times = [...new Set((rows ?? []).map(r => dayjs(r.fetched_at).format('M/D HH:mm')))]
  const hist = times.map(t => ({ t, v: MODEL_SRC.map(s => {
    const upto = (rows ?? []).filter(r => r.src === s.key && times.indexOf(dayjs(r.fetched_at).format('M/D HH:mm')) <= times.indexOf(t))
    const last = upto[upto.length - 1]
    return last ? { m: last.margin * s.k, ch: upto.length > 1 && dayjs(last.fetched_at).format('M/D HH:mm') === t } : null
  }) })).reverse()
  const sub = { fontSize: 11, color: 'var(--text-secondary)' } as const

  return <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', background: 'var(--bg-elevated)' }}>
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
      <span style={{ fontSize: 13, fontWeight: 800 }}>모델 예측 3곳</span>
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>3곳 평균이 기준점보다 기우는 쪽 · +2.5 이하(원정은 +3.5까지)는 승 · 검증 전이라 소액</span>
    </div>
    {rows == null ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>불러오는 중…</div>
      : !got.length ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>저장된 예측이 아직 없습니다.</div> : <>
        {pk && <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--gold)' }}>
          추천 {pk.side === 'home' ? hName : aName} {pk.win ? '승' : fmtLine(pk.betLine)} {'★'.repeat(pk.stars)}
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}> {pk.verdict}</span>
        </div>}
        <div style={{ ...sub, marginTop: 2 }}>예측 흐름: {Math.abs(mv) < 0.3 ? '처음과 비슷' : `${mv > 0 ? hName : aName} 쪽으로 평균 ${Math.abs(mv).toFixed(1)}점`}{line == null ? ' · 핸디 기준점이 아직 없습니다' : ''}</div>
        <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 8, fontSize: 12 }}>
          <thead><tr style={{ color: 'var(--text-muted)', fontSize: 10, textAlign: 'left' }}>{['모델', '처음', '지금', '승률', '기준점 대비', '핸디 성적'].map(h => <th key={h} style={{ padding: '3px 6px 3px 0', fontWeight: 600, whiteSpace: 'nowrap' }}>{h}</th>)}</tr></thead>
          <tbody>{list.map(x => {
            const r = rec.find(y => y.src === x.key)
            const p = x.last?.p_home
            const td = { padding: '4px 6px 4px 0', borderTop: '1px solid var(--border)', whiteSpace: 'nowrap' } as const
            return <tr key={x.key}>
              <td style={td}><a href={x.url} target="_blank" rel="noreferrer" style={{ color: 'var(--text-primary)', fontWeight: 700 }}>{x.name}</a></td>
              <td style={{ ...td, color: 'var(--text-secondary)' }}>{x.open == null ? '–' : win(x.open)}</td>
              <td style={{ ...td, fontWeight: 700 }} title={x.last ? `${dayjs(x.last.fetched_at).format('M/D HH:mm')}에 바뀐 값` : ''}>{x.now == null ? '–' : win(x.now)}</td>
              <td style={td}>{p == null ? '–' : `${p >= 0.5 ? hName : aName} ${Math.round(Math.max(p, 1 - p) * 100)}%`}</td>
              <td style={td}>{x.gap == null ? '–' : Math.abs(x.gap) < 0.05 ? '같음' : `${pick(x.gap)} · ${Math.abs(x.gap).toFixed(1)}점`}</td>
              <td style={{ ...td, color: 'var(--text-secondary)' }}>{r?.n ? `${r.w}/${r.n} (${Math.round(r.w / r.n * 100)}%)` : '기록 쌓는 중'}</td>
            </tr>
          })}</tbody>
        </table></div>
        {hist.length > 1 && <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', marginTop: 12, fontSize: 12 }}>
          <thead><tr style={{ color: 'var(--text-muted)', fontSize: 10, textAlign: 'left' }}>{['바뀐 시각', ...MODEL_SRC.map(x => x.name)].map(h => <th key={h} style={{ padding: '3px 6px 3px 0', fontWeight: 600, whiteSpace: 'nowrap' }}>{h}</th>)}</tr></thead>
          <tbody>{hist.slice(0, 12).map(x => <tr key={x.t}>
            <td style={{ padding: '4px 6px 4px 0', borderTop: '1px solid var(--border)', color: 'var(--text-secondary)', whiteSpace: 'nowrap' }}>{x.t}</td>
            {x.v.map((y, i) => <td key={i} style={{ padding: '4px 6px 4px 0', borderTop: '1px solid var(--border)', whiteSpace: 'nowrap', fontWeight: y?.ch ? 700 : 400, color: y?.ch ? 'var(--text-primary)' : 'var(--text-muted)' }}>{y ? win(y.m) : '–'}</td>)}
          </tr>)}</tbody>
        </table></div>}
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6 }}>핸디 성적 = 시작 12시간 전 예측·기준점 (본전 52.4%) · The Margin은 점수차를 작게 봐서 1.15배로 보정 · 3시간마다 확인</div>
      </>}
  </div>
}
