import { useEffect, useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { loadSchedules, loadNbaRecent, gameState, resolveTeamName, koName, leagueLabel, sortLeagues, type ScheduleRow, type ScheduleGame } from '../lib/gameSchedule'
import { applyNumericTemplate } from '../lib/betOptions'
import type { Site, Bet } from '../types'
import { supabase } from '../lib/supabase'
import GameAnalysisModal from './GameAnalysisModal'
import { isMain } from '../lib/b365Open'
import { loadOdds, loadPinLines, lastLine, loadVbPts, type VbPtsLine, oddsTrend, oneSource, plusHist, type OddsSnap, type OddsLine, B365_MAIN } from '../lib/odds'
import { type VbHcap, vbV2, vbHomeProb, loadVbShift, vbPtsFlip } from '../lib/vbRule'
import { nbaFlow, nbaPick, nbaFatigue, ouRec, OU_STAKE, volleyFlow, VB_FLOW_REC, NBA_REC, OU_REC, OU_FLOW_LEAGUES } from '../lib/flowPick'
import { cbaRule, CBA_STAKE, type CbaRule } from '../lib/cbaRule'
import { krRule, krStake, useKrTiers, KR_TIER_KO, krAt, krRow, krWinOver, KR_WIN_STAKE, type KrRule } from '../lib/krRule'
import NbaNotes from './NbaNotes'
import OddsDirTag from './OddsDirTag'
import { oddsDir } from '../lib/oddsDir'
import { NBA_BADGE, loadNbaNotes, nbaNotes, type NbaNoteData } from '../lib/nbaNotes'
import { loadNbaModels, nbaModelPick, type ModelRow } from '../lib/nbaModels'
import NbaScoreTag from './NbaScoreTag'
import { loadKrNotes, krNotes, type KrNoteData } from '../lib/krNotes'
import { volleyPointLine } from '../lib/volleyPredict'
import { setCountProb, setCoverProb, set1OverProb, ptsShift, ptsOverProb } from '../lib/volleySets'
import { Arrow, trendColor } from './OddsHistory'
import { HoverOddsFlow, snapRows, useSoccerFlow, useTotalFlow } from './HoverOddsFlow'
import { dogPick, dogTip, dogMin, ahPair, type AhLines, type PlusPoint, o25Pick, favWinPick, fwSiteMin, FW_REC, FW_MIN, FW_MAX, reversalPick, ouFadePick } from '../lib/flowSignal'
import { loadO25, loadPinAh, loadPinFair, fairFor, evOf, srcName, type PinFair } from '../lib/fairOdds'
import { StakeSettingsButton, useStakeDefaults, stakeOf } from './StakeDefaults'

// ─── 대시보드 '베팅' 모드 (초안) ──────────────────────────────────
// 가져온 경기 일정(game_schedules)을 보고 바로 베팅한다.
// 종목 → (그 아래) 리그 → 경기 목록 → 베팅옵션(팀·옵션·사이트·배당·금액) 순으로 오른쪽으로 펼쳐진다.
// 등록하면 베팅추가와 똑같이 "팀 홈/원정 옵션" 문구로 저장 (onBet = Dashboard submitBet).

// 종목 순서 (사용자 요청): 축구 · 야구 · 농구 · 배구 · LOL
const SPORT_DEF: { id: string; label: string; icon: string }[] = [
  { id: 'soccer', label: '축구', icon: '⚽' },
  { id: 'baseball', label: '야구', icon: '⚾' },
  { id: 'basketball', label: '농구', icon: '🏀' },
  { id: 'volleyball', label: '배구', icon: '🏐' },
  { id: 'esports', label: 'LOL', icon: '🎮' },
]
const KO_DAY = '일월화수목금토'
const when = (iso: string) => {
  const d = dayjs(iso), today = dayjs().format('YYYY-MM-DD')
  return `${d.format('YYYY-MM-DD') === today ? '오늘' : `${d.format('M/D')}(${KO_DAY[d.day()]})`} ${d.format('HH:mm')}`
}
function parseOdds(raw: string): number { const n = Number(raw); return Number.isFinite(n) && n > 1 ? n : 0 }

type Pick = 'home' | 'away' | 'game'
/** 분석 탭 '베팅하기' → 이 경기 베팅슬립을 바로 연다 (at = 누른 시각, 같은 경기를 다시 눌러도 다시 열리게) */
export interface BetTarget { sport: string; league: string; gameId: string; at?: number; preset?: BetPreset }
/** 룰북 베팅 찾기에서 넘어올 때 슬립을 미리 채운다 (대상 홈/원정, 옵션 문구 '승리'·'0.5 H'·'-1.5 H' 등, 배당) */
export interface BetPreset { side: 'home' | 'away'; opt: string; odds: number | null; bp?: BPick }
interface Game extends ScheduleGame { sport: string; league: string; date: string }

export default function BetModePanel({ pendingBets = [], lastSiteId = null, target, onTargetDone, sites, betOptionsBySport, numericBetOptionsBySport, teamsBySport, onBet, renderAddForm }: {
  /** 진행중(결과 처리 전) 베팅 — 일정 경기에 '베팅함' 도장 (사용자 요청 2026-11-24) */
  pendingBets?: Bet[]
  /** 가장 최근에 베팅한 사이트 — 베팅슬립 사이트 기본 선택 (사용자 요청 2026-11-24) */
  lastSiteId?: string | null
  target?: BetTarget | null
  onTargetDone?: () => void
  sites: Site[]
  /** 종목·리그 맨 아래 '베팅추가' → 사이트를 고르면 오른쪽 베팅 칸에 기존 베팅추가 폼 (Dashboard SingleBetForm) */
  renderAddForm?: (site: Site, onClose: () => void) => React.ReactNode
  betOptionsBySport: Record<string, string[]>
  numericBetOptionsBySport: Record<string, string[]>
  teamsBySport: Record<string, { league: string; name: string }[]>
  onBet: (site: Site, sport: string, content: string, odds: number, stake: number, isLive: boolean, league: string) => Promise<boolean>
}) {
  const [rows, setRows] = useState<ScheduleRow[]>([])
  const [loading, setLoading] = useState(true)
  const [sport, setSport] = useState<string | null>(null)
  const [league, setLeague] = useState<string | null>(null)
  const [gameId, setGameId] = useState<string | null>(null)
  const [addOpen, setAddOpen] = useState(false)          // 베팅추가: 사이트 고르는 중
  const [addSiteId, setAddSiteId] = useState<string | null>(null)
  const [showAnalysis, setShowAnalysis] = useState(false)   // 고른 경기를 한 번 더 누르면 분석 창 (2026-11-28 사용자 요청으로 다시 — 축구·NBA는 배당 흐름 분석)
  const addSite = sites.find(s => s.id === addSiteId) ?? null
  const orderedSites = [...sites].sort((a, b) => Number(b.active) - Number(a.active) || a.sort_order - b.sort_order)

  useEffect(() => { loadSchedules().then(r => { setRows(r); setLoading(false) }).catch(() => setLoading(false)) }, [])
  // 경기 목록 팀 이름 옆 현재 배당 (사용자 요청 — 최신 odds_snapshots, 축구는 무배당도) · 5분마다 다시
  const [odds, setOdds] = useState<Record<string, OddsSnap & { first: OddsSnap; hist: ReturnType<typeof plusHist> }>>({})
  const [oddsRaw, setOddsRaw] = useState<Record<string, OddsSnap[]>>({})   // 농구 흐름 추천용 (출처별 전체 기록)
  // 경기 카드에 마우스를 올리면 배당 흐름 (2026-12-11 사용자 요청 — 축구 승무패·그 외 승패만)
  const [hover, setHover] = useState<{ g: { id: string; sport: string; start: string; home: { name?: string }; away: { name?: string } }; rect: DOMRect } | null>(null)
  const hoverSoccer = useSoccerFlow(hover?.g.id ?? null, hover?.g.sport === 'soccer')
  const hoverTot = useTotalFlow(hover?.g.id ?? null, hover?.g.sport, hover?.g.start)
  useEffect(() => {
    const load = () => loadOdds(dayjs().subtract(1, 'day').format('YYYY-MM-DD')).then(m => (setOddsRaw(m), setOdds(Object.fromEntries(Object.entries(m).map(([k, v0]) => { const v = oneSource(v0); return [k, { ...v[v.length - 1], first: v[0], hist: plusHist(v0) }] }))))).catch(() => {})
    load(); const t = setInterval(load, 5 * 60000); return () => clearInterval(t)
  }, [])
  // 분석 탭에서 넘어온 경기: 일정을 다 불러온 뒤 종목·리그·경기를 골라 베팅슬립을 연다
  const [targetMsg, setTargetMsg] = useState<string | null>(null)
  const [preset, setPreset] = useState<{ gameId: string; p: BetPreset } | null>(null)
  useEffect(() => {
    if (!target || loading) return
    const g = rows.flatMap(r => r.games.map(x => ({ ...x, sport: r.sport, league: r.league, date: r.game_date }))).find(x => x.id === target.gameId)
    setSport(target.sport); setLeague(target.league); setAddSiteId(null); setAddOpen(false)
    if (g && gameState(g) !== 'ended') { setGameId(g.id); setTargetMsg(null); setPreset(target.preset ? { gameId: g.id, p: target.preset } : null) }
    else { setGameId(null); setTargetMsg(g ? '이미 끝난 경기라 베팅슬립을 열 수 없어요' : '그 경기를 일정에서 못 찾았어요') }
    onTargetDone?.()
  }, [target?.gameId, target?.at, loading]) // eslint-disable-line react-hooks/exhaustive-deps

  // 끝나지 않은 경기만
  const games: Game[] = useMemo(() => {
    const now = Date.now()
    return rows.flatMap(r => r.games.map(g => ({ ...g, sport: r.sport, league: r.league, date: r.game_date })))
      .filter(g => gameState(g, now) !== 'ended')
      .sort((a, b) => a.start.localeCompare(b.start))
  }, [rows])
  // 축구 2.5 오버 흐름 추천 (2026-12-10 사용자 요청 — 추천이 둘이면 둘 다: 역배 플핸 + 2.5 오버) · 5분마다 다시
  const [recOnly, setRecOnlyS] = useState(() => localStorage.getItem('songbet_betmode_reconly') === '1')
  const setRecOnly = (v: boolean) => { setRecOnlyS(v); localStorage.setItem('songbet_betmode_reconly', v ? '1' : '0') }
  // 추천 옵션 자동 선택 켜기/끄기 (2026-12-13 사용자 요청, 기본 켜짐)
  const [autoOpt, setAutoOptS] = useState(() => localStorage.getItem('songbet_betmode_autoopt') !== '0')
  const setAutoOpt = (v: boolean) => { setAutoOptS(v); localStorage.setItem('songbet_betmode_autoopt', v ? '1' : '0') }
  const [o25, setO25] = useState<Awaited<ReturnType<typeof loadO25>>>({})
  const [ah, setAh] = useState<Awaited<ReturnType<typeof loadPinAh>>>({})   // 피나클 주력 핸디 — 흐름 반전 역배 플핸 (2026-12-20 사용자 요청)
  const soccerIds = useMemo(() => games.filter(g => g.sport === 'soccer' && gameState(g) === 'pre').map(g => g.id).join(','), [games])
  useEffect(() => {
    if (!soccerIds) { setO25({}); return }
    let off = false
    const load = () => { loadO25(soccerIds.split(',')).then(m => { if (!off) setO25(m) }).catch(() => {}); loadPinAh(soccerIds.split(',')).then(m => { if (!off) setAh(m) }).catch(() => {}) }
    load(); const t = setInterval(load, 5 * 60000); return () => { off = true; clearInterval(t) }
  }, [soccerIds])
  // 농구·배구 배당 흐름 추천 (2026-12-10 사용자 요청 — 분석 칸 NbaFlowBox·VolleyFlowBox와 같은 계산, 피나클만): 핸디·승은 늘 한쪽, 언오버는 흐름 있을 때만 · 5분마다 다시
  const FLOW_BASKET = ['NBA', 'KBL', 'WKBL', 'CBA']
  const [bLines, setBLines] = useState<Record<string, OddsLine[]>>({})
  // NBA 백투백·이동 (크기 룰 피로 예외용, 2026-12-21) — 최근 4일 일정
  const [models, setModels] = useState<Record<string, ModelRow[]>>({})   // NBA 외부 모델 3곳 예측
  const [nbaRec, setNbaRec] = useState<ScheduleGame[]>([])
  const [notes, setNotes] = useState<NbaNoteData | null>(null)   // NBA 연승·연패 배지 (참고용)
  useEffect(() => { if (!NBA_BADGE) return; let off = false; const f = () => loadNbaNotes().then(x => { if (!off) setNotes(x) }).catch(() => {}); f(); const t = setInterval(f, 300e3); return () => { off = true; clearInterval(t) } }, [])
  const [krN, setKrN] = useState<KrNoteData | null>(null)   // 국내 리그 배지 (2026-12-31 사용자 요청, 참고용)
  useEffect(() => { let off = false; const f = () => loadKrNotes().then(x => { if (!off) setKrN(x) }).catch(() => {}); f(); const t = setInterval(f, 300e3); return () => { off = true; clearInterval(t) } }, [])
  useEffect(() => { let off = false; const f = () => loadNbaRecent().then(x => { if (!off) setNbaRec(x) }).catch(() => {}); f(); const t = setInterval(f, 300e3); return () => { off = true; clearInterval(t) } }, [])
  // 배구 이번 시즌 득점 차이 — V2 포인트 추천용 (2026-12-25)
  const [vbSh, setVbSh] = useState<Record<string, number>>({})
  useEffect(() => { let off = false; loadVbShift().then(x => { if (!off) setVbSh(x) }).catch(() => {}); return () => { off = true } }, [])
  const basketIds = useMemo(() => games.filter(g => ((g.sport === 'basketball' && FLOW_BASKET.includes(g.league)) || g.sport === 'volleyball') && gameState(g) === 'pre').map(g => g.id).join(','), [games]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!basketIds) { setBLines({}); return }
    let off = false
    const load = () => { loadPinLines(basketIds.split(',')).then(m => { if (!off) setBLines(m) }).catch(() => {}); loadNbaModels(basketIds.split(',')).then(m => { if (!off) setModels(m) }).catch(() => {}) }
    load(); const t = setInterval(load, 5 * 60000); return () => { off = true; clearInterval(t) }
  }, [basketIds])
  // V리그 포인트 기준점 = Bet365 (2026-12-25 사용자 요청) · 5분마다 다시
  const vbIds = useMemo(() => games.filter(g => g.sport === 'volleyball' && gameState(g) === 'pre').map(g => g.id).join(','), [games]) // eslint-disable-line react-hooks/exhaustive-deps
  const [vbPtsLn, setVbPtsLn] = useState<Record<string, VbPtsLine>>({})
  useEffect(() => {
    if (!vbIds) { setVbPtsLn({}); return }
    let off = false
    const load = () => loadVbPts(vbIds.split(',')).then(m => { if (!off) setVbPtsLn(m) }).catch(() => {})
    load(); const t = setInterval(load, 5 * 60000); return () => { off = true; clearInterval(t) }
  }, [vbIds])
  const leaguesOf = (sp: string) => {
    const m = new Map<string, number>()
    games.filter(g => g.sport === sp).forEach(g => m.set(g.league, (m.get(g.league) ?? 0) + 1))
    return sortLeagues(sp, [...m.keys()]).map(l => [l, m.get(l)!] as [string, number])   // 축구 5대 리그·농구 NBA 맨 위, 나머지 가나다순
  }
  // 리그를 안 고르면 그 종목 전체 (사용자 요청)
  const leagueGames = games.filter(g => g.sport === sport && (!league || g.league === league))
  const krTiers = useKrTiers()   // KBL·WKBL 구간 티어 (2026-12-25 사용자 요청)
  // 경기 추천 계산 — 목록 뱃지와 슬립 자동 선택이 같이 쓴다
  const recOf = (g: Game) => {
    const live = gameState(g) === 'live'
    // 축구 추천 표시 (2026-12-06 사용자 요청 — 검토용): 일정 '필터'와 같은 기준 — 오픈 대비 정배 그대로·오름 & 역배 그대로·떨어짐 + 역배 플핸 룰 구간
    // 역배 플핸 — 구간 + 사이트 최소 배당, 흐름 안 봄 (2026-12-22 사용자 요청)
    const rec = !live && g.sport === 'soccer' && odds[g.id] ? dogPick(odds[g.id].hist, ah[g.id]?.lines, o25[g.id]?.now, g.league) : null
    const favW = (() => {
      const o = odds[g.id]
      if (live || g.sport !== 'soccer' || !o) return null
      const r = favWinPick(o.hist)
      return r?.ok ? r : null
    })()
    const bFlow = !live && g.sport === 'basketball' && FLOW_BASKET.includes(g.league)
    // KBL·WKBL = 고정 룰 (2026-12-25 사용자 요청 — 기준점 × 홈정배/원정정배, 패스 없음, 흐름 안 봄), NBA = v7
    const pinOdds = (oddsRaw[g.id] ?? []).filter(x => isMain(x.source))   // NBA·KBL = Bet365 (2026-12-26·12-29 사용자 요청), 그 밖 피나클
    const kr = bFlow && (g.league === 'KBL' || g.league === 'WKBL') ? krRule(g.league, bLines[g.id], pinOdds, g.start, krTiers) : null
    // CBA = 홈으로 과하게 움직이면 원정, 아니면 홈 (2026-12-25 사용자 요청)
    const cba = bFlow && g.league === 'CBA' ? cbaRule(bLines[g.id], oddsRaw[g.id], g.start) : null
    // NBA = 외부 모델 3곳 합친 추천 (2027-01-02 사용자 요청 — 배지 대신) — 예전 v7 추천은 NBA_REC로 꺼 둠
    const nbaS = !NBA_REC && bFlow && g.league === 'NBA' ? nbaModelPick(models[g.id], lastLine(bLines[g.id]?.filter(x => isMain(x.source)), 'spread')?.line) : null
    const bHcap: { side: 'home' | 'away'; betLine: number | null; stars: number; verdict: string; why: string; win?: boolean } | null =
      kr ?? cba ?? (bFlow && g.league !== 'WKBL' && g.league !== 'KBL' && g.league !== 'CBA'
        ? (g.league === 'NBA' ? (NBA_REC ? nbaPick(nbaFlow(bLines[g.id], pinOdds, g.start), nbaFatigue(nbaRec, g.id)) : nbaS) : nbaFlow(bLines[g.id], pinOdds, g.start))  // NBA = v7 (구간 룰 + 박빙 일반승)
        : null)
    const bOu = OU_REC && bFlow && OU_FLOW_LEAGUES.includes(g.league) ? ouRec(g.league, bLines[g.id], g.start) : null
    // 배구 V2 = 일반승(홈 기본, 홈 배당 오르면 원정) + 포인트 전환 기준점 (2026-12-25 사용자 요청)
    const vbR = !live && g.sport === 'volleyball' ? vbV2(oddsRaw[g.id], g.start) : null
    const vb = vbR ? { ...vbR, flip: vbSh[g.league] != null ? vbPtsFlip(g.league, vbR.h, vbR.a, vbSh[g.league]).over : null, pts: vbPtsLn[g.id] ?? null } : null
    const vFlow = VB_FLOW_REC && !live && g.sport === 'volleyball' && bLines[g.id] ? volleyFlow(bLines[g.id], (oddsRaw[g.id] ?? []).filter(x => x.source === 'pinnacle'), g.start) : null
    const over = (() => {
      const x = !live && g.sport === 'soccer' ? o25[g.id] : null
      if (!x) return null
      const r = o25Pick(x.open, x.now)
      return r.ok ? r : null
    })()
    // 흐름 반전 역배 플핸 · 2.5 언오버 과한 흐름 반대 (2026-12-20 사용자 요청)
    const rev = (() => {
      const o = odds[g.id]
      if (live || g.sport !== 'soccer' || !o) return null
      const r = reversalPick(o.hist, ah[g.id] ?? null)
      return r?.ok ? r : null
    })()
    const ouf = (() => {
      const x = !live && g.sport === 'soccer' ? o25[g.id] : null
      if (!x) return null
      const r = ouFadePick(x.open, x.now)
      return r.ok ? r : null
    })()
    return { kr, cba, nbaS, rec, favW, bHcap, bOu, vb, vFlow, over, rev, ouf }
  }
  // 추천이 있는 경기를 고르면 슬립에 그 옵션 하나를 미리 고른다 (2026-12-13 사용자 요청) — 여러 개면 승 → 핸디 → 언오버 순으로 하나만
  const recPreset = (g: Game): BetPreset | null => {
    const { rec, favW, bHcap, bOu, vb, vFlow, over, rev, ouf } = recOf(g)
    if (g.sport === 'soccer') {
      if (favW) return { side: favW.fav, opt: '승리', odds: null }
      if (rec) return { side: rec.side, opt: `${rec.line} H`, odds: null }
      if (rev?.side && rev.line) return { side: rev.side, opt: `${rev.line} H`, odds: null }
      if (over) return { side: 'home', opt: '2.5 오버', odds: null }
      if (ouf?.pick) return { side: 'home', opt: ouf.pick === 'over' ? '2.5 오버' : '2.5 언더', odds: null }
      return null
    }
    if (g.sport === 'volleyball' && vb && !vb.low) return { side: vb.side, opt: '승리', odds: null }
    if (g.sport === 'volleyball' && vb?.hc) return { side: vb.hc.side, opt: '', odds: null, bp: { kind: 'hcap', side: vb.hc.side, line: vb.hc.line } }
    if (g.sport === 'volleyball' && vFlow) {
      if (vFlow.option === '승') return { side: vFlow.side, opt: '승리', odds: null }
      const m = vFlow.option.match(/^([+-]?\d+(?:\.\d+)?) 세트 핸디/)
      if (m) return { side: vFlow.side, opt: '', odds: null, bp: { kind: 'hcap', side: vFlow.side, line: Number(m[1]) } }
      const ou = vFlow.ou
      if (ou?.pick === 'over' && ou.betLine === 3.5) return { side: 'home', opt: '', odds: null, bp: { kind: 'sets', ou: 'over' } }
      if (ou?.pick === 'under' && ou.betLine === 4.5) return { side: 'home', opt: '', odds: null, bp: { kind: 'sets', ou: 'under' } }
      return null
    }
    if (g.sport === 'basketball') {
      if (bHcap?.win) return { side: bHcap.side, opt: '', odds: null, bp: { kind: 'win', side: bHcap.side } }
      if (bHcap?.betLine != null) return { side: bHcap.side, opt: '', odds: null, bp: { kind: 'hcap', side: bHcap.side, line: Math.abs(bHcap.betLine) } }
      if (bOu) return { side: 'home', opt: '', odds: null, bp: { kind: 'total', line: bOu.betLine, ou: bOu.side } }
    }
    return null
  }
  const game = games.find(g => g.id === gameId) ?? null

  // 진행중 베팅이 걸린 경기 (사용자 요청 2026-11-24 — 완료 처리 전까지 일정에서 구분, 주황 'BET' 리본 — 적중/실패 색인 초록·빨강은 안 씀):
  // ① 자동 판정이 맞춘 경기 id(auto_game_id) ② 없으면 같은 종목·리그 + 베팅 문구에 그 경기 팀 이름(등록 이름) + 경기 시작 3일 전~시작 3시간 뒤에 넣은 베팅
  const betsByGame = useMemo(() => {
    const m = new Map<string, { bets: Bet[]; home: boolean; away: boolean }>()
    const nz = (x: string) => x.replace(/\s+/g, '').toLowerCase()
    const list = pendingBets.filter(b => b.sport !== 'casino')
    for (const g of games) {
      const reg = teamsBySport[g.sport] ?? []
      const side = (t: typeof g.home) => [resolveTeamName(t, g.league, reg), koName(t.name), t.full ?? '', t.name ?? ''].map(x => nz(x ?? '')).filter(n => n.length >= 2)
      const hn = side(g.home), an = side(g.away), names = [...hn, ...an]
      const start = Date.parse(g.start)
      const hit = list.filter(b => {
        if (b.auto_game_id) return b.auto_game_id === g.id
        if (b.sport !== g.sport || (b.league && b.league !== g.league)) return false
        const t = Date.parse(b.created_at)
        if (!(t >= start - 3 * 86400000 && t <= start + 3 * 3600000)) return false
        const txt = nz(b.match ?? '')
        return names.some(n => txt.includes(n))
      })
      if (hit.length) {
        // 어느 팀에 걸었는지 (A vs B 경기 전체 베팅은 둘 다 아님)
        let home = false, away = false
        for (const b of hit) {
          const txt = nz(b.match ?? ''), h = hn.some(n => txt.includes(n)), a = an.some(n => txt.includes(n))
          if (h && !a) home = true
          if (a && !h) away = true
        }
        m.set(g.id, { bets: hit, home, away })
      }
    }
    return m
  }, [games, pendingBets, teamsBySport])
  const betCount = (f: (g: Game) => boolean) => games.filter(g => f(g) && betsByGame.has(g.id)).length
  const BetDot = ({ n }: { n: number }) => n ? <span title={`진행중 베팅이 있는 경기 ${n}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 9, fontWeight: 700, color: 'var(--orange)', marginLeft: 6 }}><span style={{ width: 5, height: 5, borderRadius: '50%', background: 'var(--orange)' }} />{n}</span> : null

  // 모바일(위아래 배치): '＋ 베팅추가' 사이트를 고르면 아래 폼으로 내려간다.
  // 경기를 고를 때는 내려가지 않는다 (2026-12-03 사용자 요청 — 분석을 볼 때 불편)
  const slipRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (addSiteId && window.matchMedia('(max-width: 700px)').matches) slipRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [addSiteId])
  const col: React.CSSProperties = { minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4, overflowY: 'auto', maxHeight: 'calc(100vh - 170px)' }
  const head: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', padding: '0 2px 4px' }
  const item = (active: boolean, dim = false): React.CSSProperties => ({
    textAlign: 'left', padding: '7px 9px', borderRadius: 'var(--radius-sm)', cursor: dim ? 'default' : 'pointer', fontFamily: 'var(--font-body)', fontSize: 12,
    border: `1px solid ${active ? 'var(--gold-border)' : 'var(--border)'}`,
    background: active ? 'var(--gold-bg)' : 'var(--bg-elevated)',
    color: dim ? 'var(--text-muted)' : active ? 'var(--gold)' : 'var(--text-primary)', opacity: dim ? 0.6 : 1,
  })

  return (
    <div className="card" style={{ padding: '10px 14px' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
        <span className="card-title" style={{ margin: 0 }}>베팅 모드</span>
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>가져온 일정 중 끝나지 않은 경기 · 초안</span>
        {targetMsg && <span style={{ fontSize: 11, color: 'var(--red)', marginLeft: 'auto' }}>{targetMsg}</span>}
      </div>
      {loading ? <div style={{ color: 'var(--text-muted)', fontSize: 13 }}>불러오는 중…</div> : (
        // 칸 비율은 index.css .betmode-grid (PC 0.65 : 0.9 : 1.2, 모바일 700px 이하는 위아래 — 2026-11-24 사용자 요청)
        <div className="betmode-grid">
          {/* 1. 종목 → 리그 */}
          <div style={col} className="betmode-col bm-col-league">
            <div style={head}>종목 · 리그</div>
            {SPORT_DEF.map(s => {
              const lgs = leaguesOf(s.id)
              const open = sport === s.id
              return (
                <div key={s.id} className="bm-sport" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <button type="button" disabled={!lgs.length} onClick={() => { setSport(open ? null : s.id); setLeague(null); setGameId(null); setAddSiteId(null) }}
                    style={{ ...item(open, !lgs.length), fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
                    <span>{s.icon} {s.label}</span>
                    <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{lgs.length ? lgs.reduce((a, [, n]) => a + n, 0) : '-'}<BetDot n={betCount(g => g.sport === s.id)} /></span>
                  </button>
                  {open && lgs.length > 1 && (
                    <button type="button" onClick={() => { setLeague(null); setGameId(null); setAddSiteId(null) }}
                      style={{ ...item(league === null), marginLeft: 10, fontSize: 11, display: 'flex', justifyContent: 'space-between' }}>
                      <span>전체</span><span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{lgs.reduce((a, [, n]) => a + n, 0)}<BetDot n={betCount(g => g.sport === s.id)} /></span>
                    </button>
                  )}
                  {open && lgs.map(([lg, n]) => (
                    <button key={lg} type="button" onClick={() => { setLeague(lg); setGameId(null); setAddSiteId(null) }}
                      style={{ ...item(league === lg), marginLeft: 10, fontSize: 11, display: 'flex', justifyContent: 'space-between' }}>
                      <span>{leagueLabel(lg)}</span><span style={{ fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>{n}<BetDot n={betCount(g => g.sport === s.id && g.league === lg)} /></span>
                    </button>
                  ))}
                </div>
              )
            })}
            {/* 베팅추가 — 일정에 없는 경기도 기존 베팅추가 폼으로. 어느 사이트에 넣을지 고른다 */}
            {renderAddForm && (
              <div style={{ marginTop: 8, borderTop: '1px solid var(--border)', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 3 }}>
                <button type="button" onClick={() => { setAddOpen(o => !o); setAddSiteId(null) }}
                  style={{ ...item(addOpen || !!addSiteId), fontWeight: 700, textAlign: 'center', borderStyle: 'dashed' }}>＋ 베팅추가</button>
                {addOpen && <>
                  <div style={{ ...head, paddingTop: 4 }}>어느 사이트에?</div>
                  {orderedSites.map(st => (
                    <button key={st.id} type="button" onClick={() => { setAddSiteId(st.id); setAddOpen(false); setGameId(null) }}
                      style={{ ...item(addSiteId === st.id), fontSize: 11, display: 'flex', alignItems: 'center', gap: 6, opacity: st.active ? 1 : 0.6 }}>
                      <span style={{ width: 12, height: 12, borderRadius: 3, border: '1px solid var(--border)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, color: 'var(--gold)' }}>{addSiteId === st.id ? '✓' : ''}</span>
                      {st.name}{st.currency === 'usd' ? ' $' : ''}{st.active && <span className="site-active-dot" style={{ marginLeft: 'auto' }} />}
                    </button>
                  ))}
                </>}
              </div>
            )}
          </div>

          {/* 2. 경기 목록 */}
          <div style={col} className="betmode-col">
            <div style={{ ...head, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{league ? `${league} 경기` : sport ? `${SPORT_DEF.find(s => s.id === sport)?.label ?? ''} 전체 경기` : '경기'}</span>
              <button type="button" onClick={() => setAutoOpt(!autoOpt)} title="추천 경기를 고르면 추천 옵션을 슬립에 자동 선택"
                style={{ padding: '1px 8px', borderRadius: 10, fontSize: 10, fontWeight: 800, cursor: 'pointer',
                  border: `1px solid ${autoOpt ? 'var(--gold-border)' : 'var(--border)'}`,
                  background: autoOpt ? 'var(--gold-bg)' : 'transparent', color: autoOpt ? 'var(--gold)' : 'var(--text-muted)' }}>자동옵션 {autoOpt ? 'ON' : 'OFF'}</button>
              {/* 전체 / 추천만 (2026-12-11 사용자 요청) */}
              {([[false, '전체'], [true, '추천']] as [boolean, string][]).map(([v, t]) => (
                <button key={t} type="button" onClick={() => setRecOnly(v)}
                  style={{ padding: '1px 8px', borderRadius: 10, fontSize: 10, fontWeight: 800, cursor: 'pointer',
                    border: `1px solid ${recOnly === v ? 'var(--gold-border)' : 'var(--border)'}`,
                    background: recOnly === v ? 'var(--gold-bg)' : 'transparent', color: recOnly === v ? 'var(--gold)' : 'var(--text-muted)' }}>{t}</button>
              ))}
            </div>
            {!sport ? <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 6 }}>왼쪽에서 종목이나 리그를 고르세요</div>
              : (() => {
                // 오늘 · 내일 · 그 뒤를 날짜 머리글로 확실히 나눈다 (오늘 = 금색 머리글)
                const today = dayjs().format('YYYY-MM-DD'), tomorrow = dayjs().add(1, 'day').format('YYYY-MM-DD')
                let prev = '', shown = 0
                const list = leagueGames.map(g => {
                  const live = gameState(g) === 'live'
                  const d = dayjs(g.start), ds = d.format('YYYY-MM-DD')
                  const tag = ds === today ? '오늘' : ds === tomorrow ? '내일' : ''
                  const mine = betsByGame.get(g.id), myBets = mine?.bets
                  const sel = gameId === g.id
                  const { kr, cba, nbaS, rec, favW, bHcap, bOu, vb, vFlow, over, rev, ouf } = recOf(g)
                  // 추천만 보기 (2026-12-11 사용자 요청): 추천 뱃지가 하나라도 붙은 경기만
                  if (recOnly && !(rec || favW || bHcap || bOu || vb || vFlow || over || rev || ouf)) return null
                  shown++
                  const header = ds !== prev ? (prev = ds, (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '6px 0 2px', fontSize: 11, fontWeight: 800,
                      color: tag === '오늘' ? 'var(--gold)' : tag === '내일' ? 'var(--blue)' : 'var(--text-secondary)' }}>
                      <span style={{ padding: '1px 8px', borderRadius: 10, border: `1px solid ${tag === '오늘' ? 'var(--gold-border)' : tag === '내일' ? 'var(--blue-border)' : 'var(--border)'}`,
                        background: tag === '오늘' ? 'var(--gold-bg)' : tag === '내일' ? 'var(--blue-bg)' : 'transparent' }}>{tag || d.format('M/D')}</span>
                      <span style={{ fontWeight: 600, color: 'var(--text-muted)' }}>{d.format('M/D')}({KO_DAY[d.day()]})</span>
                      <span style={{ flex: 1, height: 1, background: 'var(--border)' }} />
                    </div>
                  )) : null
                  return (
                    <div key={g.id}>
                      {header}
                      <div style={{ position: 'relative' }}
                        onMouseEnter={e => setHover({ g, rect: e.currentTarget.getBoundingClientRect() })}
                        onMouseLeave={() => setHover(h => (h?.g.id === g.id ? null : h))}>
                      <button type="button" title={[sel ? '한 번 더 누르면 분석' : '', ...(myBets ?? []).map(b => `베팅: ${b.match} @${b.odds} · ${b.stake.toLocaleString()}`)].filter(Boolean).join('\n') || undefined}
                        onClick={() => { if (sel) { setShowAnalysis(true); return } setGameId(g.id); setAddSiteId(null); const rp = autoOpt ? recPreset(g) : null; setPreset(rp ? { gameId: g.id, p: rp } : null) }}
                        style={{ ...item(sel), width: '100%', display: 'flex', flexDirection: 'column', gap: 2,
                          position: 'relative', overflow: 'hidden', ...(myBets && !sel ? { borderColor: 'var(--orange)', background: 'var(--orange-bg)' } : {}),
                          // 고른 경기 = 하늘색 (2026-12-03 사용자 요청 — 금색 선택과 주황 베팅 표시가 헷갈렸다)
                          ...(sel ? { borderColor: 'var(--cyan)', background: 'var(--cyan-bg)', boxShadow: 'inset 0 0 0 1px var(--cyan)', color: 'var(--text-primary)' } : {}) }}>
                        <span style={{ fontSize: 10, fontWeight: 700, color: live ? 'var(--gold)' : 'var(--text-muted)', fontFamily: 'var(--font-num)', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 0, rowGap: 2, paddingRight: 10 }}>
                          <span>{live ? '● 경기중' : d.format('HH:mm')}{!league && <span style={{ fontWeight: 600, fontFamily: 'var(--font-body)', marginLeft: 6 }}>{leagueLabel(g.league)}</span>}</span>
                          {rec && <span title={dogTip(rec, koName(rec.side === 'home' ? g.home.name : g.away.name))} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>역배 +{rec.line}{rec.min ? ` · ${rec.min.min.toFixed(2)}↑` : ''}</span>}
                          {favW && <span title={`롤링 정배 승 · ${favW.why} · 사이트 배당 ${fwSiteMin(favW.favNow).toFixed(2)} 이상이면 감`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--cyan, #38bdf8)', color: 'var(--cyan, #38bdf8)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>정배 승 {'★'.repeat(favW.stars)} · {fwSiteMin(favW.favNow).toFixed(2)}↑</span>}
                          {cba?.heat && <span title={cba.why} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, background: 'var(--red)', color: '#fff', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>홈 과열 +{cba.move}%p</span>}
                          {!NBA_REC && g.league === 'NBA' && gameState(g) !== 'live' && <span style={{ marginLeft: 6 }}><OddsDirTag d={oddsDir(bLines[g.id], oddsRaw[g.id], g.start)} hName={koName(g.home.name)} aName={koName(g.away.name)} /></span>}
                          {nbaS && <span style={{ marginLeft: 6 }}><NbaScoreTag p={nbaS} name={koName(nbaS.side === 'home' ? g.home.name : g.away.name)} /></span>}
                          {bHcap && !nbaS && <span title={`${g.league === 'NBA' ? '핸디 배당 흐름' : `${g.league} 룰`} · ${bHcap.verdict} · ${bHcap.why}${kr?.winOver != null ? ` · ${koName(kr.fav === 'home' ? g.home.name : g.away.name)} 승 배당이 ${kr.winOver.toFixed(2)} 이상이면 승, 아니면 핸디` : ''}`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>추천 {koName(bHcap.side === 'home' ? g.home.name : g.away.name)}{bHcap.win ? ' 승' : bHcap.betLine != null ? ` ${bHcap.betLine > 0 ? '+' : ''}${bHcap.betLine}` : ''} {kr?.tier ? `· ${kr.win ? '' : `${KR_TIER_KO[kr.tier]} `}${krStake(kr)!.toLocaleString()}` : cba ? `· ${CBA_STAKE.toLocaleString()}` : '★'.repeat(bHcap.stars)}</span>}
                          {/* KBL·WKBL 피나클 지금 총점 기준점 (2026-12-25 사용자 요청 — 사이트 기준점이 더 작으면 오버, 더 크면 언더) */}
                          {bOu && <span title={`언오버 · ${bOu.why}`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--green)', color: 'var(--green)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>{bOu.side === 'over' ? '오버' : '언더'} {bOu.betLine} {'★'.repeat(bOu.stars)}{OU_STAKE[bOu.stars] ? ` · ${OU_STAKE[bOu.stars].toLocaleString()}` : ''}</span>}
                          {vb?.low && vb.hc && <span title={`배구 V2 · 정배 1.30 미만이라 승 대신 정배 -1.5세트 · 과거 ${vb.hc.n}경기 적중 ${vb.hc.hit}% · 사이트 배당 ${vb.hc.min.toFixed(2)} 이상일 때만`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>추천 {koName(vb.hc.side === 'home' ? g.home.name : g.away.name)} -1.5 · {vb.hc.stake.toLocaleString()} · {vb.hc.min.toFixed(2)}↑</span>}
                          {vb && !vb.low && <span title={`배구 V2 · ${vb.verdict} · ${vb.stake.toLocaleString()}원 · ${vb.why}`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>추천 {koName(vb.side === 'home' ? g.home.name : g.away.name)} 승 · {vb.stake.toLocaleString()}</span>}
                          {vb?.flip != null && vb.pts && <span title={`Bet365 지금 기준점 ${vb.pts.line} (오버 ${vb.pts.over.toFixed(2)} / 언더 ${vb.pts.under.toFixed(2)}) · 과거 기준 ${vb.flip} 이하 오버, 위는 언더 — 사이트 기준점이 다르면 슬립에서 확인`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--green)', color: 'var(--green)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>포인트 {vb.pts.line} {vb.pts.line <= vb.flip ? '오버' : '언더'}</span>}
                          {vb?.flip != null && !vb.pts && <span title={`사이트 포인트 기준점이 ${vb.flip} 이하면 오버, ${vb.flip + 1} 이상이면 언더 (과거 5시즌 + 이번 시즌 득점)`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--green)', color: 'var(--green)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>포인트 {vb.flip}↓오버 · 위 언더</span>}
                          {vFlow && <span title={`배구 배당 흐름 · ${vFlow.verdict} · ${vFlow.why}`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>추천 {koName(vFlow.side === 'home' ? g.home.name : g.away.name)} {vFlow.option.replace(' 세트 핸디', '')} {'★'.repeat(vFlow.stars)}</span>}
                          {vFlow?.ou?.pick && <span title={`세트 수 언오버 흐름 · ${vFlow.ou.pick === 'over' ? '오버' : '언더'} 쪽 +${vFlow.ou.pp}%p (피나클 ${vFlow.ou.line}세트)`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--green)', color: 'var(--green)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>{vFlow.ou.betLine} 세트 {vFlow.ou.pick === 'over' ? '오버' : '언더'} {'★'.repeat(vFlow.ou.stars)}</span>}
                          {rev && <span title={`흐름 반전 역배 플핸 · ${rev.why}`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>반전 {koName(rev.side === 'home' ? g.home.name : g.away.name)} +{rev.line}</span>}
                          {ouf && <span title={`2.5 언오버 과한 흐름 반대 · ${ouf.why}`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--green)', color: 'var(--green)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>2.5 {ouf.pick === 'over' ? '오버' : '언더'}</span>}
                          {over && <span title={`2.5 오버 흐름 · ${over.why}`} style={{ marginLeft: 6, padding: '0 5px', borderRadius: 6, border: '1px solid var(--green)', color: 'var(--green)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 9, whiteSpace: 'nowrap' }}>2.5 오버 {'★'.repeat(over.stars)} · {over.min.toFixed(2)}↑</span>}
                          {/* 진행중 베팅이 있는 경기 = '베팅함' 도장 (완료 처리하면 사라짐) */}
                          {/* 오른쪽 위 모서리 주황 'BET' 삼각 리본 (여러 건이면 BET2) */}
                          {myBets && <>
                            <span style={{ position: 'absolute', top: 0, right: 0, width: 0, height: 0, borderTop: '26px solid var(--orange)', borderLeft: '26px solid transparent', pointerEvents: 'none' }} />
                            <span style={{ position: 'absolute', top: 4, right: 0, fontFamily: 'var(--font-body)', fontSize: 7, fontWeight: 800, color: 'var(--bg)', transform: 'rotate(45deg)', pointerEvents: 'none', letterSpacing: 0.2 }}>BET{myBets.length > 1 ? myBets.length : ''}</span>
                          </>}
                        </span>
                        {/* 위 = 홈, 아래 = 원정 — 현재 배당은 오른쪽 고정 칸(끝에서 10px 띄움, 이름 길이와 상관없이 같은 자리), 축구는 가운데 줄에 무배당 (1·X·2 순) */}
                        {(() => {
                          const o = odds[g.id]
                          // 배당 옆 ▲▼ = 오픈(없으면 첫 기록) 대비 — 떨어지면 빨강 · 오르면 초록 (사용자 요청 2026-11-24)
                          const tr = o ? oddsTrend([o.first, o]) : null
                          const dDraw = o?.draw_odds != null ? +(o.draw_odds - (o.open_draw ?? o.first.draw_odds ?? o.draw_odds)).toFixed(2) : 0
                          // 베팅한 팀 이름은 주황 글씨 (경기 전체 베팅이면 카드 표시만)
                          const row = (name: string, v: number | null | undefined, d: number, small = false, picked = false) => <>
                            <span style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}><span style={{ fontWeight: small ? 400 : 700, fontSize: small ? 10 : undefined, color: small ? 'var(--text-muted)' : picked ? 'var(--orange)' : undefined, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{name}</span></span>
                            <span style={{ fontFamily: 'var(--font-num)', fontWeight: 700, fontSize: small ? 10 : 11, color: trendColor(d) ?? (small ? 'var(--text-muted)' : 'var(--text-secondary)'), textAlign: 'right', whiteSpace: 'nowrap' }}>{v != null ? <>{Number(v).toFixed(2)}<Arrow d={d} /></> : ''}</span>
                          </>
                          const fat = NBA_BADGE && g.league === 'NBA' ? nbaFatigue(nbaRec, g.id) : null   // 백투백 표시
                          return (
                            <span style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 48px', columnGap: 8, rowGap: 2, alignItems: 'baseline', width: '100%', paddingRight: 10, boxSizing: 'border-box' }}>
                              {row(koName(g.home.name), o?.home_odds, tr?.dH ?? 0, false, !!mine?.home)}
                              <NbaNotes notes={g.league === 'NBA' ? (NBA_BADGE ? nbaNotes(notes, g, 'home', bLines[g.id], oddsRaw[g.id]) : []) : krNotes(krN, g, 'home')} fat={fat?.home} />
                              {g.sport === 'soccer' && o?.draw_odds != null && row('무', o.draw_odds, dDraw, true)}
                              {row(koName(g.away.name), o?.away_odds, tr?.dA ?? 0, false, !!mine?.away)}
                              <NbaNotes notes={g.league === 'NBA' ? (NBA_BADGE ? nbaNotes(notes, g, 'away', bLines[g.id], oddsRaw[g.id]) : []) : krNotes(krN, g, 'away')} fat={fat?.away} />
                            </span>
                          )
                        })()}
                      </button>
                      </div>
                    </div>
                  )
                })
                if (recOnly && !shown) return <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 6 }}>추천 경기가 없습니다</div>
                return list
              })()}
            {hover && (() => {
              const soccer = hover.g.sport === 'soccer'
              const rows = soccer ? hoverSoccer : snapRows(oddsRaw[hover.g.id], hover.g.start)
              return <HoverOddsFlow rows={rows} soccer={soccer} home={koName(hover.g.home.name ?? '')} away={koName(hover.g.away.name ?? '')} rect={hover.rect} total={hover.g.sport === 'basketball' || hover.g.sport === 'volleyball' ? { rows: hoverTot, volley: hover.g.sport === 'volleyball' } : undefined} />
            })()}
          </div>

          {/* 3. 베팅옵션 */}
          <div style={{ minWidth: 0 }} ref={slipRef}>
            <div style={{ ...head, display: 'flex', alignItems: 'center', gap: 6 }}>
              <span>{addSite ? `베팅추가 · ${addSite.name}` : '베팅슬립'}</span>
            </div>
            {showAnalysis && game && <GameAnalysisModal g={game} onClose={() => setShowAnalysis(false)} />}
            {addSite && renderAddForm ? renderAddForm(addSite, () => setAddSiteId(null))
              : !game ? <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: 6 }}>경기를 고르면 여기서 베팅합니다</div>
              : game.sport === 'basketball' || game.sport === 'volleyball' || game.sport === 'soccer'
                ? <BasketSlip ouRc={game.sport === 'basketball' ? recOf(game).bOu : null} pinTot={game.league === 'KBL' || game.league === 'WKBL' ? lastLine(bLines[game.id], 'total') : null} vbLine={vbPtsLn[game.id]} vbWin={game.sport === 'volleyball' ? recOf(game).vb : null} kr={game.league === 'KBL' || game.league === 'WKBL' ? recOf(game).kr : null} cba={game.league === 'CBA' ? recOf(game).cba : null} soc={game.sport === 'soccer' ? { now: odds[game.id]?.hist.slice(-1)[0], ou: o25[game.id]?.now, over: recOf(game).over?.min, lines: ah[game.id]?.lines } : undefined} key={game.id + (preset?.gameId === game.id ? '-p' : '')} preset={preset?.gameId === game.id ? preset.p : undefined} game={game} sites={sites} lastSiteId={lastSiteId} registered={teamsBySport[game.sport] ?? []} onBet={onBet} />
                : <BetSlip key={game.id + (preset?.gameId === game.id ? '-p' : '')} preset={preset?.gameId === game.id ? preset.p : undefined} game={game} sites={sites} lastSiteId={lastSiteId}
                  options={betOptionsBySport[game.sport] ?? []} numeric={numericBetOptionsBySport[game.sport] ?? []}
                  registered={teamsBySport[game.sport] ?? []} onBet={onBet} />}
          </div>
        </div>
      )}
    </div>
  )
}

/** 베팅슬립에서 고른 사이트의 남은 롤링 · 진행률 (2026-11-25 사용자 요청 — 입금액은 빼고 간단히). 계산은 대시보드 롤링과 같음:
 *  목표 = (입금 + 포인트) × 롤링 % · 남은 = 목표 − 롤링한 금액, 진행률은 목표 전 최대 99.9%(내림)·넘기면 100%↑ */
function SiteRolling({ site }: { site: Site }) {
  const target = ((site.last_deposit ?? 0) + (site.point_deposit ?? 0)) * (site.rolling_pct ?? 100) / 100
  if (target <= 0) return <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 5 }}>입금 없음 — 롤링 목표 없음</div>
  const done = site.deposit_bet_done ?? 0
  const rem = Math.max(0, target - done)
  const pct = done >= target ? Math.max(100, Math.floor(done / target * 1000) / 10) : Math.min(99.9, Math.floor(done / target * 1000) / 10)
  const usd = site.currency === 'usd'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, fontSize: 11 }}>
      <span style={{ color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>남은 롤링</span>
      <span style={{ fontFamily: 'var(--font-num)', fontWeight: 800, color: rem > 0 ? 'var(--gold)' : 'var(--green)', whiteSpace: 'nowrap' }}>{usd ? '$' : ''}{Math.round(rem).toLocaleString()}{usd ? '' : '원'}</span>
      <span className="deposit-progress-bar" style={{ flex: 1, margin: 0, minWidth: 40 }}><span className="deposit-progress-fill" style={{ display: 'block', width: `${Math.min(100, pct)}%` }} /></span>
      <span style={{ fontFamily: 'var(--font-num)', fontWeight: 700, color: pct >= 100 ? 'var(--green)' : 'var(--orange)', whiteSpace: 'nowrap' }}>{pct.toFixed(1)}%</span>
    </div>
  )
}

function BetSlip({ game, sites, lastSiteId, options, numeric, registered, onBet, preset }: {
  game: Game; sites: Site[]; lastSiteId?: string | null; options: string[]; numeric: string[]; preset?: BetPreset
  registered: { league: string; name: string }[]
  onBet: (site: Site, sport: string, content: string, odds: number, stake: number, isLive: boolean, league: string) => Promise<boolean>
}) {
  const home = resolveTeamName(game.home, game.league, registered)
  const away = resolveTeamName(game.away, game.league, registered)
  const live = gameState(game) === 'live'
  const orderedSites = [...sites].sort((a, b) => Number(b.active) - Number(a.active) || a.sort_order - b.sort_order)

  const [pick, setPick] = useState<Pick>(preset?.side ?? 'home')
  const [opt, setOpt] = useState<string>(preset?.opt ?? '승리')
  const [numVal, setNumVal] = useState('')
  const [siteId, setSiteId] = useState<string>((lastSiteId && sites.some(x => x.id === lastSiteId) ? lastSiteId : orderedSites[0]?.id) ?? '')
  const site = sites.find(s => s.id === siteId) ?? null
  const isusd = site?.currency === 'usd'
  // 배당은 미리 채우지 않는다 (사용자 요청 2026-11-21 — 사이트 배당을 직접), 옵션을 고르면 배당 칸으로 커서
  const [oddsRaw, setOddsRaw] = useState('')
  const oddsRef = useRef<HTMLInputElement>(null)
  const focusOdds = () => setTimeout(() => oddsRef.current?.focus(), 0)
  const [amount, setAmount] = useState('')
  const [isLive, setIsLive] = useState(live)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  // 기본 금액 = 고른 베팅옵션의 금액 (⚙ 기본 금액, 2026-12-16 사용자 요청), 옵션 없음·안 정함 = 5,000원 / 달러 사이트는 예전 그대로
  const stakeMap = useStakeDefaults()
  const stakeKey = opt || null
  useEffect(() => { setAmount(!site ? '' : site.currency === 'usd' ? String(site.default_stake > 0 ? site.default_stake : 5) : String(stakeOf(stakeMap, game.sport, stakeKey))); amtFresh.current = true }, [siteId, stakeKey, stakeMap]) // eslint-disable-line react-hooks/exhaustive-deps
  // 금액 핫키 (사용자 요청 2026-11-24): 기본 금액 그대로일 때 처음 누르면 그 금액으로 바꾸고, 그다음부터 더한다
  const amtFresh = useRef(true)
  // 화면에는 짧은 이름 (포틀랜드 트레일 블레이저스 → 포틀랜드), 저장 문구는 등록 이름 그대로
  const hShort = koName(game.home.name), aShort = koName(game.away.name)
  // 금액 핫키: 누를 때마다 더한다 (원 5,000·10,000·20,000 / 달러 5·10·20)
  const HOT = isusd ? [5, 10, 20] : [5000, 10000, 20000]
  const addAmount = (v: number) => { const fresh = amtFresh.current; amtFresh.current = false; setAmount(a => String(fresh ? v : (Number(String(a).replace(/,/g, '')) || 0) + v)) }
  const fmt = (raw: string) => { const [i, d] = raw.split('.'); return (i ? Number(i).toLocaleString() : '') + (d != null ? `.${d}` : '') }

  const isNumeric = numeric.includes(opt)
  const optLabel = isNumeric ? (numVal.trim() ? applyNumericTemplate(opt, numVal.trim()) : '') : opt
  const team = pick === 'home' ? home : pick === 'away' ? away : `${home} vs ${away}`
  const side = pick === 'home' ? '홈' : pick === 'away' ? '원정' : ''
  const content = [team, side, optLabel].filter(Boolean).join(' ')
  const odds = parseOdds(oddsRaw)
  const stake = Number(amount.replace(/,/g, '')) || 0
  const ready = !!site && odds > 0 && stake > 0 && !!optLabel && !busy
  // 축구 5대 리그: 피나클 공정 확률로 이 배당의 기대 손익 (2026-11-28 사용자 요청 — 롤링 손실 비교)
  const [pin, setPin] = useState<PinFair | null>(null)
  useEffect(() => {
    let off = false; setPin(null)
    if (game.sport === 'soccer') loadPinFair([game.id]).then(m => { if (!off) setPin(m[game.id] ?? null) }).catch(() => {})
    return () => { off = true }
  }, [game.id, game.sport])
  const fairP = pin && optLabel ? fairFor(pin, pick, optLabel) : null

  async function submit() {
    if (!ready || !site) return
    setBusy(true)
    const ok = await onBet(site, game.sport, content, odds, stake, isLive, game.league)
    setBusy(false)
    if (ok) { setDone(`${site.name} · ${content} @${odds.toFixed(2)} · ${stake.toLocaleString()}${isusd ? '$' : '원'} 등록`); setOddsRaw('') }
  }

  const chip = (active: boolean): React.CSSProperties => ({
    padding: '5px 10px', borderRadius: 'var(--radius-sm)', cursor: 'pointer', fontFamily: 'var(--font-body)', fontSize: 11, fontWeight: 700,
    border: `1px solid ${active ? 'var(--gold-border)' : 'var(--border)'}`,
    background: active ? 'var(--gold-bg)' : 'var(--bg-elevated)', color: active ? 'var(--gold)' : 'var(--text-secondary)',
  })
  const label: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', margin: '10px 0 4px' }

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 12, background: 'var(--bg-elevated)' }}>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{game.league} · {when(game.start)}{game.venue ? ` · ${game.venue}` : ''}{live ? ' · ● 경기중' : ''}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0 2px' }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 700 }}>{hShort} <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: 12 }}>vs</span> {aShort}</div>
        <StakeSettingsButton sport={game.sport} opts={['승리', ...options.filter(o => o !== '승리')]} />
      </div>

      <div style={label}>대상</div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        <button type="button" style={chip(pick === 'home')} onClick={() => { setPick('home'); if (!opt) setOpt('승리'); if (!numeric.includes(opt || '승리')) focusOdds() }}>{hShort} · 홈</button>
        <button type="button" style={chip(pick === 'away')} onClick={() => { setPick('away'); if (!opt) setOpt('승리'); if (!numeric.includes(opt || '승리')) focusOdds() }}>{aShort} · 원정</button>
        <button type="button" style={chip(pick === 'game')} onClick={() => { setPick('game'); if (opt === '승리') setOpt('') }}>경기 전체</button>
      </div>

      <div style={label}>베팅옵션 <span style={{ fontWeight: 400 }}>(베팅관리에 등록한 옵션)</span></div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
        {/* 경기 전체(A vs B)는 승리가 없으니 오버·언더 같은 옵션만 */}
        {[...(pick === 'game' ? [] : ['승리']), ...options.filter(o => o !== '승리')].map(o => (
          <button key={o} type="button" style={chip(opt === o)} onClick={() => { setOpt(o); setNumVal(''); if (!numeric.includes(o)) focusOdds() }}>{o}</button>
        ))}
        {isNumeric && (
          <input className="form-input" autoFocus placeholder="숫자" value={numVal} onChange={e => setNumVal(e.target.value.replace(/[^0-9.+-]/g, ''))}
            onKeyDown={e => { if (e.key === 'Enter') oddsRef.current?.focus() }}
            style={{ width: 70, fontSize: 12, padding: '4px 6px' }} />
        )}
      </div>

      <div style={label}>사이트</div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {orderedSites.map(s => (
          <button key={s.id} type="button" style={{ ...chip(siteId === s.id), opacity: s.active || siteId === s.id ? 1 : 0.6 }} onClick={() => { setSiteId(s.id); setTimeout(() => oddsRef.current?.focus(), 0) }}>
            {s.name}{s.currency === 'usd' ? ' $' : ''}
          </button>
        ))}
      </div>
      {site && <SiteRolling site={site} />}

      <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
        <div style={{ flex: 1 }}>
          <div style={{ ...label, marginTop: 0 }}>배당</div>
          <input ref={oddsRef} className="form-input" placeholder="배당 (185=1.85)" value={oddsRaw} inputMode="decimal"
            onChange={e => { const c = e.target.value.replace(/[^0-9.]/g, ''); setOddsRaw(/^\d{3}$/.test(c) ? (Number(c) / 100).toFixed(2) : c) }}
            onKeyDown={e => { if (e.key === 'Enter') submit() }} />
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ ...label, marginTop: 0 }}>금액{isusd ? ' ($)' : ' (원)'}</div>
          <input className="form-input" value={fmt(amount)} inputMode="numeric" onChange={e => { amtFresh.current = false; setAmount(e.target.value.replace(/[^0-9.]/g, '')) }}
            onKeyDown={e => { if (e.key === 'Enter') submit() }} />
          <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
            {HOT.map(v => (
              <button key={v} type="button" onClick={() => addAmount(v)} style={{ ...chip(false), flex: 1, padding: '4px 0', fontFamily: 'var(--font-num)' }}>+{v.toLocaleString()}</button>
            ))}
            <button type="button" onClick={() => setAmount('')} title="금액 지우기" style={{ ...chip(false), padding: '4px 8px' }}>C</button>
          </div>
        </div>
      </div>

      {FW_REC && game.sport === 'soccer' && optLabel === '승리' && pin?.ml && pick !== 'game' && (() => {
        // 롤링 정배 승 (2026-12-21 사용자 요청): 피나클 정배 1.30~1.44면 사이트 최소 배당 = 피나클 × 0.98 (기대수익 −2%까지)
        const me = pin.ml[pick].odds, other = pin.ml[pick === 'home' ? 'away' : 'home'].odds
        if (!(me <= other && me >= FW_MIN && me < FW_MAX)) return null
        const min = fwSiteMin(me), pass = odds > 0 ? odds >= min - 1e-9 : null
        return (
          <div style={{ marginTop: 8, fontSize: 12, color: 'var(--text-secondary)' }} title="해외 정배 배당 × 0.98 (최소 1.30) — 과거 5시즌 1.30~1.44 정배 적중률 기준 기대수익 −2%">
            롤링 정배 승 · {srcName(pin)} {me.toFixed(2)} → 사이트 최소 배당 <b style={{ color: 'var(--gold)' }}>{min.toFixed(2)}</b>
            {pass != null && <b style={{ marginLeft: 6, color: pass ? 'var(--green)' : 'var(--red)' }}>{pass ? '갈 만함' : '미달 — 패스'}</b>}
          </div>
        )
      })()}

      {fairP && (() => {
        const ev = odds > 0 ? evOf(fairP.p, odds) : null
        const col = ev == null ? 'var(--text-secondary)' : ev >= 0 ? 'var(--green)' : ev >= -0.03 ? 'var(--gold)' : 'var(--red)'
        return (
          <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-secondary)' }} title="해외 배당에서 마진을 뺀 확률 기준">
            {srcName(pin)} 공정 {(fairP.p * 100).toFixed(1)}% · 공정 배당 <b>{fairP.fair.toFixed(2)}</b>
            {ev != null && <> · 이 배당 기대 <b style={{ color: col }}>{ev >= 0 ? '+' : ''}{(ev * 100).toFixed(1)}%</b></>}
          </div>
        )
      })()}

      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-secondary)', marginTop: 8, cursor: 'pointer' }}>
        <input type="checkbox" checked={isLive} onChange={e => setIsLive(e.target.checked)} /> 라이브
      </label>

      <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px dashed var(--border)', fontSize: 12 }}>
        <span style={{ color: 'var(--text-muted)', fontSize: 10, marginRight: 6 }}>저장될 내용</span>
        <b>{content || '—'}</b>{odds > 0 && <span style={{ color: 'var(--gold)', marginLeft: 6 }}>@{odds.toFixed(2)}</span>}
      </div>

      <button type="button" className="btn btn-primary" disabled={!ready} onClick={submit}
        style={{ width: '100%', marginTop: 8, padding: '9px 0', fontWeight: 700, opacity: ready ? 1 : 0.5, display: 'flex', justifyContent: 'center' }}>
        {busy ? '등록 중…' : !site ? '사이트를 고르세요' : !optLabel ? '베팅옵션을 고르세요' : `${site.name}에 등록`}
      </button>
      {done && <div style={{ fontSize: 11, color: 'var(--green)', marginTop: 6 }}>✓ {done}</div>}
    </div>
  )
}

// ─── 농구·배구 베팅슬립 (베팅 모드, 사용자 요청) ─────
// 승리팀: 홈/원정 중 하나 (최신 승패 배당 — 분석 탭과 같은 odds_snapshots)
// 핸디캡: 승패 배당으로 기준점을 대충 유추해 정배 마핸 / 역배 플핸 0.5 단위 다섯 개 (정수 기준점은 적특이 생겨서 안 씀).
//  기준점 ≈ σ × 정규분포 역함수(마진 뺀 정배 승률), σ = 리그 점수차 퍼짐 (NBA 13.5·KBL 11·WKBL 10) — 예: 1.47/2.45 → 약 4.3 → 2.5~6.5
//  NBA는 실제 핸디 기준점(odds_lines)이 있으면 그 근처 일곱 개. 배당이 없으면 저장된 예측 마진(predictions)으로, 그것도 없으면 2.5~6.5.
//  언오버 (2026-12-11 사용자 요청): 피나클 총점 기준점 근처 .5 (아래 ouLines).
const SIGMA: Record<string, number> = { NBA: 13.5, KBL: 11, WKBL: 10, CBA: 12.5 }
function invNorm(p: number): number {
  // Acklam 근사
  const a = [-39.6968302866538, 220.946098424521, -275.928510446969, 138.357751867269, -30.6647980661472, 2.50662827745924]
  const b = [-54.4760987982241, 161.585836858041, -155.698979859887, 66.8013118877197, -13.2806815528857]
  const c = [-0.00778489400243029, -0.322396458041136, -2.40075827716184, -2.54973253934373, 4.37466414146497, 2.93816398269878]
  const d = [0.00778469570904146, 0.32246712907004, 2.445134137143, 3.75440866190742]
  const q = Math.min(0.999, Math.max(0.001, p))
  if (q < 0.02425) { const r = Math.sqrt(-2 * Math.log(q)); return (((((c[0] * r + c[1]) * r + c[2]) * r + c[3]) * r + c[4]) * r + c[5]) / ((((d[0] * r + d[1]) * r + d[2]) * r + d[3]) * r + 1) }
  if (q > 1 - 0.02425) return -invNorm(1 - q)
  const r = q - 0.5, t = r * r
  return (((((a[0] * t + a[1]) * t + a[2]) * t + a[3]) * t + a[4]) * t + a[5]) * r / (((((b[0] * t + b[1]) * t + b[2]) * t + b[3]) * t + b[4]) * t + 1)
}
// 예상 기준점 근처 .5 일곱 개 (사용자 요청)
function handicapLines(margin: number): number[] {
  const c = Math.floor(Math.abs(margin)) + 0.5
  const lo = Math.max(0.5, c - 3)
  return [0, 1, 2, 3, 4, 5, 6].map(i => lo + i)
}
// 배구 (사용자 요청): 핸디는 홈·원정 양쪽 다 -2.5·-1.5 마핸 / +1.5·+2.5 플핸 (2026-12-03 사용자 요청 — 역배도 마핸 가능, 예전엔 정배 마핸·역배 플핸만),
//  그 아래 3.5 세트 오버·4.5 세트 언더, 총득점 177.5~186.5 언오버
//  저장 문구는 예전 배구 베팅과 같게: "팀 홈 -1.5 H"·"팀 원정 2.5 H"·"A vs B 3.5 세트 오버"·"A vs B 180.5 오버"
const VOLLEY_LINES = [-2.5, -1.5, 1.5, 2.5]
const VOLLEY_TOTALS = Array.from({ length: 10 }, (_, i) => 177.5 + i)   // 177.5~186.5 (2026-12-03 사용자 요청)
// 1세트 득점 언오버 (2026-12-03 사용자 요청) — 저장 문구 "A vs B 1세트 45.5 오버", 자동 판정 = KOVO 1세트 두 팀 점수 합
const VOLLEY_SET1 = [42.5, 43.5, 44.5, 45.5, 46.5]

// 축구 (사용자 요청 2026-11-25, 배구 슬립처럼): 맨 위 일반승, 핸디는 좌 = 홈 · 우 = 원정 각각 -2.5·-1.5·+0.5·+1.5·+2.5, 아래 공통 2.5 오버
//  저장 문구는 기존 축구 기록과 같게: "팀 홈 승리"·"팀 원정 -1.5 H"·"팀 홈 0.5 H"·"A vs B 2.5 오버" (auto_grade_bets가 그대로 채점)
const SOCCER_LINES = [-2.5, -1.5, 0.5, 1.5, 2.5]

export type BPick = { kind: 'win'; side: 'home' | 'away' } | { kind: 'hcap'; side: 'home' | 'away'; line: number }
  | { kind: 'sets'; ou: 'over' | 'under' } | { kind: 'total'; line: number; ou: 'over' | 'under' } | { kind: 'ou25'; ou?: 'over' | 'under' }
  | { kind: 'set1'; line: number; ou: 'over' | 'under' }

// 축구 규칙북 '베팅 →' 프리셋 ('승리' · '0.5 H' · '-1.5 H' …) → 슬립 선택
function presetPick(p?: BetPreset): BPick | null {
  if (!p) return null
  if (p.bp) return p.bp
  if (p.opt === '승리') return { kind: 'win', side: p.side }
  if (p.opt === '2.5 오버') return { kind: 'ou25' }
  if (p.opt === '2.5 언더') return { kind: 'ou25', ou: 'under' }
  const m = p.opt.match(/^(-?\d+(?:\.\d+)?) *H$/)
  return m ? { kind: 'hcap', side: p.side, line: Number(m[1]) } : null
}

// 기본 금액 설정에서 쓰는 옵션 이름 (홈·원정 공통) — 슬립 버튼 이름과 같게
const hName = (l: number) => (l > 0 ? `+${l} 플핸` : `${l} 마핸`)
function slipOptList(sport: string): string[] {
  if (sport === 'soccer') return ['승리', ...SOCCER_LINES.map(hName), '2.5 오버', '2.5 언더']
  if (sport === 'volleyball') return ['승리', ...VOLLEY_LINES.map(hName), '3.5 세트 오버', '4.5 세트 언더', '총득점 오버', '총득점 언더', '1세트 오버', '1세트 언더']
  return ['승리', '마핸', '플핸', '오버', '언더']
}
function pickKey(p: BPick | null, sport: string, favSide: 'home' | 'away'): string | null {
  if (!p) return null
  const ou = (x: 'over' | 'under') => (x === 'over' ? '오버' : '언더')
  switch (p.kind) {
    case 'win': return '승리'
    case 'ou25': return p.ou === 'under' ? '2.5 언더' : '2.5 오버'
    case 'hcap': return sport === 'basketball' ? (p.side === favSide ? '마핸' : '플핸') : hName(p.line)
    case 'sets': return p.ou === 'over' ? '3.5 세트 오버' : '4.5 세트 언더'
    case 'total': return sport === 'volleyball' ? `총득점 ${ou(p.ou)}` : ou(p.ou)
    case 'set1': return `1세트 ${ou(p.ou)}`
  }
}

const vbPct = (p: number) => `${Math.round(p * 100)}%`

function BasketSlip({ game, sites, lastSiteId, registered, onBet, preset, soc, kr, cba, vbLine, vbWin, pinTot, ouRc }: {
  cba?: CbaRule | null   // CBA 룰 — 핸디 5,000원 고정, 반대쪽을 고르면 표시 (2026-12-25 사용자 요청)
  ouRc?: { side: 'over' | 'under'; why: string; stars: number } | null   // 농구 언오버 추천 — 추천 쪽을 고르면 금액 자동 (★ 5,000 · ★★ 7,000)
  pinTot?: OddsLine | null   // KBL·WKBL 피나클 지금 총점 (5분마다 다시)
  vbWin?: { side: 'home' | 'away'; low: boolean; stake: number; hc: VbHcap | null } | null   // 배구 V2 — 추천 쪽 승(정배 1.30 미만은 -1.5)을 고르면 금액 자동 (2026-12-25 사용자 요청)
  vbLine?: VbPtsLine   // V리그 Bet365 포인트 기준점 (2026-12-25 사용자 요청)
  kr?: KrRule | null   // KBL 구간 룰 — 추천 쪽을 고르면 금액 = 티어 금액 (2026-12-25 사용자 요청)
  soc?: { now?: PlusPoint; ou?: { o: number; u: number }; over?: number; lines?: AhLines }   // 축구 피나클 지금 승무패·2.5 언오버 (사이트 최소 배당용)
  game: Game; sites: Site[]; lastSiteId?: string | null; registered: { league: string; name: string }[]; preset?: BetPreset
  onBet: (site: Site, sport: string, content: string, odds: number, stake: number, isLive: boolean, league: string) => Promise<boolean>
}) {
  const home = resolveTeamName(game.home, game.league, registered)
  const away = resolveTeamName(game.away, game.league, registered)
  const live = gameState(game) === 'live'
  const volley = game.sport === 'volleyball'
  const soccer = game.sport === 'soccer'
  const orderedSites = [...sites].sort((a, b) => Number(b.active) - Number(a.active) || a.sort_order - b.sort_order)

  // 최신 승패 배당 + (없으면) 저장된 예측 마진
  const [ml, setMl] = useState<{ home: number; away: number } | null>(null)
  const [predMargin, setPredMargin] = useState<number | null>(null)
  const [spread, setSpread] = useState<number | null>(null)   // NBA 실제 핸디 기준점 (odds_lines, 홈 기준)
  useEffect(() => {
    if (soccer) return   // 축구는 기준점 유추 없이 고정 라인
    // NBA·KBL = Bet365 (뷰 main_lines·main_odds, 2026-12-26 사용자 요청)
    const [LT, OT] = B365_MAIN.has(game.league) ? ['main_lines', 'main_odds'] : ['odds_lines', 'odds_snapshots']
    supabase.from(LT).select('line').eq('game_id', game.id).eq('market', 'spread').order('fetched_at', { ascending: false }).limit(1)
      .then(({ data }) => { const l = data?.[0]?.line; if (l != null) setSpread(Number(l)) })
    // 기준 출처만
    supabase.from(OT).select('home_odds,away_odds').eq('game_id', game.id).in('source', ['pinnacle', 'bet365']).order('fetched_at', { ascending: false }).limit(1)
      .then(({ data }) => { const r = data?.[0]; if (r?.home_odds && r?.away_odds) setMl({ home: Number(r.home_odds), away: Number(r.away_odds) }) })
    supabase.from('predictions').select('margin').eq('game_id', game.id).limit(1)
      .then(({ data }) => { const m = data?.[0]?.margin; if (m != null) setPredMargin(Number(m)) })
    // 총점 기준점 (2026-12-11 사용자 요청) — 농구 = 총득점, 배구 = 세트 수(3.5·4·4.5). 피나클 먼저.
    supabase.from(LT).select('line,home_odds,away_odds,source').eq('game_id', game.id).eq('market', 'total').order('fetched_at', { ascending: false }).limit(20)
      .then(({ data }) => {
        const r = (data ?? []).find(x => isMain(x.source)) ?? data?.[0]
        if (r?.line != null) setTotalLn({ line: Number(r.line), over: Number(r.home_odds), under: Number(r.away_odds), src: r.source === 'pinnacle' ? '피나클' : r.source === 'bet365' ? 'Bet365' : '최근' })
      })
  }, [game.id, soccer])
  const [totalLn, setTotalLn] = useState<{ line: number; over: number; under: number; src: string } | null>(null)

  // 정배 쪽과 기준점 유추
  const est = useMemo(() => {
    if (volley) {
      const favHome = ml ? ml.home <= ml.away : predMargin != null ? predMargin >= 0 : true
      return { favHome, margin: 0, src: ml ? '승패 배당' : predMargin != null ? '예상' : '' }
    }
    // NBA: 실제 기준점이 있으면 그 근처 (사용자 요청 2026-11-21) — 홈 -12.5면 홈 정배 12.5
    if (spread != null && spread !== 0) return { favHome: spread < 0, margin: Math.abs(spread), src: `기준점 홈 ${spread > 0 ? '+' : ''}${spread}` }
    if (ml) {
      const ph = (1 / ml.home) / (1 / ml.home + 1 / ml.away)
      const favHome = ph >= 0.5
      const m = (SIGMA[game.league] ?? 12) * invNorm(favHome ? ph : 1 - ph)
      return { favHome, margin: Math.round(m * 10) / 10, src: '승패 배당' }
    }
    if (predMargin != null) return { favHome: predMargin >= 0, margin: Math.abs(predMargin), src: '예상 스코어' }
    return null
  }, [ml, predMargin, spread, game.league, volley])
  const lines = soccer ? SOCCER_LINES : volley ? VOLLEY_LINES : handicapLines(est?.margin ?? 4.5)
  // 총득점 언오버 (2026-12-11 사용자 요청): 농구 = 피나클 총점 기준점 ±3 (.5만 — 214.5 → 211.5~217.5),
  //  배구 = Bet365 실제 기준점 ±4 (2026-12-25 사용자 요청), 아직 없으면 정배 배당으로 사이트 기준점을 맞춤(volleyPointLine — 1.20 169.5 · 1.30 176.5 · 1.40 178.5 · 접전 186.5) ±4. 배당이 없으면 예전 고정 목록.
  const vbFav = volley && ml ? Math.min(ml.home, ml.away) : null
  const vbPts = vbLine ? { line: vbLine.line } : vbFav ? { line: volleyPointLine(vbFav) } : null
  const ouLines: number[] = soccer ? [] : volley
    ? (vbPts ? Array.from({ length: 9 }, (_, i) => vbPts.line - 4 + i) : VOLLEY_TOTALS)
    : totalLn ? (() => { const a = Math.floor(totalLn.line - 3) + 0.5, b = Math.ceil(totalLn.line + 3) - 0.5; return Array.from({ length: Math.round(b - a) + 1 }, (_, i) => a + i) })() : []
  const ouCenter = volley ? vbPts?.line : totalLn?.line
  // 배구 세트 수·총득점 추천 (2026-12-20 사용자 요청) — 과거 5시즌 곡선 세트 수 × 세트 수별 실제 총득점 + 이번 시즌 득점 차이 (2026-12-22 고침)
  const vbWomen = game.league.includes('여자')
  const [vbShift, setVbShift] = useState<number | null>(null)
  const [vbS1, setVbS1] = useState<number[] | null>(null)   // 이번 시즌 1세트 총점들
  useEffect(() => {
    if (!volley) return
    supabase.from('vb_set_scores').select('home_sets,away_sets,home_pts,away_pts,sets').eq('league', game.league).not('home_sets', 'is', null).limit(1000)
      .then(({ data }) => {
        setVbShift(ptsShift(vbWomen, (data ?? []).map(r => ({ home_sets: Number(r.home_sets), away_sets: Number(r.away_sets), home_pts: Number(r.home_pts), away_pts: Number(r.away_pts) }))))
        setVbS1((data ?? []).map(r => Number(r.sets?.[0]?.[0]) + Number(r.sets?.[0]?.[1])).filter(x => x > 0))
      })
  }, [volley, game.league, vbWomen])
  const vbDist = vbFav && ml ? setCountProb(vbWomen, ml.home, ml.away) : null
  // 축구 사이트 최소 배당: 역배 플핸 (2026-12-22 사용자 요청 — dogMin, 피나클 핸디 기준) · 롤링 정배 승 (2026-12-21 — fwSiteMin)
  const socMin = (p: BPick | null): number | null => {
    const n = soc?.now
    if (p?.kind === 'ou25' && p.ou !== 'under') return soc?.over ?? null   // 2.5 오버 흐름 추천 경기만
    if (!soccer || !p || !n) return null
    const favS = n.h <= n.a ? 'home' : 'away', fav = Math.min(n.h, n.a)
    if (p.kind === 'hcap' && p.side !== favS) return p.line > 0 ? dogMin(p.line, n, ahPair(soc?.lines, p.side, p.line), soc?.ou)?.min ?? null : null
    if (p.kind === 'win' && FW_REC && p.side === favS && fav >= FW_MIN && fav < FW_MAX) return fwSiteMin(fav)
    return null
  }
  // 배구 옵션마다 과거 곡선 확률 (2026-12-25 사용자 요청 — 강추/약추 대신): 지금 배당·기준점에서 과거 5시즌에 얼마나 맞았나
  const vbP = (p: BPick | null): number | null => {
    if (!volley || !p || !ml || !vbDist) return null
    if (p.kind === 'win') { const h = vbHomeProb(ml.home, ml.away).p; return p.side === 'home' ? h : 1 - h }
    if (p.kind === 'hcap') return setCoverProb(vbWomen, ml.home, ml.away, p.side, p.line).p
    if (p.kind === 'sets') return p.ou === 'over' ? 1 - vbDist.p3 : 1 - vbDist.p5
    const o = p.kind === 'total' ? (vbShift != null ? ptsOverProb(vbWomen, vbDist, vbShift, p.line) : null)
      : p.kind === 'set1' ? (vbS1 ? set1OverProb(vbWomen, ml.home, ml.away, p.line, vbS1) : null) : null
    return o == null ? null : (p as { ou?: string }).ou === 'over' ? o : 1 - o
  }
  /** 옵션 버튼 안 '53% · 본전 1.88' — best = 두 쪽 중 확률 높은 쪽(언오버) */
  const vbTag = (p: BPick, best?: boolean) => {
    const v = vbP(p)
    return v == null ? null : <span style={{ marginLeft: 5, fontSize: 10, fontWeight: best ? 800 : 400, fontFamily: 'var(--font-num)', whiteSpace: 'nowrap', color: best ? 'var(--green)' : 'var(--text-secondary)' }}>{vbPct(v)} · {(1 / v).toFixed(2)}</span>
  }
  const ouBtn = (p: BPick & { ou: 'over' | 'under' }, on: boolean) => {
    const v = vbP(p), best = v != null && v >= 0.5
    return <button type="button" style={{ ...chip(on), ...(best && !on ? { borderColor: 'var(--green)' } : {}), flex: 1, minWidth: 0, padding: '5px 0' }} onClick={() => choose(p)}>{p.ou === 'over' ? '오버' : '언더'}{vbTag(p, best)}</button>
  }
  const favSide: 'home' | 'away' = est ? (est.favHome ? 'home' : 'away') : 'home'

  const [pick, setPick] = useState<BPick | null>(() => presetPick(preset))
  // 추천·룰북으로 옵션이 미리 골라졌으면 바로 배당 칸으로 (2026-12-13 사용자 요청)
  //  배구는 경기만 눌러도 화면이 배당 칸으로 튀어서 커서를 안 옮긴다 (2026-12-22 사용자 요청) — 옵션·사이트를 직접 누르면 그대로 이동
  useEffect(() => { if (preset && game.sport !== 'volleyball') setTimeout(() => oddsRef.current?.focus(), 0) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const [siteId, setSiteId] = useState<string>((lastSiteId && sites.some(x => x.id === lastSiteId) ? lastSiteId : orderedSites[0]?.id) ?? '')
  const site = sites.find(s => s.id === siteId) ?? null
  const isusd = site?.currency === 'usd'
  const [oddsRaw, setOddsRaw] = useState('')
  const oddsRef = useRef<HTMLInputElement>(null)
  const [amount, setAmount] = useState('')
  const [isLive, setIsLive] = useState(live)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  // 기본 금액 = 고른 베팅옵션의 금액 (⚙ 기본 금액, 2026-12-16 사용자 요청), 옵션 없음·안 정함 = 5,000원 / 달러 사이트는 예전 그대로
  const stakeMap = useStakeDefaults()
  const stakeKey = pickKey(pick, game.sport, favSide)
  // KBL·WKBL: 고른 핸디 기준점 = 사이트 기준점으로 보고 그 구간 룰·티어 금액 (피나클과 달라도), 승은 마지막에 고른 핸디 기준점(없으면 피나클) (2026-12-25 사용자 요청)
  const [lastH, setLastH] = useState<{ side: 'home' | 'away'; line: number; odds: number | null } | null>(null)
  const krTiers = useKrTiers()
  const krNow = !kr?.tier ? null : pick?.kind === 'hcap' ? krAt(kr.league, pick.line, favSide, krTiers) : pick?.kind === 'win' ? (lastH ? krAt(kr.league, lastH.line, favSide, krTiers) : kr) : null
  // 핸디 vs 정배 일반승: 고른 핸디(기준점·적은 배당, 마핸이든 플핸이든)와 견줘 정배 승이 나은 배당 (2026-12-25 사용자 요청)
  const krCmp = !kr?.tier || !(pick?.kind === 'hcap' || (pick?.kind === 'win' && pick.side === favSide)) ? null : (() => {
    const h = pick.kind === 'hcap' ? { side: pick.side, line: pick.line, odds: parseOdds(oddsRaw) } : lastH ?? { side: kr.hSide, line: kr.bucket, odds: null }
    const line = h.side === favSide ? -h.line : h.line
    return { side: h.side, line, typed: (h.odds ?? 0) > 1, ...krWinOver(kr.league, kr.mk, favSide, h.side, line, krRow(kr.league, h.line, favSide, krTiers), h.odds) }
  })()
  // 승은 적은 배당이 기준 이상(아직 안 적었으면 피나클 추천이 승)일 때만 룰대로
  const krHit = !!krNow?.tier && (pick?.kind === 'hcap' ? krNow.side === pick.side
    : pick?.kind === 'win' && !!krCmp && (parseOdds(oddsRaw) > 1 ? parseOdds(oddsRaw) >= krCmp.win - 1e-9 : !!kr?.win))
  const vbHc = volley && vbWin?.hc && pick?.kind === 'hcap' && pick.side === vbWin.hc.side && pick.line === vbWin.hc.line ? vbWin.hc : null   // 추천 -1.5를 골랐나
  const ouAmt = !volley && !soccer && ouRc && pick?.kind === 'total' && pick.ou === ouRc.side ? OU_STAKE[ouRc.stars] ?? null : null
  const krAmt = ouAmt != null ? ouAmt : volley ? (vbHc ? vbHc.stake : vbWin && !vbWin.low && pick?.kind === 'win' && pick.side === vbWin.side ? vbWin.stake : null) : cba && pick?.kind === 'hcap' ? CBA_STAKE : !krNow ? null : pick?.kind === 'win' ? KR_WIN_STAKE : krHit ? krStake(krNow) : 5000   // 일반승은 늘 10,000 · 룰과 다른 핸디 = 5,000
  useEffect(() => { setAmount(!site ? '' : site.currency === 'usd' ? String(site.default_stake > 0 ? site.default_stake : 5) : String(krAmt ?? stakeOf(stakeMap, game.sport, stakeKey))); amtFresh.current = true }, [siteId, stakeKey, stakeMap]) // eslint-disable-line react-hooks/exhaustive-deps
  // 티어가 늦게 오거나 기준점을 바꾸면 금액도 — 금액을 직접 만졌으면 그대로 둔다
  useEffect(() => { if (site && !isusd && amtFresh.current) setAmount(String(krAmt ?? stakeOf(stakeMap, game.sport, stakeKey))) }, [krAmt]) // eslint-disable-line react-hooks/exhaustive-deps
  // 금액 핫키 (사용자 요청 2026-11-24): 기본 금액 그대로일 때 처음 누르면 그 금액으로 바꾸고, 그다음부터 더한다
  const amtFresh = useRef(true)
  const HOT = isusd ? [5, 10, 20] : [5000, 10000, 20000]
  const addAmount = (v: number) => { const fresh = amtFresh.current; amtFresh.current = false; setAmount(a => String(fresh ? v : (Number(String(a).replace(/,/g, '')) || 0) + v)) }
  const fmt = (raw: string) => { const [i, d] = raw.split('.'); return (i ? Number(i).toLocaleString() : '') + (d != null ? `.${d}` : '') }

  const teamOf = (side: 'home' | 'away') => (side === 'home' ? home : away)
  // 화면에는 짧은 이름 (포틀랜드 트레일 블레이저스 → 포틀랜드), 저장 문구는 등록 이름 그대로
  const shortOf = (side: 'home' | 'away') => koName((side === 'home' ? game.home : game.away).name)
  const sideKo = (side: 'home' | 'away') => (side === 'home' ? '홈' : '원정')
  const vs = `${home} vs ${away}`
  const content = !pick ? '' : pick.kind === 'win'
    ? `${teamOf(pick.side)} ${sideKo(pick.side)} 승리`
    : pick.kind === 'ou25' ? `${vs} 2.5 ${pick.ou === 'under' ? '언더' : '오버'}`
    : pick.kind === 'hcap'
      ? soccer ? `${teamOf(pick.side)} ${sideKo(pick.side)} ${pick.line} H`
      : volley
        ? `${teamOf(pick.side)} ${sideKo(pick.side)} ${pick.line} H`
        : `${teamOf(pick.side)} ${sideKo(pick.side)} ${pick.line} ${pick.side === favSide ? '마핸' : '플핸'}`
      : pick.kind === 'sets'
        ? `${vs} ${pick.ou === 'over' ? '3.5 세트 오버' : '4.5 세트 언더'}`
        : pick.kind === 'set1' ? `${vs} 1세트 ${pick.line} ${pick.ou === 'over' ? '오버' : '언더'}`
        : `${vs} ${pick.line} ${pick.ou === 'over' ? '오버' : '언더'}`
  const choose = (p: BPick) => {
    if (kr && pick?.kind === 'hcap') setLastH({ side: pick.side, line: pick.line, odds: odds > 1 ? odds : null })
    setPick(p); setDone(null)
    // 배당은 미리 채우지 않고(사용자 요청 2026-11-21) 고르면 바로 배당 칸으로 커서
    setOddsRaw(''); setTimeout(() => oddsRef.current?.focus(), 0)
  }
  const odds = parseOdds(oddsRaw)
  const stake = Number(amount.replace(/,/g, '')) || 0
  const ready = !!site && !!pick && odds > 0 && stake > 0 && !busy

  async function submit() {
    if (!ready || !site) return
    setBusy(true)
    const ok = await onBet(site, game.sport, content, odds, stake, isLive, game.league)
    setBusy(false)
    if (ok) { setDone(`${site.name} · ${content} @${odds.toFixed(2)} · ${stake.toLocaleString()}${isusd ? '$' : '원'} 등록`); setOddsRaw('') }
  }

  const chip = (active: boolean): React.CSSProperties => ({
    padding: '5px 10px', borderRadius: 'var(--radius-sm)', cursor: 'pointer', fontFamily: 'var(--font-body)', fontSize: 11, fontWeight: 700,
    border: `1px solid ${active ? 'var(--gold-border)' : 'var(--border)'}`,
    background: active ? 'var(--gold-bg)' : 'var(--bg-elevated)', color: active ? 'var(--gold)' : 'var(--text-secondary)',
  })
  const big = (active: boolean): React.CSSProperties => ({ ...chip(active), flex: 1, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '9px 12px', fontSize: 13 })
  const label: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', margin: '10px 0 4px' }
  const isWin = (side: 'home' | 'away') => pick?.kind === 'win' && pick.side === side
  // 추천 기준점이 목록에 없으면 넣어서 보이게 (농구)
  const hLines = pick?.kind === 'hcap' && !soccer && !volley && !lines.includes(pick.line) ? [...lines, pick.line].sort((a, b) => a - b) : lines
  const isH = (side: 'home' | 'away', line: number) => pick?.kind === 'hcap' && pick.side === side && pick.line === line
  // 핸디캡은 세로로 (사용자 요청): 홈 칸 | 원정 칸 — 정배 쪽이 마핸(-), 역배 쪽이 플핸(+)
  const hCol = (side: 'home' | 'away', sign: '-' | '+') => (
    <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
      <span style={{ fontSize: 11, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {shortOf(side)} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>{sideKo(side)}{soccer || volley ? '' : ` · ${sign === '-' ? '마핸' : '플핸'}`}</span>
      </span>
      {hLines.map(l => (
        <button key={l} type="button" style={{ ...chip(isH(side, l)), padding: '6px 0', fontFamily: 'var(--font-num)', textAlign: 'center' }} onClick={() => choose({ kind: 'hcap', side, line: l })}>
          {soccer || volley ? (l > 0 ? `+${l} 플핸` : `${l} 마핸`) : `${sign}${l}`}{vbTag({ kind: 'hcap', side, line: l })}
        </button>
      ))}
    </div>
  )
  const isSets = (ou: 'over' | 'under') => pick?.kind === 'sets' && pick.ou === ou
  const isT = (line: number, ou: 'over' | 'under') => pick?.kind === 'total' && pick.line === line && pick.ou === ou
  const isS1 = (line: number, ou: 'over' | 'under') => pick?.kind === 'set1' && pick.line === line && pick.ou === ou

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: 12, background: 'var(--bg-elevated)' }}>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{game.league} · {when(game.start)}{game.venue ? ` · ${game.venue}` : ''}{live ? ' · ● 경기중' : ''}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '4px 0 2px' }}>
        <div style={{ flex: 1, minWidth: 0, fontSize: 15, fontWeight: 700 }}>{shortOf('home')} <span style={{ color: 'var(--text-muted)', fontWeight: 400, fontSize: 12 }}>vs</span> {shortOf('away')}</div>
        <StakeSettingsButton sport={game.sport} opts={slipOptList(game.sport)} />
      </div>

      {volley && vbDist && <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6 }}>옵션마다 과거 5시즌 곡선 확률 · 본전 배당 (이 배당보다 높아야 이득). 초록 = 오버/언더 중 더 많이 나온 쪽</div>}
      <div style={label}>{soccer ? '일반승' : '승리팀'}</div>
      <div style={{ display: 'flex', gap: 6 }}>
        {(['home', 'away'] as const).map(side => (
          <button key={side} type="button" style={big(isWin(side))} onClick={() => choose({ kind: 'win', side })}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{shortOf(side)} <span style={{ fontSize: 10, fontWeight: 400, color: 'var(--text-muted)' }}>{sideKo(side)}</span></span>
            {vbTag({ kind: 'win', side })}
          </button>
        ))}
      </div>

      <div style={label}>
        핸디캡 <span style={{ fontWeight: 400 }}>{soccer ? '(좌 = 홈 · 우 = 원정)' : volley ? `(좌 = 홈 · 우 = 원정${est?.src ? ` · ${est.src} 기준 정배 = ${shortOf(favSide)}` : ''})`
          : est ? `(${est.src} 기준 기준점 약 ${est.margin}점 → ${lines[0]}~${lines[lines.length - 1]})` : '(배당 없음 — 기본 기준점)'}</span>
      </div>
      {/* 좌 = 홈, 우 = 원정 (사용자 요청 2026-11-21 — 정배/역배 순이 아니라 홈/원정 순, 마핸·플핸은 각 칸 제목에) */}
      <div style={{ display: 'flex', gap: 6 }}>
        {hCol('home', favSide === 'home' ? '-' : '+')}
        {hCol('away', favSide === 'away' ? '-' : '+')}
      </div>
      {cba && <div style={{ fontSize: 11, marginTop: 6, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
        <b style={{ color: cba.heat ? 'var(--red)' : 'var(--green)' }}>{cba.verdict} · {shortOf(cba.side)}{cba.betLine != null ? ` ${cba.betLine > 0 ? '+' : ''}${cba.betLine}` : ''} · {CBA_STAKE.toLocaleString()}원</b>
        {pick?.kind === 'hcap' && pick.side !== cba.side && <b style={{ color: 'var(--red)' }}> — 룰과 반대쪽을 골랐습니다</b>}
        <div>{cba.why}{cba.lineNow != null ? ` · ${cba.lineSrc} 지금 홈 ${cba.lineNow > 0 ? '+' : ''}${cba.lineNow}` : ' · 기준점 아직 없음'}</div>
      </div>}
      {kr?.tier && krNow?.tier && (() => {
        const txt = (r: { side: 'home' | 'away'; betLine: number }) => `${shortOf(r.side)} ${r.betLine > 0 ? '+' : ''}${r.betLine}`
        const moved = krNow.bucket !== kr.bucket
        return <div style={{ fontSize: 11, marginTop: 6, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
          {krHit && pick?.kind === 'win' ? <b style={{ color: 'var(--green)' }}>정배 일반승 · {KR_WIN_STAKE.toLocaleString()}원</b> : krHit ? <b style={{ color: 'var(--green)' }}>기준점 {krNow.bucket} · {KR_TIER_KO[krNow.tier]}{krNow.tier === 'X' ? '' : ' 티어'} · {krStake(krNow)!.toLocaleString()}원</b>
            : <b style={{ color: 'var(--red)' }}>룰과 다른 선택 — 기준점 {krNow.bucket}이면 {txt(krNow)} ({KR_TIER_KO[krNow.tier]} · {krStake(krNow)!.toLocaleString()}원)</b>}
          <div>{kr.src} 지금 홈 {kr.lineNow > 0 ? '+' : ''}{kr.lineNow} → {kr.win ? `${shortOf(kr.side)} 승 (${kr.winOver!.toFixed(2)}↑, 아니면 ${txt({ side: kr.hSide, betLine: kr.betLine })})` : `${txt({ side: kr.hSide, betLine: kr.betLine })} · ${KR_TIER_KO[kr.tier]}`}{moved ? ' (고른 기준점과 다름)' : ''}</div>
        </div>
      })()}

      {soccer && <>
        <div style={label}>언오버</div>
        {/* 2.5 언더 (2026-12-20 사용자 요청 — 언오버 과한 흐름 반대 추천용) */}
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" style={{ ...chip(pick?.kind === 'ou25' && pick.ou !== 'under'), flex: 1, padding: '7px 0' }} onClick={() => choose({ kind: 'ou25' })}>2.5 오버</button>
          <button type="button" style={{ ...chip(pick?.kind === 'ou25' && pick.ou === 'under'), flex: 1, padding: '7px 0' }} onClick={() => choose({ kind: 'ou25', ou: 'under' })}>2.5 언더</button>
        </div>
      </>}

      {!soccer && !volley && <>
        <div style={label}>언오버 <span style={{ fontWeight: 400 }}>{totalLn ? `(${totalLn.src} 총점 기준점 ${totalLn.line} 근처)` : '(총점 기준점 없음)'}</span></div>
        {pinTot && <div style={{ marginBottom: 6, fontSize: 11, color: 'var(--text-secondary)' }}>
          <div>{pinTot.source === 'bet365' ? 'Bet365' : '피나클'} 지금 <b style={{ fontSize: 15, color: 'var(--gold)', fontFamily: 'var(--font-num)' }}>{pinTot.line}</b> · 오버 {pinTot.home_odds?.toFixed(2) ?? '–'} / 언더 {pinTot.away_odds?.toFixed(2) ?? '–'} <span style={{ color: 'var(--text-muted)' }}>({dayjs(pinTot.fetched_at).format('HH:mm')} 변동)</span></div>
          {OU_REC && <div style={{ color: 'var(--text-muted)' }}>사이트가 더 작으면 오버 · 더 크면 언더 · 같으면 오픈 대비 움직인 쪽</div>}
        </div>}
        {OU_REC && (pinTot || ouRc) && <div style={{ marginBottom: 6, fontSize: 11, color: ouRc ? 'var(--green)' : 'var(--text-muted)', fontWeight: ouRc ? 700 : 400 }}>{ouRc ? `${ouRc.side === 'over' ? '오버' : '언더'} ${'★'.repeat(ouRc.stars)}${OU_STAKE[ouRc.stars] ? ` ${OU_STAKE[ouRc.stars].toLocaleString()}원` : ''} — ${ouRc.why}` : '추천 없음 (오픈 대비 0.2점 미만이거나 4.5점 넘게 움직임)'}</div>}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {ouLines.map(l => (
            <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 52, flexShrink: 0, fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-num)', textAlign: 'center', color: l === ouCenter ? 'var(--gold)' : undefined }}>{l}</span>
              <button type="button" style={{ ...chip(isT(l, 'over')), flex: 1, padding: '5px 0' }} onClick={() => choose({ kind: 'total', line: l, ou: 'over' })}>오버</button>
              <button type="button" style={{ ...chip(isT(l, 'under')), flex: 1, padding: '5px 0' }} onClick={() => choose({ kind: 'total', line: l, ou: 'under' })}>언더</button>
            </div>
          ))}
        </div>
      </>}

      {volley && <>
        <div style={label}>세트 수</div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" style={{ ...chip(isSets('over')), flex: 1, padding: '7px 0' }} onClick={() => choose({ kind: 'sets', ou: 'over' })}>
            3.5 세트 오버{vbTag({ kind: 'sets', ou: 'over' })}
          </button>
          <button type="button" style={{ ...chip(isSets('under')), flex: 1, padding: '7px 0' }} onClick={() => choose({ kind: 'sets', ou: 'under' })}>
            4.5 세트 언더{vbTag({ kind: 'sets', ou: 'under' })}
          </button>
        </div>
        {vbDist && <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>
          정배 {vbFav!.toFixed(2)} · 과거 5시즌 {vbDist.n}경기 곡선 — 3세트 {vbPct(vbDist.p3)} · 4세트 {vbPct(vbDist.p4)} · 5세트 {vbPct(vbDist.p5)}
        </div>}
        <div style={label}>총득점 언오버 <span style={{ fontWeight: 400 }}>{vbLine ? `(Bet365 기준점 ${vbLine.line} · 오버 ${vbLine.over.toFixed(2)} / 언더 ${vbLine.under.toFixed(2)})` : vbPts ? `(추정 — Bet365에 아직 없음 · 정배 ${vbFav!.toFixed(2)} 기준 예상 기준점 ${vbPts.line})` : '(배당 없음 — 기본 목록)'}</span></div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {ouLines.map(l => (
            <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 44, flexShrink: 0, fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-num)', textAlign: 'center', color: l === ouCenter ? 'var(--gold)' : undefined }}>{l}</span>
              {ouBtn({ kind: 'total', line: l, ou: 'over' }, isT(l, 'over'))}
              {ouBtn({ kind: 'total', line: l, ou: 'under' }, isT(l, 'under'))}
            </div>
          ))}
        </div>
        <div style={label}>1세트 득점 언오버</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          {VOLLEY_SET1.map(l => (
            <div key={l} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 52, flexShrink: 0, fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-num)', textAlign: 'center' }}>{l}</span>
              {ouBtn({ kind: 'set1', line: l, ou: 'over' }, isS1(l, 'over'))}
              {ouBtn({ kind: 'set1', line: l, ou: 'under' }, isS1(l, 'under'))}
            </div>
          ))}
        </div>
      </>}

      <div style={label}>사이트</div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {orderedSites.map(s => (
          <button key={s.id} type="button" style={{ ...chip(siteId === s.id), opacity: s.active || siteId === s.id ? 1 : 0.6 }} onClick={() => { setSiteId(s.id); setTimeout(() => oddsRef.current?.focus(), 0) }}>
            {s.name}{s.currency === 'usd' ? ' $' : ''}
          </button>
        ))}
      </div>
      {site && <SiteRolling site={site} />}

      <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
        <div style={{ flex: 1 }}>
          <div style={{ ...label, marginTop: 0 }}>배당 (사이트 배당 입력)</div>
          <input ref={oddsRef} className="form-input" placeholder="배당 (185=1.85)" value={oddsRaw} inputMode="decimal"
            onChange={e => { const c = e.target.value.replace(/[^0-9.]/g, ''); setOddsRaw(/^\d{3}$/.test(c) ? (Number(c) / 100).toFixed(2) : c) }}
            onKeyDown={e => { if (e.key === 'Enter') submit() }} />
          {(() => {
            const sm = socMin(pick)
            if (vbHc) return <div style={{ fontSize: 11, marginTop: 3, color: 'var(--text-secondary)' }}>
              사이트 최소 배당 <b style={{ color: 'var(--gold)' }}>{vbHc.min.toFixed(2)}</b> · 과거 적중 {vbHc.hit}%
              {odds > 0 && <b style={{ marginLeft: 6, color: odds >= vbHc.min - 1e-9 ? 'var(--green)' : 'var(--red)' }}>{odds >= vbHc.min - 1e-9 ? '갈 만함' : '미달 — 패스'}</b>}</div>
            if (sm != null) return <div style={{ fontSize: 11, marginTop: 3, color: 'var(--text-secondary)' }}>
              사이트 최소 배당 <b style={{ color: 'var(--gold)' }}>{sm.toFixed(2)}</b>
              {odds > 0 && <b style={{ marginLeft: 6, color: odds >= sm - 1e-9 ? 'var(--green)' : 'var(--red)' }}>{odds >= sm - 1e-9 ? '갈 만함' : '미달 — 패스'}</b>}</div>
            // KBL·WKBL 핸디 vs 승 (2026-12-25 사용자 요청)
            if (krCmp && pick) {
              const ln = `${krCmp.line > 0 ? '+' : ''}${krCmp.line}`, better = pick.kind === 'win' && odds > 1 ? odds >= krCmp.win - 1e-9 : null
              return <div style={{ fontSize: 11, marginTop: 3, color: 'var(--text-secondary)' }}>
                {shortOf(favSide)} 승 배당이 <b style={{ color: 'var(--gold)' }}>{krCmp.win.toFixed(2)}</b> 이상이면 승이 나음
                <span style={{ color: 'var(--text-muted)' }}> ({krCmp.side === favSide ? '' : `${shortOf(krCmp.side)} `}{ln} 핸디 {krCmp.hOdds.toFixed(2)}{krCmp.typed ? '' : ' 가정'})</span>
                {better != null && <b style={{ marginLeft: 6, color: better ? 'var(--green)' : 'var(--red)' }}>{better ? '승이 나음' : `${shortOf(krCmp.side)} ${ln} 핸디가 나음`}</b>}</div>
            }
            // 배구: 고른 옵션의 과거 곡선 확률 → 본전 배당, 넣은 배당의 기대수익 (2026-12-25 사용자 요청)
            const p = vbP(pick)
            if (p == null) return null
            const ev = (p * odds - 1) * 100
            return <div style={{ fontSize: 11, marginTop: 3, color: 'var(--text-secondary)' }}>과거 곡선 {vbPct(p)} · 본전 <b style={{ color: 'var(--gold)' }}>{(1 / p).toFixed(2)}</b>
              {odds > 0 && <b style={{ marginLeft: 6, color: ev >= 0 ? 'var(--green)' : ev >= -5 ? 'var(--gold)' : 'var(--red)' }}>기대 {ev >= 0 ? '+' : ''}{ev.toFixed(1)}%</b>}</div>
          })()}
        </div>
        <div style={{ flex: 1 }}>
          <div style={{ ...label, marginTop: 0 }}>금액{isusd ? ' ($)' : ' (원)'}</div>
          <input className="form-input" value={fmt(amount)} inputMode="numeric" onChange={e => { amtFresh.current = false; setAmount(e.target.value.replace(/[^0-9.]/g, '')) }}
            onKeyDown={e => { if (e.key === 'Enter') submit() }} />
          <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
            {HOT.map(v => <button key={v} type="button" onClick={() => addAmount(v)} style={{ ...chip(false), flex: 1, padding: '4px 0', fontFamily: 'var(--font-num)' }}>+{v.toLocaleString()}</button>)}
            <button type="button" onClick={() => setAmount('')} title="금액 지우기" style={{ ...chip(false), padding: '4px 8px' }}>C</button>
          </div>
        </div>
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-secondary)', marginTop: 8, cursor: 'pointer' }}>
        <input type="checkbox" checked={isLive} onChange={e => setIsLive(e.target.checked)} /> 라이브
      </label>

      <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 'var(--radius-sm)', border: '1px dashed var(--border)', fontSize: 12 }}>
        <span style={{ color: 'var(--text-muted)', fontSize: 10, marginRight: 6 }}>저장될 내용</span>
        <b>{content || '—'}</b>{odds > 0 && <span style={{ color: 'var(--gold)', marginLeft: 6 }}>@{odds.toFixed(2)}</span>}
      </div>

      <button type="button" className="btn btn-primary" disabled={!ready} onClick={submit}
        style={{ width: '100%', marginTop: 8, padding: '9px 0', fontWeight: 700, opacity: ready ? 1 : 0.5, display: 'flex', justifyContent: 'center' }}>
        {busy ? '등록 중…' : !pick ? (volley ? '베팅옵션을 고르세요' : '승리팀·핸디캡·언오버를 고르세요') : !site ? '사이트를 고르세요' : !odds ? '배당을 넣으세요' : `${site.name}에 등록`}
      </button>
      {done && <div style={{ fontSize: 11, color: 'var(--green)', marginTop: 6 }}>✓ {done}</div>}
    </div>
  )
}
