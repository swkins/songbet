import { useEffect, useState, useRef, useMemo, lazy, Suspense, Fragment, type CSSProperties } from 'react'
import { supabase, fetchAllRows } from '../lib/supabase'
import { logAction } from '../lib/logger'
import type { Bet, Site, Sport, Market, BetResult, GameRolling } from '../types'
import { inferBaseballLeague, inferSoccerLeague, inferLeagueByKeyword, buildLeagueCandidates, suggestLeagueCandidates, koCompare, type LeagueOverride, type LeagueCandidate } from '../lib/league'
import { buildTeamCandidates, suggestTeamCandidates, getEsportsLeague, type TeamCandidate, type BetLite } from '../lib/teamInsight'
import { applyNumericTemplate, extractNumericTemplateValue, extractNumericTemplateValueFromText } from '../lib/betOptions'
import { sportGlyph } from '../components/SportIcons'
import MiningWidget from '../components/MiningWidget'
import DailyPnLWidget from '../components/DailyPnLWidget'
// 베팅분석은 과거 경기 데이터가 커서 처음 고를 때만 따로 불러온다
const BetAnalysisPanel = lazy(() => import('../components/BetAnalysisPanel'))
// 베팅분석은 대시보드에서 숨기고 상단 '베팅분석' 버튼(새 창)으로만 연다 (사용자 요청) — 대시보드에 다시 넣으려면 true
const ANALYSIS_IN_DASHBOARD = false
import RulebookNotes from './RulebookNotes'
import BetModePanel, { type BetTarget } from '../components/BetModePanel'
import type { LayoutMode } from '../App'
import { loadSchedules, upcomingForBet, leagueNameCompare, type BetPickGame } from '../lib/gameSchedule'
import dayjs from 'dayjs'
import isoWeek from 'dayjs/plugin/isoWeek'
dayjs.extend(isoWeek)
import {
  Plus, Trash2, Check, X,
  RotateCcw, Settings, Flame, BookOpen,
  CheckCircle, XCircle, Ban, MinusCircle, Gift, GripVertical, DollarSign,
  TrendingUp, TrendingDown, ArrowDownToLine, LogOut, Pencil,
  ClipboardPaste, ChevronUp, ChevronDown, Star, Ellipsis, ArrowLeftRight,
} from 'lucide-react'

// 리그 관리 시스템(팀 자동완성·리그 자동인식·리그 관리 모달) — 데이터/로직은 유지하되 화면에는 표출하지 않음
const SHOW_LEAGUE_UI = false

const SPORTS: { value: Sport; label: string }[] = [
  { value: 'soccer',     label: '축구'   },
  { value: 'baseball',   label: '야구'   },
  { value: 'basketball', label: '농구'   },
  { value: 'volleyball', label: '배구'   },
  { value: 'esports',    label: 'LOL'    },
  { value: 'other',      label: '기타'   },
]

const SPORT_SHORT: Record<string, string> = {
  soccer: '⚽', baseball: '⚾', basketball: '🏀',
  volleyball: '🏐', hockey: '🏒', esports: '🎮', other: '📋', casino: '🎰',
}

/* ── 다폴 진행중 개별 leg "적중" 임시 체크 상태를 새로고침해도 유지하기 위한 로컬 저장 ── */
const PARLAY_LEG_CHECK_KEY = 'songbet_parlay_leg_checks'
function loadParlayLegChecks(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(PARLAY_LEG_CHECK_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch { return {} }
}
function persistParlayLegChecks(v: Record<string, boolean>) {
  try { localStorage.setItem(PARLAY_LEG_CHECK_KEY, JSON.stringify(v)) } catch { /* noop */ }
}

/* ── 종목 선택 버튼 그룹 (드롭다운 대신 항상 노출되는 버튼) ── */
function SportButtonGroup({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
      {SPORTS.filter(s => s.value !== 'other').map(s => {
        const active = value === s.value
        return (
          <button key={s.value} type="button" onClick={() => onChange(s.value)}
            style={{
              padding: '6px 9px', borderRadius: 'var(--radius-sm)', fontSize: 11, fontWeight: 700,
              fontFamily: 'var(--font-body)', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
              border: `1px solid ${active ? 'var(--gold-border)' : 'var(--border)'}`,
              background: active ? 'var(--gold-bg)' : 'var(--bg-elevated)',
              color: active ? 'var(--gold)' : 'var(--text-secondary)',
              transition: 'all 0.15s',
            }}>
            <span style={{ fontSize: 17, lineHeight: 1 }}>{sportGlyph(s.value) ?? SPORT_SHORT[s.value]}</span>{s.label}
          </button>
        )
      })}
    </div>
  )
}


/* ── 축구 경기 선택 + 마켓(승/무/승, 핸디캡, 오버언더) 선택 UI ── */

function parseOdds(raw: string): number {
  const n = Number(raw.trim())
  if (isNaN(n) || n <= 0) return 0
  if (Number.isInteger(n) && n >= 100) return n / 100
  return n
}

// 경기 내용(팀 이름)으로부터 리그를 유추 — 통계 페이지에서 쌓인 팀→리그 매핑을 그대로 사용
function suggestLeague(sport: string, content: string, baseballOverrides: LeagueOverride[], soccerOverrides: LeagueOverride[], allBetsHistory: BetLite[] = [], basketballOverrides: LeagueOverride[] = [], volleyballOverrides: LeagueOverride[] = []): string {
  if (!content.trim()) return ''
  if (sport === 'baseball') return inferBaseballLeague(content, baseballOverrides) ?? ''
  if (sport === 'soccer') return inferSoccerLeague(content, soccerOverrides) ?? ''
  if (sport === 'basketball') return inferLeagueByKeyword(content, basketballOverrides) ?? ''
  if (sport === 'volleyball') return inferLeagueByKeyword(content, volleyballOverrides) ?? ''
  if (sport === 'esports') return getEsportsLeague(content, allBetsHistory)
  return ''
}

/* ── 경기 내용 입력창: 팀 이름 자동완성(제거됨) + 빈칸 클릭 시 "베팅관리"에서 체크한 빠른 선택 목록 ── */
function TeamContentInput({ value, onChange, candidates, allBets: _allBets, placeholder, inputRef, autoFocus, onEnter, quickPicks, teams, onPickTeam, multiTeam, currentSport, games, onPickGame }: {
  value: string; onChange: (v: string) => void
  candidates: TeamCandidate[]; allBets: BetLite[]
  placeholder: string
  inputRef?: React.RefObject<HTMLInputElement>
  autoFocus?: boolean
  onEnter?: () => void
  quickPicks?: string[]
  // 리그 관리에서 등록한 팀(모든 종목 공용) — 한 글자만 입력해도 포함하는 팀을 리그와 함께 추천하고, 고르면 onPickTeam으로 리그·종목까지 넘긴다
  teams?: { league: string; name: string; sport?: string }[]
  onPickTeam?: (name: string, league: string, sport?: string) => void
  // 지금 고른 종목 — 이 종목 팀을 먼저 보여주고, 다른 종목 팀은 종목 표시를 붙인다
  currentSport?: string
  // 팀 이름을 쓰고 스페이스 두 번(→ " vs " 자동) 또는 쉼표(,) 뒤에 한 글자만 더 쓰면 상대팀을 추천, 고르면 "팀A vs 팀B"로 채운다 (경기 자체 옵션 베팅용)
  multiTeam?: boolean
  // 경기 일정(끝나지 않은 경기) — 칸을 누르면 목록이 뜨고, 홈/원정/경기를 누르면 그 팀(또는 "A vs B")으로 채운다.
  // 글자를 쓰면 그 글자가 들어간 팀의 경기만. onPickGame이 있으면 종목·리그·홈원정까지 넘긴다.
  games?: BetPickGame[]
  onPickGame?: (g: BetPickGame, which: 'home' | 'away' | 'both') => void
}) {
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(-1)
  const localRef = useRef<HTMLInputElement>(null)
  const ref = inputRef ?? localRef
  // 자동완성 제거 (요청에 따라 순수 자유입력만 지원) — candidates는 더 이상 사용하지 않는다
  void candidates
  // 빠른 선택 목록은 포커스만 줘도 뜨지 않고, 더블클릭하거나 글자를 입력했을 때만 보여준다.
  // 글자를 입력한 상태면 그 글자가 포함된 항목만 걸러서 보여준다.
  // multiTeam이면 쉼표(또는 이미 들어간 " vs ") 뒤의 글자만 검색어로 쓰고, 고를 때 "첫팀 vs "를 앞에 붙인다
  let teamPrefix = ''
  let q = value.trim().toLowerCase()
  if (multiTeam) {
    const vsIdx = value.toLowerCase().lastIndexOf(' vs ')
    const commaIdx = value.indexOf(',')
    if (vsIdx >= 0) { teamPrefix = value.slice(0, vsIdx + 4); q = value.slice(vsIdx + 4).trim().toLowerCase() }
    else if (commaIdx >= 0) { teamPrefix = `${value.slice(0, commaIdx).trim()} vs `; q = value.slice(commaIdx + 1).trim().toLowerCase() }
  }
  const teamItems = teams?.length && q
    ? teams.filter(t => t.name.toLowerCase().includes(q))
        .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q))
          || Number(!!currentSport && a.sport !== currentSport) - Number(!!currentSport && b.sport !== currentSport)
          || a.name.localeCompare(b.name, 'ko'))
        .slice(0, 10)
    : []
  const quickItems: string[] = quickPicks?.length
    ? (value.trim() ? quickPicks.filter(q => q.includes(value.trim())) : quickPicks)
    : []
  type Item = { key: string; label: string; league?: string; sport?: string }
  const suggestions: Item[] = [
    ...teamItems.map(t => ({ key: `t:${t.sport ?? ''}:${t.league}:${t.name}`, label: t.name, league: t.league, sport: t.sport })),
    ...quickItems.map(qp => ({ key: `q:${qp}`, label: qp })),
  ]

  const gq = value.trim().toLowerCase()
  const gameItems = (games ?? [])
    .filter(g => !gq || g.home.toLowerCase().includes(gq) || g.away.toLowerCase().includes(gq) || g.league.toLowerCase().includes(gq))
    .sort((a, b) => Number(!!currentSport && a.sport !== currentSport) - Number(!!currentSport && b.sport !== currentSport) || a.start.localeCompare(b.start))
  function pickGame(g: BetPickGame, which: 'home' | 'away' | 'both') {
    onChange(which === 'both' ? `${g.home} vs ${g.away}` : which === 'home' ? g.home : g.away)
    onPickGame?.(g, which)
    setOpen(false); setHi(-1)
  }

  function pick(item: Item) {
    onChange(teamPrefix && item.league !== undefined ? teamPrefix + item.label : item.label)
    if (item.league !== undefined && !teamPrefix) onPickTeam?.(item.label, item.league, item.sport)
    setOpen(false); setHi(-1)
  }

  return (
    <div style={{ position: 'relative' }}>
      <input ref={ref} className="form-input inline-bet-input" placeholder={placeholder} value={value}
        autoFocus={autoFocus}
        onChange={e => { onChange(multiTeam ? autoVs(value, e.target.value) : e.target.value); setOpen(true); setHi(-1) }}
        onDoubleClick={() => setOpen(true)}
        onClick={() => { if (games?.length) setOpen(true) }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={e => {
          if (open && suggestions.length > 0) {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi(p => Math.min(p + 1, suggestions.length - 1)); return }
            if (e.key === 'ArrowUp') { e.preventDefault(); setHi(p => Math.max(p - 1, 0)); return }
            if (e.key === 'Enter' && hi >= 0) { e.preventDefault(); pick(suggestions[hi]); return }
            if (e.key === 'Escape') { setOpen(false); setHi(-1); return }
          }
          if (e.key === 'Enter') onEnter?.()
        }} />
      {open && (suggestions.length > 0 || gameItems.length > 0) && (
        <div style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 30, marginTop: 2, background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 6, maxHeight: gameItems.length ? 300 : 170, overflowY: 'auto', boxShadow: '0 4px 12px rgba(0,0,0,0.3)', minWidth: gameItems.length ? 300 : undefined }}>
          {gameItems.length > 0 && <GamePickList games={gameItems} currentSport={currentSport} onPick={pickGame} />}
          {suggestions.map((s, i) => (
            <div key={s.key} onMouseDown={() => pick(s)} onMouseEnter={() => setHi(i)}
              style={{ padding: '6px 9px', fontSize: 11, cursor: 'pointer', fontWeight: i === hi ? 700 : 500, display: 'flex', justifyContent: 'space-between', gap: 8,
                background: i === hi ? 'var(--gold-bg)' : 'transparent', color: i === hi ? 'var(--gold)' : 'var(--text-primary)' }}>
              <span>{s.label}</span>
              {(s.league || (s.sport && s.sport !== currentSport)) && <span style={{ fontSize: 9, color: 'var(--text-muted)', fontWeight: 600, flexShrink: 0 }}>{s.sport && s.sport !== currentSport ? `${SPORT_SHORT[s.sport] ?? ''} ${SPORTS.find(x => x.value === s.sport)?.label ?? s.sport} · ` : ''}{s.league}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** 베팅추가 팀 이름 칸 드롭다운의 경기 일정 목록 — 경기마다 [홈 팀] vs [원정 팀] [경기] 버튼 */
function GamePickList({ games, currentSport, onPick }: { games: BetPickGame[]; currentSport?: string; onPick: (g: BetPickGame, which: 'home' | 'away' | 'both') => void }) {
  const today = dayjs().format('YYYY-MM-DD')
  const chip = (label: string, sub: string, onDown: () => void, grow = true): React.ReactNode => (
    <button type="button" onMouseDown={e => { e.preventDefault(); onDown() }} style={{
      flex: grow ? 1 : 'none', minWidth: 0, padding: '4px 6px', borderRadius: 4, cursor: 'pointer', fontFamily: 'var(--font-body)',
      border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontSize: 11, fontWeight: 700,
      display: 'flex', alignItems: 'center', gap: 4, overflow: 'hidden',
    }}
      onMouseEnter={e => { e.currentTarget.style.borderColor = 'var(--gold-border)'; e.currentTarget.style.color = 'var(--gold)' }}
      onMouseLeave={e => { e.currentTarget.style.borderColor = 'var(--border)'; e.currentTarget.style.color = 'var(--text-primary)' }}>
      {sub && <span style={{ fontSize: 9, fontWeight: 600, color: 'var(--text-muted)', flexShrink: 0 }}>{sub}</span>}
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label}</span>
    </button>
  )
  return (
    <div style={{ borderBottom: '1px solid var(--border)' }}>
      <div style={{ padding: '5px 9px 2px', fontSize: 9, fontWeight: 700, color: 'var(--text-muted)' }}>경기 일정 (종료 제외) — 팀을 누르면 홈/원정까지 채움</div>
      {games.map(g => {
        const d = dayjs(g.start)
        return (
          <div key={g.id} style={{ padding: '4px 8px 6px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 9, marginBottom: 3 }}>
              <span style={{ fontWeight: 700, color: g.state === 'live' ? 'var(--gold)' : 'var(--text-secondary)' }}>
                {d.format('YYYY-MM-DD') === today ? '' : `${d.format('M/D')} `}{d.format('HH:mm')}
              </span>
              <span style={{ color: 'var(--text-muted)' }}>{g.sport !== currentSport ? `${SPORT_SHORT[g.sport] ?? ''} ` : ''}{g.league}</span>
              {g.state === 'live' && <span style={{ marginLeft: 'auto', color: 'var(--gold)', fontWeight: 700 }}>● 경기중</span>}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              {chip(g.home, '홈', () => onPick(g, 'home'))}
              <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>vs</span>
              {chip(g.away, '원정', () => onPick(g, 'away'))}
              {chip('경기', '', () => onPick(g, 'both'), false)}
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** 팀 이름 칸(multiTeam): 첫 팀 뒤에 스페이스를 두 번 누르면 "팀A vs "로 바꿔 바로 다음 팀을 쓰게 한다.
 *  아이폰 키보드는 스페이스 두 번을 ". "로 바꾸므로 그것도 같이 본다. 이미 vs가 있으면 그대로. */
function autoVs(prev: string, next: string): string {
  if (/ vs /i.test(next) || !next.trim()) return next
  if (next.endsWith('  ')) return `${next.trimEnd()} vs `
  if (next.endsWith('. ') && prev.endsWith(' ') && next.length === prev.length + 1) return `${next.slice(0, -2).trimEnd()} vs `
  return next
}
/** 팀 이름 칸: 쉼표로 두 팀을 적으면("A, B") 경기 자체 옵션(2.5 오버 등) 베팅이므로 "A vs B"로 바꿔 저장 */
function joinTeamsVs(text: string): string {
  if (!text.includes(',')) return text.trim()
  const parts = text.split(',').map(t => t.trim()).filter(Boolean)
  return parts.length >= 2 ? parts.join(' vs ') : (parts[0] ?? '')
}
const TEAM_INPUT_PLACEHOLDER = '팀 이름 (두 팀이면 스페이스 두 번 → A vs B)'

// 큰 금액 베팅 기준: 원화 3만원 이상, 달러 20달러 이상
function isBigStake(stake: number, isusd: boolean): boolean {
  return isusd ? stake >= 20 : stake >= 30000
}

// 경기 내용(match)에서 팀 이름 / 홈·원정 / 베팅옵션을 분리해 색으로 구분해 보여주기 위한 파서.
// 구조화된 형식(축구/농구/LOL)에서만 동작하고, 자유입력(야구/배구/기타 등)이거나 패턴이 안 맞으면 null → 그냥 원문 그대로 표시.
type AccentKey = 'red' | 'green' | 'purple' | 'orange' | 'blue' | 'gold'
// optionLabel = 배지에 보여줄 글자, optionText = 저장된 원래 옵션 문구(수정 폼에서 칩 선택 복원용, 수치 입력 옵션만 다름)
interface BetMatchParts { team: string; side?: '홈' | '원정'; boTag?: string; optionLabel: string; optionText?: string; accent: AccentKey }
// 수치 입력 옵션의 배지 글자 — 입력한 수치까지 한 배지 안에 넣는다 ("180.5 언더", "8.5 킬 핸디").
// "시간 오버"처럼 시간 옵션은 "28분 오버"로 보여준다. (통계는 템플릿 이름 그대로 "시간 오버"로 묶음)
function numericOptionDisplay(template: string, value: string): string {
  if (/^시간(\s|$)/.test(template)) return `${value}분 ${template.replace(/^시간\s*/, '')}`.trim()
  return applyNumericTemplate(template, value)
}
// 배지 표시용 — "원정"은 배지가 커지지 않도록 "원" 한 글자로 줄여서 보여준다 (저장된 데이터/파싱 로직에는 영향 없음)
const sideBadgeLabel = (side: '홈' | '원정') => side === '원정' ? '원' : side
function parseBetMatch(sport: string, match: string, knownOptions: string[] = [], numericOptions: string[] = []): BetMatchParts | null {
  const raw = (match ?? '').trim()
  if (!raw) return null
  // 0) 수치 입력 옵션("29 시간 오버", "180.5 언더" 등)은 수치까지 통째로 떼어내서 한 배지로 보여준다
  for (const tpl of [...numericOptions].filter(Boolean).sort((a, b) => b.length - a.length)) {
    const v = extractNumericTemplateValueFromText(tpl, raw)
    if (v === null) continue
    const text = applyNumericTemplate(tpl, v)
    let r = raw.endsWith(' ' + text) ? raw.slice(0, -(text.length + 1)).trimEnd() : raw === text ? '' : raw
    let side: '홈' | '원정' | undefined
    if (r.endsWith(' 홈')) { side = '홈'; r = r.slice(0, -2).trimEnd() }
    else if (r.endsWith(' 원정')) { side = '원정'; r = r.slice(0, -3).trimEnd() }
    let boTag: string | undefined
    let setTag = ''
    if (sport === 'esports') { const sm = r.match(/ (\d+세트)$/); if (sm) { setTag = sm[1] + ' '; r = r.slice(0, -sm[0].length).trimEnd() } }
    if (sport === 'esports' && !side) {
      if (r.endsWith(' BO1')) { boTag = 'BO1'; r = r.slice(0, -4).trimEnd() }
      else if (r.endsWith(' BO3')) { boTag = 'BO3'; r = r.slice(0, -4).trimEnd() }
      else if (r.endsWith(' BO5')) { boTag = 'BO5'; r = r.slice(0, -4).trimEnd() }
    }
    return { team: r || raw, side, boTag, optionLabel: setTag + numericOptionDisplay(tpl, v), optionText: setTag + text, accent: 'purple' }
  }
  // 1) 등록된 베팅옵션 라벨을 뒤에서부터 벗겨낸다 (여러 개 중 가장 긴 것부터 매치해 오탐 최소화).
  //    베팅추가 화면에서 홈/원정·옵션을 고르면 "팀이름 홈 1.5 핸디"처럼 뒤에 그대로 합쳐져 저장되기 때문에,
  //    구조화되지 않은 종목(야구/배구/기타)이나 옵션에 공백이 섞인 라벨도 정확히 알아보려면 이 방식이 필요하다.
  let rest = raw
  let knownOptionLabel: string | undefined
  for (const opt of [...knownOptions].filter(Boolean).sort((a, b) => b.length - a.length)) {
    if (rest === opt) { knownOptionLabel = opt; rest = ''; break }
    if (rest.endsWith(' ' + opt)) { knownOptionLabel = opt; rest = rest.slice(0, -(opt.length + 1)); break }
  }
  // 베팅옵션을 안 고르면 제출 시 "승리"가 자동으로 붙는다 — 그 종목에 "승리" 옵션이 등록 안 돼 있어도 승리로 알아본다
  // (LOL "1세트 승리"도 아래 1b에서 세트 번호가 붙도록 먼저 벗긴다)
  if (!knownOptionLabel && (rest === '승리' || rest.endsWith(' 승리'))) {
    knownOptionLabel = '승리'; rest = rest === '승리' ? '' : rest.slice(0, -3).trimEnd()
  }
  // 1b) LOL 세트 옵션("… BO3 1세트 드래곤 4.5 오버")은 세트 번호까지 옵션 배지에 붙인다
  if (sport === 'esports' && knownOptionLabel) {
    const sm = rest.match(/ (\d+세트)$/)
    if (sm) { knownOptionLabel = `${sm[1]} ${knownOptionLabel}`; rest = rest.slice(0, -sm[0].length).trimEnd() }
  }
  // 2) 홈/원정을 벗겨낸다 (옵션이 없거나 옵션 뒤에 붙었어도 상관없이 남은 문자열 끝에서 찾는다)
  let side: '홈' | '원정' | undefined
  if (rest.endsWith(' 홈')) { side = '홈'; rest = rest.slice(0, -2).trimEnd() }
  else if (rest.endsWith(' 원정')) { side = '원정'; rest = rest.slice(0, -3).trimEnd() }
  else if (rest === '홈') { side = '홈'; rest = '' }
  else if (rest === '원정') { side = '원정'; rest = '' }
  // 2b) LOL(esports)은 베팅추가에서 홈/원정 대신 BO1/BO3/BO5를 고르므로 그 접미어도 벗겨낸다(괄호 없는 새 포맷).
  let boSuffix: string | undefined
  if (sport === 'esports' && !side) {
    if (rest.endsWith(' BO1')) { boSuffix = 'BO1'; rest = rest.slice(0, -4).trimEnd() }
    else if (rest.endsWith(' BO3')) { boSuffix = 'BO3'; rest = rest.slice(0, -4).trimEnd() }
    else if (rest.endsWith(' BO5')) { boSuffix = 'BO5'; rest = rest.slice(0, -4).trimEnd() }
    else if (rest === 'BO1') { boSuffix = 'BO1'; rest = '' }
    else if (rest === 'BO3') { boSuffix = 'BO3'; rest = '' }
    else if (rest === 'BO5') { boSuffix = 'BO5'; rest = '' }
  }


  if (knownOptionLabel) {
    return { team: (rest || raw).trim(), side, boTag: boSuffix, optionLabel: knownOptionLabel, accent: /(^| )승리$/.test(knownOptionLabel) ? 'gold' : 'purple' }
  }

  // 3) 등록된 옵션이 아니면(과거 데이터 등) 기존 종목별 패턴(숫자 핸디캡/BO태그)으로 폴백
  const s = rest || raw
  if (sport === 'soccer') {
    const m = s.match(/^(.+?)(?:\s(홈|원정))?(?:\s(-?\d+(?:\.\d+)?))?$/)
    if (!m) return side ? { team: s, side, optionLabel: '승리', accent: 'gold' } : null
    const [, team, sideFromNum, num] = m
    const finalSide = side ?? (sideFromNum as '홈' | '원정' | undefined)
    if (!num) return { team, side: finalSide, optionLabel: '승리', accent: 'gold' }
    if (num.startsWith('-')) return { team, side: finalSide, optionLabel: `${num} 핸디캡`, accent: 'red' }
    if (num === '0.5') return { team, side: finalSide, optionLabel: `${num} 핸디캡`, accent: 'green' }
    return { team, side: finalSide, optionLabel: `${num} 핸디캡`, accent: 'purple' }
  }
  if (sport === 'basketball') {
    const m = s.match(/^(.+?)(?:\s(홈|원정))?\s(-?\d+(?:\.\d+)?)$/)
    if (!m) return side ? { team: s, side, optionLabel: '승리', accent: 'gold' } : null
    const [, team, sideFromNum, num] = m
    const finalSide = side ?? (sideFromNum as '홈' | '원정' | undefined)
    return { team, side: finalSide, optionLabel: `${num} 핸디캡`, accent: 'blue' }
  }
  if (sport === 'esports') {
    const m = s.match(/^(.+?)(?:\s\[(.+)\])?(?:\s(-?\d+(?:\.\d+)?)(세트오버)?)?\s\((BO\d)\)$/)
    if (m) {
      const [, team, custom, num, setOver, bo] = m
      if (custom) return { team, side, boTag: bo, optionLabel: custom, accent: 'blue' }
      if (!num) return { team, side, boTag: bo, optionLabel: '승리', accent: 'gold' }
      if (setOver) return { team, side, boTag: bo, optionLabel: `${num} 세트오버`, accent: 'orange' }
      return { team, side, boTag: bo, optionLabel: `${num} 핸디`, accent: num.startsWith('-') ? 'red' : 'purple' }
    }
    // 괄호 없는 새 포맷(BO1/BO3/BO5는 위 2b에서 이미 벗겨냄) — 팀 이름만 남았으면 승리, 아니면 원문 그대로
    if (boSuffix || side) return { team: s, side, boTag: boSuffix, optionLabel: '승리', accent: 'gold' }
    return null
  }
  // 야구/배구/기타 — 구조화 패턴은 없지만 홈/원정만은 알아볼 수 있게
  if (side) return { team: s, side, optionLabel: '승리', accent: 'gold' }
  return null
}

// 베팅옵션 칩 한 줄 — 일반 옵션은 눌러서 단일선택(다시 누르면 해제), 세부 수치 입력 옵션은
// 누르면 숫자 입력창이 뜨고 확정하면 "{값} {템플릿}" 형태로 합쳐진 라벨이 선택된다.
// LOL 베팅옵션은 BO1/BO3/BO5별 목록(esports_bo1 / esports_bo3 / esports_bo5)과 세트 세부옵션(esports_set)으로 따로 관리한다.
// 표시·통계용으로는 예전 'esports' 목록과 합쳐서 하나로 본다 ("1세트" 같은 세트 칩 자체는 옵션이 아니라 세부옵션을 여는 버튼이라 제외).
const LOL_OPTION_KEYS = ['esports', 'esports_bo1', 'esports_bo3', 'esports_bo5', 'esports_set']
const isLolSetChip = (label: string) => /^\d+세트$/.test(label)
function mergeLolOptions(map: Record<string, string[]>): Record<string, string[]> {
  const merged = Array.from(new Set(LOL_OPTION_KEYS.flatMap(k => map[k] ?? []))).filter(l => !isLolSetChip(l))
  return { ...map, esports: merged }
}

/* LOL 베팅옵션 칩 — 위 줄은 BO1/BO3/BO5 옵션, "N세트" 칩을 누르면 아래 줄에 세트 세부옵션(드래곤 4.5 오버 등)이 열리고
   세부옵션을 고르면 "1세트 드래곤 4.5 오버"처럼 세트와 합쳐진 라벨이 선택된다.
   세부옵션 맨 앞에는 늘 "승리"가 있고, 세트만 고르고 세부옵션을 안 고르면 "1세트 승리"로 친다. */
function LolOptionChips({ options, numericOptions, setOptions, numericSetOptions, selected, onSelect, onManage, onManageSet, oddsRef }: {
  options: string[]; numericOptions: string[]; setOptions: string[]; numericSetOptions: string[]; selected: string[]
  onSelect: (labels: string[]) => void
  onManage: () => void; onManageSet: () => void
  oddsRef: React.RefObject<HTMLInputElement>
}) {
  const selSet = selected[0]?.match(/^(\d+세트) (.+)$/)
  const [openSet, setOpenSet] = useState<string | null>(selSet?.[1] ?? null)
  const subOptions = ['승리', ...setOptions.filter(o => o !== '승리')]
  return (
    <>
      <BetOptionChips options={options} numericOptions={numericOptions} selected={openSet ? [openSet] : selected}
        onSelect={labels => {
          const l = labels[0]
          if (l && isLolSetChip(l)) { setOpenSet(l); onSelect([`${l} 승리`]) }
          else { setOpenSet(null); onSelect(labels) }
        }}
        onManage={onManage} oddsRef={oddsRef} halfPoint />
      {openSet && (
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: 6, paddingLeft: 8, borderLeft: '2px solid var(--gold-border)' }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--gold)', whiteSpace: 'nowrap', marginTop: 10 }}>{openSet}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <BetOptionChips options={subOptions} numericOptions={numericSetOptions}
              selected={selSet && selSet[1] === openSet ? [selSet[2]] : ['승리']}
              onSelect={labels => onSelect([`${openSet} ${labels[0] ?? '승리'}`])}
              onManage={onManageSet} oddsRef={oddsRef} halfPoint />
          </div>
        </div>
      )}
    </>
  )
}

function BetOptionChips({ options, numericOptions, selected, onSelect, onManage, oddsRef, halfPoint }: {
  options: string[]; numericOptions: string[]; selected: string[]
  // 농구·배구·LOL: 적특 베팅은 안 하므로 정수만 쓰면 .5를 붙인다 (12 → 12.5, 235 언더 → 235.5 언더) — 사용자 요청
  halfPoint?: boolean
  onSelect: (labels: string[]) => void
  onManage: () => void
  oddsRef: React.RefObject<HTMLInputElement>
}) {
  const [editingTemplate, setEditingTemplate] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const numericSet = new Set(numericOptions)

  function commitNumeric(template: string) {
    let v = draft.trim()
    if (halfPoint && /^[+-]?\d+$/.test(v)) v = `${v}.5`
    if (v && /^[+-]?\d+(\.\d+)?$/.test(v)) { onSelect([applyNumericTemplate(template, v)]); oddsRef.current?.focus() }
    setEditingTemplate(null)
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, marginTop: 4 }}>
      {options.map(opt => {
        const isNumeric = numericSet.has(opt)
        const currentValue = isNumeric ? extractNumericTemplateValue(opt, selected[0] ?? '') : null
        const active = isNumeric ? currentValue !== null : selected.includes(opt)

        if (isNumeric && editingTemplate === opt) {
          return (
            <input key={opt} autoFocus value={draft} onChange={e => setDraft(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') commitNumeric(opt); else if (e.key === 'Escape') setEditingTemplate(null) }}
              onBlur={() => commitNumeric(opt)}
              placeholder={opt} inputMode="decimal"
              style={{ width: 84, fontSize: 11, padding: '5px 7px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', fontFamily: 'var(--font-body)' }} />
          )
        }
        return (
          <button key={opt} type="button" onClick={() => {
            if (isNumeric) { setDraft(currentValue ?? ''); setEditingTemplate(opt) }
            else { const wasSelected = selected.includes(opt); onSelect(wasSelected ? [] : [opt]); if (!wasSelected) oddsRef.current?.focus() }
          }} style={{
            padding: '5px 8px', cursor: 'pointer', borderRadius: 'var(--radius-sm)', display: 'inline-flex', alignItems: 'center', gap: 3,
            border: `1px solid ${active ? 'var(--gold-border)' : 'var(--border)'}`,
            background: active ? 'var(--gold-bg)' : 'var(--bg-elevated)',
            color: active ? 'var(--gold)' : 'var(--text-secondary)', fontSize: 11, fontFamily: 'var(--font-body)', fontWeight: 600,
          }}>
            {isNumeric && <span style={{ fontSize: 9 }}>🔢</span>}
            {active && isNumeric ? applyNumericTemplate(opt, currentValue!) : opt}
          </button>
        )
      })}
      <button type="button" onClick={onManage} title="옵션 관리" style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        flexShrink: 0, width: 26, height: 26, padding: 0, borderRadius: 'var(--radius-sm)', cursor: 'pointer',
        border: '1px dashed var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)',
      }}><Settings size={13} /></button>
    </div>
  )
}

// ─── 베팅추가: 리그·홈원정·베팅옵션·배당 조합의 과거 성적 + 추천 베팅금액 ──────────────────
// 저장 시 "팀이름 [홈/원정] [옵션1] [옵션2]..." 형태로 합쳐지는 것과 똑같은 접미어를 만들어
// 과거 베팅 중 같은 종목·리그·배당구간에서 그 접미어로 끝나는 것만 골라 성적을 낸다(팀 이름은 무시).
interface ComboStats { count: number; wins: number; profit: number; stake: number; winRate: number; roi: number }
function comboSuffix(side: string, options: string[]): string {
  return [side, ...options].filter(Boolean).join(' ')
}
// 배당을 0.1 단위 구간으로 묶어서 비교 — 지금 입력 중인 배당과 정확히 같은 숫자가 아니어도
// 같은 구간(예: 1.80~1.89)이면 같은 조건으로 취급한다.
function oddsBucket(odds: number): number {
  return Math.floor(odds * 10 + 1e-6)
}
function computeComboStats(sport: string, league: string, side: string, options: string[], odds: number, allBets: BetLite[]): ComboStats | null {
  const suffix = comboSuffix(side, options)
  if (!suffix || odds <= 0) return null
  const targetBucket = oddsBucket(odds)
  const matched = allBets.filter(b => {
    if (b.sport !== sport || b.result === 'pending') return false
    if (league && (b.league ?? '').trim() !== league) return false
    if (oddsBucket(b.odds) !== targetBucket) return false
    const s = (b.match ?? '').trim()
    return s === suffix || s.endsWith(' ' + suffix)
  })
  if (matched.length === 0) return { count: 0, wins: 0, profit: 0, stake: 0, winRate: 0, roi: 0 }
  const wins = matched.filter(b => b.result === 'win').length
  const profit = matched.reduce((s, b) => s + b.profit, 0)
  const stake = matched.reduce((s, b) => s + b.stake, 0)
  return { count: matched.length, wins, profit, stake, winRate: wins / matched.length * 100, roi: stake > 0 ? profit / stake * 100 : 0 }
}
// 손실권(ROI<=0)이거나 데이터가 없으면 그 구간의 최소(base)금액. 수익권(ROI>0)이면 표본 8건·
// ROI 20%면 만점이 되는 완화된 기준으로 base~max 구간 안에서 1,000원 단위로 단계적으로 올라간다.
function confidenceScore(stats: ComboStats | null): number {
  if (!stats || stats.count === 0 || stats.roi <= 0) return 0
  const sampleScore = Math.max(0, Math.min(1, stats.count / 8))
  const roiScore = Math.max(0, Math.min(1, stats.roi / 20))
  return sampleScore * roiScore
}
interface StakeRange { base: number; max: number }
function recommendStake(stats: ComboStats | null, range: StakeRange): number {
  const steps = Math.round((range.max - range.base) / 1000)
  const amount = range.base + Math.round(confidenceScore(stats) * steps) * 1000
  return Math.min(range.max, amount)
}
// 종목·마켓별로 기본(base)~최대(max) 베팅금액 구간을 다르게 잡는다 — 현재 정해둔 규칙:
// 농구 핸디캡 1만~1.5만 / 축구 0.5 플핸 5천~1만 / 축구 1.5·2.5 플핸은 배당 1.5 이하면 1만~1.5만,
// 1.6부터는 5천~1만 / LOL 3.5 오버는 3만~5만. 그 외 조합은 기본값 5천~1.5만.
function extractOptionLine(label: string): number | null {
  const m = label.match(/-?\d+(?:\.\d+)?/)
  return m ? Math.abs(parseFloat(m[0])) : null
}
function stakeRangeFor(sport: string, options: string[], odds: number): StakeRange {
  if (sport === 'basketball' && options.length > 0) return { base: 10000, max: 15000 }
  if (sport === 'soccer') {
    const lines = options.map(extractOptionLine).filter((n): n is number => n !== null)
    if (lines.includes(0.5)) return { base: 5000, max: 10000 }
    if (lines.includes(1.5) || lines.includes(2.5)) {
      return odds <= 1.5 ? { base: 10000, max: 15000 } : { base: 5000, max: 10000 }
    }
  }
  if (sport === 'esports' && options.some(o => /오버/.test(o) && extractOptionLine(o) === 3.5)) {
    return { base: 30000, max: 50000 }
  }
  return { base: 5000, max: 15000 }
}
function BetOptionHistoryHint({ sport, league, side, options, odds, allBets, onPickStake }: {
  sport: string; league: string; side: string; options: string[]; odds: number; allBets: BetLite[]
  onPickStake: (amount: number) => void
}) {
  const stats = computeComboStats(sport, league, side, options, odds, allBets)
  if (!stats) return null
  const recommended = recommendStake(stats, stakeRangeFor(sport, options, odds))
  const label = [side, ...options].filter(Boolean).join(' · ')
  return (
    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 4, padding: '6px 8px', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', background: 'var(--bg-elevated)' }}>
      <span style={{ fontSize: 9, color: 'var(--text-muted)', flexShrink: 0 }}>{league} · {label} · @{odds.toFixed(2)}</span>
      {stats.count === 0 ? (
        <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>과거 데이터 없음</span>
      ) : (
        <span style={{ fontSize: 10, color: 'var(--text-secondary)' }}>
          {stats.count}건 · 승률 <span style={{ fontWeight: 700, color: stats.winRate >= 50 ? 'var(--green)' : 'var(--red)' }}>{stats.winRate.toFixed(0)}%</span> · ROI <span style={{ fontWeight: 700, color: stats.roi >= 0 ? 'var(--green)' : 'var(--red)' }}>{stats.roi >= 0 ? '+' : ''}{stats.roi.toFixed(1)}%</span>
        </span>
      )}
      <button type="button" onClick={() => onPickStake(recommended)} title="추천 금액을 베팅금액에 적용"
        style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 999, cursor: 'pointer', fontFamily: 'var(--font-body)',
          border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', flexShrink: 0 }}>
        추천 {recommended.toLocaleString()}원
      </button>
    </div>
  )
}

// 결과 처리된 베팅 카드 정중앙에 살짝 기울여 찍는 결과 도장 (적중/실패만, PUSH는 도장 없음)
// 내용 위에 또렷하게 보이도록 진하게 + 반투명 배경을 깔아서 찍는다.
function ResultStamp({ result }: { result: 'win' | 'loss' | 'push' | 'pending' }) {
  if (result !== 'win' && result !== 'loss') return null
  const isWin = result === 'win'
  const c = isWin ? 'var(--green)' : 'var(--red)'
  return (
    <span className="result-stamp" style={{
      position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%) rotate(-12deg)', zIndex: 1,
      border: `3px double ${c}`, outline: `1.5px solid ${c}`, outlineOffset: 2,
      color: c, background: isWin ? 'rgba(0,232,122,0.12)' : 'rgba(255,77,109,0.12)',
      fontWeight: 900, fontSize: 24, padding: '2px 16px', borderRadius: 8,
      opacity: 0.9, letterSpacing: 4, pointerEvents: 'none', whiteSpace: 'nowrap', fontFamily: 'var(--font-body)',
      textShadow: `0 0 6px ${isWin ? 'rgba(0,232,122,0.45)' : 'rgba(255,77,109,0.45)'}`,
    }}>{isWin ? '적중' : '실패'}</span>
  )
}

// 진행중 목록에 1시간 보류 중인 "결과 처리된" 베팅 — 진행중 베팅과 확실히 구분되도록 색 배경 + 내용 흐리게 (CSS: .held-entry)
function heldEntryClass(result: string): string {
  if (result === 'pending') return ''
  return ` held-entry held-${result === 'win' ? 'win' : result === 'loss' ? 'loss' : 'push'}`
}

// 뱃지(pill) 하나 — 배경/테두리/글자색을 같은 색 계열 3종 세트(--X-bg/--X-border/--X)로 통일
function MatchBadge({ label, accent }: { label: string; accent: AccentKey | 'neutral' }) {
  if (accent === 'neutral') {
    return <span style={{ fontSize: 11, fontWeight: 700, flexShrink: 0, padding: '2px 7px', borderRadius: 999, background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-muted)' }}>{label}</span>
  }
  return (
    <span style={{ fontSize: 11, fontWeight: 700, flexShrink: 0, padding: '2px 7px', borderRadius: 999, background: `var(--${accent}-bg)`, border: `1px solid var(--${accent}-border)`, color: `var(--${accent})` }}>{label}</span>
  )
}

// 팀 이름만 (뱃지 없이) — 배당을 같은 줄 우측에 배치하는 상단 줄에서 사용
function BetTeamName({ sport, match, fontSize = 12, teamColor, knownOptions = [], numericOptions = [] }: { sport: string; match: string; fontSize?: number; teamColor?: string; knownOptions?: string[]; numericOptions?: string[] }) {
  const parts = parseBetMatch(sport, match, knownOptions, numericOptions)
  const label = parts ? parts.team : match
  return <span style={{ flex: 1, fontSize, fontWeight: 600, color: teamColor ?? 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{label}</span>
}

// 뱃지 줄 (홈/원정, 베팅옵션, BO태그, 라이브) — 팀 이름 아래 별도 줄에서 사용
function BetBadgeRow({ sport, match, live, knownOptions = [], numericOptions = [] }: { sport: string; match: string; live?: boolean; knownOptions?: string[]; numericOptions?: string[] }) {
  const parts = parseBetMatch(sport, match, knownOptions, numericOptions)
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', minWidth: 0 }}>
      {parts?.side && <MatchBadge label={sideBadgeLabel(parts.side)} accent={parts.side === '홈' ? 'blue' : 'orange'} />}
      {parts?.boTag && <MatchBadge label={parts.boTag} accent="neutral" />}
      {parts && <MatchBadge label={parts.optionLabel} accent={parts.accent} />}
      {live && <MatchBadge label="LIVE" accent="red" />}
    </span>
  )
}

// 진행중 베팅 전용 — 단폴: 팀 이름 + 홈/원정·BO태그(우측)는 한 줄, 베팅옵션은 그 아래 줄, 배당은 또 그 아래(stacked=true, 기본값).
// 두폴(다리별): 한 줄에 다 표시(stacked=false) — 다리 수가 많아 세로로 길어지는 걸 막기 위함.
// 베팅옵션도 홈/원정과 같은 뱃지(알약) 스타일로 표시 — 평문 글씨 대신 통일된 배지 톤을 유지한다.
// "승리"(일반승/moneyline)도 다른 옵션과 똑같이 배지로 표시한다.
// (배당·금액은 이 아래 별도 줄 — BetOddsStakeLine 참고)
function BetMatchLine({ sport, match, fontSize = 13, teamColor, live, stacked = true, knownOptions = [], numericOptions = [] }: { sport: string; match: string; fontSize?: number; teamColor?: string; live?: boolean; stacked?: boolean; knownOptions?: string[]; numericOptions?: string[] }) {
  const parts = parseBetMatch(sport, match, knownOptions, numericOptions)
  const team = parts ? parts.team : match
  const showOption = !!parts
  if (!stacked) {
    return (
      <span style={{ display: 'flex', alignItems: 'center', gap: 5, flex: 1, minWidth: 0 }}>
        <span style={{ fontSize, fontWeight: 700, color: teamColor ?? 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{team}</span>
        {parts?.side && <MatchBadge label={sideBadgeLabel(parts.side)} accent={parts.side === '홈' ? 'blue' : 'orange'} />}
        {showOption && <MatchBadge label={parts.optionLabel} accent={parts.accent} />}
        {parts?.boTag && <MatchBadge label={parts.boTag} accent="neutral" />}
        <span style={{ flex: 1 }} />
        {live && <MatchBadge label="LIVE" accent="red" />}
      </span>
    )
  }
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 3, flex: 1, minWidth: 0 }}>
      <span style={{ display: 'flex', alignItems: 'center', gap: 4, minWidth: 0 }}>
        <span style={{ fontSize, fontWeight: 700, color: teamColor ?? 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{team}</span>
        {parts?.side && <MatchBadge label={sideBadgeLabel(parts.side)} accent={parts.side === '홈' ? 'blue' : 'orange'} />}
        {parts?.boTag && <MatchBadge label={parts.boTag} accent="neutral" />}
        {live && <MatchBadge label="LIVE" accent="red" />}
      </span>
      {showOption && (
        <span style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', minWidth: 0 }}>
          <MatchBadge label={parts.optionLabel} accent={parts.accent} />
        </span>
      )}
    </span>
  )
}

// 진행중 베팅 전용 — 배당은 좌측, 금액은 맨 우측 끝
// mock: 모의베팅은 금액 대신 "모의"만 표시 (만원은 통계에서 손익 낼 때만 쓰는 가정값)
function BetOddsStakeLine({ odds, stake, prefix, suffix, big, mock }: { odds: number; stake: number; prefix: string; suffix: string; big?: boolean; mock?: boolean }) {
  return (
    <span style={{ display: 'flex', alignItems: 'center', gap: 6, width: '100%' }}>
      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 14, fontWeight: 700, color: 'var(--gold)', flexShrink: 0 }}>{odds.toFixed(2)}</span>
      <span style={{ flex: 1 }} />
      <span style={{ display: 'flex', alignItems: 'center', gap: 4, flexShrink: 0, fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--text-secondary)' }}>
        {mock ? <span style={{ color: 'var(--purple)', fontWeight: 800 }}>모의</span> : <>{prefix}{stake.toLocaleString()}{suffix}</>}
        {big && !mock && <Flame size={13} style={{ color: 'var(--gold)', fill: 'var(--gold)', filter: 'drop-shadow(0 0 3px var(--gold))' }} />}
      </span>
    </span>
  )
}

function autoMarket(content: string): { market: Market; pick: string } {
  const s = content.trim()
  if (/오버/i.test(s) || /over/i.test(s)) return { market: 'over', pick: s }
  if (/언더/i.test(s) || /under/i.test(s)) return { market: 'under', pick: s }
  // 팀 이름 등 뒤에 라인 숫자가 붙어 있으면 핸디캡 (부호 +/- 유무는 무관, 예: "수원삼성 1.5", "수원삼성 -1.5").
  // 베팅옵션 칩으로 고른 "1.5 핸디"/"-1.5 핸디캡"/"1.5 H" 같은 라벨도 숫자 뒤에
  // "핸디/핸디캡/플핸/마핸/H" 접미어가 붙어 있을 뿐이므로 함께 인식한다.
  // 팀 이름만 단독으로 있으면(숫자 없음) 승리(moneyline) — "ML" 라벨도 숫자가 없어 자연히 여기 해당.
  if (/[+-]?\d+(\.\d+)?\s*(핸디캡|핸디|플핸|마핸|h)?\s*$/i.test(s)) return { market: 'handicap', pick: s }
  return { market: 'moneyline', pick: s }
}

// 어떤 형태로 복사되어 오든(쉼표/공백/문자 혼합 포함) 숫자만 뽑아내는 헬퍼
// - KRW: 숫자만 남김 ("12,345원" → "12345", "1 234 567" → "1234567")
// - USD: 숫자 + 소수점 1개(최대 소수 2자리)만 남김
function extractAmount(raw: string, isusd: boolean): string {
  if (!isusd) return raw.replace(/[^\d]/g, '')
  let seenDot = false
  let out = ''
  for (const ch of raw) {
    if (ch >= '0' && ch <= '9') out += ch
    else if (ch === '.' && !seenDot) { out += ch; seenDot = true }
  }
  const dotIdx = out.indexOf('.')
  if (dotIdx !== -1 && out.length - dotIdx - 1 > 2) out = out.slice(0, dotIdx + 3)
  return out
}

async function getUsdKrwRate(): Promise<number> {
  const today = dayjs().format('YYYY-MM-DD')
  const { data: cached } = await supabase.from('exchange_rates').select('usd_krw').eq('rate_date', today).single()
  if (cached) return cached.usd_krw
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/USD')
    const json = await res.json()
    const rate = json?.rates?.KRW
    if (rate) { await supabase.from('exchange_rates').upsert({ rate_date: today, usd_krw: rate }); return rate }
  } catch { /* fallback */ }
  const { data: latest } = await supabase.from('exchange_rates').select('usd_krw').order('rate_date', { ascending: false }).limit(1).single()
  return latest?.usd_krw ?? 1350
}


/* ── 입금 모달 ── */
/** 모의베팅은 실제 금액과 무관하게 항상 만원 걸었다고 보고 손익을 낸다 (잔액·롤링엔 반영 안 함) */
const MOCK_STAKE = 10000

/** 사이트의 목표 롤링 금액 — (입금 + 포인트) × 롤링 목표 % (기본 100%, 300%면 30만 입금 시 90만) */
function rollingTargetOf(site: Site): number {
  return ((site.last_deposit ?? 0) + (site.point_deposit ?? 0)) * (site.rolling_pct ?? 100) / 100
}

/** 롤링 진행률(%) — 소수점 한 자리까지 내림. 남은 롤링이 0 이하(롤링한 금액 ≥ 목표)일 때만 100% 이상,
 *  그 전에는 아무리 가까워도 최대 99.9% (예전엔 반올림이라 783원 남아도 100%·롤링완료로 표시되던 문제).
 *  목표를 넘기면 넘긴 만큼 101%·110%처럼 그대로 보인다 (2026-11-24 사용자 요청 — 막대는 100%에서 멈춤) */
function rollingProgress(done: number, target: number): number {
  if (target <= 0) return 0
  if (done >= target) return Math.max(100, Math.floor(done / target * 1000) / 10)
  return Math.min(99.9, Math.floor(done / target * 1000) / 10)
}

function DepositModal({ site, onClose, onDeposit, onPoint }: {
  site: Site; onClose: () => void
  onDeposit: (amount: number) => void; onPoint: (amount: number) => void
}) {
  const [tab, setTab] = useState<'deposit' | 'point'>('deposit')
  const [amount, setAmount] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const isusd = site.currency === 'usd'
  const num = isusd ? parseFloat(amount) : Number(amount.replace(/,/g, ""))
  const isValid = !isNaN(num) && num > 0
  const dep = site.last_deposit ?? 0; const pt = site.point_deposit ?? 0
  const tot = rollingTargetOf(site); const done = site.deposit_bet_done ?? 0
  const rem = Math.max(0, tot - done); const pct = rollingProgress(done, tot)
  const unit = isusd ? '$' : '원'

  // 탭 변경 시 입력 필드에 자동 포커스 + 기존 값 초기화
  useEffect(() => {
    setAmount('')
    inputRef.current?.focus()
  }, [tab])

  // ESC 키로 모달 닫기
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  function handleChange(val: string) {
    // 타이핑/붙여넣기 모두 이 경로를 지나감 — 쉼표·공백·문자가 섞여 들어와도
    // 숫자(및 USD는 소수점)만 자동으로 추출해서 반영 (기존엔 정규식 불일치 시 통째로 무시되어
    // "복사했는데 붙여넣기가 안 되는" 문제가 있었음)
    setAmount(extractAmount(val, isusd))
  }

  async function handlePasteClick() {
    try {
      const text = await navigator.clipboard.readText()
      const extracted = extractAmount(text, isusd)
      if (extracted) setAmount(extracted)
      inputRef.current?.focus()
    } catch {
      alert('클립보드 접근 권한이 없습니다. 브라우저에서 클립보드 읽기 권한을 허용해주세요.')
    }
  }

  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: 360 }}>
        <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <ArrowDownToLine size={16} color="var(--orange)" />
          {site.name} 입금 / 포인트
          {isusd && <span style={{ marginLeft: 6, fontSize: 10, background: 'var(--blue-bg)', color: 'var(--blue)', border: '1px solid var(--blue-border)', borderRadius: 4, padding: '1px 6px', fontWeight: 700 }}>USD</span>}
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', padding: 2, borderRadius: 4 }}><X size={15} /></button>
        </div>
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <button onClick={() => setTab('deposit')} className={tab === 'deposit' ? 'btn btn-primary' : 'btn btn-ghost'} style={{ flex: 1, fontSize: 14, padding: '9px 0', justifyContent: 'center' }}>입금</button>
          <button onClick={() => setTab('point')} className={tab === 'point' ? 'btn btn-primary' : 'btn btn-ghost'} style={{ flex: 1, fontSize: 14, padding: '9px 0', justifyContent: 'center' }}><Gift size={14} /> 포인트</button>
        </div>
        {(dep > 0 || pt > 0) && (
          <div style={{ padding: '10px 12px', background: 'var(--bg-elevated)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', marginBottom: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>입금</span>
                <span style={{ fontFamily: 'var(--font-num)', fontWeight: 700, color: 'var(--text-primary)', fontSize: 15 }}>{isusd ? '$' : ''}{dep.toLocaleString()}{isusd ? '' : '원'}</span>
              </div>
              {pt > 0 && <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>포인트</span>
                <span style={{ fontFamily: 'var(--font-num)', fontWeight: 700, color: 'var(--purple)', fontSize: 15 }}>+{pt.toLocaleString()}P</span>
              </div>}
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 1 }}>
                <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>남은 롤링</span>
                <span style={{ fontFamily: 'var(--font-num)', fontWeight: 700, color: 'var(--gold)', fontSize: 15 }}>{isusd ? '$' : ''}{rem.toLocaleString()}{isusd ? '' : '원'}</span>
              </div>
            </div>
            <div className="deposit-progress-bar"><div className="deposit-progress-fill" style={{ width: `${Math.min(100,pct)}%` }} /></div>
            <div style={{ fontSize: 9, textAlign: 'right', marginTop: 2, color: pct >= 100 ? 'var(--green)' : 'var(--orange)', fontWeight: 700 }}>{pct.toFixed(1)}%</div>
          </div>
        )}

        <div style={{ fontSize: 9, color: 'var(--text-secondary)', marginBottom: 6, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.8px' }}>
          {tab === 'deposit' ? `입금액 (${unit})` : `포인트 추가`}
        </div>
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          <input ref={inputRef} className="form-input" type="text" inputMode="decimal" placeholder={isusd ? '0.00' : '0'} value={isusd ? amount : (num > 0 ? num.toLocaleString() : amount)}
            onChange={e => handleChange(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && isValid) { tab === 'deposit' ? onDeposit(num) : onPoint(num) }}} autoFocus />
          <button type="button" className="btn btn-ghost" title="클립보드에서 숫자 붙여넣기" onClick={handlePasteClick} style={{ flexShrink: 0, padding: '0 10px' }}>
            <ClipboardPaste size={14} />
          </button>
          <button className="btn btn-primary" disabled={!isValid}
            onClick={() => { if (isValid) { tab === 'deposit' ? onDeposit(num) : onPoint(num) }}} style={{ flexShrink: 0 }}>
            <Check size={12} /> {tab === 'deposit' ? '입금' : '추가'}
          </button>
        </div>
        {!isusd && (
          <div style={{ display: 'flex', gap: 6, marginBottom: 12, marginTop: -6 }}>
            {[10000, 50000, 100000].map(hk => (
              <button key={hk} type="button" className="hotkey-btn" onClick={() => {
                const cur = Number(amount.replace(/,/g, '')) || 0
                setAmount(String(cur + hk))
              }}>
                +{hk.toLocaleString()}
              </button>
            ))}
          </div>
        )}

      </div>
    </div>
  )
}

/* ── 출금 모달 (우상단 X, 바깥클릭 비활성화, 하단 취소버튼 제거) ── */
function WithdrawModal({ site, onClose, onWithdraw }: {
  site: Site; onClose: () => void; onWithdraw: (amount: number) => void
}) {
  const [amount, setAmount] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const isusd = site.currency === 'usd'; const unit = isusd ? '$' : '원'
  // USD: 소수점 둘째자리까지, KRW: 정수
  const num = isusd ? parseFloat(amount) : Number(amount.replace(/,/g, ''))
  // 0은 허용 — 실제 출금은 아니지만(돈을 다 잃은 경우) 입금/롤링 등을 초기화하는 용도로 사용
  const isValid = !isNaN(num) && num >= 0
  const isZero = isValid && num === 0
  const totalIn = (site.last_deposit ?? 0) + (site.point_deposit ?? 0)
  const netProfit = isValid ? num - totalIn : null

  // ESC 키로 모달 닫기
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  function handleSubmit() {
    if (!isValid) return
    if (isZero && !confirm('출금 없이 초기화만 진행할까요? (진행중인 베팅은 유지되고 입금/롤링만 초기화됩니다)')) return
    onWithdraw(num)
  }

  function handleChange(val: string) {
    setAmount(extractAmount(val, isusd))
  }

  async function handlePasteClick() {
    try {
      const text = await navigator.clipboard.readText()
      const extracted = extractAmount(text, isusd)
      if (extracted) setAmount(extracted)
      inputRef.current?.focus()
    } catch {
      alert('클립보드 접근 권한이 없습니다. 브라우저에서 클립보드 읽기 권한을 허용해주세요.')
    }
  }

  return (
    /* overlay onClick 없음 → 바깥 클릭해도 닫히지 않음 */
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: 340 }}>
        <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <LogOut size={16} color="var(--cyan)" />
          {site.name} 출금 / 마감
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', padding: 2, borderRadius: 4 }}><X size={15} /></button>
        </div>
        <div style={{ padding: '10px 12px', background: 'var(--bg-elevated)', borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', marginBottom: 14, fontSize: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
            <span style={{ color: 'var(--text-secondary)' }}>총 입금</span>
            <span style={{ fontFamily: 'var(--font-num)', color: 'var(--orange)', fontWeight: 700 }}>{isusd ? '$' : ''}{(site.last_deposit ?? 0).toLocaleString()}{isusd ? '' : '원'}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: 6, borderTop: '1px solid var(--border-light)' }}>
            <span style={{ color: 'var(--text-secondary)' }}>롤링 총액</span>
            <span style={{ fontFamily: 'var(--font-num)', color: 'var(--text-primary)', fontWeight: 700 }}>{isusd ? '$' : ''}{totalIn.toLocaleString()}{isusd ? '' : '원'}</span>
          </div>
        </div>
        <div style={{ fontSize: 9, color: 'var(--text-secondary)', marginBottom: 6, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.8px' }}>출금액 ({unit})</div>
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          <input ref={inputRef} className="form-input" type="text" inputMode="decimal" placeholder={isusd ? '0.00' : '0'}
            value={amount}
            onChange={e => handleChange(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSubmit()} autoFocus />
          <button type="button" className="btn btn-ghost" title="클립보드에서 숫자 붙여넣기" onClick={handlePasteClick} style={{ flexShrink: 0, padding: '0 10px' }}>
            <ClipboardPaste size={14} />
          </button>
          <button className="btn btn-cyan" disabled={!isValid} onClick={handleSubmit} style={{ flexShrink: 0 }}>
            {isZero ? '초기화' : '출금'}
          </button>
        </div>
        {isZero && (
          <div style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', fontSize: 11, marginBottom: 4, background: 'var(--bg-elevated)', border: '1px solid var(--border)', color: 'var(--text-secondary)' }}>
            출금액 0원 — 실제 출금 없이 입금/롤링만 초기화됩니다. (진행중 베팅은 유지)
          </div>
        )}
        {netProfit !== null && !isZero && (
          <div style={{ padding: '8px 12px', borderRadius: 'var(--radius-sm)', fontSize: 12, marginBottom: 4, background: netProfit >= 0 ? 'var(--green-bg)' : 'var(--red-bg)', border: `1px solid ${netProfit >= 0 ? 'var(--green-border)' : 'var(--red-border)'}` }}>
            수익: <span className={netProfit >= 0 ? 'profit-pos' : 'profit-neg'}>{netProfit >= 0 ? '+' : ''}{isusd ? '$' : ''}{netProfit.toLocaleString()}{isusd ? '' : '원'}</span>
          </div>
        )}
      </div>
    </div>
  )
}

/* ── 진행중 베팅 사이트 변경 (2026-11-26 사용자 요청) — 같은 통화 사이트로만 ── */
function MoveSiteModal({ bet, sites, onClose, onMove }: { bet: Bet; sites: Site[]; onClose: () => void; onMove: (toId: string) => void }) {
  const from = sites.find(s => s.id === bet.site_id)
  const cands = sites.filter(s => s.id !== bet.site_id && s.currency === (from?.currency ?? 'krw'))
  const isusd = from?.currency === 'usd'
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 340 }} onClick={e => e.stopPropagation()}>
        <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <ArrowLeftRight size={16} color="var(--gold)" />
          사이트 변경
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', padding: 2, borderRadius: 4 }}><X size={15} /></button>
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 10, lineHeight: 1.5 }}>
          <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{bet.match}</div>
          <div>지금 사이트 <b>{from?.name ?? '–'}</b> · 금액 {isusd ? '$' : ''}{bet.stake.toLocaleString()}{isusd ? '' : '원'}</div>
          <div style={{ fontSize: 11, marginTop: 4 }}>{from?.name ?? '원래 사이트'}: 잔액 +금액 · 남은 롤링 +금액 / 새 사이트: 잔액 −금액 · 남은 롤링 −금액</div>
        </div>
        {cands.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>옮길 수 있는 사이트가 없습니다 (같은 통화 사이트만)</div>}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {cands.map(s => (
            <button key={s.id} className="btn btn-ghost" onClick={() => onMove(s.id)}
              style={{ fontSize: 12, fontWeight: 700, padding: '6px 12px', color: s.active ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{s.name}</button>
          ))}
        </div>
      </div>
    </div>
  )
}

/* ── 사이트 관리 모달 ── */
function DefaultStakeInput({ site, onCommit }: { site: Site; onCommit: (site: Site, val: number) => void }) {
  const isusd = site.currency === 'usd'
  const [val, setVal] = useState(String(site.default_stake ?? 0))
  useEffect(() => { setVal(String(site.default_stake ?? 0)) }, [site.default_stake])

  function commit() {
    const n = isusd ? (Number(val) || 0) : (Number(val.replace(/,/g,'')) || 0)
    if (n !== (site.default_stake ?? 0)) onCommit(site, n)
  }
  return (
    <input
      type="text"
      inputMode={isusd ? 'decimal' : 'numeric'}
      title="기본 베팅 금액 (베팅추가 시 초기값)"
      placeholder={isusd ? '$0' : '0'}
      value={val}
      onChange={e => {
        const v = e.target.value
        if (isusd) {
          if (v === '' || /^\d*\.?\d{0,2}$/.test(v)) setVal(v)
        } else {
          const raw = v.replace(/,/g, '')
          if (raw === '' || /^\d+$/.test(raw)) setVal(raw)
        }
      }}
      onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      style={{ width: 70, padding: '2px 5px', fontSize: 10, fontFamily: 'var(--font-mono)', textAlign: 'right', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--text-primary)', flexShrink: 0 }}
    />
  )
}

function RollingPctInput({ value, onCommit, title }: { value: number; onCommit: (val: number) => void; title?: string }) {
  const [val, setVal] = useState(String(value))
  useEffect(() => { setVal(String(value)) }, [value])
  function commit() {
    const n = Number(val) || 0
    if (n <= 0) { setVal(String(value)); return }
    if (n !== value) onCommit(n)
  }
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }} title={title ?? '롤링 목표 % — 입금(+포인트) 대비 롤링해야 하는 비율'}>
      <input
        type="text" inputMode="numeric" value={val}
        onChange={e => { const v = e.target.value; if (v === '' || /^\d+$/.test(v)) setVal(v) }}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        style={{ width: 40, padding: '2px 5px', fontSize: 10, fontFamily: 'var(--font-mono)', textAlign: 'right', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 4, color: value !== 100 ? 'var(--gold)' : 'var(--text-primary)' }}
      />
      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>%</span>
    </div>
  )
}

function SiteMgrModal({ sites, onClose, onAdd, onDelete, onToggleCurrency, onReorder, onUpdateDefaultStake, onUpdateRollingPct }: {
  sites: Site[]; onClose: () => void
  onAdd: (name: string, currency: 'krw' | 'usd', rollingPct: number) => void
  onUpdateRollingPct: (site: Site, val: number) => void
  onDelete: (id: string) => void
  onToggleCurrency: (site: Site) => void
  onReorder: (from: string, to: string) => void
  onUpdateDefaultStake: (site: Site, val: number) => void
}) {
  const [newName, setNewName] = useState('')
  const [newCurrency, setNewCurrency] = useState<'krw' | 'usd'>('krw')
  // 롤링 목표 % — 기본 100%. 300으로 두고 추가하면 30만 입금 시 목표 롤링이 90만이 된다
  const [newRollingPct, setNewRollingPct] = useState('100')
  const newRollingPctN = Number(newRollingPct) > 0 ? Number(newRollingPct) : 100
  function add() {
    if (!newName.trim()) return
    onAdd(newName.trim(), newCurrency, newRollingPctN)
    setNewName(''); setNewRollingPct('100')
  }
  const dragId = { current: '' }; const overId = { current: '' }

  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: 500 }}>
        <div className="modal-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Settings size={16} color="var(--gold)" /> 사이트 관리</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex' }}><X size={16} /></button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '2px 4px', fontSize: 9, color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px' }}>
            <span style={{ flex: 1 }}>사이트</span>
            <span title="베팅추가 시 초기 베팅 금액 (0 = 기본값)" style={{ width: 70, textAlign: 'right', flexShrink: 0 }}>기본금액</span>
            <span title="롤링 목표 % (입금 대비)" style={{ width: 52, textAlign: 'right', flexShrink: 0 }}>롤링목표</span>
            <span style={{ width: 56, textAlign: 'center', flexShrink: 0 }}>통화</span>
            <span style={{ width: 18, flexShrink: 0 }}></span>
          </div>
          {sites.map(s => (
            <div key={s.id} className="site-mgr-row"
              draggable
              onDragStart={() => { dragId.current = s.id }}
              onDragOver={e => { e.preventDefault(); overId.current = s.id }}
              onDrop={() => {
                if (dragId.current && overId.current && dragId.current !== overId.current) onReorder(dragId.current, overId.current)
                dragId.current = ''; overId.current = ''
              }}
              style={{ cursor: 'grab' }}
            >
              <GripVertical size={12} color="var(--text-muted)" style={{ flexShrink: 0 }} />
              <span style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, background: s.active ? 'var(--green)' : 'var(--border)', boxShadow: s.active ? '0 0 5px var(--green)' : 'none' }} />
              <span className="site-mgr-name">{s.name}</span>
              <DefaultStakeInput site={s} onCommit={onUpdateDefaultStake} />
              <RollingPctInput value={s.rolling_pct ?? 100} onCommit={v => onUpdateRollingPct(s, v)} />
              <button onClick={() => onToggleCurrency(s)} title="KRW/USD" style={{ background: s.currency === 'usd' ? 'var(--blue-bg)' : 'var(--bg-elevated)', border: `1px solid ${s.currency === 'usd' ? 'var(--blue-border)' : 'var(--border)'}`, borderRadius: 4, color: s.currency === 'usd' ? 'var(--blue)' : 'var(--text-muted)', cursor: 'pointer', padding: '2px 7px', fontSize: 10, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                {s.currency === 'usd' ? <><DollarSign size={10} /> USD</> : '₩ KRW'}
              </button>
              <button onClick={() => onDelete(s.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--red)', opacity: 0.6, padding: 3, display: 'flex', flexShrink: 0 }}><Trash2 size={12} /></button>
            </div>
          ))}
        </div>
        <div style={{ borderTop: '1px solid var(--border)', paddingTop: 14 }}>
          <div style={{ display: 'flex', gap: 6 }}>
            <input className="form-input" style={{ fontSize: 12 }} placeholder="사이트 이름" value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} autoFocus />
            <div title="롤링 목표 % (기본 100%) — 300%면 30만 입금 시 목표 롤링 90만" style={{ display: 'flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
              <span style={{ fontSize: 10, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>롤링</span>
              <input className="form-input" inputMode="numeric" style={{ fontSize: 12, width: 52, textAlign: 'right', padding: '0 6px' }} value={newRollingPct}
                onChange={e => { const v = e.target.value; if (v === '' || /^\d+$/.test(v)) setNewRollingPct(v) }}
                onKeyDown={e => e.key === 'Enter' && add()} />
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>%</span>
            </div>
            <button onClick={() => setNewCurrency(p => p === 'krw' ? 'usd' : 'krw')} style={{ background: newCurrency === 'usd' ? 'var(--blue-bg)' : 'var(--bg-elevated)', border: `1px solid ${newCurrency === 'usd' ? 'var(--blue-border)' : 'var(--border)'}`, borderRadius: 4, color: newCurrency === 'usd' ? 'var(--blue)' : 'var(--text-muted)', cursor: 'pointer', padding: '0 10px', fontSize: 11, fontWeight: 700, flexShrink: 0 }}>
              {newCurrency === 'usd' ? '$' : '₩'}
            </button>
            <button className="btn btn-primary" onClick={add} style={{ flexShrink: 0 }}><Plus size={12} /> 추가</button>
          </div>
          {newRollingPctN !== 100 && (
            <div style={{ fontSize: 10, color: 'var(--gold)', marginTop: 6 }}>
              롤링 목표 {newRollingPctN}% — 예: 30만 입금 시 목표 롤링 {(300000 * newRollingPctN / 100).toLocaleString()}원
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ── 인라인 베팅 수정폼 ── */
/* ── 공통 인라인 수정폼 스타일 헬퍼 ── */
function EditFormAmountRow({ isusd, amount, setAmount }: { isusd: boolean; amount: string; setAmount: (v: string) => void }) {
  const unit = isusd ? '$' : '원'
  const stakeN = isusd ? (Number(amount) || 0) : (Number(amount.replace(/,/g, '')) || 0)
  const hotkeys = isusd ? [5, 10] : [5000, 10000, 20000]
  // 베팅추가와 동일하게 — 기존 금액이 그대로인 상태에서 처음 누르면 그 금액으로 교체, 그 다음부턴 누적
  const [amountEdited, setAmountEdited] = useState(false)
  return (
    <>
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <input className="form-input inline-bet-input stake-input" type="text" inputMode={isusd ? 'decimal' : 'numeric'} placeholder={`금액 (${unit})`}
          value={isusd ? amount : (stakeN > 0 ? stakeN.toLocaleString() : amount)}
          style={{ flex: 1, MozAppearance: 'textfield' } as React.CSSProperties}
          onChange={e => {
            setAmountEdited(true)
            if (isusd) {
              const v = e.target.value
              if (v === '' || /^\d*\.?\d{0,2}$/.test(v)) setAmount(v)
            } else {
              const r = e.target.value.replace(/,/g, '')
              if (r === '' || /^\d+$/.test(r)) setAmount(r)
            }
          }} />
        <button onClick={() => { setAmount(''); setAmountEdited(false) }} style={{ padding: '0 8px', height: 34, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 10, fontWeight: 700, fontFamily: 'var(--font-body)', whiteSpace: 'nowrap', flexShrink: 0 }}>초기화</button>
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {hotkeys.map(hk => (
          <button key={hk} className="hotkey-btn" onClick={() => {
            if (!amountEdited) {
              setAmount(String(hk))
              setAmountEdited(true)
              return
            }
            const cur = isusd ? (Number(amount) || 0) : (Number(amount.replace(/,/g,'')) || 0)
            setAmount(String(cur + hk))
          }}>
            +{isusd ? `$${hk}` : `${hk.toLocaleString()}`}
          </button>
        ))}
      </div>
    </>
  )
}

/* ── 인라인 단폴 수정폼 ── */
function InlineBetEditForm({ bet, site, onClose, onSave, baseballOverrides, soccerOverrides, basketballOverrides, volleyballOverrides, teamCandidates, allBetsHistory, leagueCandidates, soccerLeagues, baseballLeagues, basketballLeagues, volleyballLeagues, esportsLeagues, soccerFavoriteLeagues, baseballFavoriteLeagues, basketballFavoriteLeagues, volleyballFavoriteLeagues, esportsFavoriteLeagues, onToggleSoccerLeagueFavorite, onToggleBaseballLeagueFavorite, onToggleBasketballLeagueFavorite, onToggleVolleyballLeagueFavorite, onToggleEsportsLeagueFavorite, soccerTeams, baseballTeams, basketballTeams, volleyballTeams, esportsTeams, onAddSoccerLeague, onAddBaseballLeague, onAddBasketballLeague, onAddVolleyballLeague, onAddEsportsLeague, onRenameSoccerLeague, onDeleteSoccerLeague, onRenameBaseballLeague, onDeleteBaseballLeague, onRenameBasketballLeague, onDeleteBasketballLeague, onRenameVolleyballLeague, onDeleteVolleyballLeague, onRenameEsportsLeague, onDeleteEsportsLeague, onAddSoccerTeam, onAddBaseballTeam, onAddBasketballTeam, onAddVolleyballTeam, onAddEsportsTeam, onRenameSoccerTeam, onDeleteSoccerTeam, onRenameBaseballTeam, onDeleteBaseballTeam, onRenameBasketballTeam, onDeleteBasketballTeam, onRenameVolleyballTeam, onDeleteVolleyballTeam, onRenameEsportsTeam, onDeleteEsportsTeam, betOptionsBySport, numericBetOptionsBySport, onAddBetOption, onDeleteBetOption, onEditBetOption, onReorderBetOption, onToggleNumericBetOption }: {
  bet: Bet; site: Site
  onClose: () => void
  onSave: (sport: string, content: string, odds: number, stake: number, isLive: boolean, league: string) => Promise<void>
  baseballOverrides: LeagueOverride[]; soccerOverrides: LeagueOverride[]
  basketballOverrides: LeagueOverride[]; volleyballOverrides: LeagueOverride[]
  teamCandidates: TeamCandidate[]; allBetsHistory: BetLite[]; leagueCandidates: LeagueCandidate[]
  betOptionsBySport: Record<string, string[]>
  numericBetOptionsBySport: Record<string, string[]>
  onAddBetOption: (sport: string, label: string, numeric: boolean) => Promise<void>
  onDeleteBetOption: (sport: string, label: string) => Promise<void>
  onToggleNumericBetOption: (sport: string, label: string) => Promise<void>
  onEditBetOption: (sport: string, oldLabel: string, newLabel: string) => Promise<void>
  onReorderBetOption: (sport: string, fromIndex: number, toIndex: number) => Promise<void>
  soccerLeagues: string[]; baseballLeagues: string[]; basketballLeagues: string[]; volleyballLeagues: string[]; esportsLeagues: string[]
  soccerFavoriteLeagues: string[]; baseballFavoriteLeagues: string[]; basketballFavoriteLeagues: string[]; volleyballFavoriteLeagues: string[]; esportsFavoriteLeagues: string[]
  onToggleSoccerLeagueFavorite: (name: string) => Promise<void>; onToggleBaseballLeagueFavorite: (name: string) => Promise<void>
  onToggleBasketballLeagueFavorite: (name: string) => Promise<void>; onToggleVolleyballLeagueFavorite: (name: string) => Promise<void>; onToggleEsportsLeagueFavorite: (name: string) => Promise<void>
  soccerTeams: { league: string; name: string }[]; baseballTeams: { league: string; name: string }[]; basketballTeams: { league: string; name: string }[]; volleyballTeams: { league: string; name: string }[]; esportsTeams: { league: string; name: string }[]
  onAddSoccerLeague: (name: string) => Promise<void>; onAddBaseballLeague: (name: string) => Promise<void>; onAddBasketballLeague: (name: string) => Promise<void>; onAddVolleyballLeague: (name: string) => Promise<void>; onAddEsportsLeague: (name: string) => Promise<void>
  onRenameSoccerLeague: (oldName: string, newName: string) => Promise<void>; onDeleteSoccerLeague: (name: string) => Promise<void>
  onRenameBaseballLeague: (oldName: string, newName: string) => Promise<void>; onDeleteBaseballLeague: (name: string) => Promise<void>
  onRenameBasketballLeague: (oldName: string, newName: string) => Promise<void>; onDeleteBasketballLeague: (name: string) => Promise<void>
  onRenameVolleyballLeague: (oldName: string, newName: string) => Promise<void>; onDeleteVolleyballLeague: (name: string) => Promise<void>
  onRenameEsportsLeague: (oldName: string, newName: string) => Promise<void>; onDeleteEsportsLeague: (name: string) => Promise<void>
  onAddSoccerTeam: (league: string, name: string) => Promise<void>; onAddBaseballTeam: (league: string, name: string) => Promise<void>; onAddBasketballTeam: (league: string, name: string) => Promise<void>; onAddVolleyballTeam: (league: string, name: string) => Promise<void>; onAddEsportsTeam: (league: string, name: string) => Promise<void>
  onRenameSoccerTeam: (league: string, oldName: string, newName: string) => Promise<void>; onDeleteSoccerTeam: (league: string, name: string) => Promise<void>
  onRenameBaseballTeam: (league: string, oldName: string, newName: string) => Promise<void>; onDeleteBaseballTeam: (league: string, name: string) => Promise<void>
  onRenameBasketballTeam: (league: string, oldName: string, newName: string) => Promise<void>; onDeleteBasketballTeam: (league: string, name: string) => Promise<void>
  onRenameVolleyballTeam: (league: string, oldName: string, newName: string) => Promise<void>; onDeleteVolleyballTeam: (league: string, name: string) => Promise<void>
  onRenameEsportsTeam: (league: string, oldName: string, newName: string) => Promise<void>; onDeleteEsportsTeam: (league: string, name: string) => Promise<void>
}) {
  const isusd = site.currency === 'usd'
  const [sport, setSport]     = useState(bet.sport)
  // 저장된 문구("팀이름 홈 1.5 핸디")에서 팀 이름/홈원정/베팅옵션을 다시 분리해서 채워넣는다 — 베팅추가 폼과 동일한 방식.
  const initialParts = parseBetMatch(bet.sport, bet.match, betOptionsBySport[bet.sport] ?? [], numericBetOptionsBySport[bet.sport] ?? [])
  const [content, setContent] = useState(initialParts ? initialParts.team : bet.match)
  const [side, setSide] = useState<string>(initialParts?.side ?? initialParts?.boTag ?? '')
  const [selectedOptions, setSelectedOptions] = useState<string[]>(initialParts && (initialParts.optionLabel !== '승리' || (betOptionsBySport[bet.sport] ?? []).includes('승리')) ? [initialParts.optionText ?? initialParts.optionLabel] : [])
  const [optionsManagerOpen, setOptionsManagerOpen] = useState(false)
  const [oddsRaw, setOddsRaw] = useState(bet.odds.toFixed(2))
  const [amount, setAmount]   = useState(String(bet.stake))
  const [isLive, setIsLive]   = useState(!!bet.is_live)
  const [submitting, setSubmitting] = useState(false)
  const contentRef = useRef<HTMLInputElement>(null)
  const oddsRef = useRef<HTMLInputElement>(null)
  const oddsV = parseOdds(oddsRaw)
  const betOptions = betOptionsBySport[sport] ?? []
  const numericBetOptions = numericBetOptionsBySport[sport] ?? []
  const stakeN = isusd ? (Number(amount) || 0) : (Number(amount.replace(/,/g, '')) || 0)
  // 종목을 바꾸면(처음 마운트 시 제외) 이전 종목에서 선택했던 옵션/홈원정·BO값은 해제 — 베팅추가 폼과 동일
  const skipFirstSportEffect = useRef(true)
  useEffect(() => {
    if (skipFirstSportEffect.current) { skipFirstSportEffect.current = false; return }
    setSelectedOptions([])
    setSide('')
  }, [sport])

  // 리그 직접 입력 — 베팅추가 폼과 동일한 방식. 기존 리그값을 기본으로 채워넣어, 아무것도 안 건드리면 그대로 저장된다.
  const LEAGUE_NAMES_BY_SPORT: Partial<Record<string, string[]>> = {
    soccer: soccerLeagues, baseball: baseballLeagues, basketball: basketballLeagues, volleyball: volleyballLeagues, esports: esportsLeagues,
  }
  const ADD_LEAGUE_NAME_BY_SPORT: Partial<Record<string, (name: string) => Promise<void>>> = {
    soccer: onAddSoccerLeague, baseball: onAddBaseballLeague, basketball: onAddBasketballLeague, volleyball: onAddVolleyballLeague, esports: onAddEsportsLeague,
  }
  const RENAME_LEAGUE_NAME_BY_SPORT: Partial<Record<string, (oldName: string, newName: string) => Promise<void>>> = {
    soccer: onRenameSoccerLeague, baseball: onRenameBaseballLeague, basketball: onRenameBasketballLeague, volleyball: onRenameVolleyballLeague, esports: onRenameEsportsLeague,
  }
  const DELETE_LEAGUE_NAME_BY_SPORT: Partial<Record<string, (name: string) => Promise<void>>> = {
    soccer: onDeleteSoccerLeague, baseball: onDeleteBaseballLeague, basketball: onDeleteBasketballLeague, volleyball: onDeleteVolleyballLeague, esports: onDeleteEsportsLeague,
  }
  const sportLeagueNames = LEAGUE_NAMES_BY_SPORT[sport]
  const [leagueInput, setLeagueInput] = useState(bet.league ?? '')
  const [leagueSuggestOpen, setLeagueSuggestOpen] = useState(false)
  const [leagueShowAll, setLeagueShowAll] = useState(false)
  const [leagueHighlight, setLeagueHighlight] = useState(-1)
  const [leagueOnlyMgmtOpen, setLeagueOnlyMgmtOpen] = useState(false)
  const trimmedLeagueInput = leagueInput.trim()
  // 빈칸에서 더블클릭하면 등록된 리그 전체를 드롭다운으로 보여준다 (가나다순)
  const leagueInputSuggestions = !sportLeagueNames ? [] : trimmedLeagueInput
    ? sportLeagueNames.filter(lg => lg.toLowerCase().includes(trimmedLeagueInput.toLowerCase()) && lg !== trimmedLeagueInput).slice(0, 8)
    : leagueShowAll ? [...sportLeagueNames].sort(leagueNameCompare) : []
  function onLeagueInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!leagueSuggestOpen || leagueInputSuggestions.length === 0) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setLeagueHighlight(i => Math.min(i + 1, leagueInputSuggestions.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setLeagueHighlight(i => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter' && leagueHighlight >= 0) {
      e.preventDefault()
      setLeagueInput(leagueInputSuggestions[leagueHighlight]); setLeagueSuggestOpen(false); setLeagueHighlight(-1)
    } else if (e.key === 'Escape') { setLeagueSuggestOpen(false); setLeagueHighlight(-1) }
  }

  // 리그 관리에서 리그별로 등록한 팀 — 베팅 내용에 한 글자만 써도 추천, 고르거나 정확히 입력하면 그 팀의 리그를 자동 선택
  // (자동 선택된 리그는 그냥 리그 입력칸 값이라, 챔스처럼 다른 대회면 지우고 다른 리그를 골라도 된다)
  const TEAMS_BY_SPORT: Partial<Record<string, { league: string; name: string }[]>> = {
    soccer: soccerTeams, baseball: baseballTeams, basketball: basketballTeams, volleyball: volleyballTeams, esports: esportsTeams,
  }
  const ADD_TEAM_BY_SPORT: Partial<Record<string, (league: string, name: string) => Promise<void>>> = {
    soccer: onAddSoccerTeam, baseball: onAddBaseballTeam, basketball: onAddBasketballTeam, volleyball: onAddVolleyballTeam, esports: onAddEsportsTeam,
  }
  const DELETE_TEAM_BY_SPORT: Partial<Record<string, (league: string, name: string) => Promise<void>>> = {
    soccer: onDeleteSoccerTeam, baseball: onDeleteBaseballTeam, basketball: onDeleteBasketballTeam, volleyball: onDeleteVolleyballTeam, esports: onDeleteEsportsTeam,
  }
  const RENAME_TEAM_BY_SPORT: Partial<Record<string, (league: string, oldName: string, newName: string) => Promise<void>>> = {
    soccer: onRenameSoccerTeam, baseball: onRenameBaseballTeam, basketball: onRenameBasketballTeam, volleyball: onRenameVolleyballTeam, esports: onRenameEsportsTeam,
  }
  const sportTeams = TEAMS_BY_SPORT[sport] ?? []
  // 팀 이름 추천은 모든 종목 공용 — 다른 종목 팀을 고르면 그 종목으로 바꾼다
  const allSportTeams = useMemo(() => Object.entries(TEAMS_BY_SPORT).flatMap(([sp, ts]) => (ts ?? []).map(t => ({ ...t, sport: sp }))), [soccerTeams, baseballTeams, basketballTeams, volleyballTeams, esportsTeams]) // eslint-disable-line react-hooks/exhaustive-deps
  // 자동으로 채운 리그를 기억 — 사용자가 직접 바꾼 리그는 덮어쓰지 않는다
  const autoLeagueRef = useRef('')
  function pickTeamLeague(_name: string, league: string, teamSport?: string) {
    if (teamSport && teamSport !== sport) setSport(teamSport as typeof bet.sport)
    setLeagueInput(league); autoLeagueRef.current = league; setLeagueSuggestOpen(false)
  }
  const skipFirstTeamLeagueEffect = useRef(true)
  useEffect(() => {
    if (skipFirstTeamLeagueEffect.current) { skipFirstTeamLeagueEffect.current = false; return }
    const name = content.trim()
    const matches = sportTeams.filter(t => t.name === name)
    if (matches.length === 0) return
    setLeagueInput(cur => {
      const c = cur.trim()
      if (matches.some(m => m.league === c)) return cur  // 이미 그 팀의 리그 중 하나가 골라져 있으면 그대로
      if (c && c !== autoLeagueRef.current) return cur    // 직접 고른 리그는 유지
      autoLeagueRef.current = matches[0].league
      return matches[0].league
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content])

  // LOL(esports)은 홈/원정 대신 BO1/BO3/BO5를 고른다 — 같은 버튼, 종목에 따라 순환 목록만 다름.
  function cycleSide() {
    if (sport === 'esports') setSide(prev => prev === '' ? 'BO1' : prev === 'BO1' ? 'BO3' : prev === 'BO3' ? 'BO5' : '')
    else setSide(prev => prev === '' ? '홈' : prev === '홈' ? '원정' : '')
    // 베팅옵션 칩처럼, 홈/원정(BO1/BO3/BO5)을 고르면 바로 배당을 입력할 수 있게 배당칸으로 커서 이동
    oddsRef.current?.focus()
  }
  function handleOdds(raw: string) {
    const clean = raw.replace(/[^0-9.]/g, '')
    if (/^\d{3}$/.test(clean)) setOddsRaw((Number(clean) / 100).toFixed(2))
    else setOddsRaw(clean)
  }
  async function submit() {
    if (!content.trim() || oddsV <= 0 || stakeN <= 0) return
    setSubmitting(true)
    // 베팅옵션을 아무것도 안 골랐으면 "승리"로 처리
    const finalContent = [joinTeamsVs(content), side, ...(selectedOptions.length ? selectedOptions : ['승리'])].filter(Boolean).join(' ')
    await onSave(sport, finalContent, oddsV, stakeN, isLive, trimmedLeagueInput)
    setSubmitting(false)
  }
  return (
    <div className="inline-bet-form" style={{ borderColor: 'var(--gold-border)', background: 'var(--gold-bg)' }}>
      <SportButtonGroup value={sport} onChange={v => { setSport(v as typeof bet.sport); contentRef.current?.focus() }} />
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'stretch' }}>
        <div style={{ flex: '1 1 140px', minWidth: 0 }}>
          <TeamContentInput inputRef={contentRef} placeholder={TEAM_INPUT_PLACEHOLDER} value={content} onChange={setContent}
            candidates={[]} allBets={allBetsHistory} autoFocus onEnter={submit} teams={allSportTeams} onPickTeam={pickTeamLeague} currentSport={sport} multiTeam />
        </div>
        <button type="button" onClick={cycleSide} style={{
          flexShrink: 0, width: 46, borderRadius: 'var(--radius-sm)', cursor: 'pointer',
          fontSize: 11, fontWeight: 700, fontFamily: 'var(--font-body)', display: 'flex', alignItems: 'center', justifyContent: 'center',
          border: `1px solid ${side ? 'var(--gold-border)' : 'var(--border)'}`,
          background: side ? 'var(--gold-bg)' : 'var(--bg-elevated)',
          color: side ? 'var(--gold)' : 'var(--text-secondary)',
        }}>{side || '없음'}</button>
      </div>
      {sportLeagueNames && (
        <div style={{ position: 'relative', marginTop: 4 }}>
          <div style={{ display: 'flex', gap: 4 }}>
            <input className="form-input" value={leagueInput}
              onChange={e => { setLeagueInput(e.target.value); setLeagueSuggestOpen(true); setLeagueHighlight(-1); setLeagueShowAll(false) }}
              onFocus={() => setLeagueSuggestOpen(true)}
              onDoubleClick={() => { if (!trimmedLeagueInput) { setLeagueShowAll(true); setLeagueSuggestOpen(true) } }}
              onBlur={() => setTimeout(() => { setLeagueSuggestOpen(false); setLeagueShowAll(false) }, 150)}
              onKeyDown={onLeagueInputKeyDown}
              placeholder="리그 (직접 입력, 선택 — 빈칸에서 더블클릭 시 목록)" style={{ flex: 1, fontSize: 11, padding: '5px 7px' }} />
            <button type="button" onClick={() => setLeagueOnlyMgmtOpen(true)} title="리그 관리"
              style={{ width: 30, flexShrink: 0, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Settings size={13} />
            </button>
          </div>
          {leagueSuggestOpen && leagueInputSuggestions.length > 0 && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 34, zIndex: 20, marginTop: 2, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 14px rgba(0,0,0,0.3)', maxHeight: 160, overflowY: 'auto' }}>
              {leagueInputSuggestions.map((lg, i) => (
                <div key={lg} onMouseDown={() => { setLeagueInput(lg); setLeagueSuggestOpen(false); setLeagueHighlight(-1); setLeagueShowAll(false) }}
                  onMouseEnter={() => setLeagueHighlight(i)}
                  style={{ padding: '6px 8px', cursor: 'pointer', fontSize: 11, fontWeight: i === leagueHighlight ? 700 : 600, color: i === leagueHighlight ? 'var(--gold)' : 'var(--text-primary)', background: i === leagueHighlight ? 'var(--gold-bg)' : 'transparent' }}>
                  {lg}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {leagueOnlyMgmtOpen && sportLeagueNames && (
        <LeagueOnlyManageModal
          sportLabel={SPORTS.find(s => s.value === sport)?.label ?? sport}
          leagues={sportLeagueNames}
          onClose={() => setLeagueOnlyMgmtOpen(false)}
          onAddLeague={ADD_LEAGUE_NAME_BY_SPORT[sport]!}
          onRenameLeague={RENAME_LEAGUE_NAME_BY_SPORT[sport]!}
          onDeleteLeague={DELETE_LEAGUE_NAME_BY_SPORT[sport]!}
          teams={sportTeams}
          onAddTeam={ADD_TEAM_BY_SPORT[sport]}
          onDeleteTeam={DELETE_TEAM_BY_SPORT[sport]}
          onRenameTeam={RENAME_TEAM_BY_SPORT[sport]}
        />
      )}
      {sport === 'esports' ? (
        // LOL은 베팅추가처럼 세트 칩 → 세트 세부옵션으로 고른다 (그래야 "1세트 32분 오버"를 고쳐도 세트가 안 빠진다)
        <LolOptionChips key={side} options={/^BO\d$/.test(side) ? betOptionsBySport[`esports_${side.toLowerCase()}`] ?? [] : betOptions}
          numericOptions={/^BO\d$/.test(side) ? numericBetOptionsBySport[`esports_${side.toLowerCase()}`] ?? [] : numericBetOptions}
          setOptions={betOptionsBySport['esports_set'] ?? []} numericSetOptions={numericBetOptionsBySport['esports_set'] ?? []}
          selected={selectedOptions} onSelect={setSelectedOptions}
          onManage={() => setOptionsManagerOpen(true)} onManageSet={() => setOptionsManagerOpen(true)} oddsRef={oddsRef} />
      ) : (
        <BetOptionChips options={betOptions} numericOptions={numericBetOptions} selected={selectedOptions}
          onSelect={setSelectedOptions} onManage={() => setOptionsManagerOpen(true)} oddsRef={oddsRef} halfPoint={sport === 'basketball' || sport === 'volleyball'} />
      )}
      {optionsManagerOpen && (
        <BetOptionsManagerModal sportLabel={SPORTS.find(s => s.value === sport)?.label ?? sport} betOptions={betOptions} numericOptions={numericBetOptions} onClose={() => setOptionsManagerOpen(false)}
          onAddBetOption={(label, numeric) => onAddBetOption(sport, label, numeric)}
          onDeleteBetOption={label => onDeleteBetOption(sport, label)}
          onEditBetOption={(oldLabel, newLabel) => onEditBetOption(sport, oldLabel, newLabel)}
          onReorderBetOption={(from, to) => onReorderBetOption(sport, from, to)}
          onToggleNumericBetOption={label => onToggleNumericBetOption(sport, label)} />
      )}
      <input ref={oddsRef} className="form-input inline-bet-input" placeholder="배당 (125=1.25)" value={oddsRaw}
        onChange={e => handleOdds(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && submit()}
        onBlur={e => { const n = parseOdds(e.target.value); if (n > 0) setOddsRaw(n.toFixed(2)) }} />
      {oddsV > 0 && <div style={{ fontSize: 9, color: 'var(--gold)', fontWeight: 700, textAlign: 'right' }}>→ {oddsV.toFixed(2)}</div>}
      <EditFormAmountRow isusd={isusd} amount={amount} setAmount={setAmount} />
      {oddsV > 0 && stakeN > 0 && (
        <div style={{ fontSize: 9, color: 'var(--gold)', fontWeight: 700, textAlign: 'right' }}>
          예상 +{isusd ? '$' : ''}{(isusd ? (stakeN * (oddsV - 1)).toFixed(2) : Math.round(stakeN * (oddsV - 1)).toLocaleString())}{isusd ? '' : '원'}
        </div>
      )}
      <div style={{ display: 'flex', gap: 5 }}>
        <button type="button" onClick={() => setIsLive(v => !v)} title={isLive ? '라이브 켜짐 (누르면 끄기)' : '라이브 꺼짐 (누르면 켜기)'} style={{
          width: 30, height: 30, borderRadius: 'var(--radius-sm)', cursor: 'pointer', flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          border: `1px solid ${isLive ? 'var(--red)' : 'var(--border)'}`,
          background: isLive ? 'var(--red)' : 'var(--bg-elevated)' }}>
          <span style={{ width: 9, height: 9, borderRadius: '50%', flexShrink: 0, background: isLive ? '#fff' : 'var(--text-muted)' }} />
        </button>
        <button className="btn btn-primary" style={{ flex: 1, fontSize: 12, padding: '7px 0', justifyContent: 'center' }}
          onClick={submit} disabled={!content.trim() || oddsV <= 0 || stakeN <= 0 || submitting}>
          {submitting ? '저장중...' : '수정 저장'}
        </button>
        <button className="btn btn-ghost" style={{ padding: '7px 10px' }} onClick={onClose}><X size={12} /></button>
      </div>
    </div>
  )
}

/* ── 인라인 다폴 수정폼 (2~4다리) ── */
function InlineParlayEditForm({ groupBets, site, onClose, onSave, teamCandidates: _teamCandidates, allBetsHistory, registeredTeamCandidates }: {
  groupBets: Bet[]; site: Site
  onClose: () => void
  onSave: (contents: string[], odds: number, stake: number, leagues: string[]) => Promise<void>
  teamCandidates: TeamCandidate[]; allBetsHistory: BetLite[]; registeredTeamCandidates: TeamCandidate[]
}) {
  const isusd = site.currency === 'usd'
  const sortedLegs = [...groupBets].sort((a, b) => a.parlay_leg - b.parlay_leg)
  const leg1 = sortedLegs[0]
  const [contents, setContents] = useState<string[]>(sortedLegs.map(b => b.match))
  const [oddsRaw, setOddsRaw] = useState((leg1?.odds ?? 1).toFixed(2))
  const [amount, setAmount]   = useState(String(leg1?.stake ?? 0))
  const [submitting, setSubmitting] = useState(false)
  const oddsV  = parseOdds(oddsRaw)
  const stakeN = isusd ? (Number(amount) || 0) : (Number(amount.replace(/,/g, '')) || 0)
  const allFilled = contents.every(c => !!c)
  const labelSt: React.CSSProperties = { fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--text-muted)', marginBottom: 2 }

  function handleOdds(raw: string) {
    const clean = raw.replace(/[^0-9.]/g, '')
    if (/^\d{3}$/.test(clean)) setOddsRaw((Number(clean) / 100).toFixed(2))
    else setOddsRaw(clean)
  }
  function addLeg() {
    setContents(p => p.length >= MULTI_MAX_LEGS ? p : [...p, ''])
  }
  function removeLeg(idx: number) {
    setContents(p => p.length <= 2 ? p : p.filter((_, i) => i !== idx))
  }
  async function submit() {
    if (!allFilled || oddsV <= 0 || stakeN <= 0) return
    setSubmitting(true); await onSave(contents.map(joinTeamsVs), oddsV, stakeN, contents.map(() => '')); setSubmitting(false)
  }
  return (
    <div className="inline-bet-form" style={{ borderColor: 'var(--gold-border)', background: 'var(--gold-bg)' }}>
      {contents.map((c, i) => (
        <div key={i}>
          <div style={{ ...labelSt, marginTop: i === 0 ? 0 : 4 }}>{LEG_MARKS[i] ?? i + 1}</div>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <TeamContentInput placeholder={`팀 이름 ${LEG_MARKS[i] ?? i + 1} (두 팀이면 쉼표 ,)`} value={c}
                onChange={v => setContents(p => p.map((pc, pi) => pi === i ? v : pc))}
                candidates={registeredTeamCandidates} allBets={allBetsHistory} autoFocus={i === 0} onEnter={submit}
                teams={registeredTeamCandidates.map(t => ({ league: '', name: t.name }))} multiTeam />
            </div>
            {i === contents.length - 1 && contents.length < MULTI_MAX_LEGS ? (
              <button type="button" onClick={addLeg} title="다리 추가" style={{
                width: 34, height: 34, flexShrink: 0, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)',
                background: 'var(--bg-elevated)', color: 'var(--text-secondary)', cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}><Plus size={14} /></button>
            ) : contents.length > 2 ? (
              <button type="button" onClick={() => removeLeg(i)} title="다리 삭제" style={{
                width: 34, height: 34, flexShrink: 0, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)',
                background: 'var(--bg-elevated)', color: 'var(--text-muted)', cursor: 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}><X size={14} /></button>
            ) : <div style={{ width: 34, flexShrink: 0 }} />}
          </div>
        </div>
      ))}
      <input className="form-input inline-bet-input" placeholder="배당 (125=1.25)" value={oddsRaw}
        onChange={e => handleOdds(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && submit()}
        onBlur={e => { const n = parseOdds(e.target.value); if (n > 0) setOddsRaw(n.toFixed(2)) }} />
      {oddsV > 0 && <div style={{ fontSize: 9, color: 'var(--gold)', fontWeight: 700, textAlign: 'right' }}>배당 → {oddsV.toFixed(2)}</div>}
      <EditFormAmountRow isusd={isusd} amount={amount} setAmount={setAmount} />
      {oddsV > 0 && stakeN > 0 && (
        <div style={{ fontSize: 9, color: 'var(--gold)', fontWeight: 700, textAlign: 'right' }}>
          예상 +{isusd ? '$' : ''}{(isusd ? (stakeN * (oddsV - 1)).toFixed(2) : Math.round(stakeN * (oddsV - 1)).toLocaleString())}{isusd ? '' : '원'}
        </div>
      )}
      <div style={{ display: 'flex', gap: 5 }}>
        <button className="btn btn-primary" style={{ flex: 1, fontSize: 12, padding: '7px 0', justifyContent: 'center' }}
          onClick={submit} disabled={!allFilled || oddsV <= 0 || stakeN <= 0 || submitting}>
          {submitting ? '저장중...' : '수정 저장'}
        </button>
        <button className="btn btn-ghost" style={{ padding: '7px 10px' }} onClick={onClose}><X size={12} /></button>
      </div>
    </div>
  )
}

/* ── 인라인 베팅폼 (단폴 / + 버튼으로 다폴 전환) ── */
// 다폴 최대 다리 수 (경기 내용 ① + 추가 다리 최대 3개 = 최대 4폴)
const MULTI_MAX_LEGS = 4
const LEG_MARKS = ['①', '②', '③', '④']

// 축구/야구/농구/LOL — 자유입력 대신 등록된 리그/팀을 선택하는 방식의 마켓 옵션 정의
type StructuredSport = 'soccer' | 'baseball' | 'basketball' | 'volleyball' | 'esports'
// 리그/팀 등록 방식 완전 폐지 — 모든 종목 자유입력으로 통일 (항상 빈 배열)
const STRUCTURED_SPORTS: StructuredSport[] = []
// 직접입력(자유 베팅 옵션) 공용 키 — 프리셋에 없는 마켓(예: "드래곤 17.5 오버")을 직접 타이핑해서 등록할 수 있게 한다
const CUSTOM_KEY = 'custom'
const CUSTOM_OPTION = { key: CUSTOM_KEY, label: '직접입력' }
const SOCCER_BET_OPTIONS = [
  { key: 'ml', label: '일반승' },
  { key: 'hm15', label: '-1.5 핸디캡' },
  { key: 'h05', label: '0.5 플핸' },
  { key: 'h15', label: '1.5 플핸' },
  CUSTOM_OPTION,
]
const BASKETBALL_HCAP_LINES = [4.5, 5.5, 6.5, 7.5, 8.5, 9.5, 10.5, 11.5, 12.5, 13.5, 14.5]
// LOL — BO1은 별도 마켓 없이 팀만 고르면 바로 확정, BO3/BO5는 세트 수에 따라 고를 수 있는 마켓이 다르다
type EsportsBo = 'bo1' | 'bo3' | 'bo5'
const ESPORTS_BO3_OPTIONS = [
  { key: 'h15', label: '1.5 플핸' },
  { key: 'hm15', label: '-1.5 핸디캡' },
  { key: 'ml', label: '승리' },
  CUSTOM_OPTION,
]
const ESPORTS_BO5_OPTIONS = [
  { key: 'hm15', label: '-1.5 핸디캡' },
  { key: 'h15', label: '1.5 플핸' },
  { key: 'h25', label: '2.5 핸디캡' },
  { key: 'so35', label: '3.5 세트오버' },
  { key: 'ml', label: '승리' },
  CUSTOM_OPTION,
]

function StructuredPickButton({ label, active, onClick, custom }: { label: string; active: boolean; onClick: () => void; custom?: boolean }) {
  return (
    <button type="button" onClick={onClick} style={{
      display: 'flex', alignItems: 'center', gap: 3,
      fontSize: 10, fontWeight: 700, padding: '5px 9px', borderRadius: 6, cursor: 'pointer', fontFamily: 'var(--font-body)',
      border: `1px ${custom && !active ? 'dashed' : 'solid'} ${active ? 'var(--gold-border)' : 'var(--border)'}`,
      background: active ? 'var(--gold-bg)' : 'var(--bg-elevated)',
      color: active ? 'var(--gold)' : 'var(--text-secondary)',
    }}>{custom && <Plus size={10} />}{label}</button>
  )
}

/* ── 드롭다운 선택 컴포넌트 (리그/팀 공용) ──
   가나다순 정렬 + 열었을 때 맨 위에 "새 항목 추가" 버튼 고정.
   onRename/onDelete를 넘기면 각 항목에 수정/삭제 아이콘이 추가로 표시된다 (팀 전용, 리그는 추가만 가능). */
/* ── 리그를 등록 → 그 리그에 팀을 등록 → 팀을 선택해서 그 팀을 대상으로 베팅. ──
   경기 내용을 직접 타이핑하지 않고 전부 선택으로만 구성해 market 오분류(예: "원정"/"홈" 접미사로 인한 오분류)를 원천 차단한다.
   축구/야구/농구/배구/LOL 공통: 팀 이름 직접 입력 + 자동완성(방향키로 탐색) + 팀 등록(+) + 리그 관리(새창). */
const SPORT_LABEL: Record<StructuredSport, string> = {
  soccer: '축구', baseball: '야구', basketball: '농구', volleyball: '배구', esports: 'LOL',
}

/* ── 리그 관리 모달 (입금 추가 등과 동일한 화면 중앙 모달) ──
   좌측: 리그 세로 목록(상단에 리그 추가 입력창). 리그를 누르면 우측에 그 리그의 팀 목록(상단에 팀 추가 입력창). */
function LeagueManageModal({ sport, leagues, favoriteLeagues, teams, onClose, onAddLeague, onRenameLeague, onDeleteLeague, onToggleFavoriteLeague, onAddTeam, onRenameTeam, onDeleteTeam }: {
  sport: StructuredSport
  leagues: string[]; favoriteLeagues: string[]; teams: { league: string; name: string }[]
  onClose: () => void
  onAddLeague: (name: string) => Promise<void>
  onRenameLeague: (oldName: string, newName: string) => Promise<void>
  onDeleteLeague: (name: string) => Promise<void>
  onToggleFavoriteLeague: (name: string) => Promise<void>
  onAddTeam: (league: string, name: string) => Promise<void>
  onRenameTeam: (league: string, oldName: string, newName: string) => Promise<void>
  onDeleteTeam: (league: string, name: string) => Promise<void>
}) {
  const sortedLeagues = [...leagues].sort((a, b) => {
    const fa = favoriteLeagues.includes(a), fb = favoriteLeagues.includes(b)
    if (fa !== fb) return fa ? -1 : 1
    return leagueNameCompare(a, b)
  })
  const [selectedLeague, setSelectedLeague] = useState<string | null>(sortedLeagues[0] ?? null)
  const [newLeague, setNewLeague] = useState('')
  const [newTeam, setNewTeam] = useState('')
  const [editingLeague, setEditingLeague] = useState<string | null>(null)
  const [editingLeagueValue, setEditingLeagueValue] = useState('')
  const [editingTeam, setEditingTeam] = useState<string | null>(null)
  const [editingTeamValue, setEditingTeamValue] = useState('')

  async function addLeague() {
    const name = newLeague.trim(); if (!name) return
    await onAddLeague(name); setNewLeague(''); setSelectedLeague(name)
  }
  async function addTeam() {
    if (!selectedLeague) return
    const name = newTeam.trim(); if (!name) return
    await onAddTeam(selectedLeague, name); setNewTeam('')
  }
  async function submitRenameLeague(oldName: string) {
    const name = editingLeagueValue.trim()
    setEditingLeague(null)
    if (!name || name === oldName) return
    await onRenameLeague(oldName, name)
    if (selectedLeague === oldName) setSelectedLeague(name)
  }
  async function submitRenameTeam(oldName: string) {
    const name = editingTeamValue.trim()
    setEditingTeam(null)
    if (!name || name === oldName || !selectedLeague) return
    await onRenameTeam(selectedLeague, oldName, name)
  }
  async function removeLeague(name: string) {
    if (!confirm(`"${name}" 리그를 삭제할까요? 등록된 팀도 함께 삭제됩니다.`)) return
    await onDeleteLeague(name)
    if (selectedLeague === name) setSelectedLeague(null)
  }

  const teamsOfSelected = selectedLeague ? teams.filter(t => t.league === selectedLeague) : []

  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: 640 }}>
        <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          {SPORT_LABEL[sport]} 리그 관리
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', padding: 2 }}><X size={15} /></button>
        </div>
        <div style={{ display: 'flex', gap: 12, minHeight: 320 }}>
          {/* 좌측: 리그 세로 목록 */}
          <div style={{ flex: '0 0 42%', display: 'flex', flexDirection: 'column', gap: 6, borderRight: '1px solid var(--border)', paddingRight: 12 }}>
            <div style={{ display: 'flex', gap: 4 }}>
              <input className="form-input" value={newLeague} onChange={e => setNewLeague(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addLeague()}
                placeholder="새 리그 이름" style={{ flex: 1, fontSize: 11, padding: '5px 7px' }} />
              <button type="button" onClick={addLeague} disabled={!newLeague.trim()}
                style={{ border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', borderRadius: 5, cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '0 8px', flexShrink: 0 }}>
                <Plus size={13} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, overflowY: 'auto', maxHeight: 340 }}>
              {sortedLeagues.length === 0 && <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '8px 0' }}>등록된 리그 없음</div>}
              {sortedLeagues.map(lg => (
                <div key={lg} style={{
                  display: 'flex', alignItems: 'center', gap: 4, padding: '6px 8px', borderRadius: 6, cursor: 'pointer',
                  background: selectedLeague === lg ? 'var(--gold-bg)' : 'transparent',
                  border: `1px solid ${selectedLeague === lg ? 'var(--gold-border)' : 'transparent'}`,
                }} onClick={() => setSelectedLeague(lg)}>
                  <button type="button" onClick={e => { e.stopPropagation(); onToggleFavoriteLeague(lg) }}
                    style={{ border: 'none', background: 'none', color: favoriteLeagues.includes(lg) ? 'var(--gold)' : 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}>
                    <Star size={11} fill={favoriteLeagues.includes(lg) ? 'currentColor' : 'none'} />
                  </button>
                  {editingLeague === lg ? (
                    <input autoFocus className="form-input" value={editingLeagueValue} onChange={e => setEditingLeagueValue(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && submitRenameLeague(lg)}
                      onClick={e => e.stopPropagation()}
                      style={{ flex: 1, fontSize: 11, padding: '3px 5px' }} />
                  ) : (
                    <span style={{ flex: 1, fontSize: 11, fontWeight: selectedLeague === lg ? 700 : 600, color: selectedLeague === lg ? 'var(--gold)' : 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lg}</span>
                  )}
                  <button type="button" onClick={e => { e.stopPropagation(); setEditingLeague(lg); setEditingLeagueValue(lg) }}
                    style={{ border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}><Pencil size={10} /></button>
                  <button type="button" onClick={e => { e.stopPropagation(); removeLeague(lg) }}
                    style={{ border: 'none', background: 'none', color: 'var(--red)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}><Trash2 size={10} /></button>
                </div>
              ))}
            </div>
          </div>

          {/* 우측: 선택된 리그의 팀 목록 */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {!selectedLeague ? (
              <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '10px 0' }}>좌측에서 리그를 선택하거나 새로 추가하세요.</div>
            ) : (
              <>
                <div style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 700 }}>{selectedLeague} — 팀 목록</div>
                <div style={{ display: 'flex', gap: 4 }}>
                  <input className="form-input" value={newTeam} onChange={e => setNewTeam(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && addTeam()}
                    placeholder="새 팀 이름" style={{ flex: 1, fontSize: 11, padding: '5px 7px' }} />
                  <button type="button" onClick={addTeam} disabled={!newTeam.trim()}
                    style={{ border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', borderRadius: 5, cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '0 8px', flexShrink: 0 }}>
                    <Plus size={13} />
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3, overflowY: 'auto', maxHeight: 340 }}>
                  {teamsOfSelected.length === 0 && <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '8px 0' }}>등록된 팀 없음</div>}
                  {teamsOfSelected.map(t => (
                    <div key={t.name} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '5px 8px', borderRadius: 6, background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
                      {editingTeam === t.name ? (
                        <input autoFocus className="form-input" value={editingTeamValue} onChange={e => setEditingTeamValue(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && submitRenameTeam(t.name)}
                          style={{ flex: 1, fontSize: 11, padding: '3px 5px' }} />
                      ) : (
                        <span style={{ flex: 1, fontSize: 11, fontWeight: 600 }}>{t.name}</span>
                      )}
                      <button type="button" onClick={() => { setEditingTeam(t.name); setEditingTeamValue(t.name) }}
                        style={{ border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}><Pencil size={10} /></button>
                      <button type="button" onClick={() => onDeleteTeam(selectedLeague, t.name)}
                        style={{ border: 'none', background: 'none', color: 'var(--red)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}><Trash2 size={10} /></button>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/* ── 팀 매핑 없이 리그 이름만 등록·삭제하는 단순 관리 모달 — 베팅추가에서 리그를 직접 입력할 때 사용.
   다른 관리 모달들과 동일하게 바깥을 클릭해도 닫히지 않고 X 버튼으로만 닫힌다. */
function LeagueOnlyManageModal({ sportLabel, leagues, onClose, onAddLeague, onRenameLeague, onDeleteLeague, teams = [], onAddTeam, onDeleteTeam, onRenameTeam }: {
  sportLabel: string; leagues: string[]; onClose: () => void
  onAddLeague: (name: string) => Promise<void>
  onRenameLeague: (oldName: string, newName: string) => Promise<void>
  onDeleteLeague: (name: string) => Promise<void>
  // 리그별 팀 등록 — 등록한 팀은 베팅추가의 베팅 내용 입력에서 추천되고, 고르면 그 리그가 자동 선택된다
  teams?: { league: string; name: string }[]
  onAddTeam?: (league: string, name: string) => Promise<void>
  onDeleteTeam?: (league: string, name: string) => Promise<void>
  onRenameTeam?: (league: string, oldName: string, newName: string) => Promise<void>
}) {
  const [openLeague, setOpenLeague] = useState<string | null>(null)
  const [editingTeam, setEditingTeam] = useState<string | null>(null)
  const [editingTeamValue, setEditingTeamValue] = useState('')
  async function submitTeamRename(league: string, oldName: string) {
    const name = editingTeamValue.trim()
    setEditingTeam(null)
    if (!name || name === oldName || !onRenameTeam) return
    await onRenameTeam(league, oldName, name)
  }
  const [newTeam, setNewTeam] = useState('')
  async function addTeam(league: string) {
    const name = newTeam.trim(); if (!name || !onAddTeam) return
    await onAddTeam(league, name); setNewTeam('')
  }
  async function removeTeam(league: string, name: string) {
    if (!onDeleteTeam || !confirm(`"${league}"에서 "${name}" 팀을 삭제할까요?`)) return
    await onDeleteTeam(league, name)
  }
  const [newLeague, setNewLeague] = useState('')
  const [editingLeague, setEditingLeague] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  async function addLeague() {
    const name = newLeague.trim(); if (!name) return
    await onAddLeague(name); setNewLeague('')
  }
  async function submitRename(oldName: string) {
    const name = editingValue.trim()
    setEditingLeague(null)
    if (!name || name === oldName) return
    await onRenameLeague(oldName, name)
  }
  async function removeLeague(name: string) {
    if (!confirm(`"${name}" 리그를 삭제할까요? 이 리그로 저장된 베팅의 리그 정보도 함께 지워집니다.`)) return
    await onDeleteLeague(name)
  }
  const sorted = [...leagues].sort(leagueNameCompare)
  // 좌측 리그 목록에서 고른 리그 — 우측에 그 리그의 팀을 나열 (선택이 없거나 삭제/이름변경된 경우 첫 리그)
  const selected = openLeague && sorted.includes(openLeague) ? openLeague : (sorted[0] ?? null)
  const selectedTeams = selected ? teams.filter(t => t.league === selected).sort((a, b) => a.name.localeCompare(b.name, 'ko')) : []
  const showTeams = !!onAddTeam
  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: showTeams ? 600 : 340, width: '100%' }}>
        <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          {sportLabel} 리그 관리
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', padding: 2 }}><X size={15} /></button>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'stretch' }}>
          {/* ── 좌측: 리그 목록 ── */}
          <div style={{ flex: showTeams ? '0 0 44%' : '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
              <input autoFocus className="form-input" value={newLeague} onChange={e => setNewLeague(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && addLeague()}
                placeholder="새 리그 이름" style={{ flex: 1, minWidth: 0, fontSize: 11, padding: '5px 7px' }} />
              <button type="button" onClick={addLeague} disabled={!newLeague.trim()}
                style={{ border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', borderRadius: 5, cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '0 8px', flexShrink: 0 }}>
                <Plus size={13} />
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3, overflowY: 'auto', maxHeight: 360 }}>
              {sorted.length === 0 && <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '8px 0' }}>등록된 리그 없음</div>}
              {sorted.map(lg => {
                const isSel = showTeams && selected === lg
                const cnt = teams.filter(t => t.league === lg).length
                return (
                  <div key={lg} onClick={() => { if (showTeams && editingLeague !== lg) { setOpenLeague(lg); setNewTeam(''); setEditingTeam(null) } }}
                    style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '6px 8px', borderRadius: 6, cursor: showTeams ? 'pointer' : 'default',
                      background: isSel ? 'var(--gold-bg)' : 'var(--bg-elevated)', border: `1px solid ${isSel ? 'var(--gold-border)' : 'var(--border)'}` }}>
                    {editingLeague === lg ? (
                      <input autoFocus className="form-input" value={editingValue} onChange={e => setEditingValue(e.target.value)}
                        onClick={e => e.stopPropagation()}
                        onKeyDown={e => e.key === 'Enter' && submitRename(lg)}
                        onBlur={() => submitRename(lg)}
                        style={{ flex: 1, minWidth: 0, fontSize: 11, padding: '3px 5px' }} />
                    ) : (
                      <span style={{ flex: 1, minWidth: 0, fontSize: 11, fontWeight: isSel ? 700 : 600, color: isSel ? 'var(--gold)' : 'var(--text-primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lg}</span>
                    )}
                    {showTeams && <span style={{ fontSize: 9, color: 'var(--text-muted)', flexShrink: 0 }}>{cnt}</span>}
                    <button type="button" onClick={e => { e.stopPropagation(); setEditingLeague(lg); setEditingValue(lg) }} title="리그 이름 수정"
                      style={{ border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}><Pencil size={10} /></button>
                    <button type="button" onClick={e => { e.stopPropagation(); removeLeague(lg) }} title="리그 삭제"
                      style={{ border: 'none', background: 'none', color: 'var(--red)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}><Trash2 size={10} /></button>
                  </div>
                )
              })}
            </div>
          </div>

          {/* ── 우측: 선택한 리그의 팀 목록 ── */}
          {showTeams && (
            <div style={{ flex: 1, minWidth: 0, borderLeft: '1px solid var(--border)', paddingLeft: 10, display: 'flex', flexDirection: 'column' }}>
              {!selected ? (
                <div style={{ fontSize: 11, color: 'var(--text-muted)', padding: '8px 0' }}>왼쪽에서 리그를 추가하세요</div>
              ) : (
                <>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--gold)', marginBottom: 6 }}>
                    {selected} <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 500 }}>팀 {selectedTeams.length}</span>
                  </div>
                  <div style={{ display: 'flex', gap: 4, marginBottom: 8 }}>
                    <input className="form-input" value={newTeam} onChange={e => setNewTeam(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && addTeam(selected)}
                      placeholder="팀 이름 추가" style={{ flex: 1, minWidth: 0, fontSize: 11, padding: '5px 7px' }} />
                    <button type="button" onClick={() => addTeam(selected)} disabled={!newTeam.trim()}
                      style={{ border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', borderRadius: 5, cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '0 8px', flexShrink: 0 }}>
                      <Plus size={13} />
                    </button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, overflowY: 'auto', maxHeight: 320 }}>
                    {selectedTeams.length === 0 && <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '8px 0' }}>등록된 팀 없음</div>}
                    {selectedTeams.map(t => (
                      <div key={t.name} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '5px 8px', borderRadius: 6, background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
                        {editingTeam === t.name ? (
                          <input autoFocus className="form-input" value={editingTeamValue} onChange={e => setEditingTeamValue(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') submitTeamRename(selected, t.name); else if (e.key === 'Escape') setEditingTeam(null) }}
                            onBlur={() => submitTeamRename(selected, t.name)}
                            style={{ flex: 1, minWidth: 0, fontSize: 11, padding: '3px 5px' }} />
                        ) : (
                          <span onDoubleClick={() => { if (onRenameTeam) { setEditingTeam(t.name); setEditingTeamValue(t.name) } }}
                            style={{ flex: 1, minWidth: 0, fontSize: 11, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.name}</span>
                        )}
                        {onRenameTeam && (
                          <button type="button" onClick={() => { setEditingTeam(t.name); setEditingTeamValue(t.name) }} title="팀 이름 수정"
                            style={{ border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}><Pencil size={10} /></button>
                        )}
                        <button type="button" onClick={() => removeTeam(selected, t.name)} title="팀 삭제"
                          style={{ border: 'none', background: 'none', color: 'var(--red)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}><Trash2 size={10} /></button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

/* ── 리그를 등록 → 그 리그에 팀을 등록 → 팀을 선택해서 그 팀을 대상으로 베팅. ──
   경기 내용을 직접 타이핑하지 않고 전부 선택으로만 구성해 market 오분류(예: "원정"/"홈" 접미사로 인한 오분류)를 원천 차단한다.
   축구/야구/농구/배구/LOL 공통: 팀 이름 직접 입력 + 자동완성(방향키로 탐색) + 팀 등록(+) + 리그 관리(모달). */
function StructuredTeamPicker({ sport, leagues, favoriteLeagues, teams, allTeams, initialTeamText, onAddLeague, onRenameLeague, onDeleteLeague, onToggleFavoriteLeague, onAddTeam, onRenameTeam, onDeleteTeam, onResult, onSwitchSport }: {
  sport: StructuredSport
  leagues: string[]; favoriteLeagues: string[]; teams: { league: string; name: string }[]
  allTeams: { sport: StructuredSport; league: string; name: string }[]
  initialTeamText?: string
  onAddLeague: (name: string) => Promise<void>
  onRenameLeague: (oldName: string, newName: string) => Promise<void>
  onDeleteLeague: (name: string) => Promise<void>
  onToggleFavoriteLeague: (name: string) => Promise<void>
  onAddTeam: (league: string, name: string) => Promise<void>
  onRenameTeam: (league: string, oldName: string, newName: string) => Promise<void>
  onDeleteTeam: (league: string, name: string) => Promise<void>
  onResult: (match: string, league: string) => void
  onSwitchSport: (sport: StructuredSport, teamName: string) => void
}) {
  const [teamText, setTeamText] = useState(initialTeamText ?? '')
  const [showSuggest, setShowSuggest] = useState(false)
  const [highlightIndex, setHighlightIndex] = useState(-1)
  const [side, setSide] = useState<'홈' | '원정' | ''>(sport === 'volleyball' ? '' : '홈')
  const [option, setOption] = useState('')
  const [customText, setCustomText] = useState('')
  const [bo, setBo] = useState<EsportsBo | ''>('bo3')
  const [registering, setRegistering] = useState(false)
  const [regLeague, setRegLeague] = useState('')
  const [showRegLeagueSuggest, setShowRegLeagueSuggest] = useState(false)
  const [regLeagueHighlight, setRegLeagueHighlight] = useState(-1)
  const [showManage, setShowManage] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) { setShowSuggest(false); setShowRegLeagueSuggest(false); setRegLeagueHighlight(-1) }
    }
    document.addEventListener('mousedown', onDocClick)
    return () => document.removeEventListener('mousedown', onDocClick)
  }, [])

  const matchedTeam = teams.find(t => t.name === teamText.trim())
  const isRegistered = !!matchedTeam
  // 종목 공용 자동완성 — 다른 종목에 등록된 팀도 함께 보여주고, 그중 하나를 고르면 그 팀의 종목으로 자동 전환한다
  const suggestions = teamText.trim().length >= 1
    ? allTeams.filter(t => t.name.toLowerCase().includes(teamText.trim().toLowerCase()) && t.name !== teamText.trim()).slice(0, 8)
    : []

  useEffect(() => { setOption(''); setCustomText(''); setHighlightIndex(-1) }, [teamText])

  function selectSuggestion(t: { sport: StructuredSport; league: string; name: string }) {
    if (t.sport !== sport) { onSwitchSport(t.sport, t.name); return }
    setTeamText(t.name); setShowSuggest(false); setHighlightIndex(-1)
  }
  function onTeamInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!showSuggest || suggestions.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setHighlightIndex(i => Math.min(i + 1, suggestions.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setHighlightIndex(i => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      if (highlightIndex >= 0 && suggestions[highlightIndex]) {
        e.preventDefault()
        selectSuggestion(suggestions[highlightIndex])
      }
    } else if (e.key === 'Escape') {
      setShowSuggest(false); setHighlightIndex(-1)
    }
  }

  const regLeagueSuggestions = leagues.filter(lg => lg.toLowerCase().includes(regLeague.trim().toLowerCase()))
  function onRegLeagueKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!showRegLeagueSuggest || regLeagueSuggestions.length === 0) {
      if (e.key === 'Enter') submitRegister()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setRegLeagueHighlight(i => Math.min(i + 1, regLeagueSuggestions.length - 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setRegLeagueHighlight(i => Math.max(i - 1, 0))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (regLeagueHighlight >= 0 && regLeagueSuggestions[regLeagueHighlight]) {
        setRegLeague(regLeagueSuggestions[regLeagueHighlight]); setShowRegLeagueSuggest(false); setRegLeagueHighlight(-1)
      } else {
        submitRegister()
      }
    } else if (e.key === 'Escape') {
      setShowRegLeagueSuggest(false); setRegLeagueHighlight(-1)
    }
  }

  // 직접입력은 매 글자마다 자동 확정하면 포커스가 배당란으로 튀어 타이핑이 끊긴다 → Enter/포커스 이탈 시에만 확정
  function commitCustomText() {
    const team = teamText.trim()
    const text = customText.trim()
    if (!team || !text) return
    const lg = matchedTeam?.league ?? ''
    let match = ''
    if (sport === 'esports') {
      const boLabel = bo === 'bo3' ? 'BO3' : bo === 'bo5' ? 'BO5' : ''
      if (!boLabel) return
      match = `${team} [${text}] (${boLabel})`
    } else if (sport === 'basketball') {
      match = `${team} ${side} ${text}`
    } else {
      match = `${team} ${side} ${text}`
    }
    onResult(match, lg)
  }
  function onCustomTextKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') { e.preventDefault(); commitCustomText() }
  }

  useEffect(() => {
    const team = teamText.trim()
    if (!team) return
    const lg = matchedTeam?.league ?? ''
    if (sport === 'esports') {
      if (bo === 'bo1') { onResult(`${team} (BO1)`, lg); return }
      if (!option || option === CUSTOM_KEY) return
      const boLabel = bo === 'bo3' ? 'BO3' : bo === 'bo5' ? 'BO5' : ''
      if (!boLabel) return
      let match = ''
      if (option === 'ml') match = `${team} (${boLabel})`
      else if (option === 'h15') match = `${team} 1.5 (${boLabel})`
      else if (option === 'h25') match = `${team} 2.5 (${boLabel})`
      else if (option === 'hm15') match = `${team} -1.5 (${boLabel})`
      else if (option === 'so35') match = `${team} 3.5세트오버 (${boLabel})`
      if (match) onResult(match, lg)
      return
    }
    if (sport === 'volleyball') {
      if (!side) return
      onResult(`${team} ${side}`, lg)
      return
    }
    if (!option || option === CUSTOM_KEY) return
    let match = ''
    if (sport === 'soccer') {
      if (option === 'ml') match = `${team} ${side}`
      else if (option === 'hm15') match = `${team} ${side} -1.5`
      else if (option === 'h05') match = `${team} ${side} 0.5`
      else if (option === 'h15') match = `${team} ${side} 1.5`
    } else if (sport === 'basketball') {
      match = `${team} ${side} ${option}`
    }
    if (match) onResult(match, lg)
  }, [teamText, option, side, bo, sport])

  async function submitRegister() {
    const team = teamText.trim(); const lg = regLeague.trim()
    if (!team || !lg) return
    await onAddLeague(lg)
    await onAddTeam(lg, team)
    // 강등/승격으로 리그가 바뀌는 경우 기존 리그의 매핑을 남겨두면 같은 팀이 두 리그에 중복 등록되므로 이전 매핑은 지운다
    if (matchedTeam && matchedTeam.league !== lg) await onDeleteTeam(matchedTeam.league, team)
    setRegistering(false); setRegLeague('')
  }

  const options = sport === 'soccer' ? SOCCER_BET_OPTIONS
    : sport === 'basketball' ? [...BASKETBALL_HCAP_LINES.map(l => ({ key: String(l), label: `핸디캡 ${l}` })), CUSTOM_OPTION]
    : []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 6 }}>
      <div ref={boxRef} style={{ position: 'relative' }}>
        <div style={{ fontSize: 9, color: 'var(--text-muted)', marginBottom: 3, fontWeight: 700 }}>팀 이름</div>
        <div style={{ display: 'flex', gap: 4 }}>
          <input
            className="form-input" value={teamText}
            autoFocus
            onChange={e => setTeamText(e.target.value)}
            onFocus={() => setShowSuggest(true)}
            onKeyDown={onTeamInputKeyDown}
            placeholder="팀 이름 직접 입력"
            style={{ flex: 1, fontSize: 12, padding: '6px 8px', fontWeight: isRegistered ? 700 : 400, color: isRegistered ? 'var(--gold)' : 'var(--text-primary)' }}
          />
          <button type="button" onClick={() => { setRegistering(r => !r); setRegLeague(matchedTeam?.league ?? '') }}
            disabled={!teamText.trim()}
            title={isRegistered ? '리그 수정' : '팀 등록'}
            style={{ width: 30, flexShrink: 0, borderRadius: 6, border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', cursor: teamText.trim() ? 'pointer' : 'default', opacity: teamText.trim() ? 1 : 0.4, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {isRegistered ? <Pencil size={13} /> : <Plus size={14} />}
          </button>
        </div>

        {isRegistered && matchedTeam && !registering && (
          <div style={{ fontSize: 9, color: 'var(--text-muted)', marginTop: 3 }}>
            현재 리그: <span style={{ color: 'var(--gold)', fontWeight: 700 }}>{matchedTeam.league}</span>
          </div>
        )}

        {showSuggest && suggestions.length > 0 && (
          <div style={{ position: 'absolute', top: '100%', left: 0, right: 34, zIndex: 20, marginTop: 2, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 14px rgba(0,0,0,0.3)', maxHeight: 180, overflowY: 'auto' }}>
            {suggestions.map((t, i) => (
              <div key={`${t.sport}-${t.league}-${t.name}`} onClick={() => selectSuggestion(t)} onMouseEnter={() => setHighlightIndex(i)}
                style={{ padding: '6px 8px', cursor: 'pointer', fontSize: 11, display: 'flex', justifyContent: 'space-between', gap: 6, background: highlightIndex === i ? 'var(--gold-bg)' : 'transparent' }}>
                <span style={{ fontWeight: 700, color: 'var(--gold)' }}>{t.name}</span>
                <span style={{ color: 'var(--text-muted)', fontSize: 9, flexShrink: 0 }}>{SPORT_SHORT[t.sport]} {t.league}</span>
              </div>
            ))}
          </div>
        )}

        {registering && (
          <div style={{ position: 'relative', marginTop: 4 }}>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <input className="form-input" value={regLeague} autoFocus onChange={e => { setRegLeague(e.target.value); setRegLeagueHighlight(-1) }}
                onFocus={() => setShowRegLeagueSuggest(true)}
                onKeyDown={onRegLeagueKeyDown}
                placeholder={isRegistered ? '변경할 리그 (강등/승격 시 수정)' : '이 팀의 리그 (예: K리그2)'}
                style={{ flex: 1, fontSize: 10, padding: '4px 6px' }} />
              <button type="button" onClick={submitRegister} disabled={!regLeague.trim()}
                style={{ border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', borderRadius: 5, cursor: 'pointer', flexShrink: 0, display: 'flex', padding: '4px 6px' }}><Check size={11} /></button>
              <button type="button" onClick={() => setRegistering(false)}
                style={{ border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', borderRadius: 5, cursor: 'pointer', flexShrink: 0, display: 'flex', padding: '4px 6px' }}><X size={11} /></button>
            </div>
            {showRegLeagueSuggest && regLeagueSuggestions.length > 0 && (
              <div style={{ position: 'absolute', top: '100%', left: 0, right: 62, zIndex: 20, marginTop: 2, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 14px rgba(0,0,0,0.3)', maxHeight: 160, overflowY: 'auto' }}>
                {regLeagueSuggestions.map((lg, i) => (
                  <div key={lg} onClick={() => { setRegLeague(lg); setShowRegLeagueSuggest(false); setRegLeagueHighlight(-1) }}
                    onMouseEnter={() => setRegLeagueHighlight(i)}
                    style={{ padding: '6px 8px', cursor: 'pointer', fontSize: 11, fontWeight: 600, color: 'var(--text-primary)', background: regLeagueHighlight === i ? 'var(--gold-bg)' : 'transparent' }}
                    onMouseDown={e => e.preventDefault()}>
                    {lg}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {teamText.trim() && (sport === 'soccer' || sport === 'basketball' || sport === 'volleyball') && (
        <div style={{ display: 'flex', gap: 4 }}>
          {(['홈', '원정'] as const).map(s => (
            <button key={s} type="button" onClick={() => setSide(s)} style={{
              flex: 1, fontSize: 11, fontWeight: 700, padding: '5px 0', borderRadius: 6, cursor: 'pointer', fontFamily: 'var(--font-body)',
              border: `1px solid ${side === s ? 'var(--blue-border)' : 'var(--border)'}`,
              background: side === s ? 'var(--blue-bg)' : 'var(--bg-elevated)',
              color: side === s ? 'var(--blue)' : 'var(--text-secondary)' }}>{s}</button>
          ))}
        </div>
      )}

      {teamText.trim() && sport === 'esports' && (
        <div style={{ display: 'flex', gap: 4 }}>
          {(['bo1', 'bo3', 'bo5'] as const).map(b => (
            <button key={b} type="button" onClick={() => { setBo(b); setOption(''); setCustomText('') }} style={{
              flex: 1, fontSize: 11, fontWeight: 700, padding: '5px 0', borderRadius: 6, cursor: 'pointer', fontFamily: 'var(--font-body)',
              border: `1px solid ${bo === b ? 'var(--blue-border)' : 'var(--border)'}`,
              background: bo === b ? 'var(--blue-bg)' : 'var(--bg-elevated)',
              color: bo === b ? 'var(--blue)' : 'var(--text-secondary)' }}>{b.toUpperCase()}</button>
          ))}
        </div>
      )}

      {teamText.trim() && sport === 'esports' && (bo === 'bo3' || bo === 'bo5') && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {(bo === 'bo3' ? ESPORTS_BO3_OPTIONS : ESPORTS_BO5_OPTIONS).map(o => <StructuredPickButton key={o.key} label={o.label} active={option === o.key} onClick={() => setOption(o.key)} custom={o.key === CUSTOM_KEY} />)}
        </div>
      )}
      {teamText.trim() && sport === 'esports' && (bo === 'bo3' || bo === 'bo5') && option === CUSTOM_KEY && (
        <input className="form-input" autoFocus value={customText} onChange={e => setCustomText(e.target.value)}
          onKeyDown={onCustomTextKeyDown} onBlur={commitCustomText}
          placeholder="예: 드래곤 17.5 오버 (Enter로 확정)" style={{ fontSize: 11, padding: '6px 8px' }} />
      )}

      {teamText.trim() && (sport === 'soccer' || sport === 'basketball') && (
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {options.map(o => <StructuredPickButton key={o.key} label={o.label} active={option === o.key} onClick={() => setOption(o.key)} custom={o.key === CUSTOM_KEY} />)}
        </div>
      )}
      {teamText.trim() && (sport === 'soccer' || sport === 'basketball') && option === CUSTOM_KEY && (
        <input className="form-input" autoFocus value={customText} onChange={e => setCustomText(e.target.value)}
          onKeyDown={onCustomTextKeyDown} onBlur={commitCustomText}
          placeholder={(sport === 'soccer' ? '예: 코너킥 9.5 오버' : '예: 3쿼터 팀토탈 22.5 오버') + ' (Enter로 확정)'} style={{ fontSize: 11, padding: '6px 8px' }} />
      )}

      {/* 리그 관리 — 화면 중앙 모달로 열어서 리그/팀 추가·수정·삭제 */}
      <button type="button" onClick={() => setShowManage(true)} style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5,
        fontSize: 11, fontWeight: 700, padding: '7px 10px', borderRadius: 6, cursor: 'pointer', fontFamily: 'var(--font-body)',
        border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', width: '100%',
      }}>
        <Settings size={12} />
        리그 관리 ({leagues.length}개 리그 · {teams.length}개 팀)
      </button>

      {showManage && (
        <LeagueManageModal
          sport={sport} leagues={leagues} favoriteLeagues={favoriteLeagues} teams={teams}
          onClose={() => setShowManage(false)}
          onAddLeague={onAddLeague} onRenameLeague={onRenameLeague} onDeleteLeague={onDeleteLeague} onToggleFavoriteLeague={onToggleFavoriteLeague}
          onAddTeam={onAddTeam} onRenameTeam={onRenameTeam} onDeleteTeam={onDeleteTeam}
        />
      )}
    </div>
  )
}

/* ── 베팅옵션 관리 모달 (리그 관리 모달과 동일한 톤) ──
   칩에 x표시로 바로 삭제하면 잘못 눌러 지우기 쉬우므로, 추가/수정/삭제/순서변경은 이 모달 안에서만 한다.
   바깥을 눌러도 닫히지 않도록 overlay에 onClick을 달지 않는다 — 우측 상단 X 버튼으로만 닫는다.
   옵션은 종목(축구/야구/농구/배구/LOL/기타)별로 따로 관리된다. */
/* 옵션별 기본 베팅금액 입력칸 — 비우면 설정 해제(사이트 기본금액 그대로), 포커스가 빠질 때 저장 */
function OptionStakeInput({ value, onCommit }: { value: number | undefined; onCommit: (v: number | null) => void }) {
  const [val, setVal] = useState(value ? String(value) : '')
  useEffect(() => { setVal(value ? String(value) : '') }, [value])
  function commit() {
    const n = Number(val.replace(/,/g, '')) || 0
    if ((n || undefined) !== value) onCommit(n > 0 ? n : null)
  }
  return (
    <input type="text" inputMode="numeric" placeholder="기본금액" title="이 옵션을 고르면 베팅금액이 이 금액으로 바뀜 (비우면 사이트 기본금액)"
      value={val ? Number(val).toLocaleString() : ''}
      onChange={e => { const raw = e.target.value.replace(/,/g, ''); if (raw === '' || /^\d+$/.test(raw)) setVal(raw) }}
      onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
      style={{ width: 74, flexShrink: 0, padding: '2px 5px', fontSize: 10, fontFamily: 'var(--font-mono)', textAlign: 'right', background: 'var(--bg-card)', border: `1px solid ${value ? 'var(--gold-border)' : 'var(--border)'}`, borderRadius: 4, color: value ? 'var(--gold)' : 'var(--text-primary)' }} />
  )
}

function BetOptionsManagerModal({ sportLabel, betOptions, numericOptions, onClose, onAddBetOption, onDeleteBetOption, onEditBetOption, onReorderBetOption, onToggleNumericBetOption, optionStakes, onSetOptionStake }: {
  sportLabel: string; betOptions: string[]; numericOptions: string[]; onClose: () => void
  // 옵션별 기본 베팅금액 (베팅추가에서 열었을 때만 표시)
  optionStakes?: Record<string, number>
  onSetOptionStake?: (label: string, stake: number | null) => Promise<void>
  onAddBetOption: (label: string, numeric: boolean) => Promise<void>
  onDeleteBetOption: (label: string) => Promise<void>
  onEditBetOption: (oldLabel: string, newLabel: string) => Promise<void>
  onReorderBetOption: (fromIndex: number, toIndex: number) => Promise<void>
  onToggleNumericBetOption: (label: string) => Promise<void>
}) {
  const [newOption, setNewOption] = useState('')
  const [newNumeric, setNewNumeric] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [editingValue, setEditingValue] = useState('')
  const numericSet = new Set(numericOptions)

  async function addOption() {
    const label = newOption.trim()
    if (!label) return
    await onAddBetOption(label, newNumeric)
    setNewOption(''); setNewNumeric(false)
  }
  async function submitRename(oldLabel: string) {
    const label = editingValue.trim()
    setEditing(null)
    if (!label || label === oldLabel) return
    await onEditBetOption(oldLabel, label)
  }
  async function removeOption(label: string) {
    if (!confirm(`"${label}" 옵션을 삭제할까요?`)) return
    await onDeleteBetOption(label)
  }

  return (
    <div className="modal-overlay">
      <div className="modal" style={{ maxWidth: onSetOptionStake ? 420 : 340 }}>
        <div className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          {sportLabel} 베팅옵션 관리
          <button onClick={onClose} style={{ marginLeft: 'auto', background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)', display: 'flex', padding: 2 }}><X size={15} /></button>
        </div>
        <div style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
          <input autoFocus className="form-input" value={newOption} onChange={e => setNewOption(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && addOption()}
            placeholder="새 옵션 (예: 1.5 핸디, 포인트 오버)" style={{ flex: 1, fontSize: 11, padding: '5px 7px' }} />
          <button type="button" onClick={() => setNewNumeric(v => !v)} title="이 옵션을 고를 때마다 세부 수치를 입력하게 하려면 켜기 (템플릿 안의 '포인트'가 입력값으로 치환됨)"
            style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 3, borderRadius: 5, cursor: 'pointer', padding: '0 8px', fontSize: 10, fontWeight: 700, fontFamily: 'var(--font-body)',
              border: `1px solid ${newNumeric ? 'var(--gold-border)' : 'var(--border)'}`, background: newNumeric ? 'var(--gold-bg)' : 'var(--bg-elevated)', color: newNumeric ? 'var(--gold)' : 'var(--text-secondary)' }}>
            🔢 수치입력
          </button>
          <button type="button" onClick={addOption} disabled={!newOption.trim()}
            style={{ border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', borderRadius: 5, cursor: 'pointer', display: 'flex', alignItems: 'center', padding: '0 8px', flexShrink: 0 }}>
            <Plus size={13} />
          </button>
        </div>
        <div style={{ fontSize: 9, color: 'var(--text-muted)', marginBottom: 8 }}>"수치입력"으로 만든 옵션은 예: "포인트 오버" + 185.5 입력 → "185.5 오버"로 저장됩니다.{onSetOptionStake && <><br />옵션 오른쪽 "기본금액"을 적어두면 그 옵션을 고를 때 베팅금액이 그 금액으로 바뀝니다 (비우면 사이트 기본금액).</>}</div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, overflowY: 'auto', maxHeight: 320 }}>
          {betOptions.length === 0 && <div style={{ fontSize: 10, color: 'var(--text-muted)', padding: '8px 0' }}>등록된 옵션 없음</div>}
          {betOptions.map((opt, i) => (
            <div key={opt} style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '5px 8px', borderRadius: 6, background: 'var(--bg-elevated)', border: '1px solid var(--border)' }}>
              <div style={{ display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
                <button type="button" onClick={() => onReorderBetOption(i, i - 1)} disabled={i === 0}
                  style={{ border: 'none', background: 'none', color: i === 0 ? 'var(--border)' : 'var(--text-muted)', cursor: i === 0 ? 'default' : 'pointer', display: 'flex', padding: 0, lineHeight: 0 }}><ChevronUp size={11} /></button>
                <button type="button" onClick={() => onReorderBetOption(i, i + 1)} disabled={i === betOptions.length - 1}
                  style={{ border: 'none', background: 'none', color: i === betOptions.length - 1 ? 'var(--border)' : 'var(--text-muted)', cursor: i === betOptions.length - 1 ? 'default' : 'pointer', display: 'flex', padding: 0, lineHeight: 0 }}><ChevronDown size={11} /></button>
              </div>
              {editing === opt ? (
                <input autoFocus className="form-input" value={editingValue} onChange={e => setEditingValue(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && e.currentTarget.blur()}
                  onBlur={() => submitRename(opt)}
                  style={{ flex: 1, fontSize: 11, padding: '3px 5px' }} />
              ) : (
                <span style={{ flex: 1, fontSize: 11, fontWeight: 600 }}>{opt}</span>
              )}
              {onSetOptionStake && <OptionStakeInput value={optionStakes?.[opt]} onCommit={v => onSetOptionStake(opt, v)} />}
              <button type="button" onClick={() => onToggleNumericBetOption(opt)} title="세부 수치 입력 옵션으로 전환/해제"
                style={{ border: 'none', background: 'none', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0, fontSize: 11, opacity: numericSet.has(opt) ? 1 : 0.3 }}>🔢</button>
              <button type="button" onClick={() => { setEditing(opt); setEditingValue(opt) }}
                style={{ border: 'none', background: 'none', color: 'var(--text-muted)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}><Pencil size={10} /></button>
              <button type="button" onClick={() => removeOption(opt)}
                style={{ border: 'none', background: 'none', color: 'var(--red)', cursor: 'pointer', display: 'flex', padding: 1, flexShrink: 0 }}><Trash2 size={10} /></button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function SingleBetForm({ site, onClose, onBet, onMultiBet, betOptionStakesBySport, onSetBetOptionStake, defaultSport, baseballOverrides, soccerOverrides, basketballOverrides, volleyballOverrides, teamCandidates, allBetsHistory, leagueCandidates, soccerLeagues, baseballLeagues, basketballLeagues, volleyballLeagues, esportsLeagues, soccerFavoriteLeagues, baseballFavoriteLeagues, basketballFavoriteLeagues, volleyballFavoriteLeagues, esportsFavoriteLeagues, onToggleSoccerLeagueFavorite, onToggleBaseballLeagueFavorite, onToggleBasketballLeagueFavorite, onToggleVolleyballLeagueFavorite, onToggleEsportsLeagueFavorite, soccerTeams, baseballTeams, basketballTeams, volleyballTeams, esportsTeams, onAddSoccerLeague, onAddBaseballLeague, onAddBasketballLeague, onAddVolleyballLeague, onAddEsportsLeague, onRenameSoccerLeague, onDeleteSoccerLeague, onRenameBaseballLeague, onDeleteBaseballLeague, onRenameBasketballLeague, onDeleteBasketballLeague, onRenameVolleyballLeague, onDeleteVolleyballLeague, onRenameEsportsLeague, onDeleteEsportsLeague, onAddSoccerTeam, onAddBaseballTeam, onAddBasketballTeam, onAddVolleyballTeam, onAddEsportsTeam, onRenameSoccerTeam, onDeleteSoccerTeam, onRenameBaseballTeam, onDeleteBaseballTeam, onRenameBasketballTeam, onDeleteBasketballTeam, onRenameVolleyballTeam, onDeleteVolleyballTeam, onRenameEsportsTeam, onDeleteEsportsTeam, quickPicks, betOptionsBySport, numericBetOptionsBySport, onAddBetOption, onDeleteBetOption, onEditBetOption, onReorderBetOption, onToggleNumericBetOption }: {
  site: Site; onClose: () => void; defaultSport: string
  onBet: (sport: string, content: string, odds: number, amount: number, isLive: boolean, league: string, isMock?: boolean) => Promise<boolean>
  onMultiBet: (sport: string, contents: string[], odds: number, amount: number, leagues: string[]) => Promise<boolean>
  betOptionStakesBySport: Record<string, Record<string, number>>
  onSetBetOptionStake: (sport: string, label: string, stake: number | null) => Promise<void>
  quickPicks: string[]
  betOptionsBySport: Record<string, string[]>
  numericBetOptionsBySport: Record<string, string[]>
  onAddBetOption: (sport: string, label: string, numeric: boolean) => Promise<void>
  onDeleteBetOption: (sport: string, label: string) => Promise<void>
  onEditBetOption: (sport: string, oldLabel: string, newLabel: string) => Promise<void>
  onReorderBetOption: (sport: string, fromIndex: number, toIndex: number) => Promise<void>
  onToggleNumericBetOption: (sport: string, label: string) => Promise<void>
  baseballOverrides: LeagueOverride[]; soccerOverrides: LeagueOverride[]
  basketballOverrides: LeagueOverride[]; volleyballOverrides: LeagueOverride[]
  teamCandidates: TeamCandidate[]; allBetsHistory: BetLite[]; leagueCandidates: LeagueCandidate[]
  soccerLeagues: string[]; baseballLeagues: string[]; basketballLeagues: string[]; volleyballLeagues: string[]; esportsLeagues: string[]
  soccerFavoriteLeagues: string[]; baseballFavoriteLeagues: string[]; basketballFavoriteLeagues: string[]; volleyballFavoriteLeagues: string[]; esportsFavoriteLeagues: string[]
  onToggleSoccerLeagueFavorite: (name: string) => Promise<void>; onToggleBaseballLeagueFavorite: (name: string) => Promise<void>
  onToggleBasketballLeagueFavorite: (name: string) => Promise<void>; onToggleVolleyballLeagueFavorite: (name: string) => Promise<void>; onToggleEsportsLeagueFavorite: (name: string) => Promise<void>
  soccerTeams: { league: string; name: string }[]; baseballTeams: { league: string; name: string }[]; basketballTeams: { league: string; name: string }[]; volleyballTeams: { league: string; name: string }[]; esportsTeams: { league: string; name: string }[]
  onAddSoccerLeague: (name: string) => Promise<void>; onAddBaseballLeague: (name: string) => Promise<void>; onAddBasketballLeague: (name: string) => Promise<void>; onAddVolleyballLeague: (name: string) => Promise<void>; onAddEsportsLeague: (name: string) => Promise<void>
  onRenameSoccerLeague: (oldName: string, newName: string) => Promise<void>; onDeleteSoccerLeague: (name: string) => Promise<void>
  onRenameBaseballLeague: (oldName: string, newName: string) => Promise<void>; onDeleteBaseballLeague: (name: string) => Promise<void>
  onRenameBasketballLeague: (oldName: string, newName: string) => Promise<void>; onDeleteBasketballLeague: (name: string) => Promise<void>
  onRenameVolleyballLeague: (oldName: string, newName: string) => Promise<void>; onDeleteVolleyballLeague: (name: string) => Promise<void>
  onRenameEsportsLeague: (oldName: string, newName: string) => Promise<void>; onDeleteEsportsLeague: (name: string) => Promise<void>
  onAddSoccerTeam: (league: string, name: string) => Promise<void>; onAddBaseballTeam: (league: string, name: string) => Promise<void>; onAddBasketballTeam: (league: string, name: string) => Promise<void>; onAddVolleyballTeam: (league: string, name: string) => Promise<void>; onAddEsportsTeam: (league: string, name: string) => Promise<void>
  onRenameSoccerTeam: (league: string, oldName: string, newName: string) => Promise<void>; onDeleteSoccerTeam: (league: string, name: string) => Promise<void>
  onRenameBaseballTeam: (league: string, oldName: string, newName: string) => Promise<void>; onDeleteBaseballTeam: (league: string, name: string) => Promise<void>
  onRenameBasketballTeam: (league: string, oldName: string, newName: string) => Promise<void>; onDeleteBasketballTeam: (league: string, name: string) => Promise<void>
  onRenameVolleyballTeam: (league: string, oldName: string, newName: string) => Promise<void>; onDeleteVolleyballTeam: (league: string, name: string) => Promise<void>
  onRenameEsportsTeam: (league: string, oldName: string, newName: string) => Promise<void>; onDeleteEsportsTeam: (league: string, name: string) => Promise<void>
}) {
  const isusd = site.currency === 'usd'; const unit = isusd ? '$' : '원'
  const defaultAmount = site.default_stake > 0 ? String(site.default_stake) : (isusd ? '5' : '10000')
  const [sport, setSport]       = useState<string>(defaultSport || 'soccer')
  const [content, setContent]   = useState('')
  // 홈/원정 — 베팅 내용 우측 토글. 없음 → 홈 → 원정 → 없음 순으로 클릭할 때마다 바뀌고,
  // 베팅 내용 텍스트에는 섞지 않고 버튼 자체에 "홈"/"원정"으로 표시만 한다. 제출할 때만 내용 뒤에 합쳐진다.
  // LOL(esports)은 홈/원정 개념이 없으므로 같은 버튼이 BO1/BO3/BO5를 순환하도록 바뀐다.
  const [side, setSide] = useState<string>('')
  function cycleSide() {
    // LOL은 BO1/BO3/BO5마다 베팅옵션 목록이 달라서, 바꾸면 고른 옵션도 해제
    if (sport === 'esports') { setSide(prev => prev === '' ? 'BO1' : prev === 'BO1' ? 'BO3' : prev === 'BO3' ? 'BO5' : ''); setSelectedOptions([]) }
    else setSide(prev => prev === '' ? '홈' : prev === '홈' ? '원정' : '')
    // 베팅옵션 칩처럼, 홈/원정(BO1/BO3/BO5)을 고르면 바로 배당을 입력할 수 있게 배당칸으로 커서 이동
    oddsRef.current?.focus()
  }
  // 베팅옵션 — 종목별로 따로 관리되는 자유 등록 옵션 목록(예: "1.5 핸디").
  // 칩을 클릭하면 선택(토글)될 뿐 베팅 내용 텍스트는 건드리지 않고, 베팅 내용 옆에 선택된 옵션이 따로 표시된다.
  // 추가/수정/삭제/순서변경은 실수로 지우는 걸 막기 위해 "옵션 관리" 모달에서만 가능.
  const [optionsManagerOpen, setOptionsManagerOpen] = useState(false)
  const [selectedOptions, setSelectedOptions] = useState<string[]>([])
  // 옵션 목록 키 — LOL은 BO1/BO3/BO5를 골라야 그에 맞는 목록이 나오고(안 고르면 옵션 없음), 나머지 종목은 종목 그대로
  const optKey: string | null = sport === 'esports' ? (side === 'BO1' ? 'esports_bo1' : side === 'BO3' ? 'esports_bo3' : side === 'BO5' ? 'esports_bo5' : null) : sport
  const betOptions = optKey ? betOptionsBySport[optKey] ?? [] : []
  const numericBetOptions = optKey ? numericBetOptionsBySport[optKey] ?? [] : []
  const [lolSetManagerOpen, setLolSetManagerOpen] = useState(false)
  // 베팅 모드: 단폴 / 다폴. 다폴은 리그 없이 경기 내용 여러 개(최대 4개) + 배당/금액 공유.
  // 항상 단폴 기본 (다폴은 필요할 때만 수동으로 전환)
  const [mode, setMode] = useState<'single' | 'multi'>('single')
  // 경기 내용 ①은 content, 나머지(②③④)는 extraContents에 담는다
  const [extraContents, setExtraContents] = useState<string[]>([''])
  const [oddsRaw, setOddsRaw]   = useState('')
  const [amount, setAmount]     = useState(defaultAmount)
  // 기본금액(defaultAmount)이 아직 그대로인 상태에서 금액 버튼을 처음 누르면 그 금액으로 교체하고,
  // 그 다음부터 누르면 기존 금액에 더해짐(직접 입력하거나 초기화해도 다시 "교체" 상태로 돌아감)
  const [amountEdited, setAmountEdited] = useState(false)
  const [isLive, setIsLive]     = useState(false)
  // 모의베팅 — 롤링/잔액에 반영하지 않고 만원 걸었다고 가정해서 통계 "모의" 탭에만 집계
  const [isMock, setIsMock]     = useState(false)
  const mockOn = isMock && mode === 'single'
  const [submitting, setSubmitting] = useState(false)
  // 옵션별 기본 베팅금액 — 그 옵션을 고르면 금액을 그 값으로 바꾸고, 기본금액이 없는 옵션으로 바꾸거나 선택을 풀면
  // (옵션이 바꿔놓은 금액을 손대지 않은 경우에만) 사이트 기본금액으로 되돌린다. 원화 사이트에만 적용.
  const optionStakeApplied = useRef<string | null>(null)
  function stakeForOption(opt: string): number | undefined {
    // LOL 세트 세부옵션("1세트 드래곤 4.5 오버")은 세트 세부옵션 목록에 적어둔 금액을 본다
    const setM = sport === 'esports' ? opt.match(/^\d+세트 (.+)$/) : null
    if (setM) {
      const ss = betOptionStakesBySport['esports_set'] ?? {}
      if (ss[setM[1]]) return ss[setM[1]]
      const t = (numericBetOptionsBySport['esports_set'] ?? []).find(x => extractNumericTemplateValueFromText(x, setM[1]) !== null)
      return t ? ss[t] : undefined
    }
    const stakes = optKey ? betOptionStakesBySport[optKey] ?? {} : {}
    if (stakes[opt]) return stakes[opt]
    // 수치입력 옵션은 "185.5 오버"처럼 값이 채워진 문구로 선택되므로 원래 템플릿을 찾아서 본다
    const tpl = numericBetOptions.find(t => extractNumericTemplateValueFromText(t, opt) !== null)
    return tpl ? stakes[tpl] : undefined
  }
  function selectOptions(opts: string[]) {
    setSelectedOptions(opts)
    if (isusd) return
    const stake = opts[0] ? stakeForOption(opts[0]) : undefined
    if (stake) {
      setAmount(String(stake)); setAmountEdited(true)
      optionStakeApplied.current = String(stake)
    } else if (optionStakeApplied.current !== null) {
      if (amount === optionStakeApplied.current) { setAmount(defaultAmount); setAmountEdited(false) }
      optionStakeApplied.current = null
    }
  }
  const contentRef = useRef<HTMLInputElement>(null)
  const oddsRef = useRef<HTMLInputElement>(null)
  const oddsV = parseOdds(oddsRaw)
  const stakeN = isusd ? (Number(amount) || 0) : (Number(amount.replace(/,/g, "")) || 0)
  const hotkeys = isusd ? [5, 10] : [5000, 10000, 20000]
  // 종목별 리그/팀 등록 데이터 + 관리 함수를 한데 묶어, sport 값 하나로 바로 찾아 쓸 수 있게 함.
  // 축구/야구/농구/배구/LOL만 리그 관리 대상(하키/기타는 리그 개념이 없어 undefined).
  type SportLeagueBundle = {
    teams: { league: string; name: string }[]; leagues: string[]; favoriteLeagues: string[]
    addLeague: (name: string) => Promise<void>; renameLeague: (oldName: string, newName: string) => Promise<void>; deleteLeague: (name: string) => Promise<void>
    toggleFavorite: (name: string) => Promise<void>
    addTeam: (league: string, name: string) => Promise<void>; renameTeam: (league: string, oldName: string, newName: string) => Promise<void>; deleteTeam: (league: string, name: string) => Promise<void>
  }
  const LEAGUE_BUNDLES: Partial<Record<string, SportLeagueBundle>> = {
    soccer: { teams: soccerTeams, leagues: soccerLeagues, favoriteLeagues: soccerFavoriteLeagues, addLeague: onAddSoccerLeague, renameLeague: onRenameSoccerLeague, deleteLeague: onDeleteSoccerLeague, toggleFavorite: onToggleSoccerLeagueFavorite, addTeam: onAddSoccerTeam, renameTeam: onRenameSoccerTeam, deleteTeam: onDeleteSoccerTeam },
    baseball: { teams: baseballTeams, leagues: baseballLeagues, favoriteLeagues: baseballFavoriteLeagues, addLeague: onAddBaseballLeague, renameLeague: onRenameBaseballLeague, deleteLeague: onDeleteBaseballLeague, toggleFavorite: onToggleBaseballLeagueFavorite, addTeam: onAddBaseballTeam, renameTeam: onRenameBaseballTeam, deleteTeam: onDeleteBaseballTeam },
    basketball: { teams: basketballTeams, leagues: basketballLeagues, favoriteLeagues: basketballFavoriteLeagues, addLeague: onAddBasketballLeague, renameLeague: onRenameBasketballLeague, deleteLeague: onDeleteBasketballLeague, toggleFavorite: onToggleBasketballLeagueFavorite, addTeam: onAddBasketballTeam, renameTeam: onRenameBasketballTeam, deleteTeam: onDeleteBasketballTeam },
    volleyball: { teams: volleyballTeams, leagues: volleyballLeagues, favoriteLeagues: volleyballFavoriteLeagues, addLeague: onAddVolleyballLeague, renameLeague: onRenameVolleyballLeague, deleteLeague: onDeleteVolleyballLeague, toggleFavorite: onToggleVolleyballLeagueFavorite, addTeam: onAddVolleyballTeam, renameTeam: onRenameVolleyballTeam, deleteTeam: onDeleteVolleyballTeam },
    esports: { teams: esportsTeams, leagues: esportsLeagues, favoriteLeagues: esportsFavoriteLeagues, addLeague: onAddEsportsLeague, renameLeague: onRenameEsportsLeague, deleteLeague: onDeleteEsportsLeague, toggleFavorite: onToggleEsportsLeagueFavorite, addTeam: onAddEsportsTeam, renameTeam: onRenameEsportsTeam, deleteTeam: onDeleteEsportsTeam },
  }
  const leagueBundle = LEAGUE_BUNDLES[sport]
  const trimmedContent = content.trim()
  // "베팅 내용" 필드는 팀 이름만 입력하는 자리이므로, 정확히 일치하는 등록된 팀이 있으면 그 리그를 자동으로 채택한다.
  const matchedTeam = leagueBundle?.teams.find(t => t.name === trimmedContent)
  const detectedLeague = matchedTeam?.league ?? ''
  // 두 글자만 입력해도 등록된 팀 중 포함하는 이름을 추천 — 정확히 일치하면(matchedTeam) 더 이상 추천할 필요 없음
  const teamSuggestions = leagueBundle && trimmedContent && !matchedTeam
    ? leagueBundle.teams.filter(t => t.name.toLowerCase().includes(trimmedContent.toLowerCase())).slice(0, 8)
    : []
  const [registeringTeam, setRegisteringTeam] = useState(false)
  const [regLeagueValue, setRegLeagueValue] = useState('')
  const [leagueMgmtOpen, setLeagueMgmtOpen] = useState(false)
  const regLeagueSuggestions = leagueBundle && registeringTeam
    ? leagueBundle.leagues.filter(lg => lg.toLowerCase().includes(regLeagueValue.trim().toLowerCase()) && lg !== regLeagueValue.trim())
    : []
  useEffect(() => { setRegisteringTeam(false); setRegLeagueValue(''); setLeagueMgmtOpen(false) }, [sport])
  async function submitTeamRegister() {
    if (!leagueBundle) return
    const team = trimmedContent; const lg = regLeagueValue.trim()
    if (!team || !lg) return
    await leagueBundle.addLeague(lg)
    await leagueBundle.addTeam(lg, team)
    // 강등/승격으로 리그가 바뀌는 경우 기존 리그의 매핑을 남겨두면 같은 팀이 두 리그에 중복 등록되므로 이전 매핑은 지운다
    if (matchedTeam && matchedTeam.league !== lg) await leagueBundle.deleteTeam(matchedTeam.league, team)
    setRegisteringTeam(false); setRegLeagueValue('')
  }

  // 리그 직접 입력 — 팀 매핑 없이 리그 이름만 등록해두고, 베팅추가에서 그 이름을 직접 골라 쓴다.
  // 한 글자만 입력해도 등록된 리그 중 포함하는 이름을 추천하고, 방향키+엔터로 선택할 수 있다.
  const LEAGUE_NAMES_BY_SPORT: Partial<Record<string, string[]>> = {
    soccer: soccerLeagues, baseball: baseballLeagues, basketball: basketballLeagues, volleyball: volleyballLeagues, esports: esportsLeagues,
  }
  const ADD_LEAGUE_NAME_BY_SPORT: Partial<Record<string, (name: string) => Promise<void>>> = {
    soccer: onAddSoccerLeague, baseball: onAddBaseballLeague, basketball: onAddBasketballLeague, volleyball: onAddVolleyballLeague, esports: onAddEsportsLeague,
  }
  const RENAME_LEAGUE_NAME_BY_SPORT: Partial<Record<string, (oldName: string, newName: string) => Promise<void>>> = {
    soccer: onRenameSoccerLeague, baseball: onRenameBaseballLeague, basketball: onRenameBasketballLeague, volleyball: onRenameVolleyballLeague, esports: onRenameEsportsLeague,
  }
  const DELETE_LEAGUE_NAME_BY_SPORT: Partial<Record<string, (name: string) => Promise<void>>> = {
    soccer: onDeleteSoccerLeague, baseball: onDeleteBaseballLeague, basketball: onDeleteBasketballLeague, volleyball: onDeleteVolleyballLeague, esports: onDeleteEsportsLeague,
  }
  const sportLeagueNames = LEAGUE_NAMES_BY_SPORT[sport]
  const [leagueInput, setLeagueInput] = useState('')
  const [leagueSuggestOpen, setLeagueSuggestOpen] = useState(false)
  const [leagueShowAll, setLeagueShowAll] = useState(false)
  const [leagueHighlight, setLeagueHighlight] = useState(-1)
  const [leagueOnlyMgmtOpen, setLeagueOnlyMgmtOpen] = useState(false)
  const trimmedLeagueInput = leagueInput.trim()
  // 빈칸에서 더블클릭하면 등록된 리그 전체를 드롭다운으로 보여준다 (가나다순)
  const leagueInputSuggestions = !sportLeagueNames ? [] : trimmedLeagueInput
    ? sportLeagueNames.filter(lg => lg.toLowerCase().includes(trimmedLeagueInput.toLowerCase()) && lg !== trimmedLeagueInput).slice(0, 8)
    : leagueShowAll ? [...sportLeagueNames].sort(leagueNameCompare) : []
  // 다른 종목 팀을 골라 종목이 바뀐 경우엔 그 팀의 리그를 넣는다 (종목이 바뀌면 리그칸을 비우므로 여기서 채운다)
  const pendingLeagueRef = useRef('')
  useEffect(() => { setLeagueInput(pendingLeagueRef.current); pendingLeagueRef.current = ''; setLeagueSuggestOpen(false); setLeagueShowAll(false); setLeagueHighlight(-1); setLeagueOnlyMgmtOpen(false) }, [sport])
  function onLeagueInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!leagueSuggestOpen || leagueInputSuggestions.length === 0) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setLeagueHighlight(i => Math.min(i + 1, leagueInputSuggestions.length - 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setLeagueHighlight(i => Math.max(i - 1, 0)) }
    else if (e.key === 'Enter' && leagueHighlight >= 0) {
      e.preventDefault()
      setLeagueInput(leagueInputSuggestions[leagueHighlight]); setLeagueSuggestOpen(false); setLeagueHighlight(-1)
    } else if (e.key === 'Escape') { setLeagueSuggestOpen(false); setLeagueHighlight(-1) }
  }

  // 리그 관리에서 리그별로 등록한 팀 — 베팅 내용에 한 글자만 써도 추천, 고르거나 정확히 입력하면 그 팀의 리그를 자동 선택
  // (자동 선택된 리그는 그냥 리그 입력칸 값이라, 챔스처럼 다른 대회면 지우고 다른 리그를 골라도 된다)
  const TEAMS_BY_SPORT: Partial<Record<string, { league: string; name: string }[]>> = {
    soccer: soccerTeams, baseball: baseballTeams, basketball: basketballTeams, volleyball: volleyballTeams, esports: esportsTeams,
  }
  const ADD_TEAM_BY_SPORT: Partial<Record<string, (league: string, name: string) => Promise<void>>> = {
    soccer: onAddSoccerTeam, baseball: onAddBaseballTeam, basketball: onAddBasketballTeam, volleyball: onAddVolleyballTeam, esports: onAddEsportsTeam,
  }
  const DELETE_TEAM_BY_SPORT: Partial<Record<string, (league: string, name: string) => Promise<void>>> = {
    soccer: onDeleteSoccerTeam, baseball: onDeleteBaseballTeam, basketball: onDeleteBasketballTeam, volleyball: onDeleteVolleyballTeam, esports: onDeleteEsportsTeam,
  }
  const RENAME_TEAM_BY_SPORT: Partial<Record<string, (league: string, oldName: string, newName: string) => Promise<void>>> = {
    soccer: onRenameSoccerTeam, baseball: onRenameBaseballTeam, basketball: onRenameBasketballTeam, volleyball: onRenameVolleyballTeam, esports: onRenameEsportsTeam,
  }
  const sportTeams = TEAMS_BY_SPORT[sport] ?? []
  // 팀 이름 추천은 모든 종목 공용 (단폴·다폴 모두) — 단폴에서 다른 종목 팀을 고르면 그 종목으로 바꾼다
  const allSportTeams = useMemo(() => Object.entries(TEAMS_BY_SPORT).flatMap(([sp, ts]) => (ts ?? []).map(t => ({ ...t, sport: sp }))), [soccerTeams, baseballTeams, basketballTeams, volleyballTeams, esportsTeams]) // eslint-disable-line react-hooks/exhaustive-deps
  // 자동으로 채운 리그를 기억 — 사용자가 직접 바꾼 리그는 덮어쓰지 않는다
  const autoLeagueRef = useRef('')
  function pickTeamLeague(_name: string, league: string, teamSport?: string) {
    autoLeagueRef.current = league; setLeagueSuggestOpen(false)
    if (teamSport && teamSport !== sport) { pendingLeagueRef.current = league; setSport(teamSport); return }
    setLeagueInput(league)
  }
  const skipFirstTeamLeagueEffect = useRef(true)
  useEffect(() => {
    if (skipFirstTeamLeagueEffect.current) { skipFirstTeamLeagueEffect.current = false; return }
    // 두 팀("A, B" / "A vs B")이면 앞 팀 기준으로 리그를 찾는다
    const name = content.split(/,| vs /)[0].trim()
    const matches = sportTeams.filter(t => t.name === name)
    if (matches.length === 0) return
    setLeagueInput(cur => {
      const c = cur.trim()
      if (matches.some(m => m.league === c)) return cur  // 이미 그 팀의 리그 중 하나가 골라져 있으면 그대로
      if (c && c !== autoLeagueRef.current) return cur    // 직접 고른 리그는 유지
      autoLeagueRef.current = matches[0].league
      return matches[0].league
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content])

  // 베팅옵션은 종목별로 따로 관리되므로, 종목을 바꾸면 이전 종목에서 선택했던 옵션/홈원정·BO값은 해제
  // (경기 일정에서 다른 종목 팀을 골라 종목이 바뀐 경우엔 고른 홈/원정을 넣는다)
  const pendingSideRef = useRef('')
  useEffect(() => { setSelectedOptions([]); setSide(pendingSideRef.current); pendingSideRef.current = '' }, [sport])

  // 경기 일정 (끝나지 않은 경기) — 팀 이름 칸을 누르면 드롭다운으로 뜬다
  const [scheduleRows, setScheduleRows] = useState<Awaited<ReturnType<typeof loadSchedules>>>([])
  useEffect(() => { loadSchedules().then(setScheduleRows).catch(() => {}) }, [])
  const pickGames = useMemo(() => upcomingForBet(scheduleRows, allSportTeams), [scheduleRows, allSportTeams])
  function pickGame(g: BetPickGame, which: 'home' | 'away' | 'both') {
    const sd = which === 'home' ? '홈' : which === 'away' ? '원정' : ''
    autoLeagueRef.current = g.league; setLeagueSuggestOpen(false)
    if (g.state === 'live') setIsLive(true)
    if (g.sport !== sport) { pendingLeagueRef.current = g.league; pendingSideRef.current = sd; setSport(g.sport) }
    else { setLeagueInput(g.league); setSide(sd) }
    setTimeout(() => oddsRef.current?.focus(), 0)
  }

  function handleOdds(raw: string) {
    const clean = raw.replace(/[^0-9.]/g, '')
    if (/^\d{3}$/.test(clean)) setOddsRaw((Number(clean) / 100).toFixed(2))
    else setOddsRaw(clean)
  }
  // 다폴 다리도 "A, B" → "A vs B"
  const multiContents = [content, ...extraContents].map(joinTeamsVs)
  const multiFilled = multiContents.every(c => !!c)

  function addLeg() {
    setExtraContents(p => p.length + 1 >= MULTI_MAX_LEGS ? p : [...p, ''])
  }
  function removeLeg(idx: number) {
    setExtraContents(p => p.filter((_, i) => i !== idx))
  }

  async function submit() {
    if (!content.trim() || oddsV <= 0 || (stakeN <= 0 && !mockOn)) return
    if (mode === 'multi' && !multiFilled) return
    setSubmitting(true)
    // 홈/원정, 베팅옵션은 입력창 텍스트에는 안 보이고 옆에 뱃지로만 표시되다가, 제출할 때 베팅 내용 뒤에 합쳐진다.
    // 베팅옵션을 아무것도 안 골랐으면 "승리"로 처리
    // 쉼표로 두 팀을 적었으면 "A vs B"로 ("T1, GEN" → "T1 vs GEN")
    const teamText = joinTeamsVs(content)
    const finalContent = mode === 'single' ? [teamText, side, ...(selectedOptions.length ? selectedOptions : ['승리'])].filter(Boolean).join(' ') : content
    const ok = mode === 'multi'
      ? await onMultiBet(sport, multiContents, oddsV, stakeN, multiContents.map(() => ''))
      : await onBet(sport, finalContent, oddsV, mockOn ? MOCK_STAKE : stakeN, isLive, SHOW_LEAGUE_UI ? detectedLeague : trimmedLeagueInput, mockOn)
    setSubmitting(false)
    if (ok) onClose()
  }

  const modeTabs = (
      <div style={{ display: 'flex', gap: 4, marginBottom: 4 }}>
        <button type="button" onClick={() => setMode('single')} style={{
          flex: 1, padding: '6px 0', borderRadius: 'var(--radius-sm)', cursor: 'pointer',
          fontSize: 11, fontWeight: 700, fontFamily: 'var(--font-body)',
          border: `1px solid ${mode === 'single' ? 'var(--gold-border)' : 'var(--border)'}`,
          background: mode === 'single' ? 'var(--gold-bg)' : 'var(--bg-elevated)',
          color: mode === 'single' ? 'var(--gold)' : 'var(--text-secondary)',
        }}>단폴</button>
        <button type="button" onClick={() => { setMode('multi'); setSport('other') }} style={{
          flex: 1, padding: '6px 0', borderRadius: 'var(--radius-sm)', cursor: 'pointer',
          fontSize: 11, fontWeight: 700, fontFamily: 'var(--font-body)',
          border: `1px solid ${mode === 'multi' ? 'var(--purple-border)' : 'var(--border)'}`,
          background: mode === 'multi' ? 'var(--purple-bg)' : 'var(--bg-elevated)',
          color: mode === 'multi' ? 'var(--purple)' : 'var(--text-secondary)',
        }}>다폴</button>
      </div>
  )

  return (
    <div className="inline-bet-form">
      {modeTabs}
      {mode === 'single' && (
        <SportButtonGroup value={sport} onChange={v => { setSport(v); contentRef.current?.focus() }} />
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, alignItems: 'stretch' }}>
        <div style={{ flex: '1 1 140px', minWidth: 0 }}>
          <TeamContentInput inputRef={contentRef} placeholder={mode === 'multi' ? `팀 이름 ${LEG_MARKS[0]} (두 팀이면 쉼표 ,)` : TEAM_INPUT_PLACEHOLDER} value={content} onChange={setContent}
            candidates={[]} allBets={allBetsHistory} autoFocus onEnter={submit} quickPicks={mode === 'multi' ? quickPicks : undefined}
            teams={allSportTeams} onPickTeam={mode === 'single' ? pickTeamLeague : undefined} currentSport={mode === 'single' ? sport : undefined} multiTeam
            games={pickGames} onPickGame={mode === 'single' ? pickGame : undefined} />
        </div>
        {mode === 'single' && (
          <button type="button" onClick={cycleSide} style={{
            flexShrink: 0, width: 46, borderRadius: 'var(--radius-sm)', cursor: 'pointer',
            fontSize: 11, fontWeight: 700, fontFamily: 'var(--font-body)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: `1px solid ${side ? 'var(--gold-border)' : 'var(--border)'}`,
            background: side ? 'var(--gold-bg)' : 'var(--bg-elevated)',
            color: side ? 'var(--gold)' : 'var(--text-secondary)',
          }}>{side || '없음'}</button>
        )}
      </div>
      {mode === 'single' && sportLeagueNames && (
        <div style={{ position: 'relative', marginTop: 4 }}>
          <div style={{ display: 'flex', gap: 4 }}>
            <input className="form-input" value={leagueInput}
              onChange={e => { setLeagueInput(e.target.value); setLeagueSuggestOpen(true); setLeagueHighlight(-1); setLeagueShowAll(false) }}
              onFocus={() => setLeagueSuggestOpen(true)}
              onDoubleClick={() => { if (!trimmedLeagueInput) { setLeagueShowAll(true); setLeagueSuggestOpen(true) } }}
              onBlur={() => setTimeout(() => { setLeagueSuggestOpen(false); setLeagueShowAll(false) }, 150)}
              onKeyDown={onLeagueInputKeyDown}
              placeholder="리그 (직접 입력, 선택 — 빈칸에서 더블클릭 시 목록)" style={{ flex: 1, fontSize: 11, padding: '5px 7px' }} />
            <button type="button" onClick={() => setLeagueOnlyMgmtOpen(true)} title="리그 관리"
              style={{ width: 30, flexShrink: 0, borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Settings size={13} />
            </button>
          </div>
          {leagueSuggestOpen && leagueInputSuggestions.length > 0 && (
            <div style={{ position: 'absolute', top: '100%', left: 0, right: 34, zIndex: 20, marginTop: 2, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 14px rgba(0,0,0,0.3)', maxHeight: 160, overflowY: 'auto' }}>
              {leagueInputSuggestions.map((lg, i) => (
                <div key={lg} onMouseDown={() => { setLeagueInput(lg); setLeagueSuggestOpen(false); setLeagueHighlight(-1); setLeagueShowAll(false) }}
                  onMouseEnter={() => setLeagueHighlight(i)}
                  style={{ padding: '6px 8px', cursor: 'pointer', fontSize: 11, fontWeight: i === leagueHighlight ? 700 : 600, color: i === leagueHighlight ? 'var(--gold)' : 'var(--text-primary)', background: i === leagueHighlight ? 'var(--gold-bg)' : 'transparent' }}>
                  {lg}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
      {leagueOnlyMgmtOpen && sportLeagueNames && (
        <LeagueOnlyManageModal
          sportLabel={SPORTS.find(s => s.value === sport)?.label ?? sport}
          leagues={sportLeagueNames}
          onClose={() => setLeagueOnlyMgmtOpen(false)}
          onAddLeague={ADD_LEAGUE_NAME_BY_SPORT[sport]!}
          onRenameLeague={RENAME_LEAGUE_NAME_BY_SPORT[sport]!}
          onDeleteLeague={DELETE_LEAGUE_NAME_BY_SPORT[sport]!}
          teams={sportTeams}
          onAddTeam={ADD_TEAM_BY_SPORT[sport]}
          onDeleteTeam={DELETE_TEAM_BY_SPORT[sport]}
          onRenameTeam={RENAME_TEAM_BY_SPORT[sport]}
        />
      )}
      {SHOW_LEAGUE_UI && mode === 'single' && leagueBundle && (
        <div style={{ position: 'relative', marginTop: 4 }}>
          {teamSuggestions.length > 0 && (
            <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 6, marginBottom: 4, maxHeight: 130, overflowY: 'auto' }}>
              {teamSuggestions.map(t => (
                <div key={`${t.league}-${t.name}`} onMouseDown={() => setContent(t.name)}
                  style={{ padding: '5px 8px', cursor: 'pointer', fontSize: 11, display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontWeight: 700, color: 'var(--gold)' }}>{t.name}</span>
                  <span style={{ color: 'var(--text-muted)', fontSize: 9 }}>{t.league}</span>
                </div>
              ))}
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {matchedTeam ? (
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>리그: <span style={{ color: 'var(--gold)', fontWeight: 700 }}>{matchedTeam.league}</span></span>
            ) : trimmedContent ? (
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>미등록 팀</span>
            ) : (
              <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>팀 이름 입력 시 리그 자동 표시</span>
            )}
            {trimmedContent && (
              <button type="button" onClick={() => { setRegisteringTeam(r => !r); setRegLeagueValue(matchedTeam?.league ?? '') }}
                title={matchedTeam ? '리그 수정' : '팀 등록'}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 9, fontWeight: 700, padding: '3px 7px', borderRadius: 5, cursor: 'pointer', fontFamily: 'var(--font-body)',
                  border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)' }}>
                {matchedTeam ? <Pencil size={9} /> : <Plus size={9} />} {matchedTeam ? '리그수정' : '팀등록'}
              </button>
            )}
            <button type="button" onClick={() => setLeagueMgmtOpen(true)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 9, fontWeight: 700, padding: '3px 7px', borderRadius: 5, cursor: 'pointer', fontFamily: 'var(--font-body)',
                border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', marginLeft: 'auto' }}>
              <Settings size={9} /> 리그 관리 ({leagueBundle.leagues.length})
            </button>
          </div>

          {registeringTeam && (
            <div style={{ position: 'relative', marginTop: 4 }}>
              <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                <input className="form-input" value={regLeagueValue} autoFocus onChange={e => setRegLeagueValue(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && submitTeamRegister()}
                  placeholder={matchedTeam ? '변경할 리그 (강등/승격 시 수정)' : '이 팀의 리그 (예: K리그2)'}
                  style={{ flex: 1, fontSize: 10, padding: '4px 6px' }} />
                <button type="button" onClick={submitTeamRegister} disabled={!regLeagueValue.trim()}
                  style={{ border: '1px solid var(--gold-border)', background: 'var(--gold-bg)', color: 'var(--gold)', borderRadius: 5, cursor: 'pointer', flexShrink: 0, display: 'flex', padding: '4px 6px' }}><Check size={11} /></button>
                <button type="button" onClick={() => setRegisteringTeam(false)}
                  style={{ border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', borderRadius: 5, cursor: 'pointer', flexShrink: 0, display: 'flex', padding: '4px 6px' }}><X size={11} /></button>
              </div>
              {regLeagueSuggestions.length > 0 && (
                <div style={{ position: 'absolute', top: '100%', left: 0, right: 62, zIndex: 20, marginTop: 2, background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 14px rgba(0,0,0,0.3)', maxHeight: 140, overflowY: 'auto' }}>
                  {regLeagueSuggestions.map(lg => (
                    <div key={lg} onMouseDown={() => setRegLeagueValue(lg)}
                      style={{ padding: '6px 8px', cursor: 'pointer', fontSize: 11, fontWeight: 600, color: 'var(--text-primary)' }}>{lg}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
      {SHOW_LEAGUE_UI && leagueMgmtOpen && leagueBundle && (
        <LeagueManageModal
          sport={sport as StructuredSport} leagues={leagueBundle.leagues} favoriteLeagues={leagueBundle.favoriteLeagues} teams={leagueBundle.teams}
          onClose={() => setLeagueMgmtOpen(false)}
          onAddLeague={leagueBundle.addLeague} onRenameLeague={leagueBundle.renameLeague} onDeleteLeague={leagueBundle.deleteLeague} onToggleFavoriteLeague={leagueBundle.toggleFavorite}
          onAddTeam={leagueBundle.addTeam} onRenameTeam={leagueBundle.renameTeam} onDeleteTeam={leagueBundle.deleteTeam}
        />
      )}
      {mode === 'single' && sport === 'esports' && !optKey && (
        <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>BO1 / BO3 / BO5를 먼저 고르면 그에 맞는 베팅옵션이 나옵니다</div>
      )}
      {mode === 'single' && sport === 'esports' && optKey && (
        <LolOptionChips key={optKey} options={betOptions} numericOptions={numericBetOptions}
          setOptions={betOptionsBySport['esports_set'] ?? []} numericSetOptions={numericBetOptionsBySport['esports_set'] ?? []}
          selected={selectedOptions} onSelect={selectOptions}
          onManage={() => setOptionsManagerOpen(true)} onManageSet={() => setLolSetManagerOpen(true)} oddsRef={oddsRef} />
      )}
      {mode === 'single' && sport !== 'esports' && (
        <BetOptionChips options={betOptions} numericOptions={numericBetOptions} selected={selectedOptions}
          onSelect={selectOptions} onManage={() => setOptionsManagerOpen(true)} oddsRef={oddsRef} halfPoint={sport === 'basketball' || sport === 'volleyball'} />
      )}
      {optionsManagerOpen && optKey && (
        <BetOptionsManagerModal sportLabel={sport === 'esports' ? `LOL ${side}` : SPORTS.find(s => s.value === sport)?.label ?? sport} betOptions={betOptions} numericOptions={numericBetOptions} onClose={() => setOptionsManagerOpen(false)}
          onAddBetOption={(label, numeric) => onAddBetOption(optKey, label, numeric)}
          onDeleteBetOption={label => onDeleteBetOption(optKey, label)}
          onEditBetOption={(oldLabel, newLabel) => onEditBetOption(optKey, oldLabel, newLabel)}
          onReorderBetOption={(from, to) => onReorderBetOption(optKey, from, to)}
          onToggleNumericBetOption={label => onToggleNumericBetOption(optKey, label)}
          optionStakes={betOptionStakesBySport[optKey] ?? {}} onSetOptionStake={(label, stake) => onSetBetOptionStake(optKey, label, stake)} />
      )}
      {lolSetManagerOpen && (
        <BetOptionsManagerModal sportLabel="LOL 세트 세부" betOptions={betOptionsBySport['esports_set'] ?? []} numericOptions={numericBetOptionsBySport['esports_set'] ?? []} onClose={() => setLolSetManagerOpen(false)}
          onAddBetOption={(label, numeric) => onAddBetOption('esports_set', label, numeric)}
          onDeleteBetOption={label => onDeleteBetOption('esports_set', label)}
          onEditBetOption={(oldLabel, newLabel) => onEditBetOption('esports_set', oldLabel, newLabel)}
          onReorderBetOption={(from, to) => onReorderBetOption('esports_set', from, to)}
          onToggleNumericBetOption={label => onToggleNumericBetOption('esports_set', label)}
          optionStakes={betOptionStakesBySport['esports_set'] ?? {}} onSetOptionStake={(label, stake) => onSetBetOptionStake('esports_set', label, stake)} />
      )}
      {mode === 'single' && !isusd && trimmedContent && trimmedLeagueInput && oddsV > 0 && (side || selectedOptions.length > 0) && (
        <BetOptionHistoryHint
          sport={sport} league={trimmedLeagueInput} side={side} options={selectedOptions} odds={oddsV} allBets={allBetsHistory}
          onPickStake={v => { setAmount(String(v)); setAmountEdited(true) }}
        />
      )}
      {mode === 'multi' && extraContents.map((c, i) => (
        <div key={i} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <TeamContentInput placeholder={`팀 이름 ${LEG_MARKS[i + 1] ?? i + 2} (두 팀이면 쉼표 ,)`} value={c}
              onChange={v => setExtraContents(p => p.map((pc, pi) => pi === i ? v : pc))}
              candidates={[]} allBets={allBetsHistory} onEnter={submit} quickPicks={quickPicks} teams={allSportTeams} multiTeam />
          </div>
          {i === extraContents.length - 1 && extraContents.length + 1 < MULTI_MAX_LEGS ? (
            <button type="button" onClick={addLeg} title="다리 추가" style={{
              width: 34, height: 34, flexShrink: 0, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)',
              background: 'var(--bg-elevated)', color: 'var(--text-secondary)', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}><Plus size={14} /></button>
          ) : extraContents.length > 1 ? (
            <button type="button" onClick={() => removeLeg(i)} title="다리 삭제" style={{
              width: 34, height: 34, flexShrink: 0, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)',
              background: 'var(--bg-elevated)', color: 'var(--text-muted)', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}><X size={14} /></button>
          ) : <div style={{ width: 34, flexShrink: 0 }} />}
        </div>
      ))}
      <input ref={oddsRef} className="form-input inline-bet-input" placeholder="배당 (125=1.25)" value={oddsRaw}
        onChange={e => handleOdds(e.target.value)}
        onKeyDown={e => e.key === 'Enter' && submit()}
        onBlur={e => { const n = parseOdds(e.target.value); if (n > 0) setOddsRaw(n.toFixed(2)) }} />
      {oddsV > 0 && <div style={{ fontSize: 9, color: 'var(--gold)', fontWeight: 700, textAlign: 'right' }}>→ {oddsV.toFixed(2)}</div>}
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <input className="form-input inline-bet-input stake-input" type="text" inputMode={isusd ? 'decimal' : 'numeric'} placeholder={`금액 (${unit})`}
          value={mockOn ? `모의 ${MOCK_STAKE.toLocaleString()}원` : isusd ? amount : (stakeN > 0 ? stakeN.toLocaleString() : amount)}
          disabled={mockOn}
          style={{ flex: 1, MozAppearance: 'textfield', ...(mockOn ? { color: 'var(--purple)', fontWeight: 700 } : {}) } as React.CSSProperties}
          onChange={e => {
            setAmountEdited(true)
            if (isusd) {
              const v = e.target.value
              if (v === '' || /^\d*\.?\d{0,2}$/.test(v)) setAmount(v)
            } else {
              const raw = e.target.value.replace(/,/g, '')
              if (raw === '' || /^\d+$/.test(raw)) setAmount(raw)
            }
          }}
          onKeyDown={e => e.key === 'Enter' && submit()} />
        <button onClick={() => { setAmount(''); setAmountEdited(false) }} style={{ padding: '0 8px', height: 34, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 10, fontWeight: 700, fontFamily: 'var(--font-body)', whiteSpace: 'nowrap', flexShrink: 0 }}>초기화</button>
        {mode === 'single' && (
          <button type="button" onClick={() => setIsMock(v => !v)} title={isMock ? '모의베팅 켜짐 — 롤링/잔액 미반영, 만원 기준으로 통계 모의 탭에만 집계' : '모의베팅으로 등록 (롤링/잔액 미반영)'} style={{
            padding: '0 8px', height: 34, borderRadius: 'var(--radius-sm)', cursor: 'pointer', fontSize: 10, fontWeight: 700, fontFamily: 'var(--font-body)', whiteSpace: 'nowrap', flexShrink: 0,
            border: `1px solid ${isMock ? 'var(--purple-border)' : 'var(--border)'}`,
            background: isMock ? 'var(--purple-bg)' : 'var(--bg-elevated)',
            color: isMock ? 'var(--purple)' : 'var(--text-secondary)',
          }}>모의베팅</button>
        )}
      </div>
      {!mockOn && <div style={{ display: 'flex', gap: 4 }}>
        {hotkeys.map(hk => (
          <button key={hk} className="hotkey-btn" onClick={() => {
            if (!amountEdited) {
              setAmount(String(hk))
              setAmountEdited(true)
              return
            }
            const cur = isusd ? (Number(amount) || 0) : (Number(amount.replace(/,/g,'')) || 0)
            setAmount(String(cur + hk))
          }}>
            +{isusd ? `$${hk}` : `${hk.toLocaleString()}`}
          </button>
        ))}
      </div>}
      {mockOn ? (
        <div style={{ fontSize: 9, fontWeight: 700, display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--purple)' }}>모의 {MOCK_STAKE.toLocaleString()}원 기준</span>
          {oddsV > 0 && <span style={{ color: 'var(--green)' }}>예상 수익 +{Math.round(MOCK_STAKE * (oddsV - 1)).toLocaleString()}원</span>}
          <span style={{ color: 'var(--red)' }}>예상 손실 -{MOCK_STAKE.toLocaleString()}원</span>
        </div>
      ) : oddsV > 0 && stakeN > 0 && (
        <div style={{ fontSize: 9, color: 'var(--green)', fontWeight: 700, textAlign: 'right' }}>
          예상 +{isusd ? '$' : ''}{(isusd ? (stakeN * (oddsV - 1)).toFixed(2) : Math.round(stakeN * (oddsV - 1)).toLocaleString())}{isusd ? '' : '원'}
        </div>
      )}
      <div style={{ display: 'flex', gap: 5 }}>
        {mode === 'single' && (
          <button type="button" onClick={() => setIsLive(v => !v)} title={isLive ? '라이브 켜짐 (누르면 끄기)' : '라이브 꺼짐 (누르면 켜기)'} style={{
            width: 30, height: 30, borderRadius: 'var(--radius-sm)', cursor: 'pointer', flexShrink: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            border: `1px solid ${isLive ? 'var(--red)' : 'var(--border)'}`,
            background: isLive ? 'var(--red)' : 'var(--bg-elevated)' }}>
            <span style={{ width: 9, height: 9, borderRadius: '50%', flexShrink: 0, background: isLive ? '#fff' : 'var(--text-muted)' }} />
          </button>
        )}
        <button className="btn btn-primary" style={{ flex: 1, fontSize: 12, padding: '7px 0', justifyContent: 'center' }}
          onClick={submit} disabled={!content || (mode === 'multi' && !multiFilled) || oddsV <= 0 || (stakeN <= 0 && !mockOn) || submitting}>
          {mockOn ? '모의 등록' : '등록'}
        </button>
        <button className="btn btn-ghost" style={{ padding: '7px 10px' }} onClick={onClose}><X size={12} /></button>
      </div>
    </div>
  )
}

/* ── 인라인 베팅폼 (게임 롤링 — 금액만 입력, 그만큼 남은 롤링 차감) ── */
function GameRollingForm({ site, onClose, onSubmit }: {
  site: Site; onClose: () => void
  onSubmit: (amount: number) => Promise<boolean>
}) {
  const isusd = site.currency === 'usd'; const unit = isusd ? '$' : '원'
  const [amount, setAmount] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const stakeN = isusd ? (parseFloat(amount) || 0) : (Number(amount.replace(/,/g, '')) || 0)
  const isValid = stakeN > 0
  const hotkeys = isusd ? [5, 10] : [5000, 10000]

  function handleChange(val: string) { setAmount(extractAmount(val, isusd)) }
  async function handlePasteClick() {
    try {
      const text = await navigator.clipboard.readText()
      const extracted = extractAmount(text, isusd)
      if (extracted) setAmount(extracted)
      inputRef.current?.focus()
    } catch {
      alert('클립보드 접근 권한이 없습니다. 브라우저에서 클립보드 읽기 권한을 허용해주세요.')
    }
  }
  async function submit() {
    if (!isValid) return
    setSubmitting(true)
    const ok = await onSubmit(stakeN)
    setSubmitting(false)
    if (ok) onClose()
  }

  return (
    <div className="inline-bet-form">
      <div style={{ fontSize: 9, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.6px', color: 'var(--text-muted)', marginBottom: 2 }}>
        게임 롤링 금액 ({unit}) — 남은 롤링에서 차감됩니다
      </div>
      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
        <input ref={inputRef} className="form-input inline-bet-input" type="text" inputMode={isusd ? 'decimal' : 'numeric'} placeholder={`롤링 금액 (${unit})`}
          value={isusd ? amount : (stakeN > 0 ? stakeN.toLocaleString() : amount)}
          style={{ flex: 1 }}
          onChange={e => handleChange(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && submit()} autoFocus />
        <button type="button" title="클립보드에서 숫자 붙여넣기" onClick={handlePasteClick} style={{ padding: '0 8px', height: 34, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center', flexShrink: 0 }}>
          <ClipboardPaste size={14} />
        </button>
        <button onClick={() => setAmount('')} style={{ padding: '0 8px', height: 34, borderRadius: 'var(--radius-sm)', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', cursor: 'pointer', fontSize: 10, fontWeight: 700, fontFamily: 'var(--font-body)', whiteSpace: 'nowrap', flexShrink: 0 }}>초기화</button>
      </div>
      <div style={{ display: 'flex', gap: 4 }}>
        {hotkeys.map(hk => (
          <button key={hk} className="hotkey-btn" onClick={() => {
            const cur = isusd ? (Number(amount) || 0) : (Number(amount.replace(/,/g, '')) || 0)
            setAmount(String(cur + hk))
          }}>
            +{isusd ? `$${hk}` : `${hk.toLocaleString()}`}
          </button>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 5 }}>
        <button className="btn btn-primary" style={{ flex: 1, fontSize: 12, padding: '7px 0', justifyContent: 'center' }}
          onClick={submit} disabled={!isValid || submitting}>
          {submitting ? '저장중...' : '게임 롤링 추가'}
        </button>
        <button className="btn btn-ghost" style={{ padding: '7px 10px' }} onClick={onClose}><X size={12} /></button>
      </div>
    </div>
  )
}

/* ════════════════════════════════ DASHBOARD ════════════════════════════════ */

function WeekMonthDeposit({ sites, cashflows, weekStart, weekEnd }: {
  sites: { id: string; name: string; currency: string }[]
  cashflows: { flow_date: string; type: string; amount: number; site_id: string | null }[]
  weekStart: string; weekEnd: string
}) {
  const [mode, setMode] = useState<'week' | 'month'>('week')
  const monthStart = dayjs().startOf('month').format('YYYY-MM-DD')
  const monthEnd   = dayjs().endOf('month').format('YYYY-MM-DD')
  const from = mode === 'week' ? weekStart : monthStart
  const to   = mode === 'week' ? weekEnd   : monthEnd

  const filtered = cashflows.filter(c => c.type === 'expense' && c.flow_date >= from && c.flow_date <= to)
  const total = filtered.reduce((a, c) => a + c.amount, 0)
  const krwSites = sites.filter(s => s.currency === 'krw')

  return (
    <div className="card" style={{ padding: '10px 12px' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.8px' }}>
          입금 현황
        </div>
        <div style={{ display: 'flex', gap: 4 }}>
          <button onClick={() => setMode('week')} style={{ fontSize: 9, fontWeight: 700, padding: '2px 7px', borderRadius: 4, border: '1px solid', cursor: 'pointer', background: mode === 'week' ? 'var(--gold-bg)' : 'none', borderColor: mode === 'week' ? 'var(--gold-border)' : 'var(--border)', color: mode === 'week' ? 'var(--gold)' : 'var(--text-muted)', fontFamily: 'var(--font-body)' }}>이번주</button>
          <button onClick={() => setMode('month')} style={{ fontSize: 9, fontWeight: 700, padding: '2px 7px', borderRadius: 4, border: '1px solid', cursor: 'pointer', background: mode === 'month' ? 'var(--gold-bg)' : 'none', borderColor: mode === 'month' ? 'var(--gold-border)' : 'var(--border)', color: mode === 'month' ? 'var(--gold)' : 'var(--text-muted)', fontFamily: 'var(--font-body)' }}>한달</button>
        </div>
      </div>
      {krwSites.map(s => {
        const siteTotal = filtered.filter(c => c.site_id === s.id).reduce((a, c) => a + c.amount, 0)
        if (siteTotal === 0) return null
        return (
          <div key={s.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 5 }}>
            <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{s.name}</span>
            <span style={{ fontFamily: 'var(--font-num)', fontSize: 12, fontWeight: 700, color: 'var(--orange)' }}>{siteTotal.toLocaleString()}원</span>
          </div>
        )
      })}
      <div style={{ borderTop: '1px solid var(--border)', paddingTop: 7, marginTop: 5, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-primary)' }}>합계</span>
        <span style={{ fontFamily: 'var(--font-num)', fontSize: 14, fontWeight: 800, color: 'var(--orange)' }}>{total.toLocaleString()}원</span>
      </div>
    </div>
  )
}

export default function Dashboard({ betTarget, onBetTargetDone, layoutMode = 'side', onLayoutMode }: { betTarget?: BetTarget | null; onBetTargetDone?: () => void; layoutMode?: LayoutMode; onLayoutMode?: (m: LayoutMode) => void } = {}) {
  const today = dayjs().format('YYYY-MM-DD')

  const [sites, setSites]     = useState<Site[]>([])
  const [bets, setBets]       = useState<Bet[]>([])
  // 적중/실패 등 결과 처리 후 1시간 동안은 완료된 목록으로 바로 넘기지 않고 진행중에 유지 — 1분마다 갱신해서 시간이 지나면 자동으로 넘어가게 함
  const RESULT_HOLD_MS = 60 * 60 * 1000
  const [nowTick, setNowTick] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 60000)
    return () => clearInterval(t)
  }, [])
  const [gameRollings, setGameRollings] = useState<GameRolling[]>([])

  const [showSiteMgr, setShowSiteMgr]   = useState(false)
  const [showRulebook, setShowRulebook] = useState(false)
  // 대시보드 스타일: 'side'(사이트 현황 좌 / 베팅 현황 우) · 'stacked'(사이트 현황 위 / 베팅 현황 아래)
  // · 'bet'(베팅 모드 — 가져온 경기 일정으로 베팅하는 패널 좌 / 베팅 현황 우) — 이 기기에 기억
  // 화면 모드(좌우·상하·베팅)는 상단 '옵션'에서 고른다 (App이 가짐 — 2026-11-24 사용자 요청)
  // 사이트 현황 자리에 보여줄 것: 'site'(사이트 현황) · 'analysis'(베팅분석) — 이 기기에 기억
  const [sidePanelPick, setSidePanel] = useState<'site' | 'analysis'>(() => {
    try { return localStorage.getItem('songbet_dashboard_side_panel') === 'analysis' ? 'analysis' : 'site' } catch { return 'site' }
  })
  const sidePanel = ANALYSIS_IN_DASHBOARD ? sidePanelPick : 'site'
  // 베팅분석은 한 번 열면 계속 붙여 둔다 — 사이트 현황으로 갔다 와도 넣던 배당이 남게
  const [analysisOpened, setAnalysisOpened] = useState(sidePanel === 'analysis')
  function pickSidePanel(next: 'site' | 'analysis') {
    setSidePanel(next)
    if (next === 'analysis') setAnalysisOpened(true)
    try { localStorage.setItem('songbet_dashboard_side_panel', next) } catch { /* 저장 못 해도 이번 화면에선 적용 */ }
  }
  const sidePanelTabs = (
    <span style={{ display: 'inline-flex', gap: 4, verticalAlign: 'middle' }}>
      {([['site', '사이트 현황'], ['analysis', '베팅분석']] as const).map(([k, label]) => (
        <button key={k} onClick={() => pickSidePanel(k)} style={{
          padding: '3px 10px', borderRadius: 6, cursor: 'pointer', fontSize: 13, fontWeight: 700, fontFamily: 'var(--font-body)', whiteSpace: 'nowrap',
          border: `1px solid ${sidePanel === k ? 'var(--gold-border)' : 'var(--border)'}`,
          background: sidePanel === k ? 'var(--gold-bg)' : 'transparent',
          color: sidePanel === k ? 'var(--gold)' : 'var(--text-secondary)',
        }}>{label}</button>
      ))}
    </span>
  )
  const stacked = layoutMode === 'stacked'
  const analysisTitle = <span className="card-title" style={{ margin: 0 }}>베팅분석</span>
  const analysisFallback = (title: React.ReactNode) => (
    <div className="card" style={{ padding: '10px 14px' }}>{title}<div style={{ color: 'var(--text-muted)', fontSize: 13, padding: '10px 0' }}>불러오는 중...</div></div>
  )
  const betMode = layoutMode === 'bet'
  const pickLayoutMode = (next: LayoutMode) => onLayoutMode?.(next)
  // 분석 탭 '베팅하기'로 왔으면 베팅 모드로 바꾸고 그 경기 베팅슬립을 연다 (BetModePanel target)
  useEffect(() => { if (betTarget && layoutMode !== 'bet') pickLayoutMode('bet') }, [betTarget]) // eslint-disable-line react-hooks/exhaustive-deps
  const [depositSite, setDepositSite]   = useState<Site | null>(null)
  const [withdrawSite, setWithdrawSite] = useState<Site | null>(null)
  const [openFormSiteId, setOpenFormSiteId] = useState<string | null>(null)
  const [openFormType, setOpenFormType] = useState<'sports' | 'game'>('sports')
  const [hoverBetId, setHoverBetId]     = useState<string | null>(null)
  const [moveBet, setMoveBet]           = useState<Bet | null>(null)     // 사이트 변경 창을 연 베팅
  const [bulkBusy, setBulkBusy]         = useState(false)                // 자동 판정 일괄 확인 중
  const [manualBetId, setManualBetId]   = useState<string | null>(null)   // 베팅 모드 합친 목록 — '수동처리' 펼친 베팅
  useEffect(() => {
    if (!manualBetId) return
    const close = () => setManualBetId(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [manualBetId])
  const [expandedSettled, setExpandedSettled] = useState<Record<string, boolean>>({})
  const [inlineEditBetId, setInlineEditBetId] = useState<string | null>(null)
  // 다폴 진행중 개별 leg 적중 체크 상태 (leg bet id → checked). 하나라도 실패면 즉시 전체 실패 처리하므로 여기엔 "적중" 체크만 임시 보관한다.
  // 새로고침해도 사라지지 않도록 로컬 저장소에도 함께 기록한다.
  const [parlayLegWinChecks, setParlayLegWinChecksState] = useState<Record<string, boolean>>(() => loadParlayLegChecks())
  function setParlayLegWinChecks(updater: Record<string, boolean> | ((p: Record<string, boolean>) => Record<string, boolean>)) {
    setParlayLegWinChecksState(prev => {
      const next = typeof updater === 'function' ? (updater as (p: Record<string, boolean>) => Record<string, boolean>)(prev) : updater
      persistParlayLegChecks(next)
      return next
    })
  }
  const [baseballOverrides, setBaseballOverrides] = useState<LeagueOverride[]>([])
  const [soccerOverrides, setSoccerOverrides]     = useState<LeagueOverride[]>([])
  const [basketballOverrides, setBasketballOverrides] = useState<LeagueOverride[]>([])
  const [volleyballOverrides, setVolleyballOverrides] = useState<LeagueOverride[]>([])
  // 팀 이름 자동완성 / 최근 성적·연승연패 조회용 — 사이트/숨김 여부와 무관하게 전체 베팅 이력을 별도로 보관
  const [allBetsHistory, setAllBetsHistory] = useState<BetLite[]>([])
  const teamCandidates = useMemo(() => buildTeamCandidates(allBetsHistory), [allBetsHistory])
  const leagueCandidates = useMemo(() => buildLeagueCandidates(allBetsHistory), [allBetsHistory])
  // 다폴 베팅 내용 빈칸 클릭 시 빠른 선택 목록으로 노출 — 지금 다폴로 진행중(미정산)인
  // 다리들의 베팅 내용을 자동으로 모아서, 한 번 썼던 픽을 다시 추가할 때 매번 새로
  // 검색/입력하지 않고 바로 골라 쓸 수 있게 한다.
  const quickPickContents = useMemo(() => (
    Array.from(new Set(bets.filter(b => b.parlay_group !== null && b.result === 'pending').map(b => b.match)))
  ), [bets])
  // 베팅옵션 — 단폴 베팅 추가 시 베팅 내용 아래에 버튼으로 노출, 클릭하면 베팅 내용 끝에 붙음
  const [betOptionsBySport, setBetOptionsBySport] = useState<Record<string, string[]>>({})
  // "세부 수치 입력" 옵션 — betOptionsBySport의 부분집합. 선택하면 숫자를 입력받아 "포인트" 자리에 채워넣는다.
  const [numericBetOptionsBySport, setNumericBetOptionsBySport] = useState<Record<string, string[]>>({})
  // 옵션별 기본 베팅금액 (베팅옵션 관리에서 설정) — sport → label → 금액
  const [betOptionStakesBySport, setBetOptionStakesBySport] = useState<Record<string, Record<string, number>>>({})
  // 표시·수정용: LOL은 BO1/BO3/BO5/세트 세부옵션 목록까지 합친 목록으로 배지를 알아본다
  const displayOptionsBySport = useMemo(() => mergeLolOptions(betOptionsBySport), [betOptionsBySport])
  const displayNumericBySport = useMemo(() => mergeLolOptions(numericBetOptionsBySport), [numericBetOptionsBySport])
  // 축구/야구/농구/배구/LOL — 리그/팀 직접 등록 후 자동완성으로 선택하는 방식 (자유입력 대신)
  const [soccerLeagues, setSoccerLeagues] = useState<string[]>([])
  const [baseballLeagues, setBaseballLeagues] = useState<string[]>([])
  const [basketballLeagues, setBasketballLeagues] = useState<string[]>([])
  const [volleyballLeagues, setVolleyballLeagues] = useState<string[]>([])
  const [esportsLeagues, setEsportsLeagues] = useState<string[]>([])
  const [soccerFavoriteLeagues, setSoccerFavoriteLeagues] = useState<string[]>([])
  const [baseballFavoriteLeagues, setBaseballFavoriteLeagues] = useState<string[]>([])
  const [basketballFavoriteLeagues, setBasketballFavoriteLeagues] = useState<string[]>([])
  const [esportsFavoriteLeagues, setEsportsFavoriteLeagues] = useState<string[]>([])
  const [volleyballFavoriteLeagues, setVolleyballFavoriteLeagues] = useState<string[]>([])
  const [soccerTeams, setSoccerTeams] = useState<{ league: string; name: string }[]>([])
  const [baseballTeams, setBaseballTeams] = useState<{ league: string; name: string }[]>([])
  const [basketballTeams, setBasketballTeams] = useState<{ league: string; name: string }[]>([])
  const [volleyballTeams, setVolleyballTeams] = useState<{ league: string; name: string }[]>([])
  const [esportsTeams, setEsportsTeams] = useState<{ league: string; name: string }[]>([])
  // 다폴(경기 내용) 자동완성용 — 리그관리에 등록된 팀만 사용, 과거 베팅 이력은 섞지 않음
  const registeredTeamCandidates: TeamCandidate[] = useMemo(() => {
    const names = new Set<string>()
    for (const t of [...soccerTeams, ...baseballTeams, ...basketballTeams, ...volleyballTeams, ...esportsTeams]) names.add(t.name)
    return Array.from(names).sort((a, b) => a.localeCompare(b, 'ko')).map(name => ({ name, lastDate: '' }))
  }, [soccerTeams, baseballTeams, basketballTeams, volleyballTeams, esportsTeams])
  // 전체 사이트 입금/롤링 합산 요약(원화 환산)용 환율
  const [usdKrwRate, setUsdKrwRate] = useState<number>(1350)

  useEffect(() => { loadSites(); loadBets(); loadGameRollings(); loadLeagueOverrides(); loadAllBetsHistory(); loadSportTeamData(); loadBetOptions(); getUsdKrwRate().then(setUsdKrwRate) }, [])
  // 리그 관리를 새창(팝업)에서 편집하고 돌아왔을 때, 이 창의 리그/팀 목록도 최신 상태로 갱신
  useEffect(() => {
    function onFocus() { loadSportTeamData() }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [])

  async function loadSites() {
    const { data } = await supabase.from('sites').select('*').eq('settlement_only', false).order('sort_order')
    if (data) setSites(data)
  }
  async function loadBets() {
    const data = await fetchAllRows<Bet>((from, to) => supabase.from('bets').select('*').eq('is_hidden', false).order('bet_date', { ascending: true }).order('created_at', { ascending: true }).order('id').range(from, to))
    if (data) setBets(data)
  }
  // 자동 판정(DB auto_grade_bets, 30분마다)을 5분마다 받아 대기 중 베팅에 붙인다 — 최종 처리는 [확인]
  async function refreshAuto() {
    const { data } = await supabase.from('bets').select('id, auto_result, auto_score, auto_note, auto_game, auto_game_id').eq('result', 'pending').eq('is_hidden', false)
    if (!data) return
    const m = new Map(data.map(d => [d.id as string, d]))
    setBets(p => p.map(b => { const d = m.get(b.id); return d && (d.auto_result !== b.auto_result || d.auto_score !== b.auto_score || d.auto_note !== b.auto_note || JSON.stringify(d.auto_game ?? null) !== JSON.stringify(b.auto_game ?? null) || d.auto_game_id !== b.auto_game_id) ? { ...b, ...d } as Bet : b }))
  }
  useEffect(() => {
    const t = setInterval(refreshAuto, 5 * 60 * 1000)
    return () => clearInterval(t)
  }, [])
  // 새 베팅은 경기가 아직 안 붙어 있다 (자동 판정은 30분마다) → 경기 안 붙은 대기 베팅이 보이면 바로 한 번 돌려 '홈 vs 원정 · 시각'을 붙인다
  // (2026-11-24 사용자 요청 — 축구도 NBA처럼 리그 옆에 누구 대 누구, 1분에 한 번까지)
  const autoKickRef = useRef(0)
  const needGame = bets.filter(b => b.result === 'pending' && !b.parlay_group && !b.auto_game && !b.auto_note && ['soccer', 'basketball', 'volleyball'].includes(b.sport)).map(b => b.id).join(',')
  useEffect(() => {
    if (!needGame) return
    const kick = () => { autoKickRef.current = Date.now(); supabase.rpc('auto_grade_bets').then(() => refreshAuto(), () => {}) }
    const wait = 60_000 - (Date.now() - autoKickRef.current)
    if (wait <= 0) { kick(); return }
    const t = setTimeout(kick, wait)
    return () => clearTimeout(t)
  }, [needGame]) // eslint-disable-line react-hooks/exhaustive-deps
  async function loadBetOptions() {
    const { data } = await supabase.from('bet_options').select('*').order('sport').order('sort_order').order('created_at')
    if (data) {
      const grouped: Record<string, string[]> = {}
      const numericGrouped: Record<string, string[]> = {}
      const stakes: Record<string, Record<string, number>> = {}
      for (const d of data) {
        (grouped[d.sport] ??= []).push(d.label)
        if (d.numeric_input) (numericGrouped[d.sport] ??= []).push(d.label)
        if (Number(d.default_stake) > 0) (stakes[d.sport] ??= {})[d.label] = Number(d.default_stake)
      }
      setBetOptionsBySport(grouped)
      setNumericBetOptionsBySport(numericGrouped)
      setBetOptionStakesBySport(stakes)
    }
  }
  async function setBetOptionStake(sport: string, label: string, stake: number | null) {
    const { error } = await supabase.from('bet_options').update({ default_stake: stake }).eq('sport', sport).eq('label', label)
    if (error) { alert('기본금액 저장 실패: ' + error.message); return }
    setBetOptionStakesBySport(p => {
      const next = { ...(p[sport] ?? {}) }
      if (stake) next[label] = stake; else delete next[label]
      return { ...p, [sport]: next }
    })
  }
  async function addBetOption(sport: string, label: string, numeric: boolean) {
    if (betOptionsBySport[sport]?.includes(label)) return
    const nextOrder = betOptionsBySport[sport]?.length ?? 0
    const { error } = await supabase.from('bet_options').upsert({ label, sport, sort_order: nextOrder, numeric_input: numeric }, { onConflict: 'sport,label', ignoreDuplicates: true })
    if (!error) {
      setBetOptionsBySport(p => ({ ...p, [sport]: [...(p[sport] ?? []), label] }))
      if (numeric) setNumericBetOptionsBySport(p => ({ ...p, [sport]: [...(p[sport] ?? []), label] }))
    }
  }
  async function deleteBetOption(sport: string, label: string) {
    const { error } = await supabase.from('bet_options').delete().eq('sport', sport).eq('label', label)
    if (!error) {
      setBetOptionsBySport(p => ({ ...p, [sport]: (p[sport] ?? []).filter(o => o !== label) }))
      setNumericBetOptionsBySport(p => ({ ...p, [sport]: (p[sport] ?? []).filter(o => o !== label) }))
    }
  }
  async function editBetOption(sport: string, oldLabel: string, newLabel: string) {
    if (oldLabel === newLabel || betOptionsBySport[sport]?.includes(newLabel)) return
    const { error } = await supabase.from('bet_options').update({ label: newLabel }).eq('sport', sport).eq('label', oldLabel)
    if (!error) {
      setBetOptionsBySport(p => ({ ...p, [sport]: (p[sport] ?? []).map(o => o === oldLabel ? newLabel : o) }))
      setNumericBetOptionsBySport(p => ({ ...p, [sport]: (p[sport] ?? []).map(o => o === oldLabel ? newLabel : o) }))
      setBetOptionStakesBySport(p => {
        const cur = p[sport]; if (!cur || !(oldLabel in cur)) return p
        const next = { ...cur, [newLabel]: cur[oldLabel] }; delete next[oldLabel]
        return { ...p, [sport]: next }
      })
    }
  }
  async function reorderBetOption(sport: string, fromIndex: number, toIndex: number) {
    const current = betOptionsBySport[sport] ?? []
    if (toIndex < 0 || toIndex >= current.length) return
    const next = [...current]
    const [moved] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, moved)
    setBetOptionsBySport(p => ({ ...p, [sport]: next }))
    await Promise.all(next.map((label, i) => supabase.from('bet_options').update({ sort_order: i }).eq('sport', sport).eq('label', label)))
  }
  async function toggleNumericBetOption(sport: string, label: string) {
    const isNumeric = numericBetOptionsBySport[sport]?.includes(label) ?? false
    const { error } = await supabase.from('bet_options').update({ numeric_input: !isNumeric }).eq('sport', sport).eq('label', label)
    if (!error) setNumericBetOptionsBySport(p => ({
      ...p,
      [sport]: isNumeric ? (p[sport] ?? []).filter(o => o !== label) : [...(p[sport] ?? []), label],
    }))
  }
  async function loadGameRollings() {
    const { data } = await supabase.from('game_rollings').select('*').order('created_at', { ascending: true })
    if (data) setGameRollings(data)
  }
  async function loadLeagueOverrides() {
    const [{ data: bb }, { data: sc }, { data: bk }, { data: vb }] = await Promise.all([
      supabase.from('league_overrides').select('keyword, league'),
      supabase.from('soccer_league_overrides').select('keyword, league'),
      supabase.from('basketball_league_overrides').select('keyword, league'),
      supabase.from('volleyball_league_overrides').select('keyword, league'),
    ])
    if (bb) setBaseballOverrides(bb as LeagueOverride[])
    if (sc) setSoccerOverrides(sc as LeagueOverride[])
    if (bk) setBasketballOverrides(bk as LeagueOverride[])
    if (vb) setVolleyballOverrides(vb as LeagueOverride[])
  }
  async function loadAllBetsHistory() {
    const data = await fetchAllRows<BetLite>((from, to) => supabase.from('bets').select('sport, match, result, profit, stake, odds, bet_date, created_at, league').neq('sport', 'casino').eq('is_mock', false).order('bet_date', { ascending: false }).order('id').range(from, to))
    if (data) setAllBetsHistory(data)
  }
  // 축구/야구/농구/LOL — 등록된 리그/팀 목록 로드 (베팅추가에서 자유입력 대신 드롭다운으로 선택)
  async function loadSportTeamData() {
    const [{ data: sl }, { data: bl }, { data: kl }, { data: vl }, { data: el }, { data: st }, { data: bt }, { data: kt }, { data: vt }, { data: et }] = await Promise.all([
      supabase.from('soccer_leagues').select('name, is_favorite').order('sort_order').order('name'),
      supabase.from('baseball_leagues').select('name, is_favorite').order('sort_order').order('name'),
      supabase.from('basketball_leagues').select('name, is_favorite').order('sort_order').order('name'),
      supabase.from('volleyball_leagues').select('name, is_favorite').order('sort_order').order('name'),
      supabase.from('esports_leagues').select('name, is_favorite').order('sort_order').order('name'),
      supabase.from('soccer_teams').select('league, name').order('sort_order').order('name'),
      supabase.from('baseball_teams').select('league, name').order('sort_order').order('name'),
      supabase.from('basketball_teams').select('league, name').order('sort_order').order('name'),
      supabase.from('volleyball_teams').select('league, name').order('sort_order').order('name'),
      supabase.from('esports_teams').select('league, name').order('sort_order').order('name'),
    ])
    if (sl) { setSoccerLeagues(sl.map(r => r.name)); setSoccerFavoriteLeagues(sl.filter(r => r.is_favorite).map(r => r.name)) }
    if (bl) { setBaseballLeagues(bl.map(r => r.name)); setBaseballFavoriteLeagues(bl.filter(r => r.is_favorite).map(r => r.name)) }
    if (kl) { setBasketballLeagues(kl.map(r => r.name)); setBasketballFavoriteLeagues(kl.filter(r => r.is_favorite).map(r => r.name)) }
    if (vl) { setVolleyballLeagues(vl.map(r => r.name)); setVolleyballFavoriteLeagues(vl.filter(r => r.is_favorite).map(r => r.name)) }
    if (el) { setEsportsLeagues(el.map(r => r.name)); setEsportsFavoriteLeagues(el.filter(r => r.is_favorite).map(r => r.name)) }
    // 리그 관리에서 지운 리그의 팀은 팀 이름 추천에서 뺀다 (사용자 요청) — 리그 목록에 남아 있는 리그의 팀만
    const alive = <T extends { league: string }>(ts: T[], ls: { name: string }[] | null) => ls ? ts.filter(t => ls.some(l => l.name === t.league)) : ts
    if (st) setSoccerTeams(alive(st, sl))
    if (bt) setBaseballTeams(alive(bt, bl))
    if (kt) setBasketballTeams(alive(kt, kl))
    if (vt) setVolleyballTeams(alive(vt, vl))
    if (et) setEsportsTeams(alive(et, el))
  }
  // 리그 즐겨찾기 토글 — 드롭다운 열었을 때 맨 위 우선순위로 노출하기 위한 용도
  async function toggleSoccerLeagueFavorite(name: string) {
    const next = !soccerFavoriteLeagues.includes(name)
    const { error } = await supabase.from('soccer_leagues').update({ is_favorite: next }).eq('name', name)
    if (error) { alert('즐겨찾기 저장 실패: ' + error.message); return }
    setSoccerFavoriteLeagues(p => next ? [...p, name] : p.filter(l => l !== name))
  }
  async function toggleBaseballLeagueFavorite(name: string) {
    const next = !baseballFavoriteLeagues.includes(name)
    const { error } = await supabase.from('baseball_leagues').update({ is_favorite: next }).eq('name', name)
    if (error) { alert('즐겨찾기 저장 실패: ' + error.message); return }
    setBaseballFavoriteLeagues(p => next ? [...p, name] : p.filter(l => l !== name))
  }
  async function toggleBasketballLeagueFavorite(name: string) {
    const next = !basketballFavoriteLeagues.includes(name)
    const { error } = await supabase.from('basketball_leagues').update({ is_favorite: next }).eq('name', name)
    if (error) { alert('즐겨찾기 저장 실패: ' + error.message); return }
    setBasketballFavoriteLeagues(p => next ? [...p, name] : p.filter(l => l !== name))
  }
  async function toggleEsportsLeagueFavorite(name: string) {
    const next = !esportsFavoriteLeagues.includes(name)
    const { error } = await supabase.from('esports_leagues').update({ is_favorite: next }).eq('name', name)
    if (error) { alert('즐겨찾기 저장 실패: ' + error.message); return }
    setEsportsFavoriteLeagues(p => next ? [...p, name] : p.filter(l => l !== name))
  }
  async function toggleVolleyballLeagueFavorite(name: string) {
    const next = !volleyballFavoriteLeagues.includes(name)
    const { error } = await supabase.from('volleyball_leagues').update({ is_favorite: next }).eq('name', name)
    if (error) { alert('즐겨찾기 저장 실패: ' + error.message); return }
    setVolleyballFavoriteLeagues(p => next ? [...p, name] : p.filter(l => l !== name))
  }
  async function addSoccerLeague(name: string) {
    const { error } = await supabase.from('soccer_leagues').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true })
    if (error) { alert('리그 저장 실패: ' + error.message); return }
    setSoccerLeagues(p => p.includes(name) ? p : [...p, name])
  }
  async function addBaseballLeague(name: string) {
    const { error } = await supabase.from('baseball_leagues').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true })
    if (error) { alert('리그 저장 실패: ' + error.message); return }
    setBaseballLeagues(p => p.includes(name) ? p : [...p, name])
  }
  async function addBasketballLeague(name: string) {
    const { error } = await supabase.from('basketball_leagues').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true })
    if (error) { alert('리그 저장 실패: ' + error.message); return }
    setBasketballLeagues(p => p.includes(name) ? p : [...p, name])
  }
  async function addVolleyballLeague(name: string) {
    const { error } = await supabase.from('volleyball_leagues').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true })
    if (error) { alert('리그 저장 실패: ' + error.message); return }
    setVolleyballLeagues(p => p.includes(name) ? p : [...p, name])
  }
  async function addEsportsLeague(name: string) {
    const { error } = await supabase.from('esports_leagues').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true })
    if (error) { alert('리그 저장 실패: ' + error.message); return }
    setEsportsLeagues(p => p.includes(name) ? p : [...p, name])
  }
  // 리그 이름 변경 — 리그 테이블 갱신 + 그 리그에 속한 팀들을 새 이름으로 이동 + 이미 저장된 베팅의 league 컬럼도 함께 갱신.
  // (league 컬럼은 팀 테이블의 외래키라, 새 이름 행을 먼저 만들고 자식(팀)을 옮긴 뒤 옛 이름 행을 지우는 순서로 처리)
  async function renameSoccerLeague(oldName: string, newName: string) {
    const name = newName.trim(); if (!name || name === oldName) return
    await supabase.from('soccer_leagues').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true })
    await supabase.from('soccer_teams').update({ league: name }).eq('league', oldName)
    await supabase.from('bets').update({ league: name }).eq('league', oldName).eq('sport', 'soccer')
    await supabase.from('soccer_leagues').delete().eq('name', oldName)
    setSoccerLeagues(p => Array.from(new Set(p.map(l => l === oldName ? name : l))))
    setSoccerTeams(p => p.map(t => t.league === oldName ? { ...t, league: name } : t))
  }
  async function deleteSoccerLeague(name: string) {
    await supabase.from('soccer_leagues').delete().eq('name', name) // 팀도 cascade로 함께 삭제됨
    await supabase.from('soccer_teams').delete().eq('league', name)
    await supabase.from('bets').update({ league: '' }).eq('league', name).eq('sport', 'soccer')
    setSoccerLeagues(p => p.filter(l => l !== name))
    setSoccerTeams(p => p.filter(t => t.league !== name))
  }
  async function renameBaseballLeague(oldName: string, newName: string) {
    const name = newName.trim(); if (!name || name === oldName) return
    await supabase.from('baseball_leagues').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true })
    await supabase.from('baseball_teams').update({ league: name }).eq('league', oldName)
    await supabase.from('bets').update({ league: name }).eq('league', oldName).eq('sport', 'baseball')
    await supabase.from('baseball_leagues').delete().eq('name', oldName)
    setBaseballLeagues(p => Array.from(new Set(p.map(l => l === oldName ? name : l))))
    setBaseballTeams(p => p.map(t => t.league === oldName ? { ...t, league: name } : t))
  }
  async function deleteBaseballLeague(name: string) {
    await supabase.from('baseball_leagues').delete().eq('name', name)
    await supabase.from('baseball_teams').delete().eq('league', name)
    await supabase.from('bets').update({ league: '' }).eq('league', name).eq('sport', 'baseball')
    setBaseballLeagues(p => p.filter(l => l !== name))
    setBaseballTeams(p => p.filter(t => t.league !== name))
  }
  async function renameBasketballLeague(oldName: string, newName: string) {
    const name = newName.trim(); if (!name || name === oldName) return
    await supabase.from('basketball_leagues').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true })
    await supabase.from('basketball_teams').update({ league: name }).eq('league', oldName)
    await supabase.from('bets').update({ league: name }).eq('league', oldName).eq('sport', 'basketball')
    await supabase.from('basketball_leagues').delete().eq('name', oldName)
    setBasketballLeagues(p => Array.from(new Set(p.map(l => l === oldName ? name : l))))
    setBasketballTeams(p => p.map(t => t.league === oldName ? { ...t, league: name } : t))
  }
  async function deleteBasketballLeague(name: string) {
    await supabase.from('basketball_leagues').delete().eq('name', name)
    await supabase.from('basketball_teams').delete().eq('league', name)
    await supabase.from('bets').update({ league: '' }).eq('league', name).eq('sport', 'basketball')
    setBasketballLeagues(p => p.filter(l => l !== name))
    setBasketballTeams(p => p.filter(t => t.league !== name))
  }
  async function renameEsportsLeague(oldName: string, newName: string) {
    const name = newName.trim(); if (!name || name === oldName) return
    await supabase.from('esports_leagues').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true })
    await supabase.from('esports_teams').update({ league: name }).eq('league', oldName)
    await supabase.from('bets').update({ league: name }).eq('league', oldName).eq('sport', 'esports')
    await supabase.from('esports_leagues').delete().eq('name', oldName)
    setEsportsLeagues(p => Array.from(new Set(p.map(l => l === oldName ? name : l))))
    setEsportsTeams(p => p.map(t => t.league === oldName ? { ...t, league: name } : t))
  }
  async function deleteEsportsLeague(name: string) {
    await supabase.from('esports_leagues').delete().eq('name', name)
    await supabase.from('esports_teams').delete().eq('league', name)
    await supabase.from('bets').update({ league: '' }).eq('league', name).eq('sport', 'esports')
    setEsportsLeagues(p => p.filter(l => l !== name))
    setEsportsTeams(p => p.filter(t => t.league !== name))
  }
  async function renameVolleyballLeague(oldName: string, newName: string) {
    const name = newName.trim(); if (!name || name === oldName) return
    await supabase.from('volleyball_leagues').upsert({ name }, { onConflict: 'name', ignoreDuplicates: true })
    await supabase.from('volleyball_teams').update({ league: name }).eq('league', oldName)
    await supabase.from('bets').update({ league: name }).eq('league', oldName).eq('sport', 'volleyball')
    await supabase.from('volleyball_leagues').delete().eq('name', oldName)
    setVolleyballLeagues(p => Array.from(new Set(p.map(l => l === oldName ? name : l))))
    setVolleyballTeams(p => p.map(t => t.league === oldName ? { ...t, league: name } : t))
  }
  async function deleteVolleyballLeague(name: string) {
    await supabase.from('volleyball_leagues').delete().eq('name', name)
    await supabase.from('volleyball_teams').delete().eq('league', name)
    await supabase.from('bets').update({ league: '' }).eq('league', name).eq('sport', 'volleyball')
    setVolleyballLeagues(p => p.filter(l => l !== name))
    setVolleyballTeams(p => p.filter(t => t.league !== name))
  }
  async function addSoccerTeam(league: string, name: string) {
    const { error } = await supabase.from('soccer_teams').upsert({ league, name }, { onConflict: 'league,name', ignoreDuplicates: true })
    if (error) { alert('팀 저장 실패: ' + error.message); return }
    setSoccerTeams(p => p.some(t => t.league === league && t.name === name) ? p : [...p, { league, name }])
  }
  async function addBaseballTeam(league: string, name: string) {
    const { error } = await supabase.from('baseball_teams').upsert({ league, name }, { onConflict: 'league,name', ignoreDuplicates: true })
    if (error) { alert('팀 저장 실패: ' + error.message); return }
    setBaseballTeams(p => p.some(t => t.league === league && t.name === name) ? p : [...p, { league, name }])
  }
  async function addBasketballTeam(league: string, name: string) {
    const { error } = await supabase.from('basketball_teams').upsert({ league, name }, { onConflict: 'league,name', ignoreDuplicates: true })
    if (error) { alert('팀 저장 실패: ' + error.message); return }
    setBasketballTeams(p => p.some(t => t.league === league && t.name === name) ? p : [...p, { league, name }])
  }
  async function addVolleyballTeam(league: string, name: string) {
    const { error } = await supabase.from('volleyball_teams').upsert({ league, name }, { onConflict: 'league,name', ignoreDuplicates: true })
    if (error) { alert('팀 저장 실패: ' + error.message); return }
    setVolleyballTeams(p => p.some(t => t.league === league && t.name === name) ? p : [...p, { league, name }])
  }
  async function addEsportsTeam(league: string, name: string) {
    const { error } = await supabase.from('esports_teams').upsert({ league, name }, { onConflict: 'league,name', ignoreDuplicates: true })
    if (error) { alert('팀 저장 실패: ' + error.message); return }
    setEsportsTeams(p => p.some(t => t.league === league && t.name === name) ? p : [...p, { league, name }])
  }
  // 팀 이름 수정/삭제 — 등록 목록(soccer_teams 등)만 갱신. 이미 저장된 베팅의 match 문자열은 자유 입력 텍스트라 소급 반영하지 않음.
  async function renameSoccerTeam(league: string, oldName: string, newName: string) {
    const name = newName.trim(); if (!name || name === oldName) return
    await supabase.from('soccer_teams').update({ name }).eq('league', league).eq('name', oldName)
    setSoccerTeams(p => p.map(t => (t.league === league && t.name === oldName) ? { league, name } : t))
  }
  async function deleteSoccerTeam(league: string, name: string) {
    await supabase.from('soccer_teams').delete().eq('league', league).eq('name', name)
    setSoccerTeams(p => p.filter(t => !(t.league === league && t.name === name)))
  }
  async function renameBaseballTeam(league: string, oldName: string, newName: string) {
    const name = newName.trim(); if (!name || name === oldName) return
    await supabase.from('baseball_teams').update({ name }).eq('league', league).eq('name', oldName)
    setBaseballTeams(p => p.map(t => (t.league === league && t.name === oldName) ? { league, name } : t))
  }
  async function deleteBaseballTeam(league: string, name: string) {
    await supabase.from('baseball_teams').delete().eq('league', league).eq('name', name)
    setBaseballTeams(p => p.filter(t => !(t.league === league && t.name === name)))
  }
  async function renameBasketballTeam(league: string, oldName: string, newName: string) {
    const name = newName.trim(); if (!name || name === oldName) return
    await supabase.from('basketball_teams').update({ name }).eq('league', league).eq('name', oldName)
    setBasketballTeams(p => p.map(t => (t.league === league && t.name === oldName) ? { league, name } : t))
  }
  async function deleteBasketballTeam(league: string, name: string) {
    await supabase.from('basketball_teams').delete().eq('league', league).eq('name', name)
    setBasketballTeams(p => p.filter(t => !(t.league === league && t.name === name)))
  }
  async function renameEsportsTeam(league: string, oldName: string, newName: string) {
    const name = newName.trim(); if (!name || name === oldName) return
    await supabase.from('esports_teams').update({ name }).eq('league', league).eq('name', oldName)
    setEsportsTeams(p => p.map(t => (t.league === league && t.name === oldName) ? { league, name } : t))
  }
  async function deleteEsportsTeam(league: string, name: string) {
    await supabase.from('esports_teams').delete().eq('league', league).eq('name', name)
    setEsportsTeams(p => p.filter(t => !(t.league === league && t.name === name)))
  }
  async function renameVolleyballTeam(league: string, oldName: string, newName: string) {
    const name = newName.trim(); if (!name || name === oldName) return
    await supabase.from('volleyball_teams').update({ name }).eq('league', league).eq('name', oldName)
    setVolleyballTeams(p => p.map(t => (t.league === league && t.name === oldName) ? { league, name } : t))
  }
  async function deleteVolleyballTeam(league: string, name: string) {
    await supabase.from('volleyball_teams').delete().eq('league', league).eq('name', name)
    setVolleyballTeams(p => p.filter(t => !(t.league === league && t.name === name)))
  }
  const totalRolling     = (s: Site) => rollingTargetOf(s)
  const depositRemaining = (s: Site) => Math.max(0, totalRolling(s) - (s.deposit_bet_done ?? 0))
  const depositPct       = (s: Site) => rollingProgress(s.deposit_bet_done ?? 0, totalRolling(s))
  const toKrw = (amount: number, currency: 'krw' | 'usd') => currency === 'usd' ? amount * usdKrwRate : amount
  // 전체 사이트 합산 (달러는 원화로 환산) — 지금 롤링이 얼마나 필요한지 한눈에 보기 위함 (개별 사이트 카드와 동일한 구성: 입금/포인트/남은롤링/진행률)
  const aggRollingTarget = sites.reduce((sum, s) => sum + toKrw(rollingTargetOf(s), s.currency), 0)
  const aggRollingDone   = sites.reduce((sum, s) => sum + toKrw(s.deposit_bet_done ?? 0, s.currency), 0)
  const aggRem = Math.max(0, aggRollingTarget - aggRollingDone)
  const aggPct = rollingProgress(aggRollingDone, aggRollingTarget)
  const betsBySite       = (id: string) => bets.filter(b => b.site_id === id)
  const pendingBySite    = (id: string) => betsBySite(id).filter(b => b.result === 'pending')
  const settledBySite    = (id: string) => betsBySite(id).filter(b => b.result !== 'pending')
  // 화면 표시 전용 — 결과 처리 후 1시간 동안은 "완료된 목록"으로 바로 넘기지 않고 진행중 쪽에 그대로 보여줌
  // (잔액/수익 계산 등 실제 데이터 처리는 위 pendingBySite/settledBySite를 그대로 쓰고, 이건 오직 목록 표시 위치만 다르게 함)
  const isRecentlyResolved = (b: Bet) => b.result !== 'pending' && !!b.result_at && (nowTick - new Date(b.result_at).getTime()) < RESULT_HOLD_MS
  // 카지노 베팅은 입력 즉시 결과처리되므로 진행중/완료 목록이 아니라 게임 롤링처럼 별도 목록으로 보여준다
  const displayPendingBySite = (id: string) => betsBySite(id).filter(b => b.sport !== 'casino' && (b.result === 'pending' || isRecentlyResolved(b)))
  const displaySettledBySite = (id: string) => betsBySite(id).filter(b => b.sport !== 'casino' && b.result !== 'pending' && !isRecentlyResolved(b))
  const casinoBySite = (id: string) => betsBySite(id).filter(b => b.sport === 'casino')
  const gameRollingsBySite = (id: string) => gameRollings.filter(g => g.site_id === id)
  const colCount = Math.max(1, sites.length)

  function sitePnL(site: Site) {
    // 마감된(비활성) 사이트는 사이트명 옆 진행중 수익/손실 표시를 하지 않음
    if (!site.active) return null
    const hasPending = pendingBySite(site.id).some(b => !b.is_mock)
    const visibleSum = settledBySite(site.id).filter(b => !b.is_mock).reduce((acc, b) => acc + b.profit, 0)
    const carry = site.carry_pnl ?? 0
    const total = carry + visibleSum
    // 아직 아무 이력도 없는 새 사이트 → 표시 안 함
    if ((site.last_deposit ?? 0) === 0 && !hasPending && total === 0) return null
    return total
  }

  // 룰북 메모장 — 사이트관리처럼 모달 창으로
  function openRulebook() { setShowRulebook(true) }

  /* ── 사이트 관리 ── */
  async function addSite(name: string, currency: 'krw' | 'usd', rollingPct = 100) {
    const { data } = await supabase.from('sites').insert({
      name, balance: 0, active: false, sort_order: sites.length,
      rolling_target: 0, rolling_done: 0, last_deposit: 0, deposit_bet_done: 0,
      point_deposit: 0, total_withdrawal: 0, currency, rolling_pct: rollingPct,
    }).select().single()
    if (data) { await logAction({ action_type: 'insert', table_name: 'sites', record_id: data.id, after_data: data, description: `사이트 추가: ${data.name}` }); setSites(p => [...p, data]) }
  }
  async function deleteSite(id: string) {
    const site = sites.find(s => s.id === id)
    if (!site || !confirm(`${site.name} 삭제?`)) return
    await logAction({ action_type: 'delete', table_name: 'sites', record_id: id, before_data: site as never, description: `사이트 삭제: ${site.name}` })
    await supabase.from('sites').delete().eq('id', id); setSites(p => p.filter(s => s.id !== id))
  }
  async function toggleCurrency(site: Site) {
    const { data } = await supabase.from('sites').update({ currency: site.currency === 'krw' ? 'usd' : 'krw' }).eq('id', site.id).select().single()
    if (data) setSites(p => p.map(s => s.id === site.id ? data : s))
  }
  async function updateRollingPct(site: Site, val: number) {
    const { data } = await supabase.from('sites').update({ rolling_pct: val }).eq('id', site.id).select().single()
    if (data) {
      await logAction({ action_type: 'update', table_name: 'sites', record_id: site.id, before_data: { rolling_pct: site.rolling_pct } as never, after_data: { rolling_pct: val } as never, description: `${site.name} 롤링 목표 ${site.rolling_pct ?? 100}% → ${val}%` })
      setSites(p => p.map(s => s.id === site.id ? data : s))
    }
  }
  async function updateDefaultStake(site: Site, val: number) {
    const { data } = await supabase.from('sites').update({ default_stake: val }).eq('id', site.id).select().single()
    if (data) setSites(p => p.map(s => s.id === site.id ? data : s))
  }
  async function reorderSites(fromId: string, toId: string) {
    const reordered = [...sites]
    const fi = reordered.findIndex(s => s.id === fromId); const ti = reordered.findIndex(s => s.id === toId)
    const [moved] = reordered.splice(fi, 1); reordered.splice(ti, 0, moved)
    const updated = reordered.map((s, i) => ({ ...s, sort_order: i }))
    setSites(updated)
    for (const s of updated) await supabase.from('sites').update({ sort_order: s.sort_order }).eq('id', s.id)
  }

  /* ── 입금 ── */
  async function doDeposit(amount: number) {
    if (!depositSite) return
    const before = { ...depositSite }; const isusd = depositSite.currency === 'usd'
    const newTotalDeposit = (depositSite.last_deposit ?? 0) + amount
    // 이전 목표를 넘겨 롤링한 초과분은 이월하지 않음 — 이번 입금분(× 롤링 목표 %)만큼은 새로 롤링 필요
    const prevTarget = rollingTargetOf(depositSite)
    const currentDone = depositSite.deposit_bet_done ?? 0
    const newDone = Math.min(currentDone, prevTarget)
    const { data } = await supabase.from('sites').update({
      balance: depositSite.balance + amount, active: true,
      last_deposit: newTotalDeposit,
      deposit_bet_done: Math.max(0, newDone),
    }).eq('id', depositSite.id).select().single()
    if (data) {
      let usdKrwRate: number | null = null; let amountKrw: number | null = null
      if (isusd) { usdKrwRate = await getUsdKrwRate(); amountKrw = Math.round(amount * usdKrwRate) }
      const { data: cf } = await supabase.from('cashflows').insert({ flow_date: today, type: 'expense', category: '베팅입금', description: `${depositSite.name} 입금`, amount, site_id: depositSite.id, currency: depositSite.currency, usd_krw_rate: usdKrwRate, amount_krw: isusd ? amountKrw : amount }).select().single()
      await logAction({ action_type: 'update', table_name: 'sites', record_id: data.id, before_data: before as never, after_data: data as never, description: `${depositSite.name} 입금 +${amount.toLocaleString()}`, cashflow_id: cf?.id ?? null })
      setSites(p => p.map(s => s.id === data.id ? data : s))
    }
    setDepositSite(null)
  }
  async function doPoint(amount: number) {
    if (!depositSite) return
    const before = { ...depositSite }
    // 입금과 동일한 로직: 포인트가 추가되면 그만큼 남은 롤링이 다시 생겨야 함 (롤링완료 상태였어도 추가된 포인트만큼은 롤링 필요)
    const newTotalPoint = (depositSite.point_deposit ?? 0) + amount
    const prevTarget = rollingTargetOf(depositSite)
    const currentDone = depositSite.deposit_bet_done ?? 0
    const newDone = Math.min(currentDone, prevTarget)
    const { data } = await supabase.from('sites').update({
      balance: depositSite.balance + amount, active: true,
      point_deposit: newTotalPoint,
      deposit_bet_done: Math.max(0, newDone),
    }).eq('id', depositSite.id).select().single()
    if (data) { await logAction({ action_type: 'update', table_name: 'sites', record_id: data.id, before_data: before as never, after_data: data as never, description: `${depositSite.name} 포인트 +${amount.toLocaleString()}P` }); setSites(p => p.map(s => s.id === data.id ? data : s)) }
    setDepositSite(null)
  }
  async function doWithdraw(amount: number) {
    if (!withdrawSite) return
    const before = { ...withdrawSite }; const isusd = withdrawSite.currency === 'usd'

    // 완료된 목록(이미 결과 처리된 베팅)은 마감 시점에 숨김 처리 — 다음 마감 때 완료 목록이 비워지는 효과
    // 진행중(pending) 베팅은 절대 건드리지 않음 — 결과 처리 전까지 계속 남아있어야 함
    const siteSettled = settledBySite(withdrawSite.id)
    const settledProfitSum = siteSettled.filter(b => !b.is_mock).reduce((acc, b) => acc + b.profit, 0)
    const stillPending = pendingBySite(withdrawSite.id).some(b => !b.is_mock)
    // 진행중 베팅이 남아있으면 수익률을 이월(초기화하지 않음), 없으면 완전히 초기화
    const newCarryPnl = stillPending ? (withdrawSite.carry_pnl ?? 0) + settledProfitSum : 0

    if (siteSettled.length > 0) {
      await supabase.from('bets').update({ is_hidden: true }).in('id', siteSettled.map(b => b.id))
      setBets(p => p.filter(b => !siteSettled.some(sb => sb.id === b.id)))
    }

    // 게임 롤링 기록도 마감 시 초기화 (deposit_bet_done이 0으로 리셋되므로 함께 정리)
    const siteGameRollings = gameRollingsBySite(withdrawSite.id)
    if (siteGameRollings.length > 0) {
      await supabase.from('game_rollings').delete().in('id', siteGameRollings.map(g => g.id))
      setGameRollings(p => p.filter(g => !siteGameRollings.some(sg => sg.id === g.id)))
    }

    // 출금액 0원 = 실제 출금이 아니라 초기화(전액 손실 등). total_withdrawal에도 반영하지 않음
    const isZeroWithdraw = amount === 0

    // 마감: 사이트 비활성 + 잔액/입금/롤링 초기화. 베팅 중인 목록은 절대 건드리지 않음
    // (결과 처리를 하지 않는 한 진행중인 베팅은 계속 남아있어야 함)
    const { data: updatedSite } = await supabase.from('sites').update({
      active: false,
      total_withdrawal: isZeroWithdraw ? (withdrawSite.total_withdrawal ?? 0) : (withdrawSite.total_withdrawal ?? 0) + amount,
      balance: 0, last_deposit: 0, deposit_bet_done: 0, point_deposit: 0,
      carry_pnl: newCarryPnl,
    }).eq('id', withdrawSite.id).select().single()

    if (updatedSite) setSites(p => p.map(s => s.id === updatedSite.id ? updatedSite : s))

    // cashflow/log는 sites update 성공 여부와 무관하게 항상 기록 (단, 0원은 실제 자금 이동이 없으므로 cashflow 미생성)
    const siteIdForLog = withdrawSite.id
    const siteNameForLog = withdrawSite.name
    let cf: { id: string } | null = null
    if (!isZeroWithdraw) {
      let usdKrwRate: number | null = null; let amountKrw: number | null = null
      if (isusd) { usdKrwRate = await getUsdKrwRate(); amountKrw = Math.round(amount * usdKrwRate) }
      const { data: cfData, error: cfError } = await supabase.from('cashflows').insert({
        flow_date: today, type: 'income', category: '베팅수익',
        description: `${siteNameForLog} 마감`, amount, site_id: siteIdForLog,
        currency: withdrawSite.currency, usd_krw_rate: usdKrwRate,
        amount_krw: isusd ? amountKrw : amount,
      }).select().single()
      if (cfError) console.error('cashflow insert error:', cfError)
      cf = cfData
    }
    await logAction({ action_type: 'update', table_name: 'sites', record_id: siteIdForLog, before_data: before as never, after_data: (updatedSite ?? before) as never, description: isZeroWithdraw ? `${siteNameForLog} 마감 (초기화, 출금 없음)` : `${siteNameForLog} 출금 ${amount.toLocaleString()}`, cashflow_id: cf?.id ?? null })

    await loadSites()
    setWithdrawSite(null)
  }

  /* ── 베팅 제출 ── */
  async function submitBet(site: Site, sport: string, content: string, odds: number, stake: number, isLive = false, league = '', isMock = false): Promise<boolean> {
    const { market, pick } = autoMarket(content)
    const { data: betData } = await supabase.from('bets').insert({ bet_date: today, sport: sport as Sport, league, match: content, market, pick, odds, stake, result: 'pending' as BetResult, profit: 0, memo: '', site_id: site.id, parlay_group: null, parlay_leg: 1, is_live: isLive, is_mock: isMock }).select().single()
    if (!betData) return false
    // 모의베팅: 잔액·롤링은 건드리지 않는다
    if (isMock) {
      await logAction({ action_type: 'insert', table_name: 'bets', record_id: betData.id, after_data: betData as never, description: `[${site.name}] 모의 ${content} / ${stake.toLocaleString()}` })
      setBets(p => [...p, betData])
      return true
    }
    const { data: siteData } = await supabase.from('sites').update({ balance: site.balance - stake, rolling_done: site.rolling_done + stake, deposit_bet_done: (site.deposit_bet_done ?? 0) + stake }).eq('id', site.id).select().single()
    if (siteData) {
      await logAction({ action_type: 'insert', table_name: 'bets', record_id: betData.id, after_data: betData as never, description: `[${site.name}] ${content} / ${stake.toLocaleString()}` })
      setBets(p => [...p, betData]); setSites(p => p.map(s => s.id === siteData.id ? siteData : s))
      setAllBetsHistory(p => [{ sport: betData.sport, match: betData.match, result: betData.result, profit: betData.profit, stake: betData.stake, odds: betData.odds, bet_date: betData.bet_date, created_at: betData.created_at }, ...p])
      return true
    }
    return false
  }
  /* ── 다폴 제출 (2~4다리, 리그 없이 경기 내용 여러 개 + 배당/금액 공유) ── */
  async function submitMultiBet(site: Site, sport: string, contents: string[], odds: number, stake: number, leagues: string[] = []): Promise<boolean> {
    if (contents.length < 2) return false
    const groupId = crypto.randomUUID()
    const rows = contents.map((c, i) => {
      const { market, pick } = autoMarket(c)
      return { bet_date: today, sport: sport as Sport, league: leagues[i] ?? '', match: c, market, pick, odds, stake, result: 'pending' as BetResult, profit: 0, memo: '', site_id: site.id, parlay_group: groupId, parlay_leg: i + 1 }
    })
    const { data: betsData } = await supabase.from('bets').insert(rows).select()
    if (!betsData || betsData.length < contents.length) return false
    // 다폴은 한 건 베팅 - stake 한 번만 차감
    const { data: siteData } = await supabase.from('sites').update({ balance: site.balance - stake, rolling_done: site.rolling_done + stake, deposit_bet_done: (site.deposit_bet_done ?? 0) + stake }).eq('id', site.id).select().single()
    if (siteData) {
      await logAction({ action_type: 'insert', table_name: 'bets', record_id: betsData[0].id, after_data: betsData[0] as never, description: `[${site.name}] 다폴 ${contents.join('×')} / ${stake.toLocaleString()}` })
      setBets(p => [...p, ...betsData]); setSites(p => p.map(s => s.id === siteData.id ? siteData : s))
      setAllBetsHistory(p => [...betsData.map(b => ({ sport: b.sport, match: b.match, result: b.result, profit: b.profit, stake: b.stake, odds: b.odds, bet_date: b.bet_date, created_at: b.created_at })), ...p])
      return true
    }
    return false
  }

  /* ── 카지노 기록 삭제 (카지노 입력은 없앴지만 남아있는 기록은 지울 수 있게) ── */
  async function deleteCasinoBet(bet: Bet) {
    const site = sites.find(s => s.id === bet.site_id)
    if (!confirm(`카지노 ${bet.match} 기록을 삭제하고 잔액/롤링을 되돌릴까요?`)) return
    await supabase.from('bets').delete().eq('id', bet.id)
    setBets(p => p.filter(b => b.id !== bet.id))
    if (site) {
      const { data } = await supabase.from('sites').update({
        balance: site.balance - bet.profit,
        rolling_done: Math.max(0, site.rolling_done - bet.stake),
        deposit_bet_done: Math.max(0, (site.deposit_bet_done ?? 0) - bet.stake),
      }).eq('id', site.id).select().single()
      if (data) setSites(p => p.map(s => s.id === data.id ? data : s))
    }
    await logAction({ action_type: 'delete', table_name: 'bets', record_id: bet.id, before_data: bet as never, description: `카지노 ${bet.match} 삭제 (베팅 ${bet.stake.toLocaleString()} / 손익 ${bet.profit.toLocaleString()})` })
  }

  /* ── 게임 롤링 추가 (베팅 없이 롤링 금액만 차감 + 목록에 기록) ── */
  async function submitGameRolling(site: Site, amount: number): Promise<boolean> {
    const before = { ...site }
    const { data: grData } = await supabase.from('game_rollings').insert({ site_id: site.id, amount }).select().single()
    if (!grData) return false
    const newDone = (site.deposit_bet_done ?? 0) + amount
    const { data } = await supabase.from('sites').update({ deposit_bet_done: newDone }).eq('id', site.id).select().single()
    if (data) {
      await logAction({ action_type: 'update', table_name: 'sites', record_id: data.id, before_data: before as never, after_data: data as never, description: `${site.name} 게임 롤링 +${amount.toLocaleString()}` })
      setGameRollings(p => [...p, grData])
      setSites(p => p.map(s => s.id === data.id ? data : s))
      return true
    }
    return false
  }
  async function deleteGameRolling(gr: GameRolling) {
    const site = sites.find(s => s.id === gr.site_id)
    if (!confirm('게임 롤링 기록을 삭제하고 롤링을 복원할까요?')) return
    await supabase.from('game_rollings').delete().eq('id', gr.id)
    setGameRollings(p => p.filter(g => g.id !== gr.id))
    if (site) {
      const { data } = await supabase.from('sites').update({ deposit_bet_done: Math.max(0, (site.deposit_bet_done ?? 0) - gr.amount) }).eq('id', site.id).select().single()
      if (data) setSites(p => p.map(s => s.id === data.id ? data : s))
    }
  }

  /* ── 다폴 결과 처리 (두 leg 동시, stake 한 번만) ── */
  async function applyParlayResult(groupBets: Bet[], result: BetResult | 'cancel') {
    if (!groupBets.length) return
    const site = sites.find(s => s.id === groupBets[0].site_id)
    const stake = groupBets[0].stake  // 다폴 전체 금액 (leg마다 동일)

    if (result === 'cancel') {
      if (!confirm('다폴 베팅을 취소하고 잔액/롤링을 복원할까요?')) return
      for (const gb of groupBets) await supabase.from('bets').delete().eq('id', gb.id)
      setBets(p => p.filter(b => !groupBets.some(gb => gb.id === b.id)))
      if (site) {
        // stake 한 번만 복원 (다폴은 한 건 베팅)
        const { data: sd } = await supabase.from('sites').update({
          balance: site.balance + stake,
          rolling_done: Math.max(0, site.rolling_done - stake),
          deposit_bet_done: Math.max(0, (site.deposit_bet_done ?? 0) - stake),
        }).eq('id', site.id).select().single()
        if (sd) setSites(p => p.map(s => s.id === sd.id ? sd : s))
      }
      return
    }

    // leg1에만 실제 profit 기록, leg2는 0 → sitePnL 중복 합산 방지
    const isusd = site?.currency === 'usd'
    const rawProfit = stake * (groupBets[0].odds - 1)
    const profit = result === 'win'
      ? (isusd ? Math.round(rawProfit * 100) / 100 : Math.round(rawProfit))
      : result === 'loss' ? -stake : 0
    const rateAtSettlement = isusd ? await getUsdKrwRate() : null
    const updatedList: Bet[] = []
    for (let i = 0; i < groupBets.length; i++) {
      const legProfit = i === 0 ? profit : 0  // leg1만 profit, 나머지 0
      const { data } = await supabase.from('bets').update({ result, profit: legProfit, usd_krw_rate: rateAtSettlement, cashout_amount: null, result_at: new Date().toISOString() }).eq('id', groupBets[i].id).select().single()
      if (data) updatedList.push(data)
    }
    if (!updatedList.length) return

    setBets(p => p.map(b => updatedList.find(u => u.id === b.id) ?? b))

    if (site && result === 'win') {
      // stake 한 번만 반환 + profit
      const { data: sd } = await supabase.from('sites').update({ balance: site.balance + stake + profit }).eq('id', site.id).select().single()
      if (sd) setSites(p => p.map(s => s.id === sd.id ? sd : s))
    }

    // 처리 끝났으니 해당 그룹의 개별 leg 체크 상태는 정리
    setParlayLegWinChecks(p => {
      const next = { ...p }
      for (const gb of groupBets) delete next[gb.id]
      return next
    })
  }

  /* ── 다폴 개별 leg 체크: 실패는 즉시 전체 실패 처리, 적중은 전체가 다 체크됐을 때만 전체 적중 처리 ── */
  function toggleParlayLegWin(groupBets: Bet[], legId: string) {
    const next = { ...parlayLegWinChecks, [legId]: true }
    const allChecked = groupBets.every(gb => next[gb.id])
    if (allChecked) {
      applyParlayResult(groupBets, 'win')
    } else {
      setParlayLegWinChecks(next)
    }
  }
  // 임시 적중 체크 되돌리기 (전체 처리 전 실수로 체크한 경우 취소)
  function untickParlayLegWin(legId: string) {
    setParlayLegWinChecks(p => {
      const next = { ...p }
      delete next[legId]
      return next
    })
  }
  function applyParlayLegLoss(groupBets: Bet[]) {
    applyParlayResult(groupBets, 'loss')
  }

  /* ── 다폴 처리취소: 완료→pending 복원 ── */
  async function applyParlayRevert(groupBets: Bet[]) {
    if (!confirm('다폴 결과 처리를 취소하고 대기 목록으로 되돌릴까요?')) return
    const site = sites.find(s => s.id === groupBets[0].site_id)
    const wasWin = groupBets[0].result === 'win'
    const wasCashout = groupBets[0].cashout_amount != null
    const updatedList: Bet[] = []
    for (const gb of groupBets) {
      const { data } = await supabase.from('bets').update({ result: 'pending', profit: 0, cashout_amount: null, result_at: null }).eq('id', gb.id).select().single()
      if (data) updatedList.push(data)
    }
    if (!updatedList.length) return
    setBets(p => p.map(b => updatedList.find(u => u.id === b.id) ?? b))
    if (site && wasWin) {
      const stake = groupBets[0].stake
      const profit = groupBets[0].profit  // leg1에만 저장된 profit
      const { data: sd } = await supabase.from('sites').update({
        balance: Math.max(0, site.balance - stake - profit),
      }).eq('id', site.id).select().single()
      if (sd) setSites(p => p.map(s => s.id === sd.id ? sd : s))
    } else if (site && wasCashout) {
      const co = groupBets[0].cashout_amount!
      const { data: sd } = await supabase.from('sites').update({
        balance: Math.max(0, site.balance - co),
        rolling_done: site.rolling_done + co,
        deposit_bet_done: (site.deposit_bet_done ?? 0) + co,
      }).eq('id', site.id).select().single()
      if (sd) setSites(p => p.map(s => s.id === sd.id ? sd : s))
    }
  }

  /* ── 결과 처리 (단폴, 완료→pending 복원 포함) ── */
  async function applyResult(bet: Bet, result: BetResult | 'cancel' | 'revert') {
    const betSite = sites.find(s => s.id === bet.site_id)
    // 모의베팅은 결과처리/취소/되돌리기 모두 베팅 기록만 바꾸고 사이트 잔액·롤링엔 반영하지 않는다
    const site = bet.is_mock ? undefined : betSite

    // 처리 취소: 완료된 베팅을 다시 pending으로 복원
    if (result === 'revert') {
      if (!confirm('결과 처리를 취소하고 대기 목록으로 되돌릴까요?')) return
      const wasWin = bet.result === 'win'
      const wasCashout = bet.cashout_amount != null
      const { data } = await supabase.from('bets').update({ result: 'pending', profit: 0, cashout_amount: null, result_at: null }).eq('id', bet.id).select().single()
      if (data) {
        setBets(p => p.map(b => b.id === data.id ? data : b))
        if (site && wasWin) {
          // 적중 처리 시 받았던 금액 다시 회수
          const returnedProfit = bet.profit  // 양수
          const { data: sd } = await supabase.from('sites').update({
            balance: Math.max(0, site.balance - bet.stake - returnedProfit),
          }).eq('id', site.id).select().single()
          if (sd) setSites(p => p.map(s => s.id === sd.id ? sd : s))
        } else if (site && wasCashout) {
          // 캐시아웃 처리 시 받았던 캐시아웃 금액을 회수하고, 그만큼 남은 롤링을 다시 원복
          const co = bet.cashout_amount!
          const { data: sd } = await supabase.from('sites').update({
            balance: Math.max(0, site.balance - co),
            rolling_done: site.rolling_done + co,
            deposit_bet_done: (site.deposit_bet_done ?? 0) + co,
          }).eq('id', site.id).select().single()
          if (sd) setSites(p => p.map(s => s.id === sd.id ? sd : s))
        }
      }
      return
    }

    if (result === 'cancel') {
      if (!confirm('베팅을 취소하고 잔액/롤링을 복원할까요?')) return
      const groupBets = bet.parlay_group ? bets.filter(b => b.parlay_group === bet.parlay_group) : [bet]
      for (const gb of groupBets) { await supabase.from('bets').delete().eq('id', gb.id) }
      setBets(p => p.filter(b => !groupBets.some(gb => gb.id === b.id)))
      if (site) {
        const { data: sd } = await supabase.from('sites').update({ balance: site.balance + bet.stake, rolling_done: Math.max(0, site.rolling_done - bet.stake), deposit_bet_done: Math.max(0, (site.deposit_bet_done ?? 0) - bet.stake) }).eq('id', site.id).select().single()
        if (sd) setSites(p => p.map(s => s.id === sd.id ? sd : s))
      }
      return
    }

    const isusd = !bet.is_mock && betSite?.currency === 'usd'
    const rawProfit = bet.stake * (bet.odds - 1)
    const profit = result === 'win'
      ? (isusd ? Math.round(rawProfit * 100) / 100 : Math.round(rawProfit))
      : result === 'loss' ? -bet.stake : 0
    const rateAtSettlement = isusd ? await getUsdKrwRate() : null
    const { data } = await supabase.from('bets').update({ result, profit, usd_krw_rate: rateAtSettlement, cashout_amount: null, result_at: new Date().toISOString() }).eq('id', bet.id).select().single()
    if (data) {
      await logAction({ action_type: 'update', table_name: 'bets', record_id: data.id, before_data: bet as never, after_data: data as never, description: `결과: ${bet.match} → ${result}` })
      setBets(p => p.map(b => b.id === data.id ? data : b))
      if (site && result === 'win') {
        // 잔액은 DB에서 새로 읽어 더한다 (일괄 처리처럼 연달아 처리해도 화면 값이 늦어 틀리지 않게)
        const { data: cur } = await supabase.from('sites').select('balance').eq('id', site.id).single()
        const { data: sd } = await supabase.from('sites').update({ balance: Number(cur?.balance ?? site.balance) + bet.stake + profit }).eq('id', site.id).select().single()
        if (sd) setSites(p => p.map(s => s.id === sd.id ? sd : s))
      }
    }
  }

  /* ── 자동 판정 일괄 확인 (2026-11-26 사용자 요청): 자동 판정이 나온 진행중 단폴을 한 번에 '확인' 처리 — 하나씩 [확인] 누르는 것과 같음 ── */
  const autoReadyBets = () => sites.flatMap(s => displayPendingBySite(s.id)).filter(b => b.result === 'pending' && !b.parlay_group && !!b.auto_result)
  async function applyAutoAll() {
    const list = autoReadyBets()
    if (!list.length || bulkBusy) return
    const cnt = (r: string) => list.filter(b => b.auto_result === r).length
    if (!confirm(`자동 판정 ${list.length}건을 한 번에 처리할까요?\n적중 ${cnt('win')} · 실패 ${cnt('loss')}${cnt('push') ? ` · 적특 ${cnt('push')}` : ''}`)) return
    setBulkBusy(true)
    try { for (const b of list) await applyResult(b, b.auto_result as BetResult) } finally { setBulkBusy(false) }
  }

  /* ── 캐시아웃 (단폴): 베팅금액 중 일부만 회수 — 나머지는 손실로 처리하고,
     회수한 금액만큼은 롤링을 채우지 못한 것으로 보고 남은 롤링에 다시 되돌려준다 ── */
  async function applyCashout(bet: Bet) {
    const site = sites.find(s => s.id === bet.site_id)
    if (!site) return
    const unit = site.currency === 'usd' ? '$' : '원'
    const raw = prompt(`캐시아웃 금액을 입력하세요 (베팅금액: ${bet.stake.toLocaleString()}${unit})`)
    if (raw == null) return
    const cashoutAmount = Number(raw.replace(/[^0-9.]/g, ''))
    if (!Number.isFinite(cashoutAmount) || cashoutAmount < 0 || cashoutAmount > bet.stake) {
      alert('캐시아웃 금액이 올바르지 않습니다 (0 ~ 베팅금액 사이여야 합니다).')
      return
    }
    const profit = -(bet.stake - cashoutAmount)
    const isusd = !bet.is_mock && site.currency === 'usd'
    const rateAtSettlement = isusd ? await getUsdKrwRate() : null
    const memo = bet.memo ? `${bet.memo} · 캐시아웃 ${cashoutAmount.toLocaleString()}` : `캐시아웃 ${cashoutAmount.toLocaleString()}`
    const { data } = await supabase.from('bets').update({ result: 'loss', profit, usd_krw_rate: rateAtSettlement, memo, cashout_amount: cashoutAmount, result_at: new Date().toISOString() }).eq('id', bet.id).select().single()
    if (data) {
      await logAction({ action_type: 'update', table_name: 'bets', record_id: data.id, before_data: bet as never, after_data: data as never, description: `캐시아웃: ${bet.match} → ${cashoutAmount.toLocaleString()}` })
      setBets(p => p.map(b => b.id === data.id ? data : b))
      if (bet.is_mock) return
      const { data: sd } = await supabase.from('sites').update({
        balance: site.balance + cashoutAmount,
        rolling_done: Math.max(0, site.rolling_done - cashoutAmount),
        deposit_bet_done: Math.max(0, (site.deposit_bet_done ?? 0) - cashoutAmount),
      }).eq('id', site.id).select().single()
      if (sd) setSites(p => p.map(s => s.id === sd.id ? sd : s))
    }
  }

  /* ── 캐시아웃 (다폴): 전체 stake 기준으로 부분 회수, leg1에만 profit 기록 ── */
  async function applyParlayCashout(groupBets: Bet[]) {
    if (!groupBets.length) return
    const site = sites.find(s => s.id === groupBets[0].site_id)
    if (!site) return
    const stake = groupBets[0].stake
    const unit = site.currency === 'usd' ? '$' : '원'
    const raw = prompt(`캐시아웃 금액을 입력하세요 (베팅금액: ${stake.toLocaleString()}${unit})`)
    if (raw == null) return
    const cashoutAmount = Number(raw.replace(/[^0-9.]/g, ''))
    if (!Number.isFinite(cashoutAmount) || cashoutAmount < 0 || cashoutAmount > stake) {
      alert('캐시아웃 금액이 올바르지 않습니다 (0 ~ 베팅금액 사이여야 합니다).')
      return
    }
    const profit = -(stake - cashoutAmount)
    const isusd = site.currency === 'usd'
    const rateAtSettlement = isusd ? await getUsdKrwRate() : null
    const updatedList: Bet[] = []
    for (let i = 0; i < groupBets.length; i++) {
      const legProfit = i === 0 ? profit : 0
      const legMemo = i === 0
        ? (groupBets[i].memo ? `${groupBets[i].memo} · 캐시아웃 ${cashoutAmount.toLocaleString()}` : `캐시아웃 ${cashoutAmount.toLocaleString()}`)
        : groupBets[i].memo
      const { data } = await supabase.from('bets').update({ result: 'loss', profit: legProfit, usd_krw_rate: rateAtSettlement, memo: legMemo, cashout_amount: i === 0 ? cashoutAmount : null, result_at: new Date().toISOString() }).eq('id', groupBets[i].id).select().single()
      if (data) updatedList.push(data)
    }
    if (!updatedList.length) return
    setBets(p => p.map(b => updatedList.find(u => u.id === b.id) ?? b))
    const { data: sd } = await supabase.from('sites').update({
      balance: site.balance + cashoutAmount,
      rolling_done: Math.max(0, site.rolling_done - cashoutAmount),
      deposit_bet_done: Math.max(0, (site.deposit_bet_done ?? 0) - cashoutAmount),
    }).eq('id', site.id).select().single()
    if (sd) setSites(p => p.map(s => s.id === sd.id ? sd : s))
  }

  /* ── 베팅 수정 (인라인) ── */
  async function saveInlineEdit(bet: Bet, sport: string, content: string, odds: number, stake: number, isLive: boolean, league: string) {
    if (!content || odds <= 0 || stake <= 0) return
    const before = { ...bet }
    const { market, pick } = autoMarket(content)
    const { data } = await supabase.from('bets').update({
      sport: sport as Sport, match: content, market, pick, odds, stake, is_live: isLive, league,
    }).eq('id', bet.id).select().single()
    if (data) {
      await logAction({ action_type: 'update', table_name: 'bets', record_id: data.id, before_data: before as never, after_data: data as never, description: `베팅 수정: ${data.match}` })
      setBets(p => p.map(b => b.id === data.id ? data : b))
      // 금액(stake)이 변경된 만큼 사이트의 잔액/롤링에도 차액을 반영 (남은 롤링이 즉시 갱신되도록)
      const delta = bet.is_mock ? 0 : stake - bet.stake
      if (delta !== 0) {
        const site = sites.find(s => s.id === bet.site_id)
        if (site) {
          const { data: siteData } = await supabase.from('sites').update({
            balance: site.balance - delta,
            rolling_done: Math.max(0, site.rolling_done + delta),
            deposit_bet_done: Math.max(0, (site.deposit_bet_done ?? 0) + delta),
          }).eq('id', site.id).select().single()
          if (siteData) setSites(p => p.map(s => s.id === siteData.id ? siteData : s))
        }
      }
    }
    setInlineEditBetId(null)
  }

  /* ── 진행중 베팅 사이트 변경 (2026-11-26 사용자 요청): 원래 사이트는 베팅 취소처럼(잔액 +금액, 롤링 −금액),
     새 사이트는 베팅처럼(잔액 −금액, 롤링 +금액). 다폴은 금액을 한 번만. 모의베팅은 사이트 칸만 바꿈.
     두 사이트 값은 DB에서 새로 읽어 계산 (화면 값이 늦어도 틀리지 않게) ── */
  async function moveBetSite(bet: Bet, toId: string) {
    const groupBets = bet.parlay_group ? bets.filter(b => b.parlay_group === bet.parlay_group) : [bet]
    if (groupBets.some(b => b.result !== 'pending')) { alert('진행중(결과 처리 전) 베팅만 사이트를 바꿀 수 있습니다.'); return }
    const fromId = bet.site_id
    if (!fromId || fromId === toId) return
    const { data: fresh } = await supabase.from('sites').select('*').in('id', [fromId, toId])
    const from = fresh?.find(s => s.id === fromId) as Site | undefined
    const to = fresh?.find(s => s.id === toId) as Site | undefined
    if (!from || !to) { alert('사이트 정보를 못 불러왔습니다.'); return }
    if (from.currency !== to.currency) { alert('통화가 다른 사이트로는 옮길 수 없습니다.'); return }
    const { data: moved } = await supabase.from('bets').update({ site_id: toId }).in('id', groupBets.map(b => b.id)).select()
    if (!moved || moved.length < groupBets.length) { alert('베팅을 옮기지 못했습니다.'); return }
    setBets(p => p.map(b => moved.find(m => m.id === b.id) ?? b))
    setMoveBet(null)
    const stake = bet.stake
    if (!bet.is_mock) {
      const { data: f } = await supabase.from('sites').update({
        balance: from.balance + stake,
        rolling_done: Math.max(0, from.rolling_done - stake),
        deposit_bet_done: Math.max(0, (from.deposit_bet_done ?? 0) - stake),
      }).eq('id', from.id).select().single()
      const { data: t } = await supabase.from('sites').update({
        balance: to.balance - stake,
        rolling_done: to.rolling_done + stake,
        deposit_bet_done: (to.deposit_bet_done ?? 0) + stake,
      }).eq('id', to.id).select().single()
      setSites(p => p.map(s => s.id === f?.id ? f : s.id === t?.id ? t : s))
    }
    await logAction({ action_type: 'update', table_name: 'bets', record_id: bet.id, before_data: bet as never, after_data: moved[0] as never, description: `사이트 변경: ${bet.match} / ${from.name} → ${to.name} (${stake.toLocaleString()})` })
  }

  /* ── 다폴 수정 (2~4다리, 다리 수가 늘거나 줄어도 처리) ── */
  async function saveInlineParlay(groupBets: Bet[], contents: string[], odds: number, stake: number, leagues: string[]) {
    if (contents.length < 2 || contents.some(c => !c) || odds <= 0 || stake <= 0) return
    const sortedLegs = [...groupBets].sort((a, b) => a.parlay_leg - b.parlay_leg)
    const leg1 = sortedLegs[0]
    if (!leg1) return
    const groupId = leg1.parlay_group!
    const updatedList: Bet[] = []

    // 기존 다리(최소 개수만큼)는 update, 새로 늘어난 다리는 insert, 줄어든 다리는 delete
    for (let i = 0; i < Math.min(sortedLegs.length, contents.length); i++) {
      const { market, pick } = autoMarket(contents[i])
      const { data } = await supabase.from('bets').update({ match: contents[i], market, pick, odds, stake, league: leagues[i] ?? '' }).eq('id', sortedLegs[i].id).select().single()
      if (data) updatedList.push(data)
    }
    let removedIds: string[] = []
    if (contents.length > sortedLegs.length) {
      const rows = contents.slice(sortedLegs.length).map((c, j) => {
        const { market, pick } = autoMarket(c)
        const i = sortedLegs.length + j
        return { bet_date: leg1.bet_date, sport: leg1.sport, league: leagues[i] ?? '', match: c, market, pick, odds, stake, result: 'pending' as BetResult, profit: 0, memo: '', site_id: leg1.site_id, parlay_group: groupId, parlay_leg: i + 1 }
      })
      const { data } = await supabase.from('bets').insert(rows).select()
      if (data) updatedList.push(...data)
    } else if (contents.length < sortedLegs.length) {
      const toRemove = sortedLegs.slice(contents.length)
      removedIds = toRemove.map(gb => gb.id)
      for (const gb of toRemove) await supabase.from('bets').delete().eq('id', gb.id)
    }

    setBets(p => {
      const filtered = p.filter(b => !removedIds.includes(b.id))
      const withUpdates = filtered.map(b => updatedList.find(u => u.id === b.id) ?? b)
      const existingIds = new Set(withUpdates.map(b => b.id))
      const newOnes = updatedList.filter(u => !existingIds.has(u.id))
      return [...withUpdates, ...newOnes]
    })
    await logAction({ action_type: 'update', table_name: 'bets', record_id: leg1.id, before_data: leg1 as never, after_data: (updatedList[0] ?? leg1) as never, description: `다폴 수정: ${contents.join('×')}` })
    // 다폴은 stake가 한 번만 차감되므로, 변경분도 한 번만 사이트에 반영 (남은 롤링 즉시 갱신)
    const parlayDelta = stake - leg1.stake
    if (parlayDelta !== 0) {
      const site = sites.find(s => s.id === leg1.site_id)
      if (site) {
        const { data: siteData } = await supabase.from('sites').update({
          balance: site.balance - parlayDelta,
          rolling_done: Math.max(0, site.rolling_done + parlayDelta),
          deposit_bet_done: Math.max(0, (site.deposit_bet_done ?? 0) + parlayDelta),
        }).eq('id', site.id).select().single()
        if (siteData) setSites(p => p.map(s => s.id === siteData.id ? siteData : s))
      }
    }
    setInlineEditBetId(null)
  }

  // 사이트 한 곳의 베팅 목록(베팅추가·게임 롤링·카지노·진행 중·완료) — 좌우·상하 모드 사이트 카드와 베팅 모드 '진행 중 베팅' 한 줄에서 같이 쓴다.
  // withAdd = 맨 위 베팅추가 버튼 (베팅 모드에선 빼고 베팅 모드 패널의 베팅추가로)
  /* 자동 판정이 맞춘 경기 한 줄 — "뉴욕 vs 포틀랜드 · 09:30" / "경기중 60 : 59" / "102 : 98 종료" (사용자 요청 2026-11-22) */
  const gameInfoLine = (b: Bet) => {
    const g = b.auto_game
    if (!g?.home || !g?.away) return null
    const st = g.status ?? ''
    const started = !!g.start && Date.parse(g.start) <= Date.now()
    const final = g.final || st === '종료' || /^final/i.test(st)
    const stopped = /연기|중단|취소|postpon|cancel|suspend|abandon/i.test(st)
    const sc = g.hs != null && g.as != null && g.hs !== '' && g.as !== '' ? `${g.hs} : ${g.as}` : null
    const tail = stopped ? <span style={{ color: 'var(--orange)', fontWeight: 700 }}>{st}{sc ? ` (${sc})` : ''}</span>
      : final ? <span style={{ color: 'var(--text-secondary)', fontWeight: 700 }}>{sc ?? ''} 종료</span>
      : started ? <span style={{ color: 'var(--gold)', fontWeight: 700 }}>● {sc ?? '경기중'}{st && !/^\d+\/\d+/.test(st) ? ` ${st}` : ''}</span>
      : <span>{g.start ? dayjs(g.start).format('M/D HH:mm') : ''}</span>
    return { teams: `${g.home} vs ${g.away}`, tail }
  }
  // 리그·경기 한 줄: 팀 이름이 길면 이름만 '…'로 줄이고 스코어·상태(tail)는 늘 보이게 (2026-11-26 사용자 요청 — 긴 팀 이름에 스코어가 잘렸다)
  const infoLine = (b: Bet, legsN: number) => {
    const gi = !b.parlay_group ? gameInfoLine(b) : null
    const head = `${b.league}${b.parlay_group ? ` · 조합 ${legsN}폴` : ''}${gi ? ` · ${gi.teams}` : ''}`
    return (
      <span style={{ display: 'flex', alignItems: 'baseline', gap: 4, minWidth: 0, fontSize: 10, color: 'var(--text-muted)', fontWeight: 700 }} title={head}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>{b.league}{b.parlay_group ? ` · 조합 ${legsN}폴` : ''}{gi && <span style={{ fontWeight: 500 }}> · {gi.teams}</span>}</span>
        {gi && <span style={{ flexShrink: 0, whiteSpace: 'nowrap', fontWeight: 500 }}>· {gi.tail}</span>}
      </span>
    )
  }

  /* ── 베팅 모드의 베팅 현황 (2026-11-22 사용자 요청 — 사이트마다 칸을 나누지 말고 하나로):
     맨 위 = 사이트별 한 줄 요약(입금·남은 롤링·수익), 그 아래 = 모든 사이트의 진행중 베팅을 한 줄씩 (최근 것 위) */
  // 자동 판정 일괄 확인 버튼 — 베팅 모드는 '진행중 베팅 n건' 옆, 좌우·상하 모드는 베팅 현황 제목줄 (2026-11-26 사용자 요청)
  const renderAutoAllBtn = () => { const n = autoReadyBets().length; return n > 0 && (
    <button onClick={applyAutoAll} disabled={bulkBusy} title="자동 판정이 나온 진행중 베팅을 한 번에 처리 (하나씩 [확인] 누르는 것과 같음)"
      style={{ background: 'var(--green-bg)', border: '1px solid var(--green-border)', borderRadius: 4, color: 'var(--green)', cursor: bulkBusy ? 'wait' : 'pointer', padding: '2px 8px', display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 800, fontFamily: 'var(--font-body)' }}>
      <CheckCircle size={12} /> {bulkBusy ? '처리 중…' : `자동 판정 일괄 확인 ${n}건`}
    </button>) }
  // 베팅 모드 진행중·완료 한 건 = 두 줄 (2026-12-15 사용자 요청 — 좁은 화면에서 잘렸다):
  // ① 종목 · 리그 · 시각/스코어 | 오른쪽에 경기 이름(홈 vs 원정) ② 베팅 옵션 · 배당 · 금액 · 처리
  const COMBO_GRID: CSSProperties = { display: 'grid', gridTemplateColumns: '18px minmax(0, 1fr) auto auto auto', gridTemplateAreas: '"sport info info info info" ". match odds stake act"', columnGap: 8, rowGap: 2, alignItems: 'center', borderTop: '1px solid var(--border-light)', fontSize: 12 }
  const comboTop = (b: Bet, legsN: number) => {
    const gi = !b.parlay_group ? gameInfoLine(b) : null
    return <span style={{ gridArea: 'info', display: 'flex', alignItems: 'baseline', gap: 4, minWidth: 0, fontSize: 10, color: 'var(--text-muted)', fontWeight: 700 }}>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flexShrink: 3, maxWidth: gi ? '45%' : undefined }} title={b.league}>{b.league}{b.parlay_group ? ` · 조합 ${legsN}폴` : ''}</span>
      {gi && <span style={{ flexShrink: 0, whiteSpace: 'nowrap', fontWeight: 500 }}>· {gi.tail}</span>}
      {gi && <span style={{ minWidth: 0, flex: '1 1 auto', marginLeft: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 11, color: 'var(--text-secondary)', fontWeight: 600 }} title={gi.teams}>{gi.teams}</span>}
    </span>
  }
  const renderCombinedStatus = () => {
    const rows = sites.map(site => ({ site, pending: displayPendingBySite(site.id) }))
    // 사이트별로 묶음 (2026-12-15 사용자 요청 — 사이트 칸 대신 묶음 제목에 한 번만)
    const siteIdx = new Map(sites.map((st, i) => [st.id, i]))
    const all = rows.flatMap(r => r.pending.map(b => ({ b, site: r.site })))
      .sort((x, y) => (siteIdx.get(x.site.id)! - siteIdx.get(y.site.id)!) || y.b.created_at.localeCompare(x.b.created_at))
    const groupHead = (site: Site, n: number, first: boolean) => (
      <div className="combo-site-head" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 10, fontWeight: 800, color: 'var(--text-muted)', padding: first ? '2px 2px' : '8px 2px 2px' }}>
        {site.active && <span className="site-active-dot" />}
        <span style={{ color: 'var(--text-secondary)' }}>{site.name}</span>
        <span>· {n}건</span>
        <span style={{ flex: 1, borderTop: '1px solid var(--border-light)' }} />
      </div>
    )
    const seenGroups = new Set<string>()
    const num: CSSProperties = { fontFamily: 'var(--font-num)', fontWeight: 700, whiteSpace: 'nowrap' }
    const iconBtn = (title: string, color: string, onClick: () => void, icon: React.ReactNode) => (
      <button className="bet-action-btn" title={title} onClick={e => { e.stopPropagation(); onClick() }} style={{ width: 20, height: 20, color, borderColor: 'var(--border)' }}>{icon}</button>
    )
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {/* 사이트 요약 — 사이트 하나에 한 줄 */}
        <div className="card" style={{ padding: '6px 10px' }}>
          {/* 모바일(700px 이하)은 사이트마다 카드 두 줄 — index.css .ss-* (2026-11-24 사용자 요청), PC는 한 줄 표 그대로 (display: contents) */}
          <div className="ss-grid" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1.6fr) minmax(0, 1fr) auto', columnGap: 10, rowGap: 4, alignItems: 'center', fontSize: 12 }}>
            <div className="ss-head" style={{ display: 'contents' }}>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 700 }}>사이트</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 700, textAlign: 'right' }}>입금</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 700 }}>남은 롤링</span>
            <span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 700, textAlign: 'right' }}>수익</span>
            <span />
            </div>
            {rows.map(({ site, pending }) => {
              const isusd = site.currency === 'usd'; const pfx = isusd ? '$' : ''; const sfx = isusd ? '' : '원'
              const dep = site.last_deposit ?? 0; const pct = depositPct(site); const rem = depositRemaining(site); const pnl = sitePnL(site)
              const n = pending.filter(b => b.result === 'pending').length
              return <div key={site.id} className={`ss-row${site.active ? ' ss-active' : ''}`} style={{ display: 'contents' }}>
                <span className="ss-name" style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                  {site.active && <span className="site-active-dot" />}
                  <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: site.active ? 'var(--text-primary)' : 'var(--text-secondary)' }}>{site.name}</span>
                  {isusd && <span style={{ fontSize: 9, color: 'var(--blue)', fontWeight: 700 }}>$</span>}
                  {n > 0 && <span style={{ fontSize: 10, color: 'var(--blue)', fontWeight: 700 }}>· {n}건</span>}
                </span>
                <span className="ss-dep" style={{ ...num, textAlign: 'right', color: dep > 0 ? 'var(--text-primary)' : 'var(--text-muted)' }}><span className="ss-lbl">입금 </span>{dep > 0 ? `${pfx}${dep.toLocaleString()}${sfx}` : '–'}</span>
                <span className="ss-roll" style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span className="ss-lbl">남은 롤링</span>
                  <span style={{ ...num, color: rem > 0 ? 'var(--gold)' : 'var(--green)' }}>{pfx}{rem.toLocaleString()}{sfx}</span>
                  <span className="deposit-progress-bar" style={{ flex: 1, margin: 0, minWidth: 30 }}><span className="deposit-progress-fill" style={{ display: 'block', width: `${Math.min(100, pct)}%` }} /></span>
                  <span style={{ fontSize: 10, fontWeight: 700, color: pct >= 100 ? 'var(--green)' : 'var(--orange)' }}>{pct.toFixed(0)}%</span>
                </span>
                <span style={{ ...num, textAlign: 'right' }} className={`ss-pnl${pnl == null ? '' : pnl >= 0 ? ' profit-pos' : ' profit-neg'}`}>
                  {pnl == null ? '–' : `${pnl >= 0 ? '+' : ''}${Math.round(isusd ? pnl * usdKrwRate : pnl).toLocaleString()}원`}
                </span>
                <span className="ss-btn" style={{ display: 'flex', gap: 4 }}>
                  <button className={`site-icon-btn site-icon-deposit ${dep > 0 ? 'active' : ''}`} title="입금" style={{ width: 24, height: 24 }} onClick={() => setDepositSite(site)}><ArrowDownToLine size={13} /></button>
                  <button className="site-icon-btn site-icon-withdraw" title="출금" style={{ width: 24, height: 24 }} onClick={() => setWithdrawSite(site)}><LogOut size={13} /></button>
                </span>
              </div>
            })}
          </div>
        </div>
        {/* 진행중 베팅 — 한 줄씩 */}
        <div className="card combo-pending" style={{ padding: '6px 10px' }}>
          <div className="combo-pending-title" style={{ fontSize: 11, fontWeight: 800, color: 'var(--text-secondary)', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 8 }}>진행중 베팅 {all.filter(x => x.b.result === 'pending').length}건 {renderAutoAllBtn()}</div>
          {all.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '6px 0' }}>진행중인 베팅이 없습니다</div>}
          {all.map(({ b, site }, i) => {
            if (b.parlay_group) { if (seenGroups.has(b.parlay_group)) return null; seenGroups.add(b.parlay_group) }
            const newSite = i === 0 || all[i - 1].site.id !== site.id
            const siteN = newSite ? new Set(all.filter(x => x.site.id === site.id).map(x => x.b.parlay_group ?? x.b.id)).size : 0
            const legs = b.parlay_group ? all.filter(x => x.b.parlay_group === b.parlay_group).map(x => x.b).sort((p, q) => p.parlay_leg - q.parlay_leg) : [b]
            const isusd = site.currency === 'usd'; const pfx = isusd ? '$' : ''; const sfx = isusd ? '' : '원'
            const held = b.result !== 'pending'
            const ar = b.auto_result
            const arColor = ar === 'win' ? 'var(--green)' : ar === 'loss' ? 'var(--red)' : 'var(--blue)'
            const odds = b.parlay_group ? legs.reduce((m, l) => m * l.odds, 1) : b.odds
            return (
              <Fragment key={b.parlay_group ?? b.id}>
              {newSite && groupHead(site, siteN, i === 0)}
              <div className={`combo-row${held ? ` combo-held${heldEntryClass(b.result)}` : ''}`}
                style={{ ...COMBO_GRID, padding: '5px 2px', position: 'relative' }}>
                <span className="cr-sport" style={{ gridArea: 'sport', fontSize: 14, lineHeight: 1, textAlign: 'center' }}>{sportGlyph(b.sport) ?? SPORT_SHORT[b.sport] ?? '📋'}</span>
                {comboTop(b, legs.length)}
                <span className="cr-match" style={{ gridArea: 'match', display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }} title={[b.league, ...legs.map(l => l.match)].filter(Boolean).join(' · ')}>
                  {legs.map(l => (
                    <span key={l.id} style={{ display: 'flex', minWidth: 0 }}>
                      <BetMatchLine sport={l.sport} match={l.match} fontSize={12} stacked={false} live={l.is_live} knownOptions={displayOptionsBySport[l.sport] ?? []} numericOptions={displayNumericBySport[l.sport] ?? []} />
                    </span>
                  ))}
                  {!held && !ar && b.auto_note?.includes('직접 확인') && <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--orange)' }}>⚠ {b.auto_note}</span>}
                </span>
                <span className="cr-odds" style={{ gridArea: 'odds', ...num, color: 'var(--gold)' }}>@{odds.toFixed(2)}</span>
                <span className="cr-stake" style={{ gridArea: 'stake', ...num, color: isBigStake(b.stake, isusd) ? 'var(--orange)' : 'var(--text-secondary)' }}>{pfx}{b.stake.toLocaleString()}{sfx}</span>
                <span className="cr-act" style={{ gridArea: 'act', display: 'flex', alignItems: 'center', gap: 3, justifyContent: 'flex-end' }}>
                  {held ? <>
                    <span style={{ ...num, fontSize: 11, color: b.result === 'win' ? 'var(--green)' : b.result === 'loss' ? 'var(--red)' : 'var(--blue)' }}>
                      {b.result === 'win' ? `+${pfx}${b.profit.toLocaleString()}${sfx}` : b.result === 'loss' ? `-${pfx}${b.stake.toLocaleString()}${sfx}` : 'PUSH'}
                    </span>
                    {iconBtn('되돌리기', 'var(--text-secondary)', () => applyResult(b, 'revert'), <RotateCcw size={11} />)}
                  </> : <>
                    {ar && !b.parlay_group && (
                      <button className="btn btn-xs" title={`자동 판정${b.auto_score ? ` (${b.auto_score.replace('-', ' : ')} 종료)` : ''} — 누르면 최종 처리`}
                        style={{ padding: '1px 6px', fontSize: 11, fontWeight: 700, color: arColor, border: `1px solid ${arColor}`, background: 'transparent', marginRight: 2 }}
                        onClick={() => applyResult(b, ar)}>{ar === 'win' ? '적중' : ar === 'loss' ? '실패' : '적특'} 확인</button>
                    )}
                    <button className="bet-action-btn" title="수동처리" onClick={e => { e.stopPropagation(); setManualBetId(manualBetId === b.id ? null : b.id) }}
                      style={{ width: 22, height: 22, color: manualBetId === b.id ? 'var(--gold)' : 'var(--text-secondary)', borderColor: manualBetId === b.id ? 'var(--gold-border)' : 'var(--border)' }}><Ellipsis size={13} /></button>
                    {manualBetId === b.id && (
                      <span onClick={e => e.stopPropagation()} style={{ position: 'absolute', right: 0, top: 'calc(100% - 2px)', zIndex: 20, display: 'flex', gap: 4, padding: 5, background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 6, boxShadow: '0 4px 12px rgba(0,0,0,0.4)' }}>
                        {([
                          ['적중', 'var(--green)', <CheckCircle size={12} />, () => applyResult(b, 'win')],
                          ['실패', 'var(--red)', <XCircle size={12} />, () => applyResult(b, 'loss')],
                          ['적특', 'var(--blue)', <MinusCircle size={12} />, () => { if (confirm('적특으로 처리하시겠습니까?')) applyResult(b, 'push') }],
                          ...(!b.parlay_group ? [['캐시아웃', 'var(--purple)', <DollarSign size={12} />, () => applyCashout(b)]] : []),
                          ['사이트 변경', 'var(--gold)', <ArrowLeftRight size={12} />, () => setMoveBet(b)],
                          ['베팅취소', 'var(--text-muted)', <Ban size={12} />, () => applyResult(b, 'cancel')],
                        ] as [string, string, React.ReactNode, () => void][]).map(([label, color, icon, fn]) => (
                          <button key={label} className="btn btn-xs" onClick={() => { setManualBetId(null); fn() }}
                            style={{ display: 'flex', alignItems: 'center', gap: 3, padding: '2px 7px', fontSize: 11, fontWeight: 700, color, border: `1px solid ${color}`, background: 'transparent', whiteSpace: 'nowrap' }}>{icon}{label}</button>
                        ))}
                      </span>
                    )}
                  </>}
                </span>
              </div>
              </Fragment>
            )
          })}
        </div>
        {/* 완료된 목록 — 사이트 칸 모드와 같이 다음 마감 처리 때 사라짐, 누르면 펼침 */}
        {(() => {
          const done = sites.flatMap(site => displaySettledBySite(site.id).map(b => ({ b, site })))
            .sort((x, y) => (siteIdx.get(x.site.id)! - siteIdx.get(y.site.id)!) || (y.b.result_at ?? y.b.created_at).localeCompare(x.b.result_at ?? x.b.created_at))
          if (!done.length) return null
          const open = !!expandedSettled['__all']
          const seen = new Set<string>()
          return (
            <div className="card" style={{ padding: '6px 10px' }}>
              <div onClick={() => setExpandedSettled(p => ({ ...p, __all: !p.__all }))}
                style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontSize: 11, fontWeight: 800, color: 'var(--text-muted)', userSelect: 'none' }}>
                {open ? <ChevronUp size={12} /> : <ChevronDown size={12} />} 완료된 목록 {done.length}건
                <span style={{ marginLeft: 'auto', fontFamily: 'var(--font-num)', fontWeight: 700 }}>
                  적중 {done.filter(x => x.b.result === 'win').length} · 실패 {done.filter(x => x.b.result === 'loss').length}
                </span>
              </div>
              {open && done.map(({ b, site }, i) => {
                if (b.parlay_group) { if (seen.has(b.parlay_group)) return null; seen.add(b.parlay_group) }
                const newSite = i === 0 || done[i - 1].site.id !== site.id
                const siteN = newSite ? new Set(done.filter(x => x.site.id === site.id).map(x => x.b.parlay_group ?? x.b.id)).size : 0
                const legs = b.parlay_group ? done.filter(x => x.b.parlay_group === b.parlay_group).map(x => x.b).sort((p, q) => p.parlay_leg - q.parlay_leg) : [b]
                const isusd = site.currency === 'usd'; const pfx = isusd ? '$' : ''; const sfx = isusd ? '' : '원'
                const rc = b.result === 'win' ? 'var(--green)' : b.result === 'loss' ? 'var(--red)' : 'var(--blue)'
                return (
                  <Fragment key={b.parlay_group ?? b.id}>
                  {newSite && groupHead(site, siteN, false)}
                  <div className="combo-row" style={{ ...COMBO_GRID, padding: '4px 2px', opacity: 0.8 }}>
                    <span className="cr-sport" style={{ gridArea: 'sport', fontSize: 14, lineHeight: 1, textAlign: 'center' }}>{sportGlyph(b.sport) ?? SPORT_SHORT[b.sport] ?? '📋'}</span>
                    {comboTop(b, legs.length)}
                    <span className="cr-match" style={{ gridArea: 'match', display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
                      {legs.map(l => (
                        <span key={l.id} style={{ display: 'flex', minWidth: 0 }}>
                          <BetMatchLine sport={l.sport} match={l.match} fontSize={12} stacked={false} live={l.is_live} teamColor={rc} knownOptions={displayOptionsBySport[l.sport] ?? []} numericOptions={displayNumericBySport[l.sport] ?? []} />
                        </span>
                      ))}
                    </span>
                    <span className="cr-odds" style={{ gridArea: 'odds', fontFamily: 'var(--font-num)', fontWeight: 700, color: 'var(--text-muted)' }}>@{(b.parlay_group ? legs.reduce((m, l) => m * l.odds, 1) : b.odds).toFixed(2)}</span>
                    <span className="cr-stake" style={{ gridArea: 'stake', fontFamily: 'var(--font-num)', fontWeight: 700, color: 'var(--text-muted)' }}>{pfx}{b.stake.toLocaleString()}{sfx}</span>
                    <span className="cr-act" style={{ gridArea: 'act', display: 'flex', alignItems: 'center', gap: 3, justifyContent: 'flex-end' }}>
                      <span style={{ fontFamily: 'var(--font-num)', fontWeight: 700, fontSize: 11, color: rc }}>
                        {b.cashout_amount != null ? `캐시아웃 ${pfx}${b.cashout_amount.toLocaleString()}${sfx}` : b.result === 'win' ? `+${pfx}${b.profit.toLocaleString()}${sfx}` : b.result === 'loss' ? `-${pfx}${b.stake.toLocaleString()}${sfx}` : 'PUSH'}
                      </span>
                      <button className="bet-action-btn" title="되돌리기" onClick={() => b.parlay_group ? applyParlayRevert(legs) : applyResult(b, 'revert')}
                        style={{ width: 20, height: 20, color: 'var(--text-secondary)', borderColor: 'var(--border)' }}><RotateCcw size={11} /></button>
                    </span>
                  </div>
                  </Fragment>
                )
              })}
            </div>
          )
        })()}
      </div>
    )
  }

  const renderBetList = (site: Site, withAdd: boolean) => {
    const isusd = site.currency === 'usd'; const pfx = isusd ? '$' : ''; const sfx = isusd ? '' : '원'
    const pending = displayPendingBySite(site.id)
    const settled = displaySettledBySite(site.id)
    return (
                    <div style={{ padding: '6px 8px' }}>
                      {/* 베팅 추가 — 사이트 활성(입금) 상태일 때만, 항상 맨 위 */}
                      {withAdd && site.active && (
                        <div style={{ marginBottom: pending.length > 0 ? 8 : 4 }}>
                          {openFormSiteId !== site.id ? (
                            <div style={{ display: 'flex', justifyContent: 'center' }}>
                              <button className="site-add-btn" style={{ width: '100%', height: 48, borderRadius: 8, padding: 0, gap: 6, fontSize: 14, fontWeight: 700, border: '1.5px dashed var(--border)' }} onClick={() => { setOpenFormSiteId(site.id); setOpenFormType('sports') }}><Plus size={18} /> 베팅추가</button>
                            </div>
                          ) : openFormType === 'game' ? (
                            <GameRollingForm site={site} onClose={() => setOpenFormSiteId(null)} onSubmit={amt => submitGameRolling(site, amt)} />
                          ) : (
                            <SingleBetForm site={site} defaultSport={betsBySite(site.id).slice(-1)[0]?.sport ?? 'soccer'} onClose={() => setOpenFormSiteId(null)} onBet={(sp,ct,od,amt,lv,lg,mk) => submitBet(site,sp,ct,od,amt,lv,lg,mk)} onMultiBet={(sp,cs,od,amt,lgs) => submitMultiBet(site,sp,cs,od,amt,lgs)} betOptionStakesBySport={betOptionStakesBySport} onSetBetOptionStake={setBetOptionStake} baseballOverrides={baseballOverrides} soccerOverrides={soccerOverrides} basketballOverrides={basketballOverrides} volleyballOverrides={volleyballOverrides} teamCandidates={teamCandidates} allBetsHistory={allBetsHistory} leagueCandidates={leagueCandidates} soccerLeagues={soccerLeagues} baseballLeagues={baseballLeagues} basketballLeagues={basketballLeagues} volleyballLeagues={volleyballLeagues} esportsLeagues={esportsLeagues} soccerFavoriteLeagues={soccerFavoriteLeagues} baseballFavoriteLeagues={baseballFavoriteLeagues} basketballFavoriteLeagues={basketballFavoriteLeagues} volleyballFavoriteLeagues={volleyballFavoriteLeagues} esportsFavoriteLeagues={esportsFavoriteLeagues} onToggleSoccerLeagueFavorite={toggleSoccerLeagueFavorite} onToggleBaseballLeagueFavorite={toggleBaseballLeagueFavorite} onToggleBasketballLeagueFavorite={toggleBasketballLeagueFavorite} onToggleVolleyballLeagueFavorite={toggleVolleyballLeagueFavorite} onToggleEsportsLeagueFavorite={toggleEsportsLeagueFavorite} soccerTeams={soccerTeams} baseballTeams={baseballTeams} basketballTeams={basketballTeams} volleyballTeams={volleyballTeams} esportsTeams={esportsTeams} onAddSoccerLeague={addSoccerLeague} onAddBaseballLeague={addBaseballLeague} onAddBasketballLeague={addBasketballLeague} onAddVolleyballLeague={addVolleyballLeague} onAddEsportsLeague={addEsportsLeague} onRenameSoccerLeague={renameSoccerLeague} onDeleteSoccerLeague={deleteSoccerLeague} onRenameBaseballLeague={renameBaseballLeague} onDeleteBaseballLeague={deleteBaseballLeague} onRenameBasketballLeague={renameBasketballLeague} onDeleteBasketballLeague={deleteBasketballLeague} onRenameVolleyballLeague={renameVolleyballLeague} onDeleteVolleyballLeague={deleteVolleyballLeague} onRenameEsportsLeague={renameEsportsLeague} onDeleteEsportsLeague={deleteEsportsLeague} onAddSoccerTeam={addSoccerTeam} onAddBaseballTeam={addBaseballTeam} onAddBasketballTeam={addBasketballTeam} onAddVolleyballTeam={addVolleyballTeam} onAddEsportsTeam={addEsportsTeam} onRenameSoccerTeam={renameSoccerTeam} onDeleteSoccerTeam={deleteSoccerTeam} onRenameBaseballTeam={renameBaseballTeam} onDeleteBaseballTeam={deleteBaseballTeam} onRenameBasketballTeam={renameBasketballTeam} onDeleteBasketballTeam={deleteBasketballTeam} onRenameVolleyballTeam={renameVolleyballTeam} onDeleteVolleyballTeam={deleteVolleyballTeam} onRenameEsportsTeam={renameEsportsTeam} onDeleteEsportsTeam={deleteEsportsTeam} quickPicks={quickPickContents} betOptionsBySport={betOptionsBySport} numericBetOptionsBySport={numericBetOptionsBySport} onAddBetOption={addBetOption} onDeleteBetOption={deleteBetOption} onEditBetOption={editBetOption} onReorderBetOption={reorderBetOption} onToggleNumericBetOption={toggleNumericBetOption} />
                          )}
                        </div>
                      )}
                      {/* 게임 롤링 기록 — 배당/경기내용 없이 롤링 금액만 표시 */}
                      {gameRollingsBySite(site.id).length > 0 && (
                        <div style={{ marginBottom: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {gameRollingsBySite(site.id).map(gr => (
                            <div key={gr.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 10px', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: 12 }}>
                              <span style={{ color: 'var(--text-secondary)', fontWeight: 700 }}>게임 롤링</span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <span style={{ fontFamily: 'var(--font-num)', fontWeight: 700, color: 'var(--gold)' }}>
                                  +{isusd ? '$' : ''}{gr.amount.toLocaleString()}{isusd ? '' : '원'}
                                </span>
                                <button onClick={() => deleteGameRolling(gr)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 2 }}><Trash2 size={12} /></button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      {/* 카지노 기록 — 게임별 총 베팅금액 / 손수익 */}
                      {casinoBySite(site.id).length > 0 && (
                        <div style={{ marginBottom: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {[...casinoBySite(site.id)].reverse().map(cb => (
                            <div key={cb.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, padding: '7px 10px', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', fontSize: 12 }}>
                              <span style={{ color: 'var(--text-secondary)', fontWeight: 700, whiteSpace: 'nowrap' }}>🎰 {cb.match}</span>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                                <span style={{ fontFamily: 'var(--font-num)', color: 'var(--text-muted)', fontSize: 11, whiteSpace: 'nowrap' }}>
                                  {pfx}{cb.stake.toLocaleString()}{sfx}
                                </span>
                                <span style={{ fontFamily: 'var(--font-num)', fontWeight: 700, whiteSpace: 'nowrap', color: cb.profit > 0 ? 'var(--green)' : cb.profit < 0 ? 'var(--red)' : 'var(--text-muted)' }}>
                                  {cb.profit > 0 ? '+' : cb.profit < 0 ? '-' : ''}{pfx}{Math.abs(cb.profit).toLocaleString()}{sfx}
                                </span>
                                <button onClick={() => deleteCasinoBet(cb)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 2 }}><Trash2 size={12} /></button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                      {/* 결과 처리 전까지는 사이트 활성/비활성과 무관하게 베팅 중인 목록을 항상 표시 */}
                      {pending.length > 0 && (() => {
                        const renderedGroups = new Set<string>()
                        const displayPending = pending
                        return [...displayPending].reverse().map(bet => {
                          if (bet.parlay_group) {
                            if (renderedGroups.has(bet.parlay_group)) return null
                            renderedGroups.add(bet.parlay_group)
                            const groupBets = pending.filter(b => b.parlay_group === bet.parlay_group).sort((a,b) => a.parlay_leg - b.parlay_leg)
                            const isHeld = groupBets[0].result !== 'pending'
                            return (
                              <div key={bet.parlay_group} className={`site-bet-entry parlay-entry${isBigStake(bet.stake, isusd) ? ' big-bet-entry' : ''}${isHeld ? heldEntryClass(groupBets[0].result) : ''}`} style={{ marginBottom: 6, position: 'relative' }}
                                onMouseEnter={() => setHoverBetId(bet.parlay_group)} onMouseLeave={() => setHoverBetId(null)}>
                                <ResultStamp result={groupBets[0].result} />
                                {inlineEditBetId === bet.parlay_group ? (
                                  <InlineParlayEditForm
                                    groupBets={groupBets}
                                    site={site}
                                    onClose={() => setInlineEditBetId(null)}
                                    onSave={(contents, odds, stake, leagues) => saveInlineParlay(groupBets, contents, odds, stake, leagues)}
                                    teamCandidates={teamCandidates}
                                    allBetsHistory={allBetsHistory}
                                    registeredTeamCandidates={registeredTeamCandidates}
                                  />
                                ) : (
                                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                                    {groupBets.map((gb, idx) => {
                                      const legChecked = !!parlayLegWinChecks[gb.id]
                                      return (
                                        <div key={gb.id} style={{ marginBottom: 2 }}>
                                          {gb.league && <div style={{ paddingLeft: 20, fontSize: 10, color: 'var(--text-muted)', fontWeight: 700 }}>{gb.league}</div>}
                                          <div style={{ display: 'flex', gap: 4, alignItems: 'center', position: 'relative' }}>
                                            <span style={{
                                              fontSize: legChecked ? 13 : 12, color: legChecked ? 'var(--green)' : 'var(--text-muted)',
                                              fontWeight: legChecked ? 800 : 400, width: 18, textAlign: 'center', flexShrink: 0,
                                            }}>{legChecked ? '✓' : (LEG_MARKS[idx] ?? idx+1)}</span>
                                            <BetMatchLine sport={gb.sport} match={gb.match} stacked={false} knownOptions={displayOptionsBySport[gb.sport] ?? []} numericOptions={displayNumericBySport[gb.sport] ?? []} />
                                            {hoverBetId === bet.parlay_group && !isHeld && (
                                              <div style={{ display: 'flex', gap: 3, flexShrink: 0, position: 'absolute', right: 0, top: '50%', transform: 'translateY(-50%)', background: 'var(--bg-hover)', paddingLeft: 10, boxShadow: '-10px 0 8px -2px var(--bg-hover)' }}>
                                                {legChecked ? (
                                                  <button className="bet-action-btn" title="적중 취소" style={{ width: 22, height: 22, color: 'var(--text-secondary)' }}
                                                    onClick={() => untickParlayLegWin(gb.id)}>
                                                    <RotateCcw size={13} />
                                                  </button>
                                                ) : (
                                                  <button className="bet-action-btn bet-action-win" title="적중" style={{ width: 22, height: 22 }}
                                                    onClick={() => toggleParlayLegWin(groupBets, gb.id)}>
                                                    <CheckCircle size={14} />
                                                  </button>
                                                )}
                                                <button className="bet-action-btn bet-action-loss" title="실패" style={{ width: 22, height: 22 }}
                                                  onClick={() => applyParlayLegLoss(groupBets)}>
                                                  <XCircle size={14} />
                                                </button>
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      )
                                    })}
                                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, paddingLeft: 20, marginTop: 3 }}>
                                      <div style={{ flex: 1, minWidth: 0 }}>
                                        <BetOddsStakeLine odds={bet.odds} stake={bet.stake} prefix={pfx} suffix={sfx} big={isBigStake(bet.stake, isusd)} />
                                      </div>
                                      {/* 그룹 전체 버튼(캐시아웃/수정/취소/적특 또는 되돌리기) — 각 경기별 적중/실패 버튼과 겹치지 않도록 오버레이가 아닌 별도 줄로 뺌.
                                          이미 결과 처리되어 1시간 보류 중인 경우엔 재처리 버튼 대신 되돌리기만 제공 */}
                                      {hoverBetId === bet.parlay_group && (
                                        isHeld ? (
                                          <button className="btn btn-ghost btn-xs" style={{ fontSize: 10, flexShrink: 0 }} onClick={() => applyParlayRevert(groupBets)}><RotateCcw size={9} /> 되돌리기</button>
                                        ) : (
                                          <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                                            <button className="bet-action-btn" title="캐시아웃" style={{ color: 'var(--purple)', width: 20, height: 20 }}
                                              onClick={() => applyParlayCashout(groupBets)}>
                                              <DollarSign size={12} />
                                            </button>
                                            <button className="bet-action-btn" title="수정" style={{ color: 'var(--gold)', width: 20, height: 20 }}
                                              onClick={() => { setInlineEditBetId(bet.parlay_group); setHoverBetId(null) }}>
                                              <Pencil size={11} />
                                            </button>
                                            <button className="bet-action-btn" title="사이트 변경" style={{ color: 'var(--gold)', width: 20, height: 20 }}
                                              onClick={() => { setMoveBet(groupBets[0]); setHoverBetId(null) }}>
                                              <ArrowLeftRight size={11} />
                                            </button>
                                            <button className="bet-action-btn bet-action-cancel" title="베팅취소" style={{ width: 20, height: 20 }}
                                              onClick={() => applyParlayResult(groupBets, 'cancel')}>
                                              <Ban size={11} />
                                            </button>
                                            <button className="bet-action-btn" title="적특" style={{ width: 20, height: 20, color: 'var(--blue)', borderColor: 'var(--blue-border)' }}
                                              onClick={() => { if (confirm('적특으로 처리하시겠습니까?')) applyParlayResult(groupBets, 'push') }}>
                                              <MinusCircle size={12} />
                                            </button>
                                          </div>
                                        )
                                      )}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )
                          }
                          return (
                            <div key={bet.id} className={`site-bet-entry${isBigStake(bet.stake, isusd) ? ' big-bet-entry' : ''}${heldEntryClass(bet.result)}`} style={{ marginBottom: 6, position: 'relative' }}
                              onMouseEnter={() => setHoverBetId(bet.id)} onMouseLeave={() => setHoverBetId(null)}>
                              <ResultStamp result={bet.result} />
                              {inlineEditBetId === bet.id ? (
                                <InlineBetEditForm
                                  bet={bet}
                                  site={site}
                                  onClose={() => setInlineEditBetId(null)}
                                  onSave={(sport, content, odds, stake, isLive, league) => saveInlineEdit(bet, sport, content, odds, stake, isLive, league)}
                                  baseballOverrides={baseballOverrides}
                                  soccerOverrides={soccerOverrides}
                                  basketballOverrides={basketballOverrides}
                                  volleyballOverrides={volleyballOverrides}
                                  teamCandidates={teamCandidates}
                                  allBetsHistory={allBetsHistory}
                                  leagueCandidates={leagueCandidates}
                                  soccerLeagues={soccerLeagues} baseballLeagues={baseballLeagues} basketballLeagues={basketballLeagues} volleyballLeagues={volleyballLeagues} esportsLeagues={esportsLeagues}
                                  soccerFavoriteLeagues={soccerFavoriteLeagues} baseballFavoriteLeagues={baseballFavoriteLeagues} basketballFavoriteLeagues={basketballFavoriteLeagues} volleyballFavoriteLeagues={volleyballFavoriteLeagues} esportsFavoriteLeagues={esportsFavoriteLeagues}
                                  onToggleSoccerLeagueFavorite={toggleSoccerLeagueFavorite} onToggleBaseballLeagueFavorite={toggleBaseballLeagueFavorite} onToggleBasketballLeagueFavorite={toggleBasketballLeagueFavorite} onToggleVolleyballLeagueFavorite={toggleVolleyballLeagueFavorite} onToggleEsportsLeagueFavorite={toggleEsportsLeagueFavorite}
                                  soccerTeams={soccerTeams} baseballTeams={baseballTeams} basketballTeams={basketballTeams} volleyballTeams={volleyballTeams} esportsTeams={esportsTeams}
                                  onAddSoccerLeague={addSoccerLeague} onAddBaseballLeague={addBaseballLeague} onAddBasketballLeague={addBasketballLeague} onAddVolleyballLeague={addVolleyballLeague} onAddEsportsLeague={addEsportsLeague}
                                  onRenameSoccerLeague={renameSoccerLeague} onDeleteSoccerLeague={deleteSoccerLeague}
                                  onRenameBaseballLeague={renameBaseballLeague} onDeleteBaseballLeague={deleteBaseballLeague}
                                  onRenameBasketballLeague={renameBasketballLeague} onDeleteBasketballLeague={deleteBasketballLeague}
                                  onRenameVolleyballLeague={renameVolleyballLeague} onDeleteVolleyballLeague={deleteVolleyballLeague}
                                  onRenameEsportsLeague={renameEsportsLeague} onDeleteEsportsLeague={deleteEsportsLeague}
                                  onAddSoccerTeam={addSoccerTeam} onAddBaseballTeam={addBaseballTeam} onAddBasketballTeam={addBasketballTeam} onAddVolleyballTeam={addVolleyballTeam} onAddEsportsTeam={addEsportsTeam}
                                  onRenameSoccerTeam={renameSoccerTeam} onDeleteSoccerTeam={deleteSoccerTeam}
                                  onRenameBaseballTeam={renameBaseballTeam} onDeleteBaseballTeam={deleteBaseballTeam}
                                  onRenameBasketballTeam={renameBasketballTeam} onDeleteBasketballTeam={deleteBasketballTeam}
                                  onRenameVolleyballTeam={renameVolleyballTeam} onDeleteVolleyballTeam={deleteVolleyballTeam}
                                  onRenameEsportsTeam={renameEsportsTeam} onDeleteEsportsTeam={deleteEsportsTeam}
                                  betOptionsBySport={displayOptionsBySport} numericBetOptionsBySport={displayNumericBySport} onAddBetOption={addBetOption} onDeleteBetOption={deleteBetOption} onEditBetOption={editBetOption} onReorderBetOption={reorderBetOption} onToggleNumericBetOption={toggleNumericBetOption}
                                />
                              ) : (
                                <>
                                  {/* 경기 내용 */}
                                  <div style={{ minWidth: 0 }}>
                                    {bet.league && <div style={{ paddingLeft: 26, fontSize: 10, color: 'var(--text-muted)', fontWeight: 700 }}>{bet.league}</div>}
                                    <div style={{ display: 'flex', gap: 5, alignItems: 'flex-start' }}>
                                      <span style={{ fontSize: 18, lineHeight: 1, flexShrink: 0, width: 22, textAlign: 'center', marginTop: 1 }}>{sportGlyph(bet.sport) ?? SPORT_SHORT[bet.sport] ?? '📋'}</span>
                                      <BetMatchLine sport={bet.sport} match={bet.match} live={bet.is_live} knownOptions={displayOptionsBySport[bet.sport] ?? []} numericOptions={displayNumericBySport[bet.sport] ?? []} />
                                    </div>
                                    <div style={{ paddingLeft: 26, marginTop: 4 }}>
                                      <BetOddsStakeLine odds={bet.odds} stake={bet.stake} prefix={pfx} suffix={sfx} big={isBigStake(bet.stake, isusd)} mock={bet.is_mock} />
                                    </div>
                                    {bet.result === 'pending' && bet.auto_result && (() => {
                                      const ar = bet.auto_result
                                      const c = ar === 'win' ? 'var(--green)' : ar === 'loss' ? 'var(--red)' : 'var(--blue)'
                                      return (
                                        <div style={{ paddingLeft: 26, marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
                                          <span style={{ color: c, fontWeight: 700 }}>자동: {ar === 'win' ? '적중' : ar === 'loss' ? '실패' : '적특'}</span>
                                          {bet.auto_score && <span style={{ color: 'var(--text-muted)' }}>({bet.auto_score.replace('-', ' : ')} 종료)</span>}
                                          <button className="btn btn-xs" title="자동 판정대로 최종 처리"
                                            style={{ marginLeft: 'auto', padding: '1px 8px', fontSize: 11, fontWeight: 700, color: c, border: `1px solid ${c}`, background: 'transparent' }}
                                            onClick={e => { e.stopPropagation(); applyResult(bet, ar) }}>확인</button>
                                        </div>
                                      )
                                    })()}
                                  </div>
                                  {/* 결과 처리 버튼 — hover 시 우측 상단에 2x3 그리드로 살짝 겹쳐서 표시 (내용 레이아웃엔 영향 없음).
                                      이미 결과 처리되어 1시간 보류 중인 경우엔 재처리 버튼 대신 되돌리기만 제공 */}
                                  {hoverBetId === bet.id && (
                                    bet.result !== 'pending' ? (
                                      <div style={{ position: 'absolute', top: 4, right: 6, background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 6, padding: '3px 6px', boxShadow: '0 2px 8px rgba(0,0,0,0.35)' }}>
                                        <button className="btn btn-ghost btn-xs" style={{ fontSize: 10 }} onClick={() => applyResult(bet, 'revert')}><RotateCcw size={9} /> 되돌리기</button>
                                      </div>
                                    ) : (
                                    <div style={{ position: 'absolute', top: 4, right: 6, display: 'flex', flexDirection: 'column', gap: 2, background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 6, padding: 3, boxShadow: '0 2px 8px rgba(0,0,0,0.35)' }}>
                                      <div style={{ display: 'flex', gap: 2, justifyContent: 'flex-end' }}>
                                        <button className="bet-action-btn" title="캐시아웃"
                                          onClick={() => applyCashout(bet)}
                                          style={{ color: 'var(--purple)', width: 20, height: 20 }}>
                                          <DollarSign size={13} />
                                        </button>
                                        <button className="bet-action-btn" title="수정"
                                          onClick={() => { setInlineEditBetId(bet.id); setHoverBetId(null) }}
                                          style={{ color: 'var(--gold)', width: 20, height: 20 }}>
                                          <Pencil size={13} />
                                        </button>
                                        <button className="bet-action-btn" title="사이트 변경"
                                          onClick={() => { setMoveBet(bet); setHoverBetId(null) }}
                                          style={{ color: 'var(--gold)', width: 20, height: 20 }}>
                                          <ArrowLeftRight size={13} />
                                        </button>
                                        <button className="bet-action-btn bet-action-cancel" title="베팅취소"
                                          onClick={() => applyResult(bet, 'cancel')}
                                          style={{ width: 20, height: 20 }}>
                                          <Ban size={13} />
                                        </button>
                                      </div>
                                      <div style={{ display: 'flex', gap: 2, justifyContent: 'flex-end' }}>
                                        <button className="bet-action-btn bet-action-win" title="적중"
                                          onClick={() => applyResult(bet, 'win')}
                                          style={{ width: 20, height: 20 }}>
                                          <CheckCircle size={13} />
                                        </button>
                                        <button className="bet-action-btn bet-action-loss" title="실패"
                                          onClick={() => applyResult(bet, 'loss')}
                                          style={{ width: 20, height: 20 }}>
                                          <XCircle size={13} />
                                        </button>
                                        <button className="bet-action-btn" title="적특"
                                          onClick={() => { if (confirm('적특으로 처리하시겠습니까?')) applyResult(bet, 'push') }}
                                          style={{ width: 20, height: 20, color: 'var(--blue)', borderColor: 'var(--blue-border)' }}>
                                          <MinusCircle size={13} />
                                        </button>
                                      </div>
                                    </div>
                                    )
                                  )}
                                </>
                              )}
                            </div>
                          )
                        })
                      })()}
                      {/* 완료된 목록 — 다음 마감 처리 때 함께 사라짐 (비활성 사이트에서도 표시) */}
                      {settled.length > 0 && (() => {
                        const renderedSettledGroups = new Set<string>()
                        const isExpanded = !!expandedSettled[site.id]
                        return (
                          <div style={{ marginTop: 8, borderTop: '1px solid var(--border-light)', paddingTop: 6 }}>
                            <div
                              onClick={() => setExpandedSettled(p => ({ ...p, [site.id]: !p[site.id] }))}
                              style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer', fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.8px', padding: '3px 2px', marginBottom: isExpanded ? 4 : 0, userSelect: 'none' }}>
                              {isExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                              완료된 목록 ({settled.length})
                            </div>
                            {isExpanded && settled.map(bet => {
                              if (bet.parlay_group) {
                                if (renderedSettledGroups.has(bet.parlay_group)) return null
                                renderedSettledGroups.add(bet.parlay_group)
                                const groupBets = settled.filter(b => b.parlay_group === bet.parlay_group).sort((a,b) => a.parlay_leg - b.parlay_leg)
                                const isWin = groupBets[0].result === 'win'
                                const isLoss = groupBets[0].result === 'loss'
                                return (
                                  <div key={bet.parlay_group} className={`site-bet-entry parlay-entry${isBigStake(bet.stake, isusd) ? ' big-bet-entry' : ''}`} style={{ marginBottom: 5, opacity: 0.7, position: 'relative' }}
                                    onMouseEnter={() => setHoverBetId('s_' + bet.parlay_group)} onMouseLeave={() => setHoverBetId(null)}>
                                    <ResultStamp result={groupBets[0].result} />
                                    {groupBets.map((gb, idx) => (
                                      <div key={gb.id} style={{ marginBottom: 2 }}>
                                        {gb.league && <div style={{ paddingLeft: 23, fontSize: 9, color: 'var(--text-muted)', fontWeight: 700 }}>{gb.league}</div>}
                                        <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                                          <span style={{ fontSize: 10, color: 'var(--text-muted)', width: 18, textAlign: 'center', flexShrink: 0 }}>{LEG_MARKS[idx] ?? idx+1}</span>
                                          <BetTeamName sport={gb.sport} match={gb.match} fontSize={12} teamColor={isWin ? 'var(--green)' : isLoss ? 'var(--red)' : 'var(--text-secondary)'} knownOptions={displayOptionsBySport[gb.sport] ?? []} numericOptions={displayNumericBySport[gb.sport] ?? []} />
                                          <BetBadgeRow sport={gb.sport} match={gb.match} knownOptions={displayOptionsBySport[gb.sport] ?? []} numericOptions={displayNumericBySport[gb.sport] ?? []} />
                                        </div>
                                      </div>
                                    ))}
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingLeft: 23, marginTop: 4 }}>
                                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-muted)' }}>{bet.odds.toFixed(2)} / {pfx}{bet.stake.toLocaleString()}{sfx}{isBigStake(bet.stake, isusd) && <Flame size={11} style={{ marginLeft: 4, verticalAlign: 'text-bottom', color: 'var(--gold)', fill: 'var(--gold)', filter: 'drop-shadow(0 0 2px var(--gold))' }} />}</span>
                                      {hoverBetId === 's_' + bet.parlay_group ? (
                                        <button className="btn btn-ghost btn-xs" style={{ fontSize: 10 }} onClick={() => applyParlayRevert(groupBets)}><RotateCcw size={9} /> 되돌리기</button>
                                      ) : (
                                        <span style={{ fontSize: 10, fontWeight: 700, color: isWin ? 'var(--green)' : isLoss ? 'var(--red)' : 'var(--blue)' }}>
                                          {isWin ? `+${pfx}${groupBets[0].profit.toLocaleString()}${sfx}` : isLoss ? `-${pfx}${bet.stake.toLocaleString()}${sfx}` : 'PUSH'}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                )
                              }
                              return (
                                <div key={bet.id} className={`site-bet-entry${isBigStake(bet.stake, isusd) ? ' big-bet-entry' : ''}`} style={{ marginBottom: 5, opacity: 0.7, position: 'relative' }}
                                  onMouseEnter={() => setHoverBetId('s_' + bet.id)} onMouseLeave={() => setHoverBetId(null)}>
                                  <ResultStamp result={bet.result} />
                                  {bet.league && <div style={{ paddingLeft: 24, fontSize: 9, color: 'var(--text-muted)', fontWeight: 700 }}>{bet.league}</div>}
                                  <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                                    <span style={{ fontSize: 16, lineHeight: 1, flexShrink: 0, width: 20, textAlign: 'center' }}>{sportGlyph(bet.sport) ?? SPORT_SHORT[bet.sport] ?? '📋'}</span>
                                    <BetTeamName sport={bet.sport} match={bet.match} fontSize={12} teamColor={bet.result === 'win' ? 'var(--green)' : bet.result === 'loss' ? 'var(--red)' : 'var(--text-secondary)'} knownOptions={displayOptionsBySport[bet.sport] ?? []} numericOptions={displayNumericBySport[bet.sport] ?? []} />
                                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', flexShrink: 0 }}>{bet.odds.toFixed(2)}</span>
                                  </div>
                                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingLeft: 24, marginTop: 2 }}>
                                    <BetBadgeRow sport={bet.sport} match={bet.match} live={bet.is_live} knownOptions={displayOptionsBySport[bet.sport] ?? []} numericOptions={displayNumericBySport[bet.sport] ?? []} />
                                    {hoverBetId === 's_' + bet.id ? (
                                      <button className="btn btn-ghost btn-xs" style={{ fontSize: 10 }} onClick={() => applyResult(bet, 'revert')}><RotateCcw size={9} /> 되돌리기</button>
                                    ) : (
                                      <span style={{ fontSize: 10, fontWeight: 700, flexShrink: 0, color: bet.result === 'win' ? 'var(--green)' : bet.result === 'loss' ? 'var(--red)' : 'var(--blue)' }}>
                                        {bet.is_mock
                                          ? <span style={{ color: 'var(--purple)' }}>모의 {bet.result === 'win' ? '적중' : bet.result === 'loss' ? '실패' : '적특'}</span>
                                          : bet.result === 'win' ? `+${pfx}${bet.profit.toLocaleString()}${sfx}` : bet.result === 'loss' ? `-${pfx}${bet.stake.toLocaleString()}${sfx}` : 'PUSH'}
                                        {!bet.is_mock && isBigStake(bet.stake, isusd) && <Flame size={11} style={{ marginLeft: 4, verticalAlign: 'text-bottom', color: 'var(--gold)', fill: 'var(--gold)', filter: 'drop-shadow(0 0 2px var(--gold))' }} />}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )
                      })()}
                    </div>
    )
  }

  return (
    <div className="page">
      {/* 데스크탑: 사이트 현황(좌, 카드 세로 쌓기) / 베팅 현황(우)을 한 줄에 두고 1 : 베팅 사이트 수 비율로 가로폭을 나눠
          모든 카드가 같은 폭이 되게 한다 — 베팅 사이트를 추가하면 전체 카드 폭이 똑같이 줄어든다 */}
      {/* 레이아웃 모드 — 좌우(기본): 사이트 현황·베팅분석(버튼으로 전환) 좌 / 베팅 현황 우,
          상하: 사이트 현황 위 / 아래 줄에 베팅분석 좌 · 베팅 현황 우 */}
      <div className={`dashboard-main${stacked ? ' stacked' : ''}${betMode ? ' betmode' : ''}`} style={{ '--mining-n': !stacked && sidePanel === 'analysis' ? 1.2 : 1, '--bet-n': colCount } as React.CSSProperties}>

        {/* ── 베팅 모드 (좌측) — 종목 → 리그 → 경기 → 베팅옵션. 사이트 현황 대신 이 자리를 쓰고 베팅 현황은 우측으로 */}
        {/* ── 베팅 모드 좌측: 사이트 현황 + 일별 손익을 한 칸에 세로로 (2026-11-24 사용자 요청 — 사이트 현황 | 베팅 패널 | 베팅 현황) */}
        {betMode && (
          <div className="dashboard-betmode-side">
            <MiningWidget compact />
            <DailyPnLWidget usdKrwRate={usdKrwRate} refreshKey={(() => { const st = bets.filter(b => b.result !== 'pending'); return `${st.length}:${st.reduce((a, b) => a + b.profit, 0)}` })()} />
          </div>
        )}
        {betMode && (
          <div className="dashboard-betmode">
            <BetModePanel pendingBets={bets.filter(b => b.result === 'pending')} lastSiteId={bets.reduce<Bet | null>((a, b) => b.site_id && b.sport !== 'casino' && (!a || b.created_at > a.created_at) ? b : a, null)?.site_id ?? null} target={betTarget ?? null} onTargetDone={onBetTargetDone} sites={sites} betOptionsBySport={betOptionsBySport} numericBetOptionsBySport={numericBetOptionsBySport}
              teamsBySport={{ soccer: soccerTeams, baseball: baseballTeams, basketball: basketballTeams, volleyball: volleyballTeams }}
              onBet={(site, sp, ct, od, amt, lv, lg) => submitBet(site, sp, ct, od, amt, lv, lg)}
              renderAddForm={(site, onClose) => (
                <SingleBetForm site={site} defaultSport={betsBySite(site.id).slice(-1)[0]?.sport ?? 'soccer'} onClose={onClose} onBet={(sp,ct,od,amt,lv,lg,mk) => submitBet(site,sp,ct,od,amt,lv,lg,mk)} onMultiBet={(sp,cs,od,amt,lgs) => submitMultiBet(site,sp,cs,od,amt,lgs)} betOptionStakesBySport={betOptionStakesBySport} onSetBetOptionStake={setBetOptionStake} baseballOverrides={baseballOverrides} soccerOverrides={soccerOverrides} basketballOverrides={basketballOverrides} volleyballOverrides={volleyballOverrides} teamCandidates={teamCandidates} allBetsHistory={allBetsHistory} leagueCandidates={leagueCandidates} soccerLeagues={soccerLeagues} baseballLeagues={baseballLeagues} basketballLeagues={basketballLeagues} volleyballLeagues={volleyballLeagues} esportsLeagues={esportsLeagues} soccerFavoriteLeagues={soccerFavoriteLeagues} baseballFavoriteLeagues={baseballFavoriteLeagues} basketballFavoriteLeagues={basketballFavoriteLeagues} volleyballFavoriteLeagues={volleyballFavoriteLeagues} esportsFavoriteLeagues={esportsFavoriteLeagues} onToggleSoccerLeagueFavorite={toggleSoccerLeagueFavorite} onToggleBaseballLeagueFavorite={toggleBaseballLeagueFavorite} onToggleBasketballLeagueFavorite={toggleBasketballLeagueFavorite} onToggleVolleyballLeagueFavorite={toggleVolleyballLeagueFavorite} onToggleEsportsLeagueFavorite={toggleEsportsLeagueFavorite} soccerTeams={soccerTeams} baseballTeams={baseballTeams} basketballTeams={basketballTeams} volleyballTeams={volleyballTeams} esportsTeams={esportsTeams} onAddSoccerLeague={addSoccerLeague} onAddBaseballLeague={addBaseballLeague} onAddBasketballLeague={addBasketballLeague} onAddVolleyballLeague={addVolleyballLeague} onAddEsportsLeague={addEsportsLeague} onRenameSoccerLeague={renameSoccerLeague} onDeleteSoccerLeague={deleteSoccerLeague} onRenameBaseballLeague={renameBaseballLeague} onDeleteBaseballLeague={deleteBaseballLeague} onRenameBasketballLeague={renameBasketballLeague} onDeleteBasketballLeague={deleteBasketballLeague} onRenameVolleyballLeague={renameVolleyballLeague} onDeleteVolleyballLeague={deleteVolleyballLeague} onRenameEsportsLeague={renameEsportsLeague} onDeleteEsportsLeague={deleteEsportsLeague} onAddSoccerTeam={addSoccerTeam} onAddBaseballTeam={addBaseballTeam} onAddBasketballTeam={addBasketballTeam} onAddVolleyballTeam={addVolleyballTeam} onAddEsportsTeam={addEsportsTeam} onRenameSoccerTeam={renameSoccerTeam} onDeleteSoccerTeam={deleteSoccerTeam} onRenameBaseballTeam={renameBaseballTeam} onDeleteBaseballTeam={deleteBaseballTeam} onRenameBasketballTeam={renameBasketballTeam} onDeleteBasketballTeam={deleteBasketballTeam} onRenameVolleyballTeam={renameVolleyballTeam} onDeleteVolleyballTeam={deleteVolleyballTeam} onRenameEsportsTeam={renameEsportsTeam} onDeleteEsportsTeam={deleteEsportsTeam} quickPicks={quickPickContents} betOptionsBySport={betOptionsBySport} numericBetOptionsBySport={numericBetOptionsBySport} onAddBetOption={addBetOption} onDeleteBetOption={deleteBetOption} onEditBetOption={editBetOption} onReorderBetOption={reorderBetOption} onToggleNumericBetOption={toggleNumericBetOption} />
              )} />
          </div>
        )}

        {/* ── 사이트 현황 (좌측 / 상하 모드에선 위) */}
        {!betMode && <div className={`dashboard-side${!stacked && sidePanel === 'analysis' ? ' analysis-open' : ''}`}>
          {stacked ? (
            <div style={{ minWidth: 0 }}><MiningWidget compact /></div>
          ) : (
            /* 사이트 현황 / 베팅분석 — 제목 자리 버튼으로 골라서 같은 자리에 보여준다 (베팅분석은 카드 1.2장 폭) */
            <div style={{ minWidth: 0 }}>
              <div style={{ display: sidePanel === 'site' ? undefined : 'none' }}><MiningWidget tabs={ANALYSIS_IN_DASHBOARD ? sidePanelTabs : undefined} /></div>
              {ANALYSIS_IN_DASHBOARD && analysisOpened && (
                <div style={{ display: sidePanel === 'analysis' ? undefined : 'none' }}>
                  <Suspense fallback={analysisFallback(sidePanelTabs)}>
                    <BetAnalysisPanel tabs={sidePanelTabs} active={sidePanel === 'analysis'} />
                  </Suspense>
                </div>
              )}
            </div>
          )}
          <div className="dashboard-pnl-slot">
          <DailyPnLWidget compact={stacked} usdKrwRate={usdKrwRate} refreshKey={(() => { const st = bets.filter(b => b.result !== 'pending'); return `${st.length}:${st.reduce((a, b) => a + b.profit, 0)}` })()} />
          </div>
        </div>}

        {/* ── 베팅분석 (상하 모드에서만 — 아래 줄 좌측) */}
        {ANALYSIS_IN_DASHBOARD && stacked && (
          <div className="dashboard-analysis">
            <Suspense fallback={analysisFallback(analysisTitle)}>
              <BetAnalysisPanel tabs={analysisTitle} />
            </Suspense>
          </div>
        )}

        {/* ── 베팅 현황 (전체) */}
        <div className="dashboard-bets">
          {sites.length === 0 ? (
            <div className="card" style={{ padding: '10px 14px' }}>
              <div className="flex-between mb-10">
                <span className="card-title" style={{ margin: 0 }}>베팅 현황</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button onClick={openRulebook} style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--gold)', cursor: 'pointer', padding: '3px 8px', display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 700, fontFamily: 'var(--font-body)' }}>
                  <BookOpen size={11} /> 룰북
                </button>
                <button onClick={() => setShowSiteMgr(true)} style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--text-secondary)', cursor: 'pointer', padding: '3px 8px', display: 'flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 700, fontFamily: 'var(--font-body)' }}>
                  <Settings size={11} /> 사이트관리
                </button>
                </div>
              </div>
              <div className="empty"><div className="empty-icon">🎯</div>사이트를 추가하세요</div>
            </div>
          ) : (
            <div className="card" style={{ padding: '10px 14px' }}>
              {/* 제목줄: 베팅 현황 · (오른쪽) 보기 방식 전환 | 룰북·사이트관리 아이콘 / 아래 줄: 전체 남은 롤링 */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: aggRollingTarget > 0 ? 6 : 12 }}>
                <span className="card-title" style={{ margin: 0 }}>베팅 현황</span>
                {!betMode && renderAutoAllBtn()}
                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button onClick={openRulebook} title="룰북" style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--gold)', cursor: 'pointer', padding: '4px 7px', display: 'flex', alignItems: 'center' }}>
                    <BookOpen size={13} />
                  </button>
                  <button onClick={() => setShowSiteMgr(true)} title="사이트관리" style={{ background: 'none', border: '1px solid var(--border)', borderRadius: 4, color: 'var(--text-secondary)', cursor: 'pointer', padding: '4px 7px', display: 'flex', alignItems: 'center' }}>
                    <Settings size={13} />
                  </button>
                </div>
              </div>
              {aggRollingTarget > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>남은 롤링</span>
                  <span style={{ fontSize: 12, fontWeight: 800, fontFamily: 'var(--font-num)', color: aggRem > 0 ? 'var(--gold)' : 'var(--green)', whiteSpace: 'nowrap' }}>{Math.round(aggRem).toLocaleString()}원</span>
                  <div className="deposit-progress-bar" style={{ flex: 1, margin: 0 }}><div className="deposit-progress-fill" style={{ width: `${Math.min(100, aggPct)}%` }} /></div>
                  <span style={{ fontSize: 11, fontWeight: 700, color: aggPct >= 100 ? 'var(--green)' : 'var(--orange)' }}>{aggPct.toFixed(1)}%</span>
                </div>
              )}
{betMode ? renderCombinedStatus() : <div className="site-cards-wrap" style={{ '--site-cols': colCount } as React.CSSProperties}>
              {sites.map(site => {
                const dep = site.last_deposit ?? 0; const pt = site.point_deposit ?? 0
                const isusd = site.currency === 'usd'; const pfx = isusd ? '$' : ''; const sfx = isusd ? '' : '원'
                const pct = depositPct(site); const rem = depositRemaining(site)
                const pnl = sitePnL(site)
                return (
                  <div key={site.id} className="card" style={{ padding: 0, overflow: 'hidden', border: site.active ? '1px solid var(--green-border)' : '1px solid var(--border)' }}>
                    {/* 사이트 헤더 */}
                    <div style={{ background: site.active ? 'var(--green-bg)' : 'var(--bg-elevated)', padding: '10px 14px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontWeight: 700, fontSize: 15 }}>{site.name}</span>
                        {isusd && <span style={{ fontSize: 9, background: 'var(--blue-bg)', color: 'var(--blue)', border: '1px solid var(--blue-border)', borderRadius: 3, padding: '1px 4px', fontWeight: 700 }}>$</span>}
                        {site.active && <span className="site-active-dot" />}
                        {pnl !== null && (
                          <span style={{ fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-num)', display: 'flex', alignItems: 'baseline', gap: 4 }} className={pnl >= 0 ? 'profit-pos' : 'profit-neg'}>
                            {/* 사이트별 현재 수익은 통화와 무관하게 항상 원화로만 표시 (달러 금액은 숨김) */}
                            {pnl >= 0 ? '+' : ''}{Math.round(isusd ? pnl * usdKrwRate : pnl).toLocaleString()}원
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className={`site-icon-btn site-icon-deposit ${dep > 0 ? 'active' : ''}`} onClick={e => { e.stopPropagation(); setDepositSite(site) }}><ArrowDownToLine size={15} /></button>
                        <button className="site-icon-btn site-icon-withdraw" onClick={e => { e.stopPropagation(); setWithdrawSite(site) }}><LogOut size={15} /></button>
                      </div>
                    </div>
                    {/* 롤링 정보 */}
                    <div style={{ position: 'relative', padding: '8px 14px', borderBottom: '1px solid var(--border-light)', display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>입금</span>
                          <span style={{ fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-num)', color: '#E2E8F0' }}>{pfx}{dep.toLocaleString()}{sfx}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>포인트</span>
                          <span style={{ fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-num)', color: pt > 0 ? 'var(--purple)' : 'var(--text-muted)' }}>{pt > 0 ? `+${pt.toLocaleString()}P` : '–'}</span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>남은 롤링{(site.rolling_pct ?? 100) !== 100 && <span style={{ marginLeft: 4, fontSize: 9, fontWeight: 700, color: 'var(--gold)' }}>({site.rolling_pct}%)</span>}</span>
                          <span style={{ fontSize: 12, fontWeight: 700, fontFamily: 'var(--font-num)', color: rem > 0 ? 'var(--gold)' : 'var(--green)' }}>{pfx}{rem.toLocaleString()}{sfx}</span>
                        </div>
                        <div className="deposit-progress-bar"><div className="deposit-progress-fill" style={{ width: `${Math.min(100,pct)}%` }} /></div>
                        <div style={{ fontSize: 11, color: pct >= 100 ? 'var(--green)' : 'var(--orange)', fontWeight: 700, textAlign: 'right' }}>{pct.toFixed(1)}%</div>
                        {/* 롤링 100% 완료 도장 — 입금/포인트/남은롤링 표시 영역 가운데에 반투명 오버레이 */}
                        {pct >= 100 && (
                          <div style={{
                            position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                            display: 'flex', alignItems: 'center', justifyContent: 'center',
                            pointerEvents: 'none',
                          }}>
                            <div style={{
                              opacity: 0.4,
                              transform: 'rotate(-14deg)',
                              border: '3px solid var(--green)',
                              color: 'var(--green)',
                              borderRadius: 8,
                              padding: '2px 14px',
                              fontSize: 15,
                              fontWeight: 900,
                              letterSpacing: '2px',
                              fontFamily: 'var(--font-num)',
                              textShadow: '0 0 4px var(--green)',
                              background: 'rgba(0,0,0,0.05)',
                            }}>
                              롤링완료
                            </div>
                          </div>
                        )}
                      </div>
                    {/* 베팅 목록 */}
                    {renderBetList(site, !betMode)}   {/* 베팅 모드에선 사이트별 베팅추가 빼고 베팅 모드 패널의 베팅추가로 */}
                  </div>
                )
              })}
              </div>}
            </div>
          )}
        </div>

      </div>

      {/* 모달 */}
      {showSiteMgr && (
        <SiteMgrModal sites={sites} onClose={() => setShowSiteMgr(false)} onAdd={addSite} onDelete={deleteSite} onToggleCurrency={toggleCurrency} onReorder={reorderSites} onUpdateDefaultStake={updateDefaultStake} onUpdateRollingPct={updateRollingPct} />
      )}
      {showRulebook && <RulebookNotes onClose={() => setShowRulebook(false)} />}
      {depositSite && <DepositModal site={depositSite} onClose={() => setDepositSite(null)} onDeposit={doDeposit} onPoint={doPoint} />}
      {withdrawSite && <WithdrawModal site={withdrawSite} onClose={() => setWithdrawSite(null)} onWithdraw={doWithdraw} />}
      {moveBet && <MoveSiteModal bet={moveBet} sites={sites} onClose={() => setMoveBet(null)} onMove={toId => moveBetSite(moveBet, toId)} />}


    </div>
  )
}
