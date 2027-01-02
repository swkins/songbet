import { Fragment } from 'react'
import { vbParts, vbScore, type VbForm, type VbPartKey } from '../lib/vbForm'
import { sgn, type VbPick } from '../lib/vbRule'

// 송모델 설명 그래프 (2027-01-02 사용자 요청): ① 배당 승률 vs 송모델 승률 ② 요소마다 추천 팀 승률을 몇 %p 올리고 내렸나 + 이유
//  요소를 차례로 더해 가며 늘어난 만큼을 %p로 보여 준다 → 다 더하면 두 승률의 차이와 정확히 같다
const num: React.CSSProperties = { fontFamily: 'var(--font-num)', fontWeight: 700 }
const MODEL = 'var(--gold)', MARKET = '#7C8AB5', UP = 'var(--green)', DOWN = 'var(--red)'
const LABEL: Record<VbPartKey, string> = { form: '최근 경기력', tired: '풀세트 피로', close: '접전 세트 운', out: '용병 결장' }

export default function VbModelChart({ form, r, home, away }: { form: VbForm; r: VbPick; home: string; away: string }) {
  const s = r.side === 'home' ? 1 : -1, me = r.side === 'home' ? home : away, op = r.side === 'home' ? away : home
  const sg = (z: number) => 1 / (1 + Math.exp(-z))
  let z = Math.log(r.qSide / (1 - r.qSide))
  const rows = vbParts(form).map(p => { const a = sg(z); z += s * p.z; return { ...p, d: 100 * (sg(z) - a) } })
  const max = Math.max(3, ...rows.map(x => Math.abs(x.d)))
  const H = form.home, A = form.away, hs = vbScore(H), as = vbScore(A), sd = s * (hs.total - as.total), gap = 100 * (r.pSide - r.qSide)
  const closeTxt = (v: number) => (v >= 0.05 ? '더 땀' : v <= -0.05 ? '더 잃음' : '반반')
  const tired = [H.tired && home, A.tired && away].filter(Boolean), outs = [H.out && `${home} ${H.out}`, A.out && `${away} ${A.out}`].filter(Boolean)
  const why: Record<VbPartKey, string> = {
    form: `최근 4경기 배당 예상 대비 ${home} ${sgn(hs.form, 2)}점 · ${away} ${sgn(as.form, 2)}점 → ${Math.abs(form.d) < 0.005 ? '거의 같음' : `${form.d > 0 ? home : away} 쪽이 ${Math.abs(hs.form - as.form).toFixed(2)}점 나음`}`,
    tired: tired.length ? `${tired.join(' · ')}: 직전 5세트 경기 뒤 2일 이하로 쉼${tired.length === 2 ? ' → 서로 상쇄' : ''}` : '두 팀 다 해당 없음',
    close: `3점 차 이내 세트를 ${home} ${closeTxt(H.close)}(${sgn(hs.close, 2)}점) · ${away} ${closeTxt(A.close)}(${sgn(as.close, 2)}점) → 많이 딴 팀은 운이 좋았다고 보고 깎음`,
    out: outs.length ? `${outs.join(' · ')} 직전 경기에 거의 안 뜀${outs.length === 2 ? ' → 서로 상쇄' : ''}` : '두 팀 다 주공격 용병이 직전 경기에 뜀',
  }
  const top = [...rows].sort((a, b) => b.d - a.d)[0], low = [...rows].sort((a, b) => a.d - b.d)[0]
  const bar = (label: string, p: number, c: string) => (
    <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr 52px', gap: 8, alignItems: 'center', marginTop: 4 }} title={`${label} ${me} ${(100 * p).toFixed(1)}% · ${op} ${(100 - 100 * p).toFixed(1)}%`}>
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span style={{ position: 'relative', height: 14, background: 'var(--border-light)', borderRadius: 4 }}>
        <span style={{ position: 'absolute', inset: 0, right: 'auto', width: `${100 * p}%`, background: c, borderRadius: '0 4px 4px 0' }} />
        <span style={{ position: 'absolute', left: '50%', top: -2, bottom: -2, width: 1, background: 'var(--text-muted)' }} />
      </span>
      <span style={{ ...num, textAlign: 'right' }}>{(100 * p).toFixed(1)}%</span>
    </div>
  )
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 6, padding: '8px 10px', marginTop: 8, fontSize: 11 }}>
      <div style={{ fontSize: 12, fontWeight: 800 }}>{me} 승률 비교 <span style={{ fontSize: 10, fontWeight: 400, color: 'var(--text-muted)' }}>가운데 줄 = 50%</span></div>
      {bar('배당', r.qSide, MARKET)}
      {bar('송모델', r.pSide, MODEL)}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'baseline', marginTop: 10 }}>
        <b style={{ fontSize: 12 }}>송모델 점수</b>
        <span>{home} <b style={{ ...num, fontSize: 15 }}>{hs.total.toFixed(2)}</b></span><span>{away} <b style={{ ...num, fontSize: 15 }}>{as.total.toFixed(2)}</b></span>
        <span style={{ color: 'var(--text-secondary)' }}>{me} {sgn(sd, 2)}점 → 승률 {sgn(gap)}%p</span>
      </div>
      <div style={{ fontSize: 12, fontWeight: 800, marginTop: 12 }}>왜 {sgn(gap)}%p 차이가 났나 <span style={{ fontSize: 10, fontWeight: 400, color: 'var(--text-muted)' }}>오른쪽 = {me} 승률을 올림 · 왼쪽 = 내림</span></div>
      {top.d >= 0.05 && <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>가장 크게 올린 것 <b style={{ color: 'var(--text-primary)' }}>{LABEL[top.key]}</b>{low.d <= -0.05 && <> · 가장 크게 깎은 것 <b style={{ color: 'var(--text-primary)' }}>{LABEL[low.key]}</b></>}</div>}
      <div style={{ display: 'grid', gridTemplateColumns: '76px 1fr 52px', columnGap: 8, alignItems: 'center', marginTop: 4 }}>
        {rows.map(x => {
          const w = 50 * Math.abs(x.d) / max, zero = Math.abs(x.d) < 0.05
          return <Fragment key={x.key}>
            <span style={{ marginTop: 6 }}>{LABEL[x.key]}</span>
            <span style={{ position: 'relative', height: 12, marginTop: 6 }} title={`${LABEL[x.key]} ${sgn(x.d)}%p\n${why[x.key]}`}>
              <span style={{ position: 'absolute', left: '50%', top: -3, bottom: -3, width: 1, background: 'var(--text-muted)' }} />
              {!zero && <span style={{ position: 'absolute', top: 0, bottom: 0, width: `${w}%`, ...(x.d > 0 ? { left: '50%', background: UP, borderRadius: '0 4px 4px 0' } : { right: '50%', background: DOWN, borderRadius: '4px 0 0 4px' }) }} />}
            </span>
            <span style={{ ...num, marginTop: 6, textAlign: 'right', color: zero ? 'var(--text-muted)' : undefined }}>{zero ? '0' : `${sgn(x.d)}%p`}</span>
            <span style={{ gridColumn: '1 / -1', fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>{why[x.key]}</span>
          </Fragment>
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--border)', marginTop: 8, paddingTop: 5, fontWeight: 800 }}>
        <span>배당 {(100 * r.qSide).toFixed(1)}% → 송모델 {(100 * r.pSide).toFixed(1)}%</span><span style={num}>{sgn(gap)}%p</span>
      </div>
    </div>
  )
}
