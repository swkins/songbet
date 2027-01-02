import dayjs from 'dayjs'
import { useEffect, useRef, useState } from 'react'
import type { OddsLine } from '../lib/odds'
import { MODEL_SRC, type ModelRow } from './NbaModelBox'

// 배당(핸디 기준점)과 외부 모델 3곳의 예상 점수차를 한 그래프에 (2027-01-02 사용자 요청 — NBA 분석 창을 배당 흐름·모델로 채움). 추천 아님
// 세로 = 홈팀 기준 점수차 (위 = 홈 쪽). 기준점 -8.5는 '홈 8.5점 승'으로 그린다. 바뀐 때만 기록이라 계단선
interface Pt { t: number; v: number }
const H = 230, L = 76, R = 14, T = 12, B = 24

export default function NbaFlowChart({ lines, models, start, hName, aName }: { lines: OddsLine[]; models: ModelRow[] | null; start: string; hName: string; aName: string }) {
  const box = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(640)
  const [hov, setHov] = useState<number | null>(null)
  useEffect(() => {
    if (!box.current) return
    const o = new ResizeObserver(e => setW(Math.max(280, e[0].contentRect.width)))
    o.observe(box.current)
    return () => o.disconnect()
  }, [])
  const series: { name: string; color: string; wide?: boolean; pts: Pt[] }[] = [
    { name: '핸디 기준점', color: 'var(--text-primary)', wide: true, pts: lines.map(l => ({ t: Date.parse(l.fetched_at), v: -Number(l.line) || 0 })) },
    ...MODEL_SRC.map(s => ({ name: s.name, color: s.color, pts: (models ?? []).filter(r => r.src === s.key).map(r => ({ t: Date.parse(r.fetched_at), v: r.margin * s.k })) })),
  ].filter(s => s.pts.length)
  const all = series.flatMap(s => s.pts)
  const t1 = Math.min(Date.now(), dayjs(start).valueOf()), t0 = Math.min(...all.map(p => p.t), t1 - 3600e3)
  const lo = Math.floor(Math.min(...all.map(p => p.v)) - 1), hi = Math.ceil(Math.max(...all.map(p => p.v)) + 1)
  const x = (t: number) => L + (w - L - R) * (t - t0) / (t1 - t0 || 1)
  const y = (v: number) => T + (H - T - B) * (hi - v) / (hi - lo || 1)
  const at = (s: Pt[], t: number) => { let r: Pt | null = null; for (const p of s) if (p.t <= t) r = p; return r }
  const txt = (v: number) => (Math.abs(v) < 0.05 ? '0점' : `${v > 0 ? hName : aName} ${Number(Math.abs(v).toFixed(1))}점`)
  const step = [1, 2, 3, 5, 10].find(s => (hi - lo) / s <= 5) ?? 20
  const ys: number[] = []; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) ys.push(v)
  const nT = w < 480 ? 3 : 5
  const path = (p: Pt[]) => p.map((q, i) => (i ? `H${x(q.t)}V${y(q.v)}` : `M${x(q.t)} ${y(q.v)}`)).join('') + `H${x(t1)}`
  const day = (t: number) => dayjs(t).format('M/D HH:mm')
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left
    setHov(Math.min(t1, Math.max(t0, t0 + (px - L) / (w - L - R) * (t1 - t0))))
  }
  return <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', background: 'var(--bg-elevated)' }}>
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
      <span style={{ fontSize: 13, fontWeight: 800 }}>기준점 · 모델 흐름</span>
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>예상 점수차 · 위로 갈수록 {hName}(홈), 아래로 갈수록 {aName}(원정) 쪽</span>
    </div>
    <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', margin: '6px 0 2px' }}>
      {series.map(s => <span key={s.name} style={{ fontSize: 11, color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
        <span style={{ width: 14, height: s.wide ? 3 : 2, background: s.color, borderRadius: 2 }} />{s.name} <b style={{ color: 'var(--text-primary)' }}>{txt(s.pts[s.pts.length - 1].v)}</b>
      </span>)}
    </div>
    <div ref={box} style={{ position: 'relative' }}>
      {!all.length ? <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '20px 0' }}>{models == null ? '불러오는 중…' : '배당·예측 기록이 아직 없습니다.'}</div> : <>
        <svg width={w} height={H} role="img" aria-label="핸디 기준점과 모델 예상 점수차 변화" style={{ display: 'block', touchAction: 'pan-y' }} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHov(null)}>
          {ys.map(v => <g key={v}>
            <line x1={L} x2={w - R} y1={y(v)} y2={y(v)} stroke={v === 0 ? 'var(--text-muted)' : 'var(--border)'} strokeWidth={1} />
            <text x={L - 6} y={y(v) + 3} textAnchor="end" fontSize={10} fill="var(--text-muted)">{txt(v).replace(/점$/, '')}</text>
          </g>)}
          {Array.from({ length: nT }, (_, i) => t0 + (t1 - t0) * i / (nT - 1)).map((t, i) => <text key={i} x={x(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === nT - 1 ? 'end' : 'middle'} fontSize={10} fill="var(--text-muted)">{day(t)}</text>)}
          {[...series].reverse().map(s => <g key={s.name}>
            <path d={path(s.pts)} fill="none" stroke={s.color} strokeWidth={s.wide ? 2.5 : 2} strokeLinejoin="round" />
            <circle cx={x(t1)} cy={y(s.pts[s.pts.length - 1].v)} r={4} fill={s.color} stroke="var(--bg-elevated)" strokeWidth={2} />
          </g>)}
          {hov != null && <line x1={x(hov)} x2={x(hov)} y1={T} y2={H - B} stroke="var(--text-muted)" strokeWidth={1} />}
        </svg>
        {hov != null && <div style={{ position: 'absolute', top: 6, pointerEvents: 'none', ...(x(hov) > w / 2 ? { right: w - x(hov) + 8 } : { left: x(hov) + 8 }), background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 6, padding: '6px 8px', fontSize: 11, whiteSpace: 'nowrap', lineHeight: 1.6 }}>
          <div style={{ color: 'var(--text-muted)' }}>{day(hov)}</div>
          {series.map(s => { const p = at(s.pts, hov); return p && <div key={s.name} style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 2, background: s.color }} />{s.name} <b>{txt(p.v)}</b></div> })}
        </div>}
      </>}
    </div>
  </div>
}
