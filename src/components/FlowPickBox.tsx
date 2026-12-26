import { useEffect, useState } from 'react'
import { nbaFlow, nbaV4, type NbaFatPair, volleyFlow, halfLine, ouRec, OU_STAKE, ouMove, type Stars } from '../lib/flowPick'
import { supabase } from '../lib/supabase'
import { loadPinFair, devig, mainAhOf, type PinFair } from '../lib/fairOdds'
import { soccerSignal, dogPick, type DogPick, o25Pick, favWinPick, reversalPick, ouFadePick, REV_REC, OUF_REC, LEAGUE_FLOW, type FlowPoint } from '../lib/flowSignal'
import { cbaRule, CBA_STAKE } from '../lib/cbaRule'
import { krRule, krStake, useKrTiers, KR_TIER_KO, type KrTier } from '../lib/krRule'
import { fmtLine, type OddsLine, type OddsSnap } from '../lib/odds'
import { vbV2, loadVbShift, vbPtsFlip } from '../lib/vbRule'
import { loadVbPts, type VbPtsLine } from '../lib/odds'
import { ptsOverProb, ptsPick } from '../lib/volleySets'
import { volleyPointLine } from '../lib/volleyPredict'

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

// 언오버 흐름 따라가기 한 줄 (2026-12-09 사용자 요청 — NBA·KBL·WKBL·CBA). 2.5점 미만 이동은 오픈 대비 지금 방향 (2026-12-25). 계산 src/lib/flowPick.ts ouRec
export function OuFlowLine({ lines, start, league }: { lines?: OddsLine[]; start?: string; league: string }) {
  const o = ouRec(league, lines, start)
  const mv = ouMove(lines, start)
  return (
    <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px dashed var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, fontWeight: 800 }}>언오버</span>
        {o ? <>
          <StarTag s={o.stars} />
          <span style={{ fontSize: 15, fontWeight: 800 }}>{o.side === 'over' ? '오버' : '언더'} {o.betLine}</span>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{OU_STAKE[o.stars] ? `${OU_STAKE[o.stars].toLocaleString()}원 · ` : '흐름 따라가기 · '}{o.why}</span>
        </> : <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{mv ? `총점 ${mv.start} → ${mv.now} — ${Math.abs(mv.move) > 4.5 ? '4.5점 넘게 움직임' : '오픈 대비 0.2점 미만'}, 추천 없음` : '피나클 총점 기록 없음'}</span>}
      </div>
    </div>
  )
}

export function NbaFlowBox({ lines, odds, hName, aName, start, ou, sizeRule, fat, ov }: { lines?: OddsLine[]; odds?: OddsSnap[]; hName: string; aName: string; start?: string; ou?: boolean; sizeRule?: boolean; fat?: NbaFatPair | null; ov?: number | null }) {
  // NBA = 구간 룰 최우선 (정배 7↑ 역배 플핸 · 3.5↓ 정배 마핸), 흐름은 보조 — 2026-12-20 사용자 요청
  const v4 = sizeRule ? nbaV4(nbaFlow(lines, odds, start), fat, ov) : null   // 박빙 3.5 이하 = 일반승 (2026-12-22 사용자 요청)
  const r = sizeRule ? v4 : nbaFlow(lines, odds, start)
  if (!r) return <div style={box}><Title sub="라인 변경 → 같은 라인 배당 → 일반승 배당 → 라인 미세 → 배당 미세 → 황금 플핸" /><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 기록이 아직 없습니다 (국내는 보통 경기 당일에 올라옵니다).</div>{ou && <OuFlowLine league="NBA" lines={lines} start={start} />}</div>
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
      {ou && <OuFlowLine league="NBA" lines={lines} start={start} />}
    </div>
  )
}

// KBL·WKBL 고정 룰 (2026-12-25 사용자 요청): 기준점 × 홈정배/원정정배마다 한 가지, 패스 없음, 배당 흐름은 참고만. 계산 src/lib/krRule.ts
const tierColor = (t: KrTier) => (t === 'S' ? 'var(--gold)' : t === 'A' ? 'var(--green)' : t === 'B' ? 'var(--cyan)' : t === 'X' ? 'var(--red)' : 'var(--text-secondary)')
export function KrRuleBox({ league, lines, odds, hName, aName, start, ou }: { league: 'KBL' | 'WKBL'; lines?: OddsLine[]; odds?: OddsSnap[]; hName: string; aName: string; start?: string; ou?: boolean }) {
  const tiers = useKrTiers()
  const r = krRule(league, lines, odds, start, tiers)
  const sub = league === 'KBL'
    ? '홈 정배 4.5까지 마핸 · 원정 정배 2.5까지 마핸 · 그 위는 플핸 · 정배 승이 더 나으면 승'
    : '홈 정배 4.5까지 마핸 · 그 위와 원정 정배는 플핸 · 정배 승이 더 나으면 승'
  return (
    <div style={box}>
      <Title name={`${league} 룰 추천 V2`} sub={`피나클 지금 기준점 · ${sub}`} />
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 핸디 기준점이 아직 없습니다 (국내는 보통 경기 당일에 올라옵니다).</div> : <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {r.win ? null : r.tier ? <span style={{ fontSize: 13, fontWeight: 800, color: tierColor(r.tier), whiteSpace: 'nowrap' }}>{KR_TIER_KO[r.tier]}{r.tier === 'X' ? '' : ' 티어'}</span> : <StarTag s={r.stars} />}
          <span style={{ fontSize: 16, fontWeight: 800 }}>
            {r.side === 'home' ? hName : aName} {r.win ? '승' : fmtLine(r.betLine)} <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{r.verdict}</span>
          </span>
          {r.tier && <span style={{ fontSize: 14, fontWeight: 800, fontFamily: 'var(--font-num)' }}>{krStake(r)!.toLocaleString()}원</span>}
          {r.winOver != null && <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)' }}>{r.win ? `사이트 배당 ${r.winOver.toFixed(2)} 이상일 때 · 아니면 ${r.hSide === 'home' ? hName : aName} ${fmtLine(r.betLine)}` : `${r.fav === 'home' ? hName : aName} 승 배당이 ${r.winOver.toFixed(2)} 이상이면 승이 더 나음`}</span>}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why} · 지금 기준점 홈 {fmtLine(r.lineNow)}</div>
      </>}
      {ou && <OuFlowLine league={league} lines={lines} start={start} />}
    </div>
  )
}

// CBA 룰 (2026-12-25 사용자 요청): 배당이 홈으로 심하게 움직이면(+8%p) 원정 핸디, 아니면 홈 핸디. 계산 src/lib/cbaRule.ts
// NBA Bet365 오픈배당 → 지금 (2026-12-26 사용자 요청 — 피나클은 우리가 처음 받은 값(24시간 전)이라 진짜 오픈이 아님). 참고 표시만, 추천은 안 바꿈
interface B365Row { open_home: number | null; open_away: number | null; home_odds: number; away_odds: number; fetched_at: string }
export function B365OpenBox({ gameId, odds, hName, aName, start }: { gameId: string; odds?: OddsSnap[]; hName: string; aName: string; start?: string }) {
  const [b, setB] = useState<B365Row | null | undefined>(undefined)
  useEffect(() => {
    let off = false; setB(undefined)
    let q = supabase.from('b365_odds').select('open_home,open_away,home_odds,away_odds,fetched_at').eq('game_id', gameId)
    if (start) q = q.lt('fetched_at', start)
    q.order('fetched_at', { ascending: false }).limit(1).then(({ data }) => { if (!off) setB((data?.[0] as B365Row) ?? null) })
    return () => { off = true }
  }, [gameId, start])
  if (b === undefined) return null
  const p = (h: number, a: number) => (1 / h) / (1 / h + 1 / a)
  const cut = start ? Date.parse(start) : Infinity
  const ps = (odds ?? []).filter(o => o.source === 'pinnacle' && Number(o.home_odds) > 1 && Number(o.away_odds) > 1 && Date.parse(o.fetched_at) < cut)
  const p0 = ps[0], p1 = ps[ps.length - 1]
  const row = (name: string, o: [number, number], n: [number, number]) => {
    const d = Math.round((p(...n) - p(...o)) * 1000) / 10   // 홈 승률 변화 %p
    return { name, o, n, d }
  }
  const rows = [
    b && Number(b.open_home) > 1 && Number(b.open_away) > 1 ? row('Bet365 오픈', [Number(b.open_home), Number(b.open_away)], [Number(b.home_odds), Number(b.away_odds)]) : null,
    p0 ? row('피나클 첫 기록', [Number(p0.home_odds), Number(p0.away_odds)], [Number(p1.home_odds), Number(p1.away_odds)]) : null,
  ].filter(Boolean) as { name: string; o: [number, number]; n: [number, number]; d: number }[]
  const cell: React.CSSProperties = { padding: '3px 6px', textAlign: 'center', whiteSpace: 'nowrap' }
  return (
    <div style={box}>
      <Title name="오픈배당 → 지금" sub="승패 배당 · 참고용 (추천에는 안 씀)" />
      {b === null && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Bet365 배당이 아직 없습니다 (보통 경기 하루 전).</div>}
      {rows.length > 0 && <div style={{ overflowX: 'auto' }}><table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
        <thead><tr style={{ color: 'var(--text-muted)', fontSize: 11 }}><th style={{ ...cell, textAlign: 'left' }}></th><th style={cell}>{hName}</th><th style={cell}>{aName}</th><th style={cell}>움직인 쪽</th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.name} style={{ borderTop: '1px solid var(--border)' }}>
            <td style={{ ...cell, textAlign: 'left', color: 'var(--text-secondary)' }}>{r.name}</td>
            {[0, 1].map(i => <td key={i} style={{ ...cell, fontFamily: 'var(--font-num)' }}>{r.o[i].toFixed(2)} → <b style={{ color: r.n[i] < r.o[i] ? 'var(--red)' : r.n[i] > r.o[i] ? 'var(--green)' : undefined }}>{r.n[i].toFixed(2)}</b></td>)}
            <td style={{ ...cell, fontWeight: 700 }}>{Math.abs(r.d) < 0.05 ? '그대로' : `${r.d > 0 ? hName : aName} +${Math.abs(r.d).toFixed(1)}%p`}</td>
          </tr>))}</tbody>
      </table></div>}
    </div>
  )
}

export function CbaRuleBox({ lines, odds, hName, aName, start }: { lines?: OddsLine[]; odds?: OddsSnap[]; hName: string; aName: string; start?: string }) {
  const r = cbaRule(lines, odds, start)
  return (
    <div style={box}>
      <Title name="CBA 룰 추천" sub="홈 승률이 처음보다 8%p 이상 오르면(과열) 원정 핸디 · 그 밖은 홈 핸디 (소액 테스트)" />
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Bet365 배당이 아직 없습니다 (보통 경기 하루 전).</div> : <>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {r.heat && <span style={{ fontSize: 12, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: 'var(--red)', color: '#fff' }}>홈 과열 +{r.move}%p</span>}
          <span style={{ fontSize: 16, fontWeight: 800 }}>
            {r.side === 'home' ? hName : aName} {r.betLine != null ? fmtLine(r.betLine) : '핸디'} <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{r.verdict}</span>
          </span>
          <span style={{ fontSize: 14, fontWeight: 800, fontFamily: 'var(--font-num)' }}>{CBA_STAKE.toLocaleString()}원</span>
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why} · {r.lineNow != null ? `피나클 지금 홈 ${fmtLine(r.lineNow)}` : '피나클 기준점 아직 없음'}</div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>과거 791경기(추정 기준점): 과열 → 원정 56% (163경기) · 그 밖 → 홈 55% (628경기), 배당 1.90이면 본전 53%</div>
      </>}
    </div>
  )
}

// 배구 V2 = 일반승(홈 기본, 홈 배당 오르면 원정) + 포인트 언오버, 전 경기 (2026-12-25 사용자 요청). 계산 src/lib/vbRule.ts
export function VbRuleBox({ gameId, league, odds, hName, aName, start }: { gameId: string; league: string; odds?: OddsSnap[]; hName: string; aName: string; start?: string }) {
  const [shift, setShift] = useState<number | null>(null)
  useEffect(() => { let off = false; loadVbShift().then(m => { if (!off) setShift(m[league] ?? 0) }).catch(() => {}); return () => { off = true } }, [league])
  // 실제 기준점 = Bet365 (피나클엔 경기 전체 포인트가 없음)
  const [real, setReal] = useState<VbPtsLine | null>(null)
  useEffect(() => { let off = false; setReal(null); loadVbPts([gameId]).then(m => { if (!off) setReal(m[gameId] ?? null) }).catch(() => {}); return () => { off = true } }, [gameId])
  const r = vbV2(odds, start)
  const f = r && shift != null ? vbPtsFlip(league, r.h, r.a, shift) : null
  const mid = real?.line ?? (r ? volleyPointLine(Math.min(r.h, r.a)) : 0)
  const rk = f && real ? ptsPick(ptsOverProb(f.women, f.dist, shift!, real.line)) : null
  return (
    <div style={box}>
      <Title name="배구 추천 (V2)" sub="일반승 = 홈 기본, 홈 배당이 오르면 원정 · 정배 1.30 미만은 −1.5세트 · 포인트 = 기준점별 과거 오버/언더 확률 (롤링용)" />
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 승패 배당이 아직 없습니다 (보통 경기 하루 전).</div> : <>
        <div style={{ fontSize: 16, fontWeight: 800 }}>
          {r.low && r.hc ? <>{r.hc.side === 'home' ? hName : aName} −1.5세트 마핸 <span style={{ fontSize: 13, color: 'var(--gold)', fontFamily: 'var(--font-num)' }}>{r.hc.stake.toLocaleString()}원 · 사이트 {r.hc.min.toFixed(2)} 이상일 때만</span>
            <div style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-secondary)' }}>정배 1.30 미만이라 승 대신 · 과거 {r.hc.n}경기 적중 {r.hc.hit}%</div></>
            : r.low ? <span style={{ color: 'var(--text-muted)' }}>승은 패스 (정배 1.30 미만) → 포인트로</span> : <>{r.side === 'home' ? hName : aName} 승 <span style={{ fontFamily: 'var(--font-num)', fontSize: 13, color: 'var(--text-secondary)' }}>@{(r.side === 'home' ? r.h : r.a).toFixed(2)}</span>{' '}
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{r.verdict}</span> <span style={{ fontSize: 13, color: 'var(--gold)', fontFamily: 'var(--font-num)' }}>{r.stake.toLocaleString()}원</span></>}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why}</div>
        {f && <>
          <div style={{ fontSize: 13, fontWeight: 800, marginTop: 8 }}>{rk && real
            ? <>포인트 {real.line} — {rk.side === 'over' ? '오버' : '언더'}가 나음 {Math.round(rk.p * 100)}% <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-secondary)' }}>Bet365 오버 {real.over.toFixed(2)} / 언더 {real.under.toFixed(2)}</span></>
            : <>포인트 {f.over} 이하 오버 · {f.over + 1} 이상 언더</>}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginTop: 4, textAlign: 'center', fontFamily: 'var(--font-num)', fontSize: 11 }}>
            {Array.from({ length: 7 }, (_, i) => mid - 3 + i).map(l => {
              const k = ptsPick(ptsOverProb(f.women, f.dist, shift!, l))
              return <div key={l} style={{ border: '1px solid var(--border)', borderRadius: 4, padding: '3px 0', color: 'var(--text-secondary)' }}>
                <div style={{ color: l === real?.line ? 'var(--gold)' : 'var(--text-secondary)', fontWeight: l === real?.line ? 800 : 400 }}>{l}</div>{(['over', 'under'] as const).map(o => <div key={o} style={k.side === o ? { color: 'var(--green)', fontWeight: 800 } : undefined}>{o === 'over' ? '오' : '언'} {Math.round((k.side === o ? k.p : 1 - k.p) * 100)}%</div>)}</div>
            })}
          </div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>초록 = 과거에 더 많이 나온 쪽. {real ? '가운데 = Bet365 지금 기준점' : '가운데 = 추정 기준점 (Bet365에 아직 없음)'}, 사이트 기준점은 베팅슬립에서</div>
        </>}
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

// 역배 플핸 추천 (2026-12-22 사용자 요청 — 정배 구간 + 사이트 최소 배당, 흐름 안 봄). 계산 src/lib/flowSignal.ts dogPick
export function PlusLineOdds({ f, side, line }: { f?: PinFair | null; side: 'home' | 'away'; line: number }) {
  const sp = f?.spread[String(side === 'home' ? line : -line)]?.[side]
  return sp ? <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'var(--font-num)' }}>피나클 +{line} {sp.open && sp.open !== sp.odds ? `${sp.open.toFixed(2)} → ` : ''}{sp.odds.toFixed(2)}</span> : null
}
/** 피나클 구간으로 고른 역배 플핸 (일정·베팅 모드와 같은 dogPick) */
export function dogOfPin(f: PinFair | null | undefined) {
  if (!f) return null
  const t = f.total['2.5']
  return dogPick(f.history, Object.fromEntries(Object.entries(f.spread).map(([k, v]) => [k, { h: v.home.odds, a: v.away.odds }])), t ? { o: t.over.odds, u: t.under.odds } : null)
}
export function PlusMinTag({ d }: { d: DogPick }) {
  const m = d.min
  return m ? <span title={`적중 확률 ${(m.p * 100).toFixed(1)}% (${d.pin ? '피나클 핸디 배당에서 마진 뺀 값' : '과거 적중률'}) · 본전 ${m.even.toFixed(2)} · 최소 = 기대수익 −2%까지`}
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
  const d = dogOfPin(pin)
  const nw = pin?.history[pin.history.length - 1], fv = nw ? Math.min(nw.h, nw.a) : null
  const nm = (s: 'home' | 'away') => (s === 'home' ? H : A)
  return (
    <div style={{ ...box, marginTop: 10 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 800 }}>역배 플핸 추천</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>정배 배당 구간으로만 (배당 흐름 안 봄) · 1.80↑ +0.5 · 1.45~1.79 +1.5 · 1.10~1.29 +2.5 · 사이트 최소 배당 이상일 때만</span>
      </div>
      {!pin?.history.length ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 기록이 아직 없습니다.</div> : (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          {d ? <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--green)' }}>추천 · {nm(d.side)} +{d.line}</span>
            : <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-muted)' }}>해당 없음</span>}
          {d && <PlusMinTag d={d} />}
          {d && <PlusLineOdds f={pin} side={d.side} line={d.line} />}
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{d ? `정배 ${d.fav.toFixed(2)}${d.min ? ` · 적중 확률 ${(d.min.p * 100).toFixed(1)}%` : ''}` : fv == null ? '' : fv < 1.1 ? '정배 1.10 미만 — 구간 밖' : `정배 ${fv.toFixed(2)} (1.30~1.44) — 정배 승만 추천`}</span>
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
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>피나클 오픈 → 지금 · 오버 1.30~1.64 & 오버 확률 2%p↑ · 4~5%p ★★★ · 그 밖 ★ (롤링)</span>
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
        <span style={{ fontSize: 13, fontWeight: 800 }}>{[REV_REC && '흐름 반전', OUF_REC && '언오버 과한 흐름'].filter(Boolean).join(' · ')}</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>피나클 오픈 → 지금{REV_REC ? ' · 흐름 0.5%p↑인데 최근 움직임 반대 → 최근 쪽 주력 핸디(플러스일 때만)' : ''}{OUF_REC ? ' · 2.5 오버 확률 5%p↑ 움직이면 반대쪽' : ''}</span>
      </div>
      {!pin ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>피나클 배당 기록이 아직 없습니다.</div> : <>
        {REV_REC && row('흐름 반전', !!rv?.ok, rv?.ok && rv.side ? `${rv.side === 'home' ? H : A} +${rv.line}${rv.odds ? ` (피나클 ${rv.odds.toFixed(2)})` : ''}` : '', rv?.why ?? '배당 변동 없음')}
        {OUF_REC && row('2.5 언오버', !!ou?.ok, ou?.ok ? `2.5 ${ou.pick === 'over' ? '오버' : '언더'}${ou.odds ? ` (피나클 ${ou.odds.toFixed(2)})` : ''}` : '', ou?.why ?? '피나클 2.5 언오버 기록 없음')}
      </>}
    </div>
  )
}
