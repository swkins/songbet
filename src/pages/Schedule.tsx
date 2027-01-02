import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import UpdateStatus from '../components/UpdateStatus'
import LolRanking from '../components/LolRanking'
import SoccerRulebook from '../components/SoccerRulebook'
import SoccerPlusList from '../components/SoccerPlusList'
import { dogPick, dogTip, o25Pick, favWinPick, reversalPick, ouFadePick } from '../lib/flowSignal'
import OddsDirTag from '../components/OddsDirTag'
import { oddsDir } from '../lib/oddsDir'
import { loadO25, loadPinAh } from '../lib/fairOdds'
import NbaNotes from '../components/NbaNotes'
import { NBA_BADGE, loadNbaNotes, nbaNotes, type NbaNoteData } from '../lib/nbaNotes'
import { isMain } from '../lib/b365Open'
import { loadNbaModels, nbaModelPick, type ModelRow } from '../lib/nbaModels'
import NbaScoreTag from '../components/NbaScoreTag'
import { loadKrNotes, krNotes, type KrNoteData } from '../lib/krNotes'
import { ouRec, OU_REC, OU_FLOW_LEAGUES, nbaFatigue } from '../lib/flowPick'
import type { BetPreset } from '../components/BetModePanel'
import GameAnalysis from '../components/GameAnalysis'
import { Activity, ClipboardCheck } from 'lucide-react'
import { loadPredictions, PredBadge, type Prediction } from '../components/ModelReport'
import MockBetReport from '../components/MockBetReport'
import { Arrow, trendColor } from '../components/OddsHistory'
import { loadOdds, loadLines, loadPinTotals, oddsTrend, plusHist, lastLine, type OddsSnap, type OddsLine } from '../lib/odds'
import { loadOverallAnalyses, findAnalysis, type OverallAnalysis } from '../components/OverallAnalysisView'
import { loadSchedules, loadNbaRecent, gameState, koName, sortLeagues, type ScheduleGame, type ScheduleTeam, type ScheduleRow } from '../lib/gameSchedule'

// '분석' 탭 — 종목별 다음 경기 일정.
// 일정은 Supabase 함수 update-schedule이 ESPN·KBL·WKBL·KOVO에서 받아 game_schedules(sport, league, game_date=한국 날짜)에 넣는다.
// 화면은 읽기만 한다. 종목을 늘리려면 SPORTS에 추가하고 함수에도 리그를 넣는다.
// 레이아웃: 좌 일정(오늘·내일 한 목록 — 경기 전만, 시작·종료 경기는 맨 위 접힌 '지난 경기'(지난 하루)) 2 : 우 분석(누른 경기) 8. 좁은 화면은 위아래로.

// 종목 순서 (사용자 요청): 전체 · 축구 · 야구 · 농구 · 배구 · LOL
const SPORT_LIST: { id: string; label: string; leagues: string[] }[] = [
  // 리그 순서: 축구 5대 리그·농구 NBA 맨 위, 나머지 가나다순 (sortLeagues, 사용자 요청). 축구 = collect-soccer가 받는 리그 (A매치는 국제 친선·네이션스 리그만)
  // 2026-11-28 사용자 요청으로 다시 전 리그 — 5대 리그 밖은 일정·결과만 (배당 안 받음)
  // 2026-11-28 사용자 요청: 남긴 19개 리그 (배당 흐름 분석) — 뺀 리그: 덴마크·오스트리아·스웨덴·아르헨티나·호주·아시아 챔스·멕시코·스코틀랜드·그리스·중국·국제 친선·2·3부(챔피언쉽·K리그2·J리그2 제외)
  { id: 'soccer', label: '⚽ 축구', leagues: sortLeagues('soccer', ['프리미어리그', '라리가', '세리에A', '분데스리가', '리그1',
    '챔피언스리그', '유로파리그', '네이션스 리그',
    'K리그1', 'K리그2', 'J리그1', 'J리그2',
    '챔피언쉽', '에레디비시', '프리메이라리가', '쥬필러리그', '터키',
    '미국', '브라질',
    // 2026-12-06 사용자 요청으로 추가 (일정·결과 365Scores, 배당 피나클)
    '컨퍼런스리그', '아시아 챔피언스리그', '라리가2', '세리에B', '분데스리가2', '리그2', '잉글랜드 리그1',
    '덴마크', '스위스', '폴란드', '오스트리아', '그리스', '체코', '스코틀랜드', '호주', '멕시코', '사우디',
    // 2026-12-11 사용자 요청: 휴식기 리그 미리 추가 (루마니아·크로아티아 등 14개는 2026-12-13 사용자 요청으로 뺌)
    '스웨덴', '아르헨티나', '콜롬비아', '중국']) },
  { id: 'baseball', label: '⚾ 야구', leagues: [] },
  { id: 'basketball', label: '🏀 농구', leagues: sortLeagues('basketball', ['KBL', 'WKBL', 'NBA', 'CBA']) },
  { id: 'volleyball', label: '🏐 배구', leagues: ['V리그 남자', 'V리그 여자'] },
  { id: 'esports', label: '🎮 LOL', leagues: [] },
]
const SPORTS = [{ id: 'all', label: '전체', leagues: SPORT_LIST.flatMap(s => s.leagues) }, ...SPORT_LIST]

interface Item extends ScheduleGame { sport: string; league: string; date: string; fetchedAt: string }
type Team = ScheduleTeam

const KO_DAY = '일월화수목금토'
const mdDay = (d: string) => `${dayjs(d).format('M/D')} (${KO_DAY[dayjs(d).day()]})`
const dateLabel = (d: string) => {
  const t = dayjs().format('YYYY-MM-DD'), tm = dayjs().add(1, 'day').format('YYYY-MM-DD')
  return `${mdDay(d)}${d === t ? ' · 오늘' : d === tm ? ' · 내일' : ''}`
}

export default function Schedule({ onGoBet }: { onGoBet?: (t: { sport: string; league: string; gameId: string; preset?: BetPreset }) => void } = {}) {
  const [sport, setSport] = useState('all')
  const [rows, setRows] = useState<ScheduleRow[]>([])
  const [selId, setSelId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [analyses, setAnalyses] = useState<OverallAnalysis[]>([])
  const [odds, setOdds] = useState<Record<string, OddsSnap[]>>({})
  const [lines, setLines] = useState<Record<string, OddsLine[]>>({})   // NBA 기준점
  const [showStatus, setShowStatus] = useState(false)
  const [showReport, setShowReport] = useState(false)
  const [preds, setPreds] = useState<Record<string, Prediction>>({})
  const [narrow, setNarrow] = useState(() => window.innerWidth < 800)
  const [showRulebook, setShowRulebook] = useState(false)   // 축구 룰북 베팅 찾기 (사용자 요청)
  const [showPlus, setShowPlus] = useState(false)   // 축구 역배 플핸 추천 (2026-12-05 사용자 룰)
  const [showPast, setShowPast] = useState(false)       // 지난 경기(시작했거나 끝난 경기, 지난 하루) — 맨 위에 접어 둠
  const [now, setNow] = useState(() => Date.now())
  const [o25, setO25] = useState<Awaited<ReturnType<typeof loadO25>>>({})
  const [ah, setAh] = useState<Awaited<ReturnType<typeof loadPinAh>>>({})   // 피나클 주력 핸디 — 흐름 반전 역배 플핸 (2026-12-20 사용자 요청)   // 축구 2.5 오버 흐름 (2026-12-09 사용자 요청)
  const [ouLines, setOuLines] = useState<Record<string, OddsLine[]>>({})   // 농구 언오버 흐름 (2026-12-09 사용자 요청 — NBA·KBL·WKBL·CBA)
  const [nbaRec, setNbaRec] = useState<ScheduleGame[]>([])   // NBA 백투백 표시용 최근 일정 (2026-12-22 사용자 요청)
  useEffect(() => { loadNbaRecent().then(setNbaRec).catch(() => {}) }, [sport])
  const [notes, setNotes] = useState<NbaNoteData | null>(null)   // NBA 연승·연패 배지
  useEffect(() => { if (NBA_BADGE) loadNbaNotes().then(setNotes).catch(() => {}) }, [sport])
  const [models, setModels] = useState<Record<string, ModelRow[]>>({})   // NBA 외부 모델 3곳 예측
  const [krN, setKrN] = useState<KrNoteData | null>(null)   // 국내 리그 배지 (2026-12-31 사용자 요청, 참고용)
  useEffect(() => { loadKrNotes().then(setKrN).catch(() => {}) }, [sport])
  const [detect, setDetect] = useState(false)   // 일정 전체/필터 (2026-12-06 사용자 요청 — 필터 = 축구, 정배 안 떨어짐 & 역배 안 오름, 역배 플핸 룰 구간)
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t) }, [])   // 시작한 경기가 1분 안에 지난 경기로 넘어가게

  useEffect(() => {
    const on = () => setNarrow(window.innerWidth < 800)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])

  useEffect(() => {
    setLoading(true)
    setSelId(null)
    const since = dayjs().subtract(1, 'day').format('YYYY-MM-DD')
    loadLines(since).then(setLines).catch(() => {})
    Promise.all([loadSchedules(sport === 'all' ? undefined : sport, since), loadOverallAnalyses(since).catch(() => []), loadOdds(since).catch(() => ({})), loadPredictions(since).catch(() => [])])
      .then(([r, oa, od, pr]) => { setRows(r); setAnalyses(oa); setOdds(od); setPreds(Object.fromEntries(pr.map(p => [p.game_id, p]))); setLoading(false) })
  }, [sport])

  const sportDef = SPORTS.find(s => s.id === sport)!
  // 오늘·내일 전부 한 목록: 날짜 → 시작 시각 → 리그 순
  const items: Item[] = useMemo(() => rows
    .filter(r => sportDef.leagues.includes(r.league))
    .flatMap(r => r.games.map(g => ({ ...g, sport: r.sport, league: r.league, date: r.game_date, fetchedAt: r.fetched_at })))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start)
      || sportDef.leagues.indexOf(a.league) - sportDef.leagues.indexOf(b.league)), [rows, sportDef])
  const sel = items.find(i => i.id === selId) ?? null
  const nbaIds = items.filter(g => g.league === 'NBA' && gameState(g, now) === 'pre').map(g => g.id).join(',')
  useEffect(() => { if (!nbaIds) return; let off = false; const f = () => loadNbaModels(nbaIds.split(',')).then(m => { if (!off) setModels(m) }).catch(() => {}); f(); const t = setInterval(f, 300e3); return () => { off = true; clearInterval(t) } }, [nbaIds])
  // 축구 경기 전 2.5 오버 흐름 (피나클 total 2.5만) — 일정이 바뀌면 다시
  const soccerIds = useMemo(() => items.filter(g => g.sport === 'soccer' && gameState(g) === 'pre').map(g => g.id).join(','), [items])
  useEffect(() => {
    let off = false
    if (!soccerIds) { setO25({}); return }
    loadO25(soccerIds.split(',')).then(m => { if (!off) setO25(m) }).catch(() => {})
    loadPinAh(soccerIds.split(',')).then(m => { if (!off) setAh(m) }).catch(() => {})
    return () => { off = true }
  }, [soccerIds])
  const basketIds = useMemo(() => items.filter(g => OU_REC && g.sport === 'basketball' && OU_FLOW_LEAGUES.includes(g.league) && gameState(g) === 'pre').map(g => g.id).join(','), [items])
  useEffect(() => {
    let off = false
    if (!basketIds) { setOuLines({}); return }
    loadPinTotals(basketIds.split(',')).then(m => { if (!off) setOuLines(m) }).catch(() => {})
    return () => { off = true }
  }, [basketIds])
  const lastFetch = rows.reduce<string | null>((m, r) => (!m || r.fetched_at > m ? r.fetched_at : m), null)

  const btn = (active: boolean): React.CSSProperties => ({
    padding: '6px 14px', borderRadius: 'var(--radius-sm)', cursor: 'pointer', fontFamily: 'var(--font-body)',
    fontSize: 12, fontWeight: 700,
    border: `1px solid ${active ? 'var(--gold-border)' : 'var(--border)'}`,
    background: active ? 'var(--gold-bg)' : 'transparent',
    color: active ? 'var(--gold)' : 'var(--text-secondary)',
  })
  const muted: React.CSSProperties = { color: 'var(--text-muted)', fontSize: 13 }

  // 경기 전만 목록에, 시작했거나 끝난 경기는 '지난 경기'로 (사용자 요청) — 지난 하루치만
  // 역배 플핸 — 구간 + 사이트 최소 배당, 흐름 안 봄 (2026-12-22 사용자 요청)
  const dogOf = (g: Item) => (g.sport === 'soccer' ? dogPick(plusHist(odds[g.id]), ah[g.id]?.lines, o25[g.id]?.now, g.league) : null)
  const favOf = (g: Item) => {
    if (g.sport !== 'soccer') return null
    const r = favWinPick(plusHist(odds[g.id]))
    return r?.ok ? r : null
  }
  const ouOf = (g: Item) => (OU_REC && g.sport === 'basketball' && OU_FLOW_LEAGUES.includes(g.league) ? ouRec(g.league, ouLines[g.id], g.start) : null)
  const overOf = (g: Item) => {
    if (g.sport !== 'soccer') return null
    const x = o25[g.id]; if (!x) return null
    const r = o25Pick(x.open, x.now)
    return r.ok ? r : null
  }
  // 흐름 반전 역배 플핸 · 2.5 언오버 과한 흐름 반대 (2026-12-20 사용자 요청)
  const revOf = (g: Item) => {
    if (g.sport !== 'soccer') return null
    const r = reversalPick(plusHist(odds[g.id]), ah[g.id] ?? null)
    return r?.ok ? r : null
  }
  const oufOf = (g: Item) => {
    if (g.sport !== 'soccer') return null
    const x = o25[g.id]; if (!x) return null
    const r = ouFadePick(x.open, x.now)
    return r.ok ? r : null
  }
  // NBA 외부 모델 3곳 합친 추천 (2027-01-02 사용자 요청 — 배지 대신)
  const nbaOf = (g: Item) => (g.league === 'NBA' ? nbaModelPick(models[g.id], lastLine(lines[g.id]?.filter(x => isMain(x.source)), 'spread')?.line) : null)
  const upcoming = items.filter(g => gameState(g, now) === 'pre' && (!detect || nbaOf(g) != null || dogOf(g) != null || overOf(g) != null || ouOf(g) != null || favOf(g) != null || revOf(g) != null || oufOf(g) != null))
  const past = items.filter(g => gameState(g, now) !== 'pre' && Date.parse(g.start) >= now - 24 * 3600000)
  let prevDate = ''
  const card = (g: Item) => {
      const st = gameState(g, now)
      const showScore = st !== 'pre' && g.home.score != null && g.away.score != null
      const hs = Number(g.home.score), as = Number(g.away.score)
      const header = g.date !== prevDate ? (prevDate = g.date, (
        <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-secondary)', padding: '10px 2px 6px' }}>{dateLabel(g.date)}</div>
      )) : null
      const active = g.id === selId
      const tr = oddsTrend(odds[g.id])
      const fat = NBA_BADGE && g.league === 'NBA' ? nbaFatigue(nbaRec, g.id) : null
      const teamLine = (t: Team, score: number, win: boolean, home: boolean) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: st === 'ended' && !win ? 400 : 700 }}>{koName(t.name)}</span>
          {home && <span style={{ fontSize: 9, color: 'var(--text-muted)', flexShrink: 0 }}>홈</span>}
          {/* 승패 배당 (오픈·첫 기록 대비 ▲▼) — 점수가 있으면 점수 앞에 */}
          {tr && (home ? tr.last.home_odds : tr.last.away_odds) != null && (
            <span style={{ marginLeft: 'auto', flexShrink: 0, fontSize: 11, fontFamily: 'var(--font-num)', color: trendColor(home ? tr.dH : tr.dA) ?? 'var(--text-secondary)', fontWeight: 600 }}>
              {(home ? tr.last.home_odds : tr.last.away_odds)!.toFixed(2)}<Arrow d={home ? tr.dH : tr.dA} />
            </span>
          )}
          {showScore && <span style={{ marginLeft: tr ? 8 : 'auto', fontWeight: win ? 700 : 400, flexShrink: 0, minWidth: 22, textAlign: 'right' }}>{score}</span>}
        </div>
      )
      return (
        <div key={g.id}>
          {header}
          <div onClick={() => setSelId(g.id)} style={{
            cursor: 'pointer', padding: '8px 10px', marginBottom: 6, borderRadius: 'var(--radius-sm)', fontSize: 12,
            border: `1px solid ${active ? 'var(--gold-border)' : 'var(--border)'}`,
            background: active ? 'var(--gold-bg)' : st === 'ended' ? 'transparent' : 'var(--bg-card)',
            opacity: st === 'ended' && !active ? 0.55 : 1,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, rowGap: 3, marginBottom: 4, fontSize: 10 }}>
              <span style={{ fontWeight: 700, color: st === 'ended' ? 'var(--text-muted)' : 'var(--gold)' }}>{dayjs(g.start).format('HH:mm')}</span>
              <span style={{ color: 'var(--text-muted)' }}>{g.league}</span>
              {tr?.last.draw_odds != null && <span style={{ color: 'var(--text-secondary)', fontFamily: 'var(--font-num)' }}>무 {tr.last.draw_odds.toFixed(2)}</span>}
              {st === 'pre' && g.league === 'NBA' && <OddsDirTag d={oddsDir(lines[g.id], odds[g.id], g.start)} hName={koName(g.home.name)} aName={koName(g.away.name)} />}
              {st === 'pre' && (() => { const p = nbaOf(g); return p && <NbaScoreTag p={p} name={koName(p.side === 'home' ? g.home.name : g.away.name)} /> })()}
              {st === 'pre' && (() => { const r = dogOf(g); return r && <span title={dogTip(r, koName(r.side === 'home' ? g.home.name : g.away.name))} style={{ padding: '0 6px', borderRadius: 8, border: '1px solid var(--gold-border)', color: 'var(--gold)', fontWeight: 700, whiteSpace: 'nowrap' }}>역배 +{r.line}{r.min ? ` · ${r.min.min.toFixed(2)}↑` : ''}</span> })()}
              {st === 'pre' && (() => { const o = ouOf(g); return o && <span title={`언오버 · ${o.why}`} style={{ padding: '0 6px', borderRadius: 8, border: '1px solid var(--green)', color: 'var(--green)', fontWeight: 700, whiteSpace: 'nowrap' }}>추천 {o.side === 'over' ? '오버' : '언더'} {o.betLine} {'★'.repeat(o.stars)}</span> })()}
              {st === 'pre' && (() => { const f = favOf(g); return f && <span title={`롤링 정배 승 · ${f.why}`} style={{ padding: '0 6px', borderRadius: 8, border: '1px solid var(--cyan, #38bdf8)', color: 'var(--cyan, #38bdf8)', fontWeight: 700, whiteSpace: 'nowrap' }}>정배 승 {'★'.repeat(f.stars)}</span> })()}
              {st === 'pre' && (() => { const r = revOf(g); return r && <span title={`흐름 반전 · ${r.why}`} style={{ padding: '0 6px', borderRadius: 8, border: '1px solid var(--gold-border)', color: 'var(--gold)', fontWeight: 700, whiteSpace: 'nowrap' }}>반전 {koName(r.side === 'home' ? g.home.name : g.away.name)} +{r.line}</span> })()}
              {st === 'pre' && (() => { const o = oufOf(g); return o && <span title={`2.5 언오버 과한 흐름 반대 · ${o.why}`} style={{ padding: '0 6px', borderRadius: 8, border: '1px solid var(--green)', color: 'var(--green)', fontWeight: 700, whiteSpace: 'nowrap' }}>2.5 {o.pick === 'over' ? '오버' : '언더'}</span> })()}
              {st === 'pre' && (() => { const o = overOf(g); return o && <span title={o.why} style={{ padding: '0 6px', borderRadius: 8, border: '1px solid var(--green)', color: 'var(--green)', fontWeight: 700, whiteSpace: 'nowrap' }}>2.5 오버 {'★'.repeat(o.stars)} · {o.min.toFixed(2)}↑</span> })()}
              {st === 'ended' && <span style={{ marginLeft: 'auto', padding: '0 6px', borderRadius: 8, border: '1px solid var(--border)', color: 'var(--text-muted)' }}>종료</span>}
              {st === 'live' && <span style={{ marginLeft: 'auto', padding: '0 6px', borderRadius: 8, background: 'var(--gold-bg)', color: 'var(--gold)', fontWeight: 700 }}>● {g.status}</span>}
            </div>
            {teamLine(g.home, hs, st === 'ended' && hs > as, true)}
            <NbaNotes notes={g.league === 'NBA' ? (NBA_BADGE ? nbaNotes(notes, g, 'home', lines[g.id], odds[g.id]) : []) : krNotes(krN, g, 'home')} fat={fat?.home} />
            {teamLine(g.away, as, st === 'ended' && as > hs, false)}
            <NbaNotes notes={g.league === 'NBA' ? (NBA_BADGE ? nbaNotes(notes, g, 'away', lines[g.id], odds[g.id]) : []) : krNotes(krN, g, 'away')} fat={fat?.away} />
            {/* 경기 전 예측 (snapshot-predictions) + 끝나면 적중/미적중 */}
            {preds[g.id] && (
              <div style={{ marginTop: 5, paddingTop: 4, borderTop: '1px dashed var(--border)', fontSize: 10 }}><PredBadge p={preds[g.id]} /></div>
            )}
            {(() => {
              const oa = findAnalysis(analyses, g)
              if (!oa) return null
              const pk = oa.picks?.[0]
              return (
                <div style={{ marginTop: 5, paddingTop: 4, borderTop: '1px dashed var(--border)', fontSize: 10, color: 'var(--text-secondary)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <span>예상 <b>{oa.exp_home_score}-{oa.exp_away_score}</b></span>
                  {pk && <span style={{ color: 'var(--gold)', fontWeight: 700 }}>{pk.pick} {'★'.repeat(pk.stars ?? 0)}</span>}
                </div>
              )
            })()}
          </div>
        </div>
      )
    }
  const pastBox = past.length > 0 && (
    <div style={{ marginBottom: 6 }}>
      <button type="button" onClick={() => setShowPast(o => !o)} style={{ ...btn(showPast), width: '100%', display: 'flex', justifyContent: 'space-between', padding: '6px 10px', fontSize: 11 }}>
        <span>{showPast ? '▾' : '▸'} 지난 경기 <span style={{ fontWeight: 400, color: 'var(--text-muted)' }}>(시작·종료, 지난 하루)</span></span>
        <span>{past.length}{past.some(g => gameState(g, now) === 'live') ? ` · 경기중 ${past.filter(g => gameState(g, now) === 'live').length}` : ''}</span>
      </button>
      {showPast && <div style={{ marginTop: 4 }}>{(prevDate = '', past.map(card))}</div>}
    </div>
  )
  const list = loading ? <div style={muted}>불러오는 중…</div>
    : sportDef.leagues.length === 0 ? <div style={muted}>아직 일정 연결 전입니다.</div>
    : items.length === 0 ? <div style={muted}>받아온 일정이 없습니다.</div>
    : <>
      <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
        <button type="button" style={{ ...btn(!detect), flex: 1, padding: '5px 0' }} onClick={() => setDetect(false)}>전체</button>
        <button type="button" style={{ ...btn(detect), flex: 1, padding: '5px 0' }} onClick={() => setDetect(true)} title="축구: 역배 플핸 — 정배 1.45~1.79 +1.5 · 1.10~1.29 +2.5 (배당 흐름 안 봄) + 정배 승 · 2.5 오버 · 농구 언오버 추천">필터</button>
      </div>
      {!detect && pastBox}
      {(prevDate = '', upcoming.length ? upcoming.map(card) : <div style={{ ...muted, padding: 6 }}>{detect ? '필터에 맞는 경기가 없습니다.' : '남은 경기가 없습니다.'}</div>)}
    </>

  return (
    <div className="page">
      <div className="page-title" style={{ marginBottom: 12 }}>분석</div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12, borderBottom: '1px solid var(--border)', paddingBottom: 12 }}>
        {SPORTS.map(s => <button key={s.id} style={btn(sport === s.id)} onClick={() => setSport(s.id)}>{s.label}</button>)}
        {lastFetch && <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-muted)' }}>일정 업데이트 {dayjs(lastFetch).format('M/D HH:mm')}</span>}
        {(sport === 'soccer' || sport === 'all') && (
          <button onClick={() => { setShowPlus(v => !v); setShowRulebook(false) }} style={{ ...btn(showPlus), marginLeft: lastFetch ? 0 : 'auto' }}>📈 역배 플핸 추천</button>
        )}
        {(sport === 'soccer' || sport === 'all') && (
          <button onClick={() => { setShowRulebook(v => !v); setShowPlus(false) }} style={btn(showRulebook)}>📋 룰북 베팅 찾기</button>
        )}
        <button onClick={() => setShowReport(true)} style={{ ...btn(false), marginLeft: lastFetch ? 0 : 'auto', display: 'flex', alignItems: 'center', gap: 5 }}>
          <ClipboardCheck size={13} /> 모의 베팅 결과
        </button>
        <button onClick={() => setShowStatus(true)} style={{ ...btn(false), display: 'flex', alignItems: 'center', gap: 5 }}>
          <Activity size={13} /> 업데이트 현황
        </button>
      </div>

      {showStatus && <UpdateStatus onClose={() => setShowStatus(false)} />}
      {showReport && <MockBetReport onClose={() => setShowReport(false)} />}
      {/* LOL: 일정 연결 전이라 선수 체급 · 라인별 순위 (사용자 요청) */}
      {sport === 'esports' ? <LolRanking /> : showRulebook && (sport === 'soccer' || sport === 'all') ? <SoccerRulebook onGoBet={onGoBet} /> : showPlus && (sport === 'soccer' || sport === 'all') ? <SoccerPlusList onGoBet={onGoBet} /> : (
      <div style={{ display: 'flex', flexDirection: narrow ? 'column' : 'row', gap: 16, alignItems: 'flex-start' }}>
        <div style={{ flex: narrow ? 'none' : 2, width: narrow ? '100%' : undefined, minWidth: 0, maxHeight: narrow ? 360 : 'calc(100vh - 180px)', overflowY: 'auto' }}>
          {list}
        </div>
        <div className="card" style={{ flex: narrow ? 'none' : 8, width: narrow ? '100%' : undefined, minWidth: 0, minHeight: 320 }}>
          {sel ? <GameAnalysis onGoBet={onGoBet} g={sel} analysis={findAnalysis(analyses, sel)} odds={odds[sel.id]} lines={lines[sel.id]} /> : <div style={{ ...muted, padding: 24, textAlign: 'center' }}>왼쪽에서 경기를 누르면 여기에 분석이 나옵니다.</div>}
        </div>
      </div>
      )}
    </div>
  )
}
