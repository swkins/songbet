import { useEffect, useState } from 'react'
import { nbaFlow, nbaPick, type NbaFatPair, volleyFlow, halfLine, ouRec, OU_STAKE, ouMove, type Stars } from '../lib/flowPick'
import { loadPinFair, devig, mainAhOf, srcName, type PinFair } from '../lib/fairOdds'
import { soccerSignal, dogPick, dogSkip, plusLineFor, type DogPick, o25Pick, favWinPick, reversalPick, ouFadePick, REV_REC, OUF_REC, LEAGUE_FLOW, type FlowPoint } from '../lib/flowSignal'
import { cbaRule, CBA_STAKE } from '../lib/cbaRule'
import { krHome } from '../lib/homeRule'
import { fmtLine, type OddsLine, type OddsSnap } from '../lib/odds'
import { koName } from '../lib/gameSchedule'
import { loadVbForm, vbForm, type VbFormData, type VbTeamForm } from '../lib/vbForm'
import { vbPick, sgn, loadVbShift, vbPtsFlip } from '../lib/vbRule'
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

export function NbaFlowBox({ lines, odds, hName, aName, start, ou, sizeRule, fat }: { lines?: OddsLine[]; odds?: OddsSnap[]; hName: string; aName: string; start?: string; ou?: boolean; sizeRule?: boolean; fat?: NbaFatPair | null }) {
  // NBA = 구간 룰 최우선 (정배 7↑ 역배 플핸 · 3.5↓ 정배 마핸), 흐름은 보조 — 2026-12-20 사용자 요청
  const np = sizeRule ? nbaPick(nbaFlow(lines, odds, start), fat) : null   // 박빙 3.5 이하 = 일반승, 배당 흐름 → 원정 (2026-12-26 사용자 요청)
  const r = sizeRule ? np : nbaFlow(lines, odds, start)
  if (!r) return <div style={box}><Title sub="라인 변경 → 같은 라인 배당 → 일반승 배당 → 라인 미세 → 배당 미세 → 황금 플핸" /><div style={{ fontSize: 12, color: 'var(--text-muted)' }}>배당 기록이 아직 없습니다 (국내는 보통 경기 당일에 올라옵니다).</div>{ou && <OuFlowLine league="NBA" lines={lines} start={start} />}</div>
  const nm = (s: 'home' | 'away') => (s === 'home' ? hName : aName)
  const sideTxt = np?.win ? `${nm(r.side)} 승` : `${nm(r.side)}${r.betLine != null ? ` ${fmtLine(r.betLine)}` : ''}`
  const ml = r.ml
  const sub = [
    r.now != null ? `기준점 홈 ${r.open != null && r.open !== r.start ? `오픈 ${fmtLine(r.open)} · ` : ''}시작 ${fmtLine(r.start!)} → ${fmtLine(r.now)} (${r.changes}번 바뀜)` : '기준점 기록 없음',
    ml ? `일반승 ${ml.b365 ? '오픈 ' : ''}${ml.openH.toFixed(2)}/${ml.openA.toFixed(2)} → ${ml.b365 ? (ml.source === 'bet365' ? '지금 ' : '피나클 지금 ') : ''}${ml.nowH.toFixed(2)}/${ml.nowA.toFixed(2)}` : '일반승 기록 없음',
    ...(sizeRule && fat ? [`피로 ${(['home', 'away'] as const).map(s => { const x = fat[s]; return `${nm(s)} ${x ? `${x.b2b ? '백투백' : '휴식'}${x.km ? ` ${x.km.toLocaleString()}km` : ''}${x.wp != null ? ` 승률 ${Math.round(x.wp * 100)}%` : ''}` : '–'}` }).join(' / ')}`] : []),
  ].join(' · ')
  const src = [...(lines ?? []), ...(odds ?? [])].some(l => l.source === 'bet365') ? 'Bet365' : '피나클'
  const lim = r.stake ? ` · 한도 ${'$'}${r.stake.first.toLocaleString()}${r.stake.now !== r.stake.first ? ` → ${'$'}${r.stake.now.toLocaleString()}` : ''}` : ''
  const sig = (v: number | undefined | null, s?: number) => (v == null ? '–' : `홈 ${v > 0 ? '+' : ''}${v}%p${s ? ` · ${s}번 연속` : ''}`)
  return (
    <div style={box}>
      <Title sub={`${src} · ${sizeRule ? 'v7 · 구간 최우선(정배 7↑ 역배 플핸 — 9↑ 역배 백투백+800km↑ & 라인 안 커지면 정배 마핸 · 3.5↓ 일반승: 오픈 대비 배당 떨어진 쪽 승, 안 움직였으면 원정 승 · 4~6.5 흐름) · ' : ''}${sub}${lim}`} />
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <StarTag s={r.stars} />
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
      {r.level === 1 && !np?.win && !r.flipped && r.sideLineOpen != null && r.betLine != null && halfLine(r.sideLineOpen) > r.betLine && (
        <div style={{ fontSize: 11, marginTop: 4 }}>
          사이트가 아직 시작 근처(<b>{nm(r.side)} {fmtLine(halfLine(r.sideLineOpen))}</b>)를 주면 더 유리. 지금 기준점({fmtLine(r.betLine)})보다 나쁜 기준점이면 패스.
        </div>
      )}
      {ou && <OuFlowLine league="NBA" lines={lines} start={start} />}
    </div>
  )
}

// KBL·WKBL 추천 V3 = 늘 홈, 홈 배당 구간마다 일반승 또는 핸디 (2027-01-02 사용자 요청). 계산 src/lib/homeRule.ts
export function KrRuleBox({ league, lines, odds, hName, start, ou }: { league: 'KBL' | 'WKBL'; lines?: OddsLine[]; odds?: OddsSnap[]; hName: string; start?: string; ou?: boolean }) {
  const r = krHome(league, lines, odds, start)
  return (
    <div style={box}>
      <Title name={`${league} 추천 V3 (홈)`} sub={`늘 홈 · ${league === 'KBL' ? '홈 배당 1.30~1.49는 일반승, 그 밖은 핸디' : '홈 배당 1.30~1.49 · 1.75~2.69는 일반승, 그 밖은 핸디'} · 금액은 배지를 보고 직접`} />
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>배당이 아직 없습니다 (국내는 보통 경기 당일에 올라옵니다).</div> : <>
        <div style={{ fontSize: 16, fontWeight: 800 }}>{hName} {r.win ? '승' : r.betLine != null ? fmtLine(r.betLine) : '핸디'} <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>{r.verdict}</span></div>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.src} {r.why}</div>
      </>}
      {ou && <OuFlowLine league={league} lines={lines} start={start} />}
    </div>
  )
}

// CBA 룰 (2026-12-25 사용자 요청): 배당이 홈으로 심하게 움직이면(+8%p) 원정 핸디, 아니면 홈 핸디. 계산 src/lib/cbaRule.ts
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
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why} · {r.lineNow != null ? `${r.lineSrc} 지금 홈 ${fmtLine(r.lineNow)}` : '기준점 아직 없음'}</div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 2 }}>과거 791경기(추정 기준점): 과열 → 원정 56% (163경기) · 그 밖 → 홈 55% (628경기), 배당 1.90이면 본전 53%</div>
      </>}
    </div>
  )
}

// 한 팀 최근 경기력 내역 — 맨 위가 직전 경기(비중 가장 큼)
function VbFormTeam({ name, f }: { name: string; f: VbTeamForm }) {
  const col = (v: number) => (v >= 0.5 ? 'var(--green)' : v <= -0.5 ? 'var(--red)' : 'var(--text-secondary)')
  return (
    <div style={{ flex: '1 1 300px', minWidth: 0, border: '1px solid var(--border)', borderRadius: 6, padding: '6px 8px' }}>
      <div style={{ fontSize: 13, fontWeight: 800 }}>{name} <span style={{ fontFamily: 'var(--font-num)', color: col(f.v) }}>{sgn(f.v)}</span>
        <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 400, color: 'var(--text-secondary)' }}>접전 세트 운 {sgn(f.close)}</span>
        {f.tired && <span style={{ marginLeft: 6, fontSize: 10, fontWeight: 700, color: 'var(--red)' }}>풀세트 피로</span>}</div>
      {f.games.map(x => (
        <div key={x.date + x.opp} style={{ marginTop: 5, fontSize: 11, color: 'var(--text-secondary)' }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <span>{x.date.slice(5).replace('-', '/')} {koName(x.opp)}</span>
            <b style={{ color: x.s > x.o ? 'var(--green)' : 'var(--red)' }}>{x.s}:{x.o}</b>
            <span>예상 승률 {Math.round(x.p * 100)}%</span>
            <b style={{ marginLeft: 'auto', fontFamily: 'var(--font-num)', color: col(x.r) }}>{sgn(x.r)}</b>
          </div>
          <div style={{ fontFamily: 'var(--font-num)', fontSize: 10 }}>{x.sets.map((s, i) => <span key={i} style={{ marginRight: 6, color: s[1] - s[0] >= 10 ? 'var(--red)' : s[0] - s[1] >= 10 ? 'var(--green)' : undefined }}>{s[0]}:{s[1]}</span>)}</div>
        </div>
      ))}
    </div>
  )
}

// 배구 V5 = 최근 경기력 + 풀세트 피로 + 접전 세트 운, 배당 승률보다 높은 쪽 + 포인트 언오버 (2027-01-02 사용자 요청). 계산 src/lib/vbForm.ts · vbRule.ts
export function VbRuleBox({ gameId, league, odds, home, away, start }: { gameId: string; league: string; odds?: OddsSnap[]; home: string; away: string; start: string }) {
  const [fd, setFd] = useState<VbFormData | 'fail' | null>(null)
  useEffect(() => { let off = false; loadVbForm().then(x => { if (!off) setFd(x) }).catch(() => { if (!off) setFd('fail') }); return () => { off = true } }, [gameId])
  const form = fd && fd !== 'fail' ? vbForm(fd, league, home, away, start) : null
  const [shift, setShift] = useState<number | null>(null)
  useEffect(() => { let off = false; loadVbShift().then(m => { if (!off) setShift(m[league] ?? 0) }).catch(() => {}); return () => { off = true } }, [league])
  // 실제 기준점 = Bet365 (피나클엔 경기 전체 포인트가 없음)
  const [real, setReal] = useState<VbPtsLine | null>(null)
  useEffect(() => { let off = false; setReal(null); loadVbPts([gameId]).then(m => { if (!off) setReal(m[gameId] ?? null) }).catch(() => {}); return () => { off = true } }, [gameId])
  const r = fd && fd !== 'fail' ? vbPick(league, odds, start, form) : null
  const f = r && shift != null ? vbPtsFlip(league, r.h, r.a, shift) : null
  const mid = real?.line ?? (r ? volleyPointLine(Math.min(r.h, r.a)) : 0)
  const rk = f && real ? ptsPick(ptsOverProb(f.women, f.dist, shift!, real.line)) : null
  return (
    <div style={box}>
      <Title name="배구 추천 V5" sub="모델 승률 − 배당 승률: 6%p 이상 강 · 2~6 중 · 2 미만 미세 · 금액은 직접 · 포인트 = 기준점별 과거 오버/언더 확률" />
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{fd === 'fail' ? '경기력 자료를 못 받았습니다. 새로고침해 주세요.' : !fd ? '불러오는 중…' : '승패 배당이 아직 없습니다 (보통 경기 하루 전).'}</div> : <>
        <div style={{ fontSize: 16, fontWeight: 800 }}>
          <span style={{ fontSize: 12, padding: '2px 8px', marginRight: 8, borderRadius: 6, border: `1px solid ${r.none ? 'var(--border)' : 'var(--gold-border)'}`, color: !r.none ? 'var(--gold)' : 'var(--text-secondary)' }}>{r.none ? r.tag : `${r.tag} +${((r.pSide - r.qSide) * 100).toFixed(1)}%p`}</span>
          {r.none ? <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>이번 시즌 경기가 적어 승 추천 없음</span> : <>{koName(r.side === 'home' ? home : away)} {r.hc ? <>{r.hc.line > 0 ? '+' : ''}{r.hc.line}세트 <span style={{ fontSize: 13, color: 'var(--gold)', fontFamily: 'var(--font-num)' }}>사이트 {r.hc.min.toFixed(2)} 이상일 때만</span> <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-secondary)' }}>과거 {r.hc.n}경기 적중 {r.hc.hit}%</span></>
            : <>승 <span style={{ fontFamily: 'var(--font-num)', fontSize: 13, color: 'var(--text-secondary)' }}>@{(r.side === 'home' ? r.h : r.a).toFixed(2)}</span></>}</>}
          {r.rise && <span style={{ marginLeft: 8, fontSize: 12, fontWeight: 800, padding: '2px 8px', borderRadius: 6, background: 'var(--red)', color: '#fff' }}>홈 배당 오름 {r.dp.toFixed(1)}%p</span>}
        </div>
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 4 }}>{r.why}</div>
        {form && <>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}><VbFormTeam name={koName(home)} f={form.home} /><VbFormTeam name={koName(away)} f={form.away} /></div>
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>오른쪽 숫자 = 배당 예상보다 세트당 몇 점 잘했나 · 직전 경기부터 4:3:2:1로 반영 · 접전 세트 운 = 3점 차 이내 세트를 많이 땄으면 +, 높을수록 다음 경기엔 불리하게 반영</div>
        </>}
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
  const src = `${srcName(pin)} (오픈 = 시작 72시간 전)`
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
  return sp ? <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontFamily: 'var(--font-num)' }}>{srcName(f)} +{line} {sp.open && sp.open !== sp.odds ? `${sp.open.toFixed(2)} → ` : ''}{sp.odds.toFixed(2)}</span> : null
}
/** 피나클 구간으로 고른 역배 플핸 (일정·베팅 모드와 같은 dogPick) */
export function dogOfPin(f: PinFair | null | undefined, league: string | null | undefined) {
  if (!f) return null
  const t = f.total['2.5']
  return dogPick(f.history, Object.fromEntries(Object.entries(f.spread).map(([k, v]) => [k, { h: v.home.odds, a: v.away.odds }])), t ? { o: t.over.odds, u: t.under.odds } : null, league)
}
export function PlusMinTag({ d }: { d: DogPick }) {
  const m = d.min
  return m ? <span title={`적중 확률 ${(m.p * 100).toFixed(1)}% (과거 적중률) · 본전 ${m.even.toFixed(2)} · 최소 = 기대수익 −2%까지`}
    style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)', fontFamily: 'var(--font-num)', whiteSpace: 'nowrap' }}>사이트 {m.min.toFixed(2)}↑</span> : null
}
export function SoccerPlusBox({ gameId, H, A, league }: { gameId: string; H: string; A: string; league: string }) {
  const [pin, setPin] = useState<PinFair | null | undefined>(undefined)
  useEffect(() => {
    let off = false; setPin(undefined)
    loadPinFair([gameId]).then(m => { if (!off) setPin(m[gameId] ?? null) }).catch(() => { if (!off) setPin(null) })
    return () => { off = true }
  }, [gameId])
  if (pin === undefined) return null
  const d = dogOfPin(pin, league)
  const nw = pin?.history[pin.history.length - 1], fv = nw ? Math.min(nw.h, nw.a) : null
  const nm = (s: 'home' | 'away') => (s === 'home' ? H : A)
  const skip = fv == null || (fv >= 1.3 && fv < 1.45) ? null : dogSkip(plusLineFor(fv, 0) ?? 0, fv, pin?.total['2.5']?.over.odds, league)
  return (
    <div style={{ ...box, marginTop: 10 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 800 }}>역배 플핸 추천</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>정배 배당 구간으로만 (배당 흐름 안 봄) · 1.45~1.79 +1.5 · 1.10~1.29 +2.5 · 사이트 최소 배당 이상일 때만</span>
      </div>
      {!pin?.history.length ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>해외 배당 기록이 아직 없습니다.</div> : (
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
          {d ? <span style={{ fontSize: 16, fontWeight: 800, color: 'var(--green)' }}>추천 · {nm(d.side)} +{d.line}</span>
            : <span style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-muted)' }}>해당 없음</span>}
          {d && <PlusMinTag d={d} />}
          {d && <PlusLineOdds f={pin} side={d.side} line={d.line} />}
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{d ? `정배 ${d.fav.toFixed(2)}${d.min ? ` · 적중 확률 ${(d.min.p * 100).toFixed(1)}%` : ''}` : fv == null ? '' : fv < 1.1 ? '정배 1.10 미만 — 구간 밖' : fv >= 1.8 ? `정배 ${fv.toFixed(2)} (1.80 이상) — 추천 안 함` : skip ?? `정배 ${fv.toFixed(2)} (1.30~1.44) — 정배 승만 추천`}</span>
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
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{srcName(pin)} 오픈 → 지금 · 정배 1.30~1.44 승 ★ (롤링) · 정배 확률 2~4%p↑ ★★</span>
      </div>
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>해외 배당 기록이 아직 없습니다.</div> : (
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
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{srcName(pin)} 오픈 → 지금 · 오버 1.30~1.57 & 오버 확률 2%p↑ · 4%p↑ ★★ · 2~4%p ★ (롤링)</span>
      </div>
      {!r ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>2.5 언오버 기록이 아직 없습니다.</div> : (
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
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{srcName(pin)} 오픈 → 지금{REV_REC ? ' · 흐름 0.5%p↑인데 최근 움직임 반대 → 최근 쪽 주력 핸디(플러스일 때만)' : ''}{OUF_REC ? ' · 2.5 오버 확률 5%p↑ 움직이면 반대쪽' : ''}</span>
      </div>
      {!pin ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>해외 배당 기록이 아직 없습니다.</div> : <>
        {REV_REC && row('흐름 반전', !!rv?.ok, rv?.ok && rv.side ? `${rv.side === 'home' ? H : A} +${rv.line}${rv.odds ? ` (${srcName(pin)} ${rv.odds.toFixed(2)})` : ''}` : '', rv?.why ?? '배당 변동 없음')}
        {OUF_REC && row('2.5 언오버', !!ou?.ok, ou?.ok ? `2.5 ${ou.pick === 'over' ? '오버' : '언더'}${ou.odds ? ` (${srcName(pin)} ${ou.odds.toFixed(2)})` : ''}` : '', ou?.why ?? '2.5 언오버 기록 없음')}
      </>}
    </div>
  )
}
