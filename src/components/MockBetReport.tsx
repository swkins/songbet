import { useEffect, useMemo, useState } from 'react'
import dayjs from 'dayjs'
import { X, RefreshCw } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { koName } from '../lib/gameSchedule'

// ─── 분석 탭 '모의 베팅 결과' (2026-12-10 사용자 요청 — 예측 보고서를 바꿈: 모의베팅만, 종목별로 나눠 깔끔하게) ─────
// 데이터 = v_mock_bet_stats(방법 × 리그 × 시점) · mock_bets. 시점: h5 = 시작 5시간 전 흐름 방법, pick = 분석 칸 흐름 추천 그대로,
// ov = 체급, pre22/bet = NBA·KBL 예전 방법(내가 거는 시간) + close = 같은 방법 시작 30분 전(비교용).
// 예전 예측 보고서(예측 채점·Claude 검토·가중치)는 ModelReport.tsx에 남아 있다 — 화면에서는 안 연다.

interface Stat { league: string; sport: string | null; strategy: string; timing: string; market: 'spread' | 'total'; label: string | null; note: string | null; sort: number | null
  n: number; hits: number; pushes: number; profit: number | null; n7: number; hits7: number; pending: number }
interface Bet { id: number; league: string; game_date: string; home: string; away: string; timing: string; market?: string; side: string; line: number; odds: number; hit: boolean | null; push: boolean | null; result_home: number | null; result_away: number | null }

type Sport = 'soccer' | 'basketball' | 'volleyball'
const SPORTS: [Sport, string][] = [['soccer', '축구'], ['basketball', '농구'], ['volleyball', '배구']]
const OLD = ['pre22', 'bet', 'close']   // NBA·KBL 예전 방법 (sport 칸 비어 있음)

// 2026-12-25 사용자 요청: 농구·배구 통계 초기화(이 날 경기부터 — supabase/mock_reset.sql 뷰와 같은 날짜), 농구·배구는 지금 추천만
const RESET_FROM = '2026-12-25'
const NBA_V4_FROM = '2026-12-23'   // v4는 만든 뒤 실제로 쌓인 기록부터 (그 전은 소급 계산이라 뺌)
const SHOW: Partial<Record<Sport, string[]>> = { basketball: ['cba_v3', 'cba_v2', 'cba_rule', 'kr_song', 'kr_song_ml', 'kr_v5', 'kr_v4', 'kr_v3', 'kr_v2', 'kr_badge', 'kr_ou', 'nba_my_espn', 'nba_my_basketlog', 'nba_my_margin', 'nba_song', 'nba_song_ml', 'nba_m3w', 'nba_m3', 'nba_v11', 'nba_v10', 'nba_v9', 'nba_v8', 'nba_v7', 'nba_v5', 'nba_v4', 'nba_ou', 'flow_pick_ou'], volleyball: ['vb_badge', 'vb_home', 'vb_home_hc', 'vb_v3', 'vb_v2_m15', 'vb_v2_pts', 'vo_v2', 'vo_v2_m15'] }   // 배구 V2 승의 키는 vb_v3

const sportOf = (s: Stat): Sport => (s.sport as Sport) ?? 'basketball'

// 그룹 (위에서부터 중요한 순)
interface Group { id: string; title: string; desc: string }
const GROUPS: Record<Sport, Group[]> = {
  soccer: [
    { id: 'rec', title: '지금 추천 — 사이트 최소 배당', desc: '화면 추천과 같은 조건 · 시작 5시간 전 · 최소 배당에 딱 맞춰 걸었다고 계산 (2026-12-27 새벽 경기부터) — 실제 배당이 더 높으면 성적은 더 좋음' },
    { id: 'zone', title: '배당 구간별 (흐름 안 봄)', desc: '역배 +0.5 · +1.5 · +2.5 · 정배 승 · 2.5 오버를 배당 구간마다 — 시작 5시간 전 Bet365 배당(2026-12-26부터, 그 전 피나클). Bet365에 없는 +1.5·+2.5는 추정 배당. 구간 순' },
    { id: 'lead', title: '베팅 시각 비교 (흐름 룰 · 시작 1~24시간 전)', desc: '같은 룰을 매시간 하나씩 — 그 시각까지 받은 피나클 기록만 (2026-12-21~). 시간 순' },
    { id: 'plus', title: '역배 플핸 — 비교 · 구간', desc: '예전 룰과 역배·무 확률 변화 구간별' },
    { id: 'fav', title: '정배 승 — 비교 · 구간', desc: '정배 배당대 · 정배 확률 변화 구간별' },
    { id: 'o25', title: '2.5 오버 — 비교', desc: '' },
    { id: 'side', title: '돈 쪽 구간 (예전 흐름 신호)', desc: '승무패 확률이 더 오른 쪽 기준 정배·역배 구간, _x = 반대쪽' },
    { id: 'gen', title: '흐름 공통 방법', desc: '따라가기 · 반대 · 과함 반대 등 (전 종목 공통)' },
    { id: 'sub', title: '세분화 (좋은 방법 나눔)', desc: '성적 좋은 방법을 홈/원정 · 역배/정배 쪽 · 핸디 크기 · 오버/언더로 나눔' },
    { id: 'rv', title: '반대 (나쁜 방법의 반대쪽)', desc: '반대 방법이 없던 나쁜 방법을 뒤집음 — 배당은 마진 3.5% 가정 추정' },
  ],
  basketball: [
    { id: 'nbamy', title: 'NBA 모델별 비교 — 내가 베팅한 시각', desc: '내가 건 NBA 경기마다 그 시각의 예측·Bet365 기준점으로 모델이 각자 고른 쪽 핸디 · 오차 = 예상 점수차가 실제와 평균 몇 점 빗나갔나 (작을수록 정교함)' },
    { id: 'nbaver', title: 'NBA 모델 3곳 (지금 추천) · 송모델 · 배지 v8~v11 · 예전 v7 · v5 · v4', desc: '시작 12시간 전 — 모델 3곳 = ESPN·Basketlog·The Margin 평균 (2027-01-03 경기부터) · v8~v11 = 배지 점수 (비교용) · v7 = 예전 추천 룰 (7↑ 예외는 피로만, 2026-12-29 경기부터) · v5 = 약팀 백투백·쏠림 예외도 있던 추천 (2026-12-27 경기부터, 비교용) · v4 = 박빙 오버롤 높은 팀 승 (2026-12-23 경기부터, 비교용)' },
    { id: 'krver', title: 'KBL · WKBL 추천 (KBL V5 · WKBL V4 지금 · V3 · V2) · 배지 점수', desc: 'V5 = KBL 흐름 + 역배 · V4 = 기준점 전환점 (줄을 누르면 리그별) · V3 = 늘 홈 · V2 = 예전 기준점 룰 · 시작 4시간 전 · 배지 점수 = 강팀 잡음·아깝게 짐 +1, 백투백·원정 3연전↑·겨우 이김 −1로 두 팀을 비교해 높은 쪽 (비교용)' },
    { id: 'cba', title: 'CBA 추천', desc: '지금 추천 그대로 · 시작 4시간 전 — 홈 승률 +8%p↑ = 원정 핸디, 그 밖 홈 핸디 (Bet365 움직임·기준점, 12/30까지는 피나클 기준점, 2026-12-25 경기부터)' },
    { id: 'pick', title: '배당 흐름 추천 (실제 픽)', desc: '분석 칸 추천을 그대로 — NBA 12시간 전 · 국내 4시간 전' },
    { id: 'lead', title: 'NBA 베팅 시각 비교 (지금 룰 · 시작 1~15시간 전)', desc: '핸디 크기 구간 + 배당 흐름을 매시간 하나씩 — 그 시각까지 받은 피나클 기록만 (2026-12-22 경기~). 시간 순' },
    { id: 'gen', title: '흐름 공통 방법', desc: '시작 5시간 전 피나클 흐름으로' },
    { id: 'ov', title: '오버롤로 베팅 (KBL · WKBL)', desc: '시작 약 4시간 반 전 팀 오버롤(결장 반영)과 그때 피나클 배당 (2026-12-23 경기~)' },
    { id: 'tier', title: '체급 높은 팀', desc: '예측 저장 시각 기준점' },
    { id: 'nba', title: 'NBA 예전 방법', desc: '21:45 (괄호 = 시작 30분 전 비교)' },
    { id: 'sub', title: '세분화 (좋은 방법 나눔)', desc: '흐름 따라가기 · 실제 픽을 홈/원정 · 역배/정배 쪽 · ★ 수 · 오버/언더로 나눔' },
    { id: 'rv', title: '반대 (나쁜 방법의 반대쪽)', desc: '반대 방법이 없던 나쁜 방법을 뒤집음 — 배당은 마진 3.5% 가정 추정' },
    { id: 'nba', title: 'NBA 예전 방법', desc: '21:45 (괄호 = 시작 30분 전 비교)' },
    { id: 'nbasub', title: 'NBA 예전 방법 — 세분화 · 반대', desc: '좋은 방법(역배 전 경기·라인 이동·총점 이동·피로)을 나눔 + 나쁜 방법의 반대 (괄호 = 시작 30분 전)' },
    { id: 'kbl', title: 'KBL 예전 방법', desc: '평일 14:40 · 주말 09:40 (괄호 = 시작 30분 전 비교)' },
  ],
  volleyball: [
    { id: 'vbver', title: '배구 비교용 (배지 점수 · V3 늘 홈 · V2)', desc: '배지 점수 = 4연승↑·강팀 잡음 x2 +1, 3연패·풀세트 피로 −1로 두 팀을 비교해 높은 쪽 승 (2027-01-03 경기부터) · 지금 추천(송모델)은 여기 없음 · 시작 4시간 반 전 — 승 = 피나클 배당(2026-12-26 경기부터), 포인트 = Bet365 기준점 · 배당 1.85 가정(12-25 경기부터)' },
    { id: 'voover', title: '해외 배구 V2 (이탈리아 · 폴란드 · 터키 · 브라질 남녀)', desc: '한국과 같은 룰 · 시작 4시간 반 전 Bet365 배당 — 줄을 누르면 리그별. -1.5세트는 최소 배당 가정' },
    { id: 'vbrule', title: 'V1 오버롤 룰 (예전 추천)', desc: '오버롤 높은 팀이 역배 & 차 2점↑ → 역배 승 · 높은 팀이 정배 & 1.60~1.99 → 정배 승. 시작 약 4시간 반 전 (2026-12-23 경기~)' },
    { id: 'ovflow', title: '오버롤 × 배당 흐름', desc: '흐름 = 처음 받은 피나클 대비 승패 확률 변화. 세트 상품 배당은 곡선 추정(0.95/p)' },
    { id: 'ov', title: '오버롤로 베팅', desc: '시작 약 4시간 반 전 팀 오버롤(결장 반영)과 그때 피나클 배당 (2026-12-23 경기~)' },
    { id: 'vb', title: '배구 기본 룰 (시작 4시간 반 전)', desc: '정배·역배 승 · 세트 핸디 · 세트 언오버 · 총득점 · 1세트 — 정배 배당대별. 승 = 피나클 배당, 세트 상품 = 피나클 같은 기준점 없으면 곡선 추정(0.95/p), 득점 = 1.85 가정' },
    { id: 'gen', title: '흐름 공통 방법', desc: '시작 5시간 전 피나클 흐름으로' },
  ],
}
const SOCCER_REC = ['fl_s_min_w', 'fl_s_min_o25', 'fl_s_min_p15', 'fl_s_min_p25', 'fl_s_min_out']
function groupOf(sport: Sport, key: string, timing: string): string {
  if (OLD.includes(timing)) {
    if (key.startsWith('kbl_')) return 'kbl'
    return key.startsWith('nx_') || /_rv$/.test(key) ? 'nbasub' : 'nba'
  }
  if (key.startsWith('nba_lead_') || key.startsWith('soc_lead_')) return 'lead'
  if (/^vb_v\d/.test(key) || key.startsWith('vb_home_') || key === 'vb_home' || key === 'vb_badge') return 'vbver'
  if (key.startsWith('vo_')) return 'voover'
  if (['vbo_rule', 'vbo_dog', 'vbo_fav'].includes(key)) return 'vbrule'
  if (key.startsWith('vbo_')) return 'ovflow'
  if (key.startsWith('ovb_')) return 'ov'
  if (key.includes('_sx_')) return 'sub'
  if (/_rv(_72)?$/.test(key)) return 'rv'
  if (sport === 'soccer') {
    const k = key.replace(/_72$/, '')
    if (SOCCER_REC.includes(k)) return 'rec'
    if (k.startsWith('fl_s_zn_')) return 'zone'
    if (k.startsWith('fl_s_plus') || k.startsWith('fl_s_pb_') || k === 'fl_s_draw_dog') return 'plus'
    if (k.startsWith('fl_s_fw_') || k.startsWith('fl_s_fav')) return 'fav'
    if (k.startsWith('fl_s_o25')) return 'o25'
    if (k.startsWith('fl_s_sg_') || k.startsWith('fl_s_dog_')) return 'side'
    return 'gen'
  }
  if (sport === 'volleyball' && key.startsWith('vb_')) return 'vb'
  if (sport === 'basketball') {
    if (key.startsWith('nba_my_')) return 'nbamy'
    if (key === 'cba_rule' || key === 'cba_v2' || key === 'cba_v3') return 'cba'
    if (/^kr_v\d$/.test(key) || key === 'kr_ou' || key === 'kr_badge' || key.startsWith('kr_song')) return 'krver'
    if (/^nba_(v\d+|m3w?|song|song_ml)$/.test(key) || key.startsWith('nba_cl_') || key === 'nba_ou') return 'nbaver'
    if (key.startsWith('flow_pick') || key === 'nba_steam_minus' || key === 'nba_weak_b2b') return 'pick'
    if (key === 'ov_tier') return 'tier'
    if (OLD.includes(timing)) return key.startsWith('kbl_') ? 'kbl' : 'nba'
  }
  return 'gen'
}

interface Row { key: string; group: string; label: string; note: string | null; market: string; sort: number
  n: number; h: number; pu: number; p: number; n7: number; h7: number; pend: number
  cn: number; ch: number; cpu: number; cp: number   // 직전(close) 비교 — NBA·KBL 예전 방법만
  leagues: Map<string, { n: number; h: number; pu: number; p: number }> }

const rate = (h: number, n: number) => n ? Math.round(h / n * 1000) / 10 : null
const roi = (p: number, n: number) => n ? Math.round(p / n * 1000) / 10 : null
const signedPct = (v: number | null) => v == null ? '–' : `${v > 0 ? '+' : ''}${v}%`
const roiColor = (v: number | null) => v == null ? 'var(--text-muted)' : v > 0 ? 'var(--green)' : 'var(--red)'

function sideText(b: Bet, sport: Sport) {
  if (b.side === 'over' || b.side === 'under') {
    const ou = b.side === 'over' ? '오버' : '언더'
    if (sport === 'volleyball' && b.market === 'total') return `${b.line} 세트 ${ou}`
    if (b.market === 's1') return `1세트 ${b.line} ${ou}`
    if (b.market === 'pts') return `총득점 ${b.line} ${ou}`
    return `${ou} ${b.line}`
  }
  const l = Number(b.line), home = b.side === 'home', mine = home ? l : -l
  const team = koName(home ? b.home : b.away)
  if ((sport === 'soccer' || sport === 'volleyball') && mine === -0.5) return `${team} 승`
  if (sport !== 'soccer' && l === 0 && b.market === 'spread') return `${team} 승`   // NBA v4 박빙 일반승 (line 0)
  return `${team} ${mine > 0 ? '+' : ''}${mine}${sport === 'volleyball' ? '세트' : ''}`
}

export default function MockBetReport({ onClose }: { onClose: () => void }) {
  const [stats, setStats] = useState<Stat[]>([])
  const [loading, setLoading] = useState(true)
  const [sport, setSport] = useState<Sport>('soccer')
  const [league, setLeague] = useState('전체')
  const [mkt, setMkt] = useState<'all' | 'spread' | 'total'>('all')
  const [shut, setShut] = useState<Record<string, boolean>>({})   // 접은 그룹
  const [open, setOpen] = useState<string | null>(null)
  const [bets, setBets] = useState<Bet[] | null>(null)
  const [acc, setAcc] = useState<Record<string, { mae: number; mae_mkt: number }>>({})   // NBA 모델별 평균 오차 (supabase/nba_my_models.sql)

  // timing 'lead'(베팅 시각 비교)는 2026-12-23 사용자 요청으로 끄고 화면에서도 숨김 — 기록은 남아 있음
  const load = () => {
    setLoading(true)
    supabase.from('v_nba_my_models').select('strategy,mae,mae_mkt').then(({ data }) => setAcc(Object.fromEntries((data ?? []).map(d => [d.strategy, d]))))
    // 켜진 방법만 (mock_strategies.active — 2026-12-23 사용자 요청으로 583 → 65개, supabase/mock_cleanup.sql). 한 번에 1,000줄까지만 와서 나눠 받음
    ;(async () => {
      const out: Stat[] = []
      for (let f = 0; ; f += 1000) {
        const { data } = await supabase.from('v_mock_bet_stats').select('*').eq('active', true).neq('timing', 'lead')
          .order('strategy').order('league').order('timing').order('market').range(f, f + 999)
        out.push(...((data ?? []) as Stat[]))
        if (!data || data.length < 1000) break
      }
      // 농구·배구 다른 방법(예전 버전·바탕 줄)은 기록만 남기고 숨김
      setStats(out.filter(s => (s.league !== 'CBA' || s.strategy === 'cba_rule' || s.strategy === 'cba_v2' || s.strategy === 'cba_v3') && (SHOW[sportOf(s)]?.includes(s.strategy) ?? true))); setLoading(false)
    })()
  }
  useEffect(load, [])
  useEffect(() => { setLeague('전체'); setOpen(null); setMkt('all') }, [sport])

  // 이 종목 데이터 (축구 24h/72h 판 고르기는 방법을 줄이면서 뺌 — 이름 앞 [72h]로 구분)
  const sStats = useMemo(() => stats.filter(s => sportOf(s) === sport), [stats, sport])
  const leagues = useMemo(() => {
    const m = new Map<string, number>()
    sStats.forEach(s => m.set(s.league, (m.get(s.league) ?? 0) + s.n + s.pending))
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l)
  }, [sStats])
  const sportN = (sp: Sport) => stats.filter(s => sportOf(s) === sp && s.timing !== 'close').reduce((a, s) => a + s.n, 0)

  const rows = useMemo(() => {
    const m = new Map<string, Row>()
    sStats.filter(s => (league === '전체' || s.league === league) && (mkt === 'all' || (mkt === 'spread' ? s.market === 'spread' : s.market !== 'spread'))).forEach(s => {
      const g = groupOf(sport, s.strategy, s.timing)
      const id = `${g}|${s.strategy}`
      if (!m.has(id)) m.set(id, { key: s.strategy, group: g, label: s.label ?? s.strategy, note: s.note, market: s.market, sort: s.sort ?? 999,
        n: 0, h: 0, pu: 0, p: 0, n7: 0, h7: 0, pend: 0, cn: 0, ch: 0, cpu: 0, cp: 0, leagues: new Map() })
      const r = m.get(id)!
      if (s.timing === 'close') { r.cn += s.n; r.ch += s.hits; r.cpu += s.pushes; r.cp += Number(s.profit ?? 0); return }
      r.n += s.n; r.h += s.hits; r.pu += s.pushes; r.p += Number(s.profit ?? 0); r.n7 += s.n7; r.h7 += s.hits7; r.pend += s.pending
      const l = r.leagues.get(s.league) ?? { n: 0, h: 0, pu: 0, p: 0 }
      l.n += s.n; l.h += s.hits; l.pu += s.pushes; l.p += Number(s.profit ?? 0); r.leagues.set(s.league, l)
    })
    return [...m.values()].filter(r => r.n || r.pend)
  }, [sStats, league, mkt, sport])

  const openRow = open ? rows.find(r => `${r.group}|${r.key}` === open) : undefined
  useEffect(() => {
    setBets(null)
    if (!openRow) return
    let q = supabase.from('mock_bets').select('id,league,game_date,home,away,timing,market,side,line,odds,hit,push,result_home,result_away')
      .eq('strategy', openRow.key)
    if (['nba', 'nbasub', 'kbl'].includes(openRow.group)) q = q.in('timing', OLD)
    else q = q.eq('sport', sport).neq('timing', 'close')
    if (sport !== 'soccer') q = q.gte('game_date', openRow.key === 'nba_v4' ? NBA_V4_FROM : RESET_FROM)
    if (league !== '전체') q = q.eq('league', league)
    q.order('start_at', { ascending: false }).limit(40).then(({ data }) => setBets((data ?? []) as Bet[]))
  }, [open, league]) // eslint-disable-line react-hooks/exhaustive-deps

  const chip = (on: boolean): React.CSSProperties => ({ fontSize: 11, padding: '3px 9px', borderRadius: 4, cursor: 'pointer', whiteSpace: 'nowrap',
    border: `1px solid ${on ? 'var(--gold-border)' : 'var(--border)'}`, background: on ? 'var(--gold-bg)' : 'none', color: on ? 'var(--gold)' : 'var(--text-secondary)' })
  const th: React.CSSProperties = { textAlign: 'right', fontWeight: 600, color: 'var(--text-muted)', padding: '4px 8px', fontSize: 10, borderBottom: '1px solid var(--border)', whiteSpace: 'nowrap' }
  const td: React.CSSProperties = { padding: '6px 8px', borderBottom: '1px solid var(--border)', fontSize: 12, textAlign: 'right', fontFamily: 'var(--font-num)', whiteSpace: 'nowrap' }

  const groups = GROUPS[sport].map(g => ({ ...g, rows: rows.filter(r => r.group === g.id)
    .sort((a, b) => g.id === 'lead' || g.id === 'zone' || g.id === 'nbamy' || g.id === 'nbaver' || g.id === 'krver' ? a.sort - b.sort : (roi(b.p, b.n + b.pu) ?? -999) - (roi(a.p, a.n + a.pu) ?? -999) || a.sort - b.sort) })).filter(g => g.rows.length)

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 200, display: 'flex', justifyContent: 'center', alignItems: 'flex-start', padding: '40px 12px', overflowY: 'auto' }}>
      <div onClick={e => e.stopPropagation()} className="card" style={{ width: '100%', maxWidth: 900, padding: '14px 16px' }}>
        {/* 제목 + 종목 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 16, fontWeight: 800 }}>모의 베팅 결과</span>
          <div style={{ display: 'flex', gap: 4, marginLeft: 8 }}>
            {SPORTS.map(([k, t]) => (
              <button key={k} onClick={() => setSport(k)} style={{ ...chip(sport === k), fontSize: 12, fontWeight: 700, padding: '4px 12px' }}>
                {t} <span style={{ fontWeight: 400, opacity: 0.7 }}>{sportN(k).toLocaleString()}</span>
              </button>
            ))}
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
            <button onClick={load} title="새로고침" style={{ ...chip(false), display: 'flex', alignItems: 'center' }}>
              <RefreshCw size={12} style={loading ? { animation: 'spin 1s linear infinite' } : undefined} />
            </button>
            <button onClick={onClose} style={{ ...chip(false), display: 'flex', alignItems: 'center' }}><X size={14} /></button>
          </div>
        </div>

        {/* 필터 */}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', paddingBottom: 10, marginBottom: 10, borderBottom: '1px solid var(--border)' }}>
          <select value={league} onChange={e => { setLeague(e.target.value); setOpen(null) }}
            style={{ fontSize: 12, padding: '3px 6px', borderRadius: 4, border: '1px solid var(--border)', background: 'var(--bg)', color: 'var(--text-primary)' }}>
            <option value="전체">리그 전체</option>
            {leagues.map(l => <option key={l} value={l}>{l}</option>)}
          </select>
          <div style={{ display: 'flex', gap: 4 }}>
            {([['all', '전체'], ['spread', sport === 'soccer' ? '승·핸디' : '핸디'], ['total', '언오버']] as const).map(([k, t]) => (
              <button key={k} onClick={() => { setMkt(k); setOpen(null) }} style={chip(mkt === k)}>{t}</button>
            ))}
          </div>
          <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 'auto' }}>수익률 = 1씩 걸었을 때 · 배당 = 그 시점 피나클 · 10건 미만은 흐리게</span>
        </div>

        {loading ? <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>불러오는 중…</div>
          : !groups.length ? <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>아직 모의베팅이 없어요</div>
          : groups.map(g => {
            const closed = shut[`${sport}|${g.id}`]
            const tn = g.rows.reduce((a, r) => a + r.n, 0)
            const showClose = g.id === 'nba' || g.id === 'kbl'
            return (
              <div key={g.id} style={{ marginBottom: 14 }}>
                <div onClick={() => setShut(s => ({ ...s, [`${sport}|${g.id}`]: !closed }))}
                  style={{ display: 'flex', alignItems: 'baseline', gap: 8, cursor: 'pointer', padding: '4px 0', borderBottom: '2px solid var(--gold-border)' }}>
                  <span style={{ fontSize: 13, fontWeight: 800 }}>{closed ? '▸' : '▾'} {g.title}</span>
                  <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>방법 {g.rows.length} · {tn.toLocaleString()}건</span>
                  {g.desc && <span style={{ fontSize: 10, color: 'var(--text-muted)', marginLeft: 'auto' }}>{g.desc}</span>}
                </div>
                {!closed && (
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr>
                      <th style={{ ...th, textAlign: 'left' }}>방법</th>
                      <th style={th}>건수</th><th style={th}>적중률</th><th style={th}>수익률</th>
                      <th style={th}>최근 7일</th>{showClose && <th style={th}>직전 (비교)</th>}<th style={th}>대기</th>
                    </tr></thead>
                    <tbody>{g.rows.map(r => {
                      const id = `${r.group}|${r.key}`, isOpen = open === id
                      const graded = r.n + r.pu, rr = roi(r.p, graded), dim = r.n < 10
                      return [
                        <tr key={id} onClick={() => setOpen(isOpen ? null : id)} style={{ cursor: 'pointer', background: isOpen ? 'var(--gold-bg)' : undefined, opacity: dim ? 0.55 : 1 }}>
                          <td style={{ ...td, textAlign: 'left', fontFamily: 'inherit', whiteSpace: 'normal', fontWeight: 600 }} title={r.note ?? undefined}>
                            {r.label}<span style={{ fontSize: 10, color: 'var(--text-muted)', fontWeight: 400, marginLeft: 6 }}>{r.market === 'total' ? '언오버' : sport === 'soccer' ? '' : '핸디'}</span>
                            {acc[r.key] && <span style={{ fontSize: 11, color: 'var(--text-secondary)', fontWeight: 400, marginLeft: 8 }}>오차 {Number(acc[r.key].mae).toFixed(1)}점 <span style={{ color: 'var(--text-muted)' }}>(같은 경기 기준점 {Number(acc[r.key].mae_mkt).toFixed(1)}점)</span></span>}
                          </td>
                          <td style={td}>{r.n}{r.pu > 0 && <span style={{ fontSize: 10, color: 'var(--text-muted)' }}> +적특{r.pu}</span>}</td>
                          <td style={td}>{r.n ? `${rate(r.h, r.n)}%` : '–'}</td>
                          <td style={{ ...td, fontWeight: 800, color: roiColor(rr) }}>{signedPct(rr)}</td>
                          <td style={{ ...td, color: 'var(--text-secondary)' }}>{r.n7 ? `${r.h7}/${r.n7}` : '–'}</td>
                          {showClose && <td style={{ ...td, color: 'var(--text-muted)' }}>{r.cn ? <>{rate(r.ch, r.cn)}% <span style={{ color: roiColor(roi(r.cp, r.cn + r.cpu)) }}>{signedPct(roi(r.cp, r.cn + r.cpu))}</span></> : '–'}</td>}
                          <td style={{ ...td, color: 'var(--text-muted)' }}>{r.pend || ''}</td>
                        </tr>,
                        isOpen && (
                          <tr key={id + '-x'}><td colSpan={showClose ? 7 : 6} style={{ ...td, textAlign: 'left', fontFamily: 'inherit', whiteSpace: 'normal', background: 'var(--bg)', padding: '8px 10px' }}>
                            {r.note && <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 6 }}>{r.note}</div>}
                            {league === '전체' && r.leagues.size > 1 && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
                                {[...r.leagues.entries()].filter(([, l]) => l.n).sort((a, b) => b[1].n - a[1].n).map(([lg, l]) => {
                                  const v = roi(l.p, l.n + l.pu)
                                  return <span key={lg} style={{ fontSize: 11, border: '1px solid var(--border)', borderRadius: 4, padding: '1px 6px' }}>
                                    {lg} {l.h}/{l.n} <b style={{ color: roiColor(v) }}>{signedPct(v)}</b></span>
                                })}
                              </div>
                            )}
                            {bets == null ? <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>불러오는 중…</span> : !bets.length ? <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>베팅 없음</span> : (
                              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                                <tbody>{bets.map(b => (
                                  <tr key={b.id}>
                                    <td style={{ ...td, textAlign: 'left', color: 'var(--text-muted)', width: 40 }}>{dayjs(b.game_date).format('M/D')}</td>
                                    <td style={{ ...td, textAlign: 'left', color: 'var(--text-muted)', fontFamily: 'inherit', fontSize: 11 }}>{b.league}{b.timing === 'close' ? ' · 직전' : ''}</td>
                                    <td style={{ ...td, textAlign: 'left', fontFamily: 'inherit', whiteSpace: 'normal' }}>{koName(b.home)} - {koName(b.away)}</td>
                                    <td style={{ ...td, textAlign: 'left', fontFamily: 'inherit', fontWeight: 700 }}>{sideText(b, sport)}</td>
                                    <td style={td}>{Number(b.odds).toFixed(2)}</td>
                                    <td style={td}>{b.result_home == null ? <span style={{ color: 'var(--text-muted)' }}>대기</span> : b.push ? '적특'
                                      : <span style={{ color: b.hit ? 'var(--green)' : 'var(--red)', fontWeight: 700 }}>{b.hit ? '✓' : '✗'} {b.result_home}-{b.result_away}</span>}</td>
                                  </tr>
                                ))}</tbody>
                              </table>
                            )}
                          </td></tr>
                        ),
                      ]
                    })}</tbody>
                  </table>
                )}
              </div>
            )
          })}
      </div>
    </div>
  )
}
