import { useEffect, useState } from 'react'
import { nbaFlow, nbaV4, type NbaFatPair, wkblRule, kblFlow, volleyFlow, halfLine, ouFlow, ouMove, type Stars } from '../lib/flowPick'
import { loadPinFair, devig, mainAhOf, type PinFair } from '../lib/fairOdds'
import { soccerSignal, plusPick, plusSiteMin, o25Pick, favWinPick, reversalPick, ouFadePick, favSteamPick, REV_REC, OUF_REC, LEAGUE_FLOW, type FlowPoint } from '../lib/flowSignal'
import { fmtLine, type OddsLine, type OddsSnap } from '../lib/odds'
import { loadVbOv, vbOvRule, VB_OV_GAP, VB_FAV_MIN, type VbOv } from '../lib/vbRule'

// 배당 흐름 추천 칸 (2026-11-28 사용자 요청 — NBA·축구는 배당 흐름만으로 추천). 계산·근거는 src/lib/flowPick.ts
const box: React.CSSProperties = { border: '1px solid var(--gold-border)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', background: 'var(--bg-elevated)', marginTop: 10 }
const StarTag = ({ s }: { s: Stars }) => (
  <span style={{ fontSize: 12, fontWeight: 800, color: s >= 4 ? 'var(--green)' : s >= 2 ? 'var(--gold)' : s === 1 ? 'var(--text-secondary)' : 'var(--text-muted)', whiteSpace: 'nowrap' }}>
    {s ? '★'.repeat(s) : '롤링'}
  </span>
)
const Title = ({ sub, name = '배당 흐름 추천' }: { sub: string; name?: string }) => (
  <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
    <span style={{ fontSize: 13, fontWeight: 800 }}>{name}</span>
    <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{sub}</span>
  </div>
)

// 언오버 흐름 따라가기 한 줄 (2026-12-09 사용자 요청 — NBA·KBL·WKBL·CBA). 계산 src/lib/flowPick.ts ouFlow
export function OuFlowLine({ lines, start }: { lines?: OddsLine[]; start?: string }) {
  const o = ouFlow(lines, start)
  const mv = ouMove(lines, start)
  return (
    <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, fontWeight: 800 }}>언오버</span>
        {o ? <>
          <StarTag s={o.stars} />
          <span style={{ fontSize: 15, fontWeight: 800 }}>{o.side === 'over' ? '오버' : '언더'} {o.betLine}</span>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>흐름 따라가기 · {o.why}</span>
        </> : <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{mv ? `총점 ${mv.start} → ${mv.now} (${mv.move > 0 ? '+' : ''}${mv.move}점) — 2.5~4.5점 이동만 추천, 그 밖은 노이즈` : '피나클 총점 기록 없음'}</span>}
      </div>
    </div>
  )
}

export function NbaFlowBox({ lines, odds, hName, aName, start, ou, sizeRule, fat, ov }: { lines?: OddsLine[]; odds?: OddsSnap[]; hName: string; aName: string; start?: string; ou?: boolean; sizeRule?: boolean; fat?: NbaFatPair | null; ov?: number | null }) {
  // NBA = 구간 룰 최우선 (정배 7↑ 역배 플핸 · 3.5↓ 정배 마핸), 흐름은 보조 — 2026-12-20 사용자 요청
  const v4 = sizeRule ? nbaV4(nbaFlow(lines, odds, start), fat, ov) : null   // 박빙 3.5 이하 = 일반승 (2026-12-22 사용자 요청)
  const r = sizeRule ? v4 : nbaFlow(lines, odds, start)
  if (!r) return <div style={box}><Title sub="라인 변경 → 같은 라인 배당 → 일반승 배당 → 라인 미세 → 배당 미세 → 황금 플핸" /><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 기록이 아직 없습니다 (국내는 보통 경기 당일에 올라옵니다).</div>{ou && <OuFlowLine lines={lines} start={start} />}</div>
  const nm = (s: 'home' | 'away') => (s === 'home' ? hName : aName)
  const sideTxt = v4?.wait ? '박빙 — 오버롤 대기' : v4?.win ? `${nm(r.side)} 승` : `${nm(r.side)}${r.betLine != null ? ` ${fmtLine(r.betLine)}` : ''}`
  const ml = r.ml
  const sub = [
    r.now != null ? `기준점 홈 ${r.open != null && r.open !== r.start ? `오픈 ${fmtLine(r.open)} · ` : ''}시작 ${fmtLine(r.start!)} → ${fmtLine(r.now)} (${r.changes}번 바뀜)` : '기준점 기록 없음',
    ml ? `일반승 ${ml.openH.toFixed(2)}/${ml.openA.toFixed(2)} → ${ml.nowH.toFixed(2)}/${ml.nowA.toFixed(2)}` : '일반승 기록 없음',
    ...(sizeRule && fat ? [`피로 ${(['home', 'away'] as const).map(s => { const x = fat[s]; return `${nm(s)} ${x ? `${x.b2b ? '백투백' : '휴식'}${x.km ? ` ${x.km.toLocaleString()}km` : ''}${x.wp != null ? ` 승률 ${Math.round(x.wp * 100)}%` : ''}` : '–'}` }).join(' / ')}`] : []),
  ].join(' · ')
  const src = [...(lines ?? []), ...(odds ?? [])].some(l => l.source === 'pinnacle') ? '피나클' : 'Action Network'
  const lim = r.stake ? ` · 한도 ${'$'}${r.stake.first.toLocaleString()}${r.stake.now !== r.stake.first ? ` → ${'$'}${r.stake.now.toLocaleString()}` : ''}` : ''
  const sig = (v: number | undefined | null, s?: number) => (v == null ? '–' : `홈 ${v > 0 ? '+' : ''}${v}%p${s ? ` · ${s}번 연속` : ''}`)
  return (
    <div style={box}>
      <Title sub={`${src} · ${sizeRule ? 'v4 · 구간 최우선(정배 7↑ 역배 플핸 — 9↑ 역배 약팀(승률 30%↓) 백투백 원정 · 9↑ 역배 백투백+800km↑ & 라인 안 커지면 · 7~8.5 정배 쪽 3점↑ 커지면 정배 마핸 · 3.5↓ 일반승: 역배 쪽 1점↑ 역배 승, 그 밖 오버롤 높은 팀 승 · 4~6.5 흐름) · ' : ''}${sub}${lim}`} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {!v4?.wait && <StarTag s={r.stars} />}
        <span style={{ fontSize: 16, fontWeight: 800 }}>
          {sideTxt} <span style={{ fontSize: 12, fontWeight: 600, color: r.clash || r.watch ? 'var(--red)' : 'var(--text-secondary)' }}>{r.verdict}</span>
        </span>
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why}</div>
      {r.notes.length > 0 && (
        <ul style={{ fontSize: 11, margin: '4px 0 0', paddingLeft: 16, color: 'var(--text-secondary)' }}>
          {r.notes.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 10px', fontSize: 11, marginTop: 6 }}>
        <span style={{ color: r.level === 1 ? 'var(--gold)' : 'var(--text-muted)' }}>1 라인 변경</span>
        <span>{r.now != null ? `${r.move > 0 ? '+' : ''}${r.move}점 (시작 기준)${r.openMove !== r.move ? ` · 오픈 기준 ${r.openMove > 0 ? '+' : ''}${r.openMove}점` : ''}` : '–'}</span>
        <span style={{ color: r.level === 2 ? 'var(--gold)' : 'var(--text-muted)' }}>2 같은 라인 배당</span>
        <span>{r.same ? `${fmtLine(r.same.line)}에서 ${sig(r.same.dHome, r.same.streak)}` : '–'}</span>
        <span style={{ color: r.level === 3 ? 'var(--gold)' : 'var(--text-muted)' }}>3 일반승 배당</span>
        <span>{ml ? sig(ml.dHome, ml.streak) : '–'}</span>
        <span style={{ color: r.level === 4 ? 'var(--gold)' : 'var(--text-muted)' }}>4 라인 미세</span>
        <span>{r.level === 4 ? '오픈 대비 1점 미만 — 움직여 있는 쪽' : '–'}</span>
        <span style={{ color: r.level === 5 ? 'var(--gold)' : 'var(--text-muted)' }}>5 배당 미세</span>
        <span>{r.level === 5 ? (r.flipped ? '오픈과 거의 같음 — 최근 흐름 쪽' : '오픈 대비 기준 미만 — 떨어져 있는 쪽') : '–'}</span>
        <span style={{ color: r.flipped ? 'var(--gold)' : 'var(--text-muted)' }}>최근 흐름</span>
        <span>{r.recent ? `${new Date(r.recent.from).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })} 이후 · 핸디 배당 ${sig(r.recent.hc)} · 일반승 ${sig(r.recent.ml)}${r.flipped ? ' → 이걸로 정함 (오픈과 거의 같음)' : ' (참고 — 오픈 대비 우선)'}` : '–'}</span>
        <span style={{ color: r.level === 6 ? 'var(--gold)' : 'var(--text-muted)' }}>6 황금 플핸</span>
        <span>{r.gold ? `${r.gold.tier}구간 +${r.gold.line}` : '구간 밖 / 변동 있음'}</span>
      </div>
      {r.level === 1 && !v4?.win && !r.flipped && r.sideLineOpen != null && r.betLine != null && halfLine(r.sideLineOpen) > r.betLine && (
        <div style={{ fontSize: 11, marginTop: 4 }}>
          사이트가 아직 시작 근처(<b>{nm(r.side)} {fmtLine(halfLine(r.sideLineOpen))}</b>)를 주면 더 유리. 지금 기준점({fmtLine(r.betLine)})보다 나쁜 기준점이면 패스.
        </div>
      )}
      {ou && <OuFlowLine lines={lines} start={start} />}
    </div>
  )
}

// KBL = 처음 대비 2%p 이상 크게 움직인 경기만 (2026-12-22 사용자 요청)
export function KblFlowBox({ lines, odds, hName, aName, start, ou }: { lines?: OddsLine[]; odds?: OddsSnap[]; hName: string; aName: string; start?: string; ou?: boolean }) {
  const r = kblFlow(lines, odds, start)
  const sub = 'KBL · 처음 받은 배당 대비 승패 확률 2%p 이상 움직인 경기만 그쪽 핸디'
  if (!r) return <div style={box}><Title sub={sub} /><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 기록이 아직 없습니다 (국내는 보통 경기 당일에 올라옵니다).</div>{ou && <OuFlowLine lines={lines} start={start} />}</div>
  return (
    <div style={box}>
      <Title sub={`피나클 · ${sub}`} />
      <div style={{ fontSize: 16, fontWeight: 800, color: r.side ? undefined : 'var(--text-muted)' }}>
        {r.side ? <>{r.side === 'home' ? hName : aName} {fmtLine(r.betLine!)} <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{r.verdict}</span></> : r.verdict}
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why} · 기준점 홈 {fmtLine(r.lineStart!)} → {fmtLine(r.lineNow!)}</div>
      {ou && <OuFlowLine lines={lines} start={start} />}
    </div>
  )
}

// WKBL 고정 룰 (2026-12-20 사용자 요청): 역배 +2.5 이상 → 역배 플핸, +2 이하 → 생역배 (흐름 안 봄)
export function WkblRuleBox({ lines, odds, hName, aName, start, ou }: { lines?: OddsLine[]; odds?: OddsSnap[]; hName: string; aName: string; start?: string; ou?: boolean }) {
  const r = wkblRule(lines, odds, start)
  const sub = 'WKBL 룰 · 역배 핸디 +2.5 이상 → 역배 플핸 · +2 이하 → 생역배 (흐름 안 봄)'
  if (!r) return <div style={box}><Title sub={sub} /><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 기록이 아직 없습니다 (국내는 보통 경기 당일에 올라옵니다).</div>{ou && <OuFlowLine lines={lines} start={start} />}</div>
  const nm = r.side === 'home' ? hName : aName
  return (
    <div style={box}>
      <Title sub={`피나클 · ${sub}`} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 16, fontWeight: 800 }}>
          {nm} {r.win ? '승' : fmtLine(r.betLine!)} <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{r.verdict}</span>
        </span>
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why}{r.lineNow != null ? ` · 지금 기준점 홈 ${fmtLine(r.lineNow)}` : ''}</div>
      {ou && <OuFlowLine lines={lines} start={start} />}
    </div>
  )
}

// 배구 = 오버롤 룰 (2026-12-22 사용자 요청 — 배당 흐름 추천 대신, 소액 테스트). 계산 src/lib/vbRule.ts
export function VbOvBox({ gameId, odds, hName, aName, start }: { gameId: string; odds?: OddsSnap[]; hName: string; aName: string; start?: string }) {
  const [ov, setOv] = useState<VbOv | null>(null)
  useEffect(() => { let off = false; setOv(null); loadVbOv().then(m => { if (!off) setOv(m[gameId] ?? null) }).catch(() => {}); return () => { off = true } }, [gameId])
  const r = vbOvRule(ov, odds, start)
  return (
    <div style={box}>
      <Title name="오버롤 추천" sub={`높은 팀이 역배 & 차 ${VB_OV_GAP}점↑ → 역배 승 · 높은 팀이 정배 & ${VB_FAV_MIN.toFixed(2)}~1.99 → 정배 승 (소액 테스트)`} />
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{ov ? '피나클 승패 배당이 아직 없습니다.' : '오버롤 저장 전입니다 (매시 25분, 하루 반 안 경기).'}</div> : <>
        <div style={{ fontSize: 16, fontWeight: 800, color: r.side ? undefined : 'var(--text-muted)' }}>
          {r.side ? <>{r.side === 'home' ? hName : aName} 승 <span style={{ fontFamily: 'var(--font-num)', fontSize: 13, color: 'var(--text-secondary)' }}>@{r.odds!.toFixed(2)}</span> <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{r.verdict}</span></> : r.verdict}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why}</div>
      </>}
    </div>
  )
}

// V리그: 배당이 떨어지는 쪽 (2026-12-03 사용자 요청 — 초안). 계산·순위 src/lib/flowPick.ts volleyFlow
export function VolleyFlowBox({ lines, odds, hName, aName, start }: { lines?: OddsLine[]; odds?: OddsSnap[]; hName: string; aName: string; start?: string }) {
  const r = volleyFlow(lines, odds, start)
  const sub = '1 세트 핸디 기준점 → 2 승패 배당 → 3 세트 핸디 배당 → 4 롤링 · 5 세트 수 언오버 (초안·검증 전)'
  if (!r) return <div style={box}><Title sub={sub} /><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 기록이 아직 없습니다 (보통 경기 당일에 올라옵니다).</div></div>
  const nm = (s: 'home' | 'away') => (s === 'home' ? hName : aName)
  const src = [...(lines ?? []), ...(odds ?? [])].some(l => l.source === 'pinnacle') ? '피나클' : '다른 출처'
  const pp = (v: number | null | undefined, st?: number) => (v == null ? '–' : `홈 ${v > 0 ? '+' : ''}${v}%p${st ? ` · ${st}번 연속` : ''}`)
  const ml = r.ml, hc = r.hc, ou = r.ou
  const o2 = (x: [number, number]) => `${x[0].toFixed(2)}/${x[1].toFixed(2)}`
  return (
    <div style={box}>
      <Title sub={`${src} · ${sub}`} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <StarTag s={r.stars} />
        <span style={{ fontSize: 16, fontWeight: 800 }}>
          {nm(r.side)} {r.option}{r.optionOdds ? <span style={{ fontFamily: 'var(--font-num)', fontSize: 13, color: 'var(--text-secondary)' }}> @{r.optionOdds.toFixed(2)}</span> : null}
          {' '}<span style={{ fontSize: 12, fontWeight: 600, color: r.clash || r.watch ? 'var(--red)' : 'var(--text-secondary)' }}>{r.verdict}</span>
        </span>
      </div>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why}</div>
      {r.notes.length > 0 && (
        <ul style={{ fontSize: 11, margin: '4px 0 0', paddingLeft: 16, color: 'var(--text-secondary)' }}>
          {r.notes.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '2px 10px', fontSize: 11, marginTop: 6 }}>
        <span style={{ color: r.level === 1 ? 'var(--gold)' : 'var(--text-muted)' }}>1 세트 핸디 기준점</span>
        <span>{r.hcNow != null ? `홈 ${fmtLine(r.hcStart!)} → ${fmtLine(r.hcNow)} (${r.hcChanges}번 바뀜)` : '–'}</span>
        <span style={{ color: r.level === 2 ? 'var(--gold)' : 'var(--text-muted)' }}>2 승패 배당</span>
        <span>{ml ? `${ml.openH.toFixed(2)}/${ml.openA.toFixed(2)} → ${ml.nowH.toFixed(2)}/${ml.nowA.toFixed(2)} · ${pp(ml.dHome, ml.streak)}` : '–'}</span>
        <span style={{ color: r.level === 3 ? 'var(--gold)' : 'var(--text-muted)' }}>3 세트 핸디 배당</span>
        <span>{hc ? `${fmtLine(hc.line)}에서 ${o2(hc.first)} → ${o2(hc.last)} · ${pp(hc.d, hc.streak)}` : '–'}</span>
        <span style={{ color: r.level === 0 ? 'var(--gold)' : 'var(--text-muted)' }}>4 롤링</span>
        <span>{r.level === 0 ? `변동 없음 → 정배 ${r.fav ? nm(r.fav) : '–'}` : '신호 있음'}</span>
        <span style={{ color: ou?.pick ? 'var(--gold)' : 'var(--text-muted)' }}>5 세트 수 언오버</span>
        <span>{ou ? <>{ou.line}세트 오버/언더 {o2(ou.first)} → {o2(ou.last)} · {ou.pick
          ? <b>{ou.pick === 'over' ? '오버' : '언더'} 쪽 +{ou.pp}%p → {ou.betLine} {ou.pick === 'over' ? '오버' : '언더'} <StarTag s={ou.stars} /></b>
          : `변동 ${ou.pp}%p (2%p 미만 — 신호 없음)`}</> : '–'}</span>
        {r.pts && <><span style={{ color: 'var(--text-muted)' }}>총득점 기준점</span>
          <span>{r.pts.start} → {r.pts.now}{r.pts.now !== r.pts.start ? ` (${r.pts.now > r.pts.start ? '오버' : '언더'} 쪽 ${Math.abs(Math.round((r.pts.now - r.pts.start) * 10) / 10)}점)` : ''}</span></>}
      </div>
    </div>
  )
}

// 축구: 배당이 떨어지는 쪽만 가리키고 세기를 판단 (2026-11-28 사용자 요청 — 베팅 옵션은 사용자가 고름). 계산·근거 src/lib/flowSignal.ts
export function SoccerFlowSignal({ gameId, league, odds, H, A }: { gameId: string; league: string; odds?: OddsSnap[]; H: string; A: string }) {
  const [pin, setPin] = useState<PinFair | null | undefined>(undefined)
  useEffect(() => {
    let off = false; setPin(undefined)
    loadPinFair([gameId]).then(m => { if (!off) setPin(m[gameId] ?? null) }).catch(() => { if (!off) setPin(null) })
    return () => { off = true }
  }, [gameId])
  if (pin === undefined) return null
  // 피나클만 (2026-12-06 사용자 요청 — 축구 배당은 피나클 하나로 통일, DraftKings 오픈 기록은 안 씀)
  const src = '피나클 (오픈 = 시작 72시간 전)'
  const hist: FlowPoint[] = (pin?.history ?? []).map(r => ({ t: r.t, ph: r.ph, pa: r.pa, h: r.h, a: r.a }))
  const r = soccerSignal(hist)
  const lg = LEAGUE_FLOW[league]
  const color = !r ? 'var(--text-muted)' : r.level === 'strong' ? 'var(--green)' : r.level === 'signal' ? 'var(--gold)' : r.level === 'trap' ? 'var(--red)' : 'var(--text-muted)'
  const name = r?.side ? (r.side === 'home' ? H : A) : null
  return (
    <div style={{ ...box, marginTop: 10 }}>
      <Title sub={`${src} 승무패 · 오픈 → 지금 (마진 뺀 확률)${lg ? ` · 이 리그 흐름: ${lg.grade} (${lg.note})` : ' · 이 리그 흐름: 검증 전'}`} />
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>배당 기록이 아직 없습니다.</div> : <>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 15, fontWeight: 800, color }}>{r.title}</span>
          {name && <span style={{ fontSize: 14, fontWeight: 700 }}>
            돈 쪽: {name} <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>({r.fav ? '정배' : '역배'})</span>
            {r.oddsOpen && r.oddsNow ? <span style={{ fontSize: 12, fontFamily: 'var(--font-num)', marginLeft: 6 }}>{r.oddsOpen.toFixed(2)} → <b>{r.oddsNow.toFixed(2)}</b></span> : null}
            <span style={{ fontSize: 12, fontFamily: 'var(--font-num)', color, marginLeft: 6 }}>+{(r.dp * 100).toFixed(1)}%p</span>
          </span>}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why}</div>
        {r.side && <div style={{ fontSize: 11, marginTop: 4, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <span>바뀐 횟수 {r.changes}번{r.streak >= 2 ? ` · 최근 ${r.streak}번 연속 같은 방향` : ''}</span>
          <span style={{ color: 'var(--text-muted)' }}>반대쪽 {(r.other * 100 >= 0 ? '+' : '') + (r.other * 100).toFixed(1)}%p</span>
          {r.retrace && <span style={{ color: 'var(--red)', fontWeight: 700 }}>⚠ 정점에서 되돌아오는 중 — 흐름이 약해지고 있음</span>}
        </div>}
      </>}
      <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6 }}>
        기준(2021-26 백테스트, 10시간 전 추정): 정배 2%p 미만 노이즈 · 2~5%p 신호(본전 근처) · 5%p+ 강한 신호(+5~16%) / 역배 3.5%p 미만 함정(−10~−12%) · 3.5%p+ 확실한 신호(+6~8%). 실제 사이트 배당이 낮으면 그만큼 빼고 보세요.
      </div>
    </div>
  )
}

// 역배 플핸 추천 (2026-12-05 사용자 룰 — 피나클 오픈 대비 정배 ↑ · 역배 ↓, 구간별 +0.5·+1.5·+2.5). 계산 src/lib/flowSignal.ts plusPick
export function PlusLineOdds({ f, side, line }: { f?: PinFair | null; side: 'home' | 'away'; line: number }) {
  const sp = f?.spread[String(side === 'home' ? line : -line)]?.[side]
  return sp ? <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'var(--font-num)' }}>피나클 +{line} {sp.open && sp.open !== sp.odds ? `${sp.open.toFixed(2)} → ` : ''}{sp.odds.toFixed(2)}</span> : null
}
/** 피나클 지금 배당으로 그 역배 플핸의 사이트 최소 배당 */
export function plusMinOf(f: PinFair | null | undefined, line: number | null | undefined) {
  const t = f?.total['2.5']
  return f ? plusSiteMin(line, f.history[f.history.length - 1], t ? { o: t.over.odds, u: t.under.odds } : null) : null
}
export function PlusMinTag({ f, line }: { f?: PinFair | null; line: number }) {
  const m = plusMinOf(f, line)
  return m ? <span title={`정배 배당·2.5 오버 배당으로 본 과거 적중률 ${(m.p * 100).toFixed(1)}% · 본전 ${m.even.toFixed(2)} · 최소 = 기대수익 −2%까지`}
    style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)', fontFamily: 'var(--font-num)', whiteSpace: 'nowrap' }}>사이트 {m.min.toFixed(2)}↑</span> : null
}
export function SoccerPlusBox({ gameId, H, A }: { gameId: string; H: string; A: string }) {
  const [pin, setPin] = useState<PinFair | null | undefined>(undefined)
  useEffect(() => {
    let off = false; setPin(undefined)
    loadPinFair([gameId]).then(m => { if (!off) setPin(m[gameId] ?? null) }).catch(() => { if (!off) setPin(null) })
    return () => { off = true }
  }, [gameId])
  if (pin === undefined) return null
  const r = pin ? plusPick(pin.history) : null
  const nm = (s: 'home' | 'away') => (s === 'home' ? H : A)
  return (
    <div style={{ ...box, marginTop: 10 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 800 }}>역배 플핸 추천</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>피나클 오픈 → 지금 · 정배 그대로·↑ & 역배 그대로·↓ · +0.5 정배 1.80↑ · +1.5 정배 1.40~1.79 · +2.5 정배 1.10~1.39 · 역배 0.5%p↑·무 1%p↑ 둘 다 ★★★ · 하나 ★★ · 없음 ★ · 최근 정배 쪽 ★−1</span>
      </div>
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 기록이 아직 없습니다.</div> : (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          {r.ok ? <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--green)' }}>추천 · {nm(r.dog)} +{r.line} <StarTag s={r.stars as Stars} /></span>
            : <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-muted)' }}>해당 없음{r.line ? ` (구간 +${r.line})` : ''}</span>}
          {r.ok && r.line && <PlusMinTag f={pin} line={r.line} />}
          {r.ok && r.line && <PlusLineOdds f={pin} side={r.dog} line={r.line} />}
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{r.why}</span>
        </div>
      )}
    </div>
  )
}

// 롤링 정배 승 (2026-12-10 사용자 요청 — v3 2026-12-11: 정배 1.30~1.44면 ★, 정배 확률 오픈 대비 2~4%p ↑ ★★). 계산 src/lib/flowSignal.ts favWinPick
export function SoccerFavBox({ gameId, H, A }: { gameId: string; H: string; A: string }) {
  const [pin, setPin] = useState<PinFair | null | undefined>(undefined)
  useEffect(() => {
    let off = false; setPin(undefined)
    loadPinFair([gameId]).then(m => { if (!off) setPin(m[gameId] ?? null) }).catch(() => { if (!off) setPin(null) })
    return () => { off = true }
  }, [gameId])
  if (pin === undefined) return null
  const r = pin ? favWinPick(pin.history) : null
  return (
    <div style={{ ...box, marginTop: 10 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 800 }}>롤링 정배 승</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>피나클 오픈 → 지금 · 정배 1.30~1.44 승 ★ (롤링) · 정배 확률 2~4%p↑ ★★</span>
      </div>
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 기록이 아직 없습니다.</div> : (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          {r.ok ? <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--green)' }}>추천 · {r.fav === 'home' ? H : A} 승 <StarTag s={r.stars as Stars} /></span>
            : <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-muted)' }}>해당 없음</span>}
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{r.why}</span>
        </div>
      )}
    </div>
  )
}

// 2.5 오버 흐름 추천 (2026-12-09 사용자 요청 — 오버 1.30~1.64 & 오픈 대비 오버 확률 4%p+ ↑, 4~5%p ★★★ · 5%p+ ★). 계산 src/lib/flowSignal.ts o25Pick
export function SoccerOverBox({ gameId }: { gameId: string }) {
  const [pin, setPin] = useState<PinFair | null | undefined>(undefined)
  useEffect(() => {
    let off = false; setPin(undefined)
    loadPinFair([gameId]).then(m => { if (!off) setPin(m[gameId] ?? null) }).catch(() => { if (!off) setPin(null) })
    return () => { off = true }
  }, [gameId])
  if (pin === undefined) return null
  const h = pin?.lineHist['total|2.5']
  const r = h?.length ? o25Pick({ o: h[0].a, u: h[0].b }, { o: h[h.length - 1].a, u: h[h.length - 1].b }) : null
  return (
    <div style={{ ...box, marginTop: 10 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 800 }}>2.5 오버 흐름 추천</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>피나클 오픈 → 지금 · 오버 1.30~1.64 & 오버 확률 4%p↑ · 4~5%p ★★★ · 5%p↑ ★</span>
      </div>
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 2.5 언오버 기록이 아직 없습니다.</div> : (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          {r.ok ? <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--green)' }}>추천 · 2.5 오버 <StarTag s={r.stars as Stars} /></span>
            : <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-muted)' }}>해당 없음</span>}
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{r.why}</span>
        </div>
      )}
    </div>
  )
}

// 흐름 반전 역배 플핸 · 2.5 언오버 과한 흐름 반대 (2026-12-20 사용자 요청 — 모의베팅 fl_reversal_sx_dog·fl_t_excess_fade를 추천으로). 계산 src/lib/flowSignal.ts reversalPick·ouFadePick
export function SoccerRevOuBox({ gameId, H, A }: { gameId: string; H: string; A: string }) {
  const [pin, setPin] = useState<PinFair | null | undefined>(undefined)
  useEffect(() => {
    let off = false; setPin(undefined)
    loadPinFair([gameId]).then(m => { if (!off) setPin(m[gameId] ?? null) }).catch(() => { if (!off) setPin(null) })
    return () => { off = true }
  }, [gameId])
  if (pin === undefined) return null
  const rv = pin ? reversalPick(pin.history, mainAhOf(pin)) : null
  const fs = pin ? favSteamPick(pin.history, mainAhOf(pin)) : null
  const fsMin = fs?.ok ? plusMinOf(pin, fs.line) : null   // 구간에 맞는 핸디일 때만
  const t = pin?.lineHist['total|2.5']
  const ou = t?.length ? ouFadePick({ o: t[0].a, u: t[0].b }, { o: t[t.length - 1].a, u: t[t.length - 1].b }) : null
  const row = (name: string, ok: boolean, label: string, why: string) => (
    <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
      <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', minWidth: 92 }}>{name}</span>
      {ok ? <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--green)' }}>추천 · {label}</span>
        : <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-muted)' }}>해당 없음</span>}
      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{why}</span>
    </div>
  )
  return (
    <div style={{ ...box, marginTop: 10 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13, fontWeight: 800 }}>정배 쪽 돈 → 역배 핸디{REV_REC ? ' · 흐름 반전' : ''}{OUF_REC ? ' · 언오버 과한 흐름' : ''}</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>피나클 오픈 → 지금 · 정배 쪽으로 2%p↑ 몰리면 반대쪽 주력 핸디(플러스일 때만, 롤링){REV_REC ? ' · 흐름 0.5%p↑인데 최근 움직임 반대 → 최근 쪽 주력 핸디(플러스일 때만)' : ''}{OUF_REC ? ' · 2.5 오버 확률 5%p↑ 움직이면 반대쪽' : ''}</span>
      </div>
      {!pin ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 기록이 아직 없습니다.</div> : <>
        {row('역배 핸디', !!fs?.ok, fs?.ok && fs.side ? `${fs.side === 'home' ? H : A} +${fs.line}${fs.odds ? ` (피나클 ${fs.odds.toFixed(2)})` : ''}${fsMin ? ` · 사이트 ${fsMin.min.toFixed(2)}↑` : ''}` : '', fs?.why ?? '배당 변동 없음')}
        {REV_REC && row('흐름 반전', !!rv?.ok, rv?.ok && rv.side ? `${rv.side === 'home' ? H : A} +${rv.line}${rv.odds ? ` (피나클 ${rv.odds.toFixed(2)})` : ''}` : '', rv?.why ?? '배당 변동 없음')}
        {OUF_REC && row('2.5 언오버', !!ou?.ok, ou?.ok ? `2.5 ${ou.pick === 'over' ? '오버' : '언더'}${ou.odds ? ` (피나클 ${ou.odds.toFixed(2)})` : ''}` : '', ou?.why ?? '피나클 2.5 언오버 기록 없음')}
      </>}
    </div>
  )
}
