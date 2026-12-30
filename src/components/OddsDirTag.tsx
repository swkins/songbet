import { type OddsDir } from '../lib/oddsDir'
import { fmtLine } from '../lib/odds'

const pct = (x: number) => `${x > 0 ? '+' : ''}${x.toFixed(1)}%p`
const lineTxt = (d: OddsDir) => (d.lineOpen == null || d.lineNow == null ? '' : d.lineOpen === d.lineNow ? '' : `${fmtLine(d.lineOpen)}→${fmtLine(d.lineNow)}`)

// NBA 오픈 대비 배당 방향 배지 (2026-12-31 사용자 요청) — 추천이 아니라 참고용
export default function OddsDirTag({ d, hName, aName }: { d: OddsDir | null; hName: string; aName: string }) {
  if (!d) return null
  const c = !d.side ? 'var(--text-muted)' : d.big ? 'var(--cyan)' : 'var(--text-secondary)'
  const ln = lineTxt(d)
  const tip = ['오픈 대비 배당 방향 (추천 아님)',
    d.ml ? `${hName} ${d.ml.openH.toFixed(2)}→${d.ml.nowH.toFixed(2)} · ${aName} ${d.ml.openA.toFixed(2)}→${d.ml.nowA.toFixed(2)}` : '',
    d.fav == null ? '' : d.fav ? '정배 쪽' : '역배 쪽', d.split ? '일반승과 핸디 기준점이 반대로 움직임' : ''].filter(Boolean).join(' · ')
  return <span title={tip} style={{ padding: '0 5px', borderRadius: 6, border: `1px solid ${d.big && d.side ? 'var(--cyan)' : 'var(--border)'}`, color: c, fontFamily: 'var(--font-body)', fontSize: 10, fontWeight: 700, whiteSpace: 'nowrap' }}>
    {d.side ? `→ ${d.side === 'home' ? hName : aName} ${pct(d.pp)}${ln ? ` · ${ln}` : ''}${d.split ? ' 엇갈림' : ''}` : '오픈 그대로'}
  </span>
}

// 분석 칸 — 같은 값을 풀어서
export function OddsDirBox({ d, hName, aName }: { d: OddsDir | null; hName: string; aName: string }) {
  const s = d?.side === 'away' ? -1 : 1
  const home = (x: number | null) => (x == null ? null : x * s || 0)
  const o = home(d?.lineOpen ?? null), n = home(d?.lineNow ?? null)
  return <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', background: 'var(--bg-elevated)', marginTop: 10 }}>
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
      <span style={{ fontSize: 13, fontWeight: 800 }}>오픈 대비 배당 방향</span>
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>참고용 — 추천 아님</span>
    </div>
    {!d ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>배당 기록이 아직 없습니다.</div> : <>
      <div style={{ fontSize: 16, fontWeight: 800 }}>
        {d.side ? `${d.side === 'home' ? hName : aName} 쪽` : '오픈 그대로'}
        {d.side && <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}> {d.fav == null ? '' : d.fav ? '정배 · ' : '역배 · '}승률 {pct(d.pp)}</span>}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4, lineHeight: 1.6 }}>
        {d.ml && <div>일반승 {hName} {d.ml.openH.toFixed(2)} → {d.ml.nowH.toFixed(2)} · {aName} {d.ml.openA.toFixed(2)} → {d.ml.nowA.toFixed(2)}</div>}
        {o != null && n != null && <div>핸디 {hName} {fmtLine(o)} → {fmtLine(n)}{o === n ? ' (그대로)' : ''}</div>}
        {d.split && <div style={{ color: 'var(--red)' }}>일반승과 핸디 기준점이 반대로 움직였습니다.</div>}
      </div>
    </>}
  </div>
}
