import { Fragment, useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { loadPinFair, OPEN_BEFORE_H, type PinFair } from '../lib/fairOdds'
import { koName } from '../lib/gameSchedule'
import { trendColor } from './OddsHistory'

// 배당 칸 색 (2026-12-03 사용자 요청): 바로 전 배당보다 떨어지면 숫자 빨강 · 오르면 초록, 그대로면 기본색 (화살표 없이)
function OddCell({ v, prev, style }: { v: number; prev?: number; style: React.CSSProperties }) {
  const d = prev == null ? 0 : Math.round((v - prev) * 100) / 100
  return <td style={{ ...style, textAlign: 'center', fontWeight: 600, color: trendColor(d) ?? style.color }}>{v.toFixed(2)}</td>
}
// 표 칸 너비 고정 (사용자 요청 — 팀 이름 길이에 따라 배당 칸이 벌어지지 않게): 시각 칸 + 나머지 같은 너비, 머리글은 넘치면 …
const fixedTable: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }
const thFix: React.CSSProperties = { padding: '3px 6px', fontSize: 10, color: 'var(--text-muted)', textAlign: 'center', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
function Cols({ n }: { n: number }) {
  return <colgroup><col style={{ width: 92 }} />{Array.from({ length: n }, (_, i) => <col key={i} />)}</colgroup>
}

// 축구 분석 칸: 피나클 배당 흐름 (2026-12-03 사용자 요청 — 공정 배당 표는 빼고 흐름만 좌우로)
// 가로 세 칸 나란히 (2026-12-03 사용자 요청): 승무패 흐름 | 핸디 흐름 | 언오버 흐름 (좁으면 아래로 내려감). 핸디·언오버는 기준점마다 따로 (피나클 ±0.5·±1.5·±2.5 / 1.5·2.5·3.5).
const box: React.CSSProperties = { border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', background: 'var(--bg-elevated)', minWidth: 0 }

export default function PinFairBox({ gameId, home, away }: { gameId: string; home: { name?: string }; away: { name?: string } }) {
  const [f, setF] = useState<PinFair | null | undefined>(undefined)
  useEffect(() => {
    let off = false
    setF(undefined)
    loadPinFair([gameId]).then(m => { if (!off) setF(m[gameId] ?? null) }).catch(() => { if (!off) setF(null) })
    return () => { off = true }
  }, [gameId])
  if (f === undefined) return null
  if (!f) return <div style={{ ...box, marginTop: 10 }}>
    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 — 이 경기는 아직 연결 전</div>
  </div>
  const H = koName(home.name), A = koName(away.name)
  const sg = (x: number) => (x > 0 ? `+${x}` : String(x))
  // 핸디: 홈 기준 키 → 정배 쪽 마핸 이름으로 (정배 = 지금 승무패 확률 높은 쪽)
  const favHome = !f.ml || f.ml.home.p >= f.ml.away.p
  const spKeys = Object.keys(f.lineHist).filter(k => k.startsWith('spread|')).map(k => Number(k.split('|')[1]))
    .sort((a, b) => Math.abs(a) - Math.abs(b) || (favHome ? a - b : b - a))
  const toKeys = Object.keys(f.lineHist).filter(k => k.startsWith('total|')).map(k => Number(k.split('|')[1])).sort((a, b) => a - b)
  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 10, alignItems: 'flex-start' }}>
      <div style={{ ...box, flex: '1 1 300px' }}>
        <OddsFlow f={f} H={H} A={A} />
      </div>
      <div style={{ ...box, flex: '1 1 300px' }}>
        <LineFlow title="핸디 흐름" f={f} market="spread" keys={spKeys} def={spKeys.find(l => Math.abs(l) === 0.5) ?? spKeys[0]}
          chip={l => `${H} ${sg(l)}`} aName={l => `${H} ${sg(l)}`} bName={l => `${A} ${sg(-l)}`} first />
      </div>
      <div style={{ ...box, flex: '1 1 300px' }}>
        <LineFlow title="언오버 흐름" f={f} market="total" keys={toKeys} def={toKeys.includes(2.5) ? 2.5 : toKeys[0]}
          chip={l => String(l)} aName={l => `${l} 오버`} bName={l => `${l} 언더`} first />
      </div>
    </div>
  )
}

// 핸디·언오버 기준점 하나의 흐름 — 위 = 지금, 처음 받은 값 대비 확률 변화, 한 번에 2%p+ 움직인 줄 ⚡
function LineFlow({ title, f, market, keys, def, chip, aName, bName, first }: {
  title: string; f: PinFair; market: 'spread' | 'total'; keys: number[]; def?: number
  chip: (l: number) => string; aName: (l: number) => string; bName: (l: number) => string; first?: boolean
}) {
  const [sel, setSel] = useState<number | undefined>(def)
  const l = sel != null && keys.includes(sel) ? sel : def
  const head = <div style={{ fontSize: 12, fontWeight: 800, marginTop: first ? 0 : 12, marginBottom: 4 }}>{title}</div>
  if (l == null) return <>{head}<div style={{ fontSize: 11, color: 'var(--text-muted)' }}>피나클 기록 없음</div></>
  const hs = f.lineHist[`${market}|${l}`] ?? []
  const o = hs[0], n = hs[hs.length - 1]
  const pp = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%p`
  const col = (x: number) => (Math.abs(x) < 0.005 ? 'var(--text-muted)' : x > 0 ? 'var(--green)' : 'var(--red)')
  const td: React.CSSProperties = { padding: '3px 6px', fontSize: 11, textAlign: 'right', fontFamily: 'var(--font-num)', whiteSpace: 'nowrap' }
  const rows = [...hs].reverse().slice(0, 12)
  const d = n.pa - o.pa
  return (
    <>
      {head}
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
        {keys.map(k => (
          <button key={k} type="button" onClick={() => setSel(k)} className="btn"
            style={{ padding: '2px 8px', fontSize: 11, fontWeight: k === l ? 800 : 500, borderColor: k === l ? 'var(--gold)' : undefined, color: k === l ? 'var(--gold)' : undefined }}>
            {chip(k)}
          </button>
        ))}
      </div>
      <div style={{ fontSize: 11, marginBottom: 4 }}>
        {openText(f, o.t)} · 바뀐 횟수 {hs.length - 1}번 · {aName(l)}{' '}
        <b style={{ color: col(d) }}>{(o.pa * 100).toFixed(1)}% → {(n.pa * 100).toFixed(1)}% ({pp(d)})</b>
        {Math.abs(d) >= 0.005 && <span style={{ color: 'var(--text-secondary)' }}> — 돈이 <b>{d > 0 ? aName(l) : bName(l)}</b> 쪽으로</span>}
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table style={fixedTable}>
          <Cols n={3} />
          <thead><tr>
            <th style={{ ...thFix, textAlign: 'left' }}>시각</th>
            <th style={thFix} title={aName(l)}>{aName(l)}</th>
            <th style={thFix} title={bName(l)}>{bName(l)}</th>
            <th style={thFix} title={`${aName(l)} 확률 변화`}>확률 변화</th>
          </tr></thead>
          <tbody>
            {rows.map((r, i) => {
              const prev = rows[i + 1]
              const ch = prev ? r.pa - prev.pa : 0
              const big = prev && Math.abs(ch) >= BIG
              return (
                <tr key={r.t} style={{ borderTop: '1px solid var(--border)', background: big ? 'var(--gold-bg)' : undefined }}>
                  <td style={{ ...td, textAlign: 'left', fontFamily: 'var(--font-body)' }}>{i === 0 ? '지금 · ' : ''}{dayjs(r.t).format('M/D HH:mm')}</td>
                  <OddCell v={r.a} prev={prev?.a} style={td} />
                  <OddCell v={r.b} prev={prev?.b} style={td} />
                  <td style={{ ...td, textAlign: 'center', color: col(ch) }}>{prev ? pp(ch) : '오픈'}{big ? ' ⚡' : ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

// 오픈 = 경기 시작 OPEN_BEFORE_H(72)시간 전 (2026-12-06 사용자 결정, fairOdds `cutRows`)
function openText(f: PinFair, t: string): string {
  if (f.beforeOpen && f.openAt) return `아직 오픈 전 — ${dayjs(f.openAt).format('M/D HH:mm')}(시작 ${OPEN_BEFORE_H}시간 전)부터 추적`
  return t === f.openAt ? `${dayjs(t).format('M/D HH:mm')} 오픈 (시작 ${OPEN_BEFORE_H}시간 전)` : `${dayjs(t).format('M/D HH:mm')} 오픈 (처음 받은 값 — ${OPEN_BEFORE_H}시간 안에 올라온 경기)`
}

// 배당 흐름 (2026-11-28 사용자 요청): 피나클 승무패가 바뀐 기록 — 맨 위 = 지금, 오픈 대비 확률 변화, 한 번에 2%p 이상 움직인 줄은 강조
const BIG = 0.02
function OddsFlow({ f, H, A }: { f: PinFair; H: string; A: string }) {
  const hs = f.history
  if (!hs.length) return null
  const o = hs[0], n = hs[hs.length - 1]
  const pp = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%p`
  const dh = n.ph - o.ph, da = n.pa - o.pa
  const fav = n.ph >= n.pa ? 'home' : 'away'
  const toward = Math.abs(dh) < 0.005 && Math.abs(da) < 0.005 ? null : (dh > da ? H : A)
  const col = (x: number) => (Math.abs(x) < 0.005 ? 'var(--text-muted)' : x > 0 ? 'var(--green)' : 'var(--red)')
  const td: React.CSSProperties = { padding: '3px 6px', fontSize: 11, textAlign: 'right', fontFamily: 'var(--font-num)', whiteSpace: 'nowrap' }
  // 최근 11줄 + 맨 아래 진짜 오픈(첫 기록) 한 줄 (2026-12-06 — 최근 12줄만 보여 12/4 줄이 '오픈'으로 나왔다, 진짜 오픈은 11/29)
  // 각 줄의 변화는 바로 앞 기록(hs 순서) 대비
  const rev = [...hs].reverse()
  const rows: { r: typeof hs[number]; prev: typeof hs[number] | undefined }[] = (rev.length > 12 ? [...rev.slice(0, 11), rev[rev.length - 1]] : rev)
    .map(r => { const k = hs.indexOf(r); return { r, prev: k > 0 ? hs[k - 1] : undefined } })
  const skipped = rev.length > 12 ? rev.length - 12 : 0
  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 4 }}>
        <span style={{ fontSize: 12, fontWeight: 800 }}>승무패 흐름</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
          {openText(f, o.t)} · 바뀐 횟수 {hs.length - 1}번
        </span>
      </div>
      <div style={{ fontSize: 11, marginBottom: 4 }}>
        오픈 → 지금: {H} <b style={{ color: col(dh) }}>{(o.ph * 100).toFixed(1)}% → {(n.ph * 100).toFixed(1)}% ({pp(dh)})</b>
        {' · '}{A} <b style={{ color: col(da) }}>{(o.pa * 100).toFixed(1)}% → {(n.pa * 100).toFixed(1)}% ({pp(da)})</b>
        {toward && <span style={{ color: 'var(--text-secondary)' }}> — 돈이 <b>{toward}</b> 쪽({(toward === H) === (fav === 'home') ? '정배' : '역배'})으로</span>}
      </div>
      {hs.length > 1 && (
        <div style={{ overflowX: 'auto' }}>
          <table style={fixedTable}>
            <Cols n={4} />
            <thead><tr>
              <th style={{ ...thFix, textAlign: 'left' }}>시각</th>
              <th style={thFix} title={`홈 ${H}`}>1</th>
              <th style={thFix} title="무승부">X</th>
              <th style={thFix} title={`원정 ${A}`}>2</th>
              <th style={thFix} title="홈 확률 변화">홈 확률 변화</th>
            </tr></thead>
            <tbody>
              {rows.map(({ r, prev }, i) => {
                const ch = prev ? r.ph - prev.ph : 0
                const big = prev && (Math.abs(ch) >= BIG || Math.abs(r.pa - prev.pa) >= BIG)
                return (<Fragment key={r.t}>
                  {skipped > 0 && !prev && (
                    <tr style={{ borderTop: '1px solid var(--border)' }}><td colSpan={5} style={{ ...td, textAlign: 'center', color: 'var(--text-muted)', fontFamily: 'var(--font-body)' }}>⋯ 중간 {skipped}줄 생략 ⋯</td></tr>
                  )}
                  <tr style={{ borderTop: '1px solid var(--border)', background: big ? 'var(--gold-bg)' : undefined }}>
                    <td style={{ ...td, textAlign: 'left', fontFamily: 'var(--font-body)' }}>{i === 0 ? '지금 · ' : ''}{dayjs(r.t).format('M/D HH:mm')}</td>
                    <OddCell v={r.h} prev={prev?.h} style={td} />
                    <OddCell v={r.d} prev={prev?.d} style={td} />
                    <OddCell v={r.a} prev={prev?.a} style={td} />
                    <td style={{ ...td, textAlign: 'center', color: col(ch) }}>{prev ? pp(ch) : '오픈'}{big ? ' ⚡' : ''}</td>
                  </tr>
                </Fragment>)
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
