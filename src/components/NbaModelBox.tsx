import dayjs from 'dayjs'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { fmtLine } from '../lib/odds'

// NBA 외부 모델 예측 3곳 (2027-01-02 사용자 요청 — 참고용, 추천 아님). 수집·성적 supabase/nba_models.sql (매시간, 바뀐 때만 한 줄)
type Src = 'espn' | 'basketlog' | 'margin'
interface Row { src: Src; margin: number; p_home: number | null; fetched_at: string }
interface Rec { src: Src; n: number; w: number }
const SRC: { key: Src; name: string; url: string; k: number }[] = [
  { key: 'espn', name: 'ESPN BPI', url: 'https://www.espn.com/nba/bpi', k: 1 },
  { key: 'basketlog', name: 'Basketlog', url: 'https://basketlog-app.com', k: 1 },
  { key: 'margin', name: 'The Margin', url: 'https://themarginsports.com/nba/games/', k: 1.15 },   // 점수차를 기준점의 87%로 작게 봐서 보정 (이번 시즌 491경기)
]
const MIN_GAP = 2   // 기준점과 이만큼(점) 미만이면 '비슷'

/** line = 홈 기준 핸디 기준점 (-8.5 = 홈 마핸) */
export default function NbaModelBox({ gameId, line, hName, aName }: { gameId: string; line: number | null; hName: string; aName: string }) {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [rec, setRec] = useState<Rec[]>([])
  useEffect(() => {
    let off = false
    setRows(null)
    supabase.from('nba_model_preds').select('src,margin,p_home,fetched_at').eq('game_id', gameId).order('fetched_at')
      .then(r => { if (!off) setRows(((r.data ?? []) as Row[]).map(x => ({ ...x, margin: Number(x.margin), p_home: x.p_home == null ? null : Number(x.p_home) }))) })
    supabase.from('v_nba_model_record').select('src,n,w').then(r => { if (!off) setRec((r.data ?? []) as Rec[]) })
    return () => { off = true }
  }, [gameId])

  const win = (m: number) => (Math.abs(m) < 0.05 ? '동점' : `${m > 0 ? hName : aName} ${Math.abs(m).toFixed(1)}점 승`)
  const pick = (gap: number) => (line == null ? '' : gap > 0 ? `${hName} ${fmtLine(line)}` : `${aName} ${fmtLine(-line || 0)}`)
  const list = SRC.map(s => {
    const r = (rows ?? []).filter(x => x.src === s.key)
    if (!r.length) return { ...s, now: null, open: null, last: null, gap: null }
    const open = r[0].margin * s.k, last = r[r.length - 1]
    const now = last.margin * s.k
    return { ...s, now, open, last, gap: line == null ? null : now + line }   // + = 홈 핸디 쪽
  })
  const got = list.filter(x => x.now != null)
  const gaps = got.filter(x => x.gap != null).map(x => x.gap as number)
  const avg = gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null
  const same = avg == null ? 0 : gaps.filter(g => Math.sign(g) === Math.sign(avg)).length
  const mv = got.length ? got.reduce((a, x) => a + (x.now! - x.open!), 0) / got.length : 0
  const sub = { fontSize: 11, color: 'var(--text-secondary)' } as const

  return <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', background: 'var(--bg-elevated)', marginTop: 10 }}>
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
      <span style={{ fontSize: 13, fontWeight: 800 }}>모델 예측 3곳</span>
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>참고용 — 추천 아님</span>
    </div>
    {rows == null ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>불러오는 중…</div>
      : !got.length ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>저장된 예측이 아직 없습니다.</div> : <>
        {avg != null && <div style={{ fontSize: 15, fontWeight: 800 }}>
          {Math.abs(avg) < MIN_GAP ? '기준점과 비슷' : `${pick(avg)} 쪽`}
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}> 평균 {Math.abs(avg).toFixed(1)}점 차이 · {gaps.length}곳 중 {same}곳 {Math.abs(avg) < MIN_GAP ? pick(avg) : '같은 쪽'}</span>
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
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6 }}>핸디 성적 = 시작 12시간 전 예측·기준점 (본전 52.4%) · The Margin은 점수차를 작게 봐서 1.15배로 보정 · 매시간 확인</div>
      </>}
  </div>
}
