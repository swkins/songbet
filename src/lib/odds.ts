// ─── 승패 배당 시간대별 기록 (Supabase odds_snapshots) — 분석 탭 일정 옆·오른쪽 변동표 ─────
// NBA = Action Network 9개 북 평균(오픈·홈 티켓% 포함), 국내 = BetExplorer 평균배당, 축구 = ESPN · DraftKings 승무패(오픈 포함), K리그·J2 = BetExplorer 승무패. 홈/원정은 일정 기준.
import { supabase } from './supabase'
import { openCut, cutRows } from './fairOdds'
import { withB365Open, eqOpen, isMain } from './b365Open'

export interface OddsSnap {
  id: number; fetched_at: string; league: string; game_date: string; game_id: string; source: string
  home_odds: number | null; away_odds: number | null; open_home: number | null; open_away: number | null
  draw_odds?: number | null; open_draw?: number | null   // 축구만 (ESPN · DraftKings 승무패)
  home_tickets: number | null; books: number | null; match_name: string | null
  b365?: boolean   // Bet365 오픈배당 줄 (withB365Open)
}

/** fromDate(KST) 이후 경기의 배당 기록 → 경기 id별, 오래된 것부터 */
export async function loadOdds(fromDate: string): Promise<Record<string, OddsSnap[]>> {
  // 한 번에 1,000줄까지만 와서(축구 리그가 늘어 하루치가 1,000줄 가까이) 나눠 받는다 — 안 그러면 최신 배당이 잘린다
  const data: OddsSnap[] = []
  for (let i = 0; i < 20000; i += 1000) {
    const { data: page } = await supabase.from('odds_snapshots').select('*').gte('game_date', fromDate).order('fetched_at').order('id').range(i, i + 999)
    data.push(...((page ?? []) as OddsSnap[]))
    if (!page || page.length < 1000) break
  }
  const out: Record<string, OddsSnap[]> = {}
  for (const r of data) {
    const s = { ...r, home_odds: num(r.home_odds), away_odds: num(r.away_odds), open_home: num(r.open_home), open_away: num(r.open_away), draw_odds: num(r.draw_odds), open_draw: num(r.open_draw), home_tickets: num(r.home_tickets) }
    ;(out[r.game_id] ??= []).push(s)
  }
  await addPinOpen(out).catch(() => {})
  await swapB365(out, { from: fromDate }).catch(() => {})
  await addB365Open(out).catch(() => {})
  await swapSoccer(out, fromDate).catch(() => {})
  await addVbB365(out, { from: fromDate }).catch(() => {})
  return out
}

/** 1,000줄씩 끝까지 */
async function allRows<T>(q: (a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; ; i += 1000) {
    const { data, error } = await q(i, i + 999)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) return out
  }
}
/** NBA·KBL 승패 = Bet365 (2026-12-26 사용자 요청 — 피나클은 자주 막힘): Bet365 기준점이 있는 경기는 기록을 통째로 Bet365로 (첫 줄 = Bet365 오픈배당, 뷰 main_odds) */
export async function swapB365(out: Record<string, OddsSnap[]>, by: { from: string } | { id: string }) {
  const data = await allRows<OddsSnap>((a, b) => {
    const q = supabase.from('main_odds').select('*').eq('source', 'bet365')
    return ('id' in by ? q.eq('game_id', by.id) : q.gte('game_date', by.from)).order('fetched_at').order('id').range(a, b)
  })
  const m: Record<string, OddsSnap[]> = {}
  for (const r of data) (m[r.game_id] ??= []).push({ ...r, home_odds: num(r.home_odds), away_odds: num(r.away_odds), open_home: null, open_away: null, home_tickets: null, books: null })
  Object.assign(out, m)
}

/** V리그: 피나클 배당이 없는 경기만 Bet365로 (첫 줄 = Bet365 오픈배당) — 피나클이 막힌 날에도 추천이 나오게 (2027-01-02) */
export async function addVbB365(out: Record<string, OddsSnap[]>, by: { from: string } | { id: string }) {
  const data = await allRows<OddsSnap>((a, b) => {
    const q = supabase.from('b365_odds').select('*').like('league', 'V리그%')
    return ('id' in by ? q.eq('game_id', by.id) : q.gte('game_date', by.from)).order('fetched_at').order('id').range(a, b)
  })
  const m: Record<string, OddsSnap[]> = {}
  for (const r of data) {
    if (out[r.game_id]?.some(x => x.source === 'pinnacle')) continue
    const row = { ...r, source: 'bet365', home_odds: num(r.home_odds), away_odds: num(r.away_odds), open_home: null, open_away: null, home_tickets: null, books: null }
    if (!m[r.game_id] && Number(r.open_home) > 1 && Number(r.open_away) > 1) m[r.game_id] = [{ ...row, id: -r.id, home_odds: num(r.open_home), away_odds: num(r.open_away), b365: true, fetched_at: new Date(Date.parse(r.fetched_at) - 60000).toISOString() }]
    ;(m[r.game_id] ??= []).push(row)
  }
  Object.assign(out, m)
}

/** 축구 승무패 = Bet365 (2026-12-26 사용자 요청): Bet365 배당이 있는 경기는 기록을 통째로 Bet365로, 오픈 = 시작 72시간 전 (cutRows, 보기 soc_snaps) */
async function swapSoccer(out: Record<string, OddsSnap[]>, from: string) {
  const data = await allRows<OddsSnap & { start_at: string }>((a, b) => supabase.from('soc_snaps').select('*').gte('game_date', from).order('fetched_at').order('id').range(a, b))
  const m: Record<string, (OddsSnap & { start_at: string })[]> = {}
  for (const r of data) if (r.fetched_at <= r.start_at) (m[r.game_id] ??= []).push({ ...r, home_odds: num(r.home_odds), away_odds: num(r.away_odds), draw_odds: num(r.draw_odds), open_home: null, open_away: null, open_draw: null, home_tickets: null, books: null })
  for (const [g, rs] of Object.entries(m)) out[g] = cutRows(rs, () => 'ml', rs[0].start_at)
}

/** Bet365 기준점이 아직 없는 NBA 경기: 오픈 = Bet365 오픈배당, 그 뒤 흐름은 피나클 (2026-12-26 사용자 요청) — 피나클 기록 맨 앞에 Bet365 오픈 한 줄을 끼운다 */
export async function addB365Open(out: Record<string, OddsSnap[]>) {
  const ids = Object.keys(out).filter(k => out[k].some(r => r.league === 'NBA' && r.source === 'pinnacle'))
  for (let i = 0; i < ids.length; i += 100) {
    // 경기마다 한 줄이면 되지만 바뀔 때마다 쌓여서, 1,000줄 안에 다 들도록 나눠 받는다
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from('b365_odds').select('game_id,open_home,open_away').in('game_id', ids.slice(i, i + 100)).order('id').range(from, from + 999)
      for (const b of (data ?? []) as { game_id: string; open_home: number | null; open_away: number | null }[]) out[b.game_id] = withB365Open(out[b.game_id], b)
      if (!data || data.length < 1000) break
    }
  }
}

/** 축구 오픈 = 경기 시작 72시간 전 피나클 배당 (OPEN_BEFORE_H) (2026-12-06 사용자 결정 — 그 전 배당은 안 보고 그때부터 돈 흐름 추적; 예전엔 pin_odds 첫 줄).
 *  odds_snapshots 피나클은 오늘·내일 경기만 저장돼서 72시간 전 값은 pin_odds 승무패에서 가져온다 (fairOdds `cutRows`와 같은 기준). */
async function addPinOpen(out: Record<string, OddsSnap[]>) {
  const ids = Object.keys(out).filter(k => out[k].some(r => r.source === 'pinnacle'))
  const byMu = new Map<number, { game_id: string; start_at: string }>()
  for (let i = 0; i < ids.length; i += 150) {
    const { data } = await supabase.from('pin_matchups').select('matchup_id,game_id,start_at').in('game_id', ids.slice(i, i + 150))
    for (const m of (data ?? []) as { matchup_id: number; game_id: string; start_at: string }[]) byMu.set(m.matchup_id, m)
  }
  const mus = [...byMu.keys()]
  const pinRows = new Map<string, { p1: number; p2: number | null; p3: number; fetched_at: string }[]>()
  for (let i = 0; i < mus.length; i += 150) {
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from('pin_odds').select('matchup_id,p1,p2,p3,fetched_at').eq('market', 'ml')
        .in('matchup_id', mus.slice(i, i + 150)).order('fetched_at').range(from, from + 999)
      for (const r of (data ?? []) as { matchup_id: number; p1: number; p2: number | null; p3: number; fetched_at: string }[]) {
        const g = byMu.get(r.matchup_id)!.game_id
        ;(pinRows.get(g) ?? pinRows.set(g, []).get(g)!).push(r)
      }
      if (!data || data.length < 1000) break
    }
  }
  const startOf = new Map([...byMu.values()].map(m => [m.game_id, m.start_at]))
  for (const g of ids) {
    const st = startOf.get(g); if (!st) continue
    const cut = openCut(st), list = out[g]
    const pins = list.filter(r => r.source === 'pinnacle'), others = list.filter(r => r.source !== 'pinnacle')
    if (Date.now() < Date.parse(cut)) { out[g] = [...others, pins[pins.length - 1]]; continue }   // 아직 오픈 전 — 흐름 없음
    let base: { p1: number; p2: number | null; p3: number; fetched_at: string } | null = null
    for (const r of pinRows.get(g) ?? []) if (r.fetched_at <= cut && r.p1 != null && r.p3 != null) base = r
    // 오픈 시각 뒤에 처음 받은 경기 = pin_odds 첫 기록이 오픈 (2026-12-11 — 예전엔 odds_snapshots 첫 줄(24시간 전부터만 저장)을 오픈으로 써서
    //   프레스턴–미들즈브러가 역배 6.23 → 6.43 올랐는데 24시간 전 6.86 기준으로 '떨어짐'이 되어 +1.5 추천이 떴다. 분석 칸 cutRows와 같은 기준)
    if (!base) base = (pinRows.get(g) ?? []).find(r => r.p1 != null && r.p3 != null) ?? null
    const at = base && base.fetched_at > cut ? base.fetched_at : cut
    const after = pins.filter(r => r.fetched_at > at)
    if (!base) { out[g] = [...others, ...pins]; continue }
    const tmpl = after[0] ?? pins[pins.length - 1]
    out[g] = [...others, { ...tmpl, id: -1, fetched_at: at, home_odds: num(base.p1), draw_odds: num(base.p2), away_odds: num(base.p3), open_home: null, open_away: null, open_draw: null, home_tickets: null }, ...after]
  }
}
const num = (v: unknown) => (v == null ? null : Number(v))

/** 기준(오픈이 있으면 오픈, 없으면 첫 기록) 대비 지금 배당 변화 */
/** 한 출처만 (2026-12-03 — 출처를 섞으면 BetExplorer 첫 값 대비로 화살표가 뒤집히고 365 값이 '지금 배당'으로 나왔다):
 *  피나클 기록이 있으면 피나클만, 없으면 마지막 기록의 출처만 */
export function oneSource<T extends { source: string | null }>(list: T[] | undefined): T[] {
  if (!list?.length) return []
  const src = (list.find(r => isMain(r.source)) ?? list[list.length - 1]).source
  return list.filter(r => r.source === src)
}
/** 승무패 흐름 기록 (역배 플핸 추천 `plusPick`용) — 한 출처, 피나클은 첫 기록이 오픈, 다른 출처는 오픈 칸이 있으면 맨 앞에 */
export function plusHist(list0: OddsSnap[] | undefined): { h: number; a: number; d: number | null }[] {
  const list = oneSource(list0).filter(r => r.home_odds != null && r.away_odds != null)
  if (!list.length) return []
  const out = list.map(r => ({ h: r.home_odds!, a: r.away_odds!, d: r.draw_odds ?? null }))
  const last = list[list.length - 1]
  if (last.source !== 'pinnacle' && last.open_home != null && last.open_away != null) out.unshift({ h: last.open_home, a: last.open_away, d: last.open_draw ?? null })
  return out
}
export function oddsTrend(list0: OddsSnap[] | undefined) {
  const list = oneSource(list0)
  if (!list.length) return null
  const last = list[list.length - 1], first = list[0]
  // 피나클은 오픈 칸이 없고 첫 기록이 시작점
  const pin = isMain(last.source)
  const baseH = (pin ? null : last.open_home) ?? first.home_odds, baseA = (pin ? null : last.open_away) ?? first.away_odds
  // 오픈이 Bet365면 마진이 달라서(약 4.4% vs 3.1%) 피나클 마진으로 맞춘 값과 비교 — 안 그러면 양쪽 다 오른 것처럼 보인다
  if (first.b365 && list.length > 1) {
    const e = eqOpen(first.home_odds!, first.away_odds!, last.home_odds, last.away_odds)
    return { last, baseH, baseA, dH: +((last.home_odds ?? e.h) - e.h).toFixed(2), dA: +((last.away_odds ?? e.a) - e.a).toFixed(2) }
  }
  return { last, baseH, baseA, dH: last.home_odds != null && baseH != null ? +(last.home_odds - baseH).toFixed(2) : 0, dA: last.away_odds != null && baseA != null ? +(last.away_odds - baseA).toFixed(2) : 0 }
}

// ─── NBA 핸디·언오버 기준점 (odds_lines — collect-odds가 바뀐 때만 한 줄, 사용자 요청 2026-11-21) ─────
// spread: line = 홈 기준점(예 -12.5 = 홈 마핸 12.5), home/away_odds = 그 라인 양쪽 배당 / total: line = 총점, home = 오버, away = 언더
export interface OddsLine {
  id: number; fetched_at: string; league: string; game_date: string; game_id: string; market: 'spread' | 'total'
  line: number; home_odds: number | null; away_odds: number | null; open_line: number | null; open_home: number | null; open_away: number | null; books: number | null; source: string | null; max_stake?: number | null
  b365?: boolean   // Bet365 오픈 기준점 줄 (뷰 main_lines)
}
const lineRow = (r: OddsLine): OddsLine => ({ ...r, line: Number(r.line), home_odds: num(r.home_odds), away_odds: num(r.away_odds), open_line: num(r.open_line), open_home: num(r.open_home), open_away: num(r.open_away) })
/** fromDate(KST) 이후 경기의 기준점 기록 → 경기 id별, 오래된 것부터 */
export async function loadLines(fromDate: string): Promise<Record<string, OddsLine[]>> {
  const { data } = await supabase.from('odds_lines').select('*').gte('game_date', fromDate).order('fetched_at')
  const out: Record<string, OddsLine[]> = {}
  for (const r of (data ?? []) as OddsLine[]) (out[r.game_id] ??= []).push(lineRow(r))
  // NBA·KBL 기준점 = Bet365 (2026-12-26·12-29 사용자 요청)
  const b = await allRows<OddsLine>((x, y) => supabase.from('main_lines').select('*').eq('source', 'bet365').gte('game_date', fromDate).order('fetched_at').order('id').range(x, y)).catch(() => [])
  const m: Record<string, OddsLine[]> = {}
  for (const r of b) (m[r.game_id] ??= []).push(lineRow(r))
  return { ...out, ...m }
}
/** 기준 배당이 Bet365인 농구 리그 (뷰 main_lines·main_odds와 같이) — KBL은 2026-12-29, CBA는 2026-12-30 사용자 요청 */
export const B365_MAIN = new Set(['NBA', 'KBL', 'CBA'])
export async function loadGameLines(gameId: string): Promise<OddsLine[]> {
  const { data } = await supabase.from('odds_lines').select('*').eq('game_id', gameId).order('fetched_at')
  if (data?.length && !B365_MAIN.has(data[0].league)) return (data as OddsLine[]).map(lineRow)
  const { data: b } = await supabase.from('main_lines').select('*').eq('game_id', gameId).eq('source', 'bet365').order('fetched_at')   // NBA·KBL = Bet365
  return ((b?.length ? b : data ?? []) as OddsLine[]).map(lineRow)
}
/** 경기들의 피나클 총점 기준점 기록 (언오버 흐름 — 일정 뱃지용, 1,000줄씩 나눠 받음) */
export function loadPinTotals(gameIds: string[]) { return loadPinLines(gameIds, 'total') }
/** 경기들의 기준점 기록 (NBA·KBL = Bet365, 그 밖 피나클 — 뷰 main_lines) — market 없으면 핸디·총점 모두 (베팅 모드 농구 추천 뱃지, 2026-12-10) */
export async function loadPinLines(gameIds: string[], market?: 'spread' | 'total'): Promise<Record<string, OddsLine[]>> {
  const out: Record<string, OddsLine[]> = {}
  for (let i = 0; i < gameIds.length; i += 200) {
    for (let from = 0; ; from += 1000) {
      let q = supabase.from('main_lines').select('*')
      if (market) q = q.eq('market', market)
      const { data } = await q.in('game_id', gameIds.slice(i, i + 200)).order('fetched_at').range(from, from + 999)
      for (const r of (data ?? []) as OddsLine[]) (out[r.game_id] ??= []).push(lineRow(r))
      if (!data || data.length < 1000) break
    }
  }
  return out
}
/** V리그 경기 전체 포인트 기준점 — Bet365(365Scores), 피나클엔 없음 (2026-12-25 사용자 요청). 경기마다 지금 값, 시작 뒤 기록은 없음 */
export interface VbPtsLine { line: number; over: number; under: number; at: string }
export async function loadVbPts(gameIds: string[]): Promise<Record<string, VbPtsLine>> {
  const out: Record<string, VbPtsLine> = {}
  if (!gameIds.length) return out
  const { data, error } = await supabase.from('odds_lines').select('game_id,line,home_odds,away_odds,fetched_at').eq('source', '365-bet365').eq('market', 'pts_total').in('game_id', gameIds).order('fetched_at', { ascending: false }).limit(1000)
  if (error) throw new Error(error.message)
  for (const r of data ?? []) out[r.game_id] ??= { line: Number(r.line), over: Number(r.home_odds), under: Number(r.away_odds), at: r.fetched_at }
  return out
}
/** 한 경기의 언오버 기준점 흐름 (마우스 올림 창, 2026-12-25) — 농구 = 피나클 총점(NBA·KBL은 Bet365), 배구 = Bet365 경기 전체 포인트. 시작 전 기록만, 오래된 것부터, 같은 값은 한 줄로 */
export interface TotalRow { src: string; t: string; line: number; over: number | null; under: number | null }
export async function loadTotalFlow(gameId: string, sport: string, start: string): Promise<TotalRow[]> {
  const cols = 'fetched_at,line,home_odds,away_odds,source'
  const { data, error } = await (sport === 'volleyball'
    ? supabase.from('odds_lines').select(cols).eq('game_id', gameId).eq('source', '365-bet365').eq('market', 'pts_total').order('fetched_at')
    : supabase.from('main_lines').select(cols).eq('game_id', gameId).eq('market', 'total').order('fetched_at'))
  if (error) throw new Error(error.message)
  const out: TotalRow[] = []
  for (const r of data ?? []) {
    if (Date.parse(r.fetched_at) >= Date.parse(start)) continue
    const x = { src: r.source as string, t: r.fetched_at, line: Number(r.line), over: num(r.home_odds), under: num(r.away_odds) }, p = out[out.length - 1]
    if (!p || p.line !== x.line || p.over !== x.over || p.under !== x.under) out.push(x)
  }
  return out
}
export const lastLine = (list: OddsLine[] | undefined, market: 'spread' | 'total') => [...(list ?? [])].reverse().find(l => l.market === market) ?? null

// 정규분포 누적 근사 (DB 트리거 phi_approx와 같은 식)
const phi = (x: number) => 1 / (1 + Math.exp(-1.702 * x))
/** 예상 마진(홈) vs 홈 기준점 → 마핸/플핸 픽과 커버 확률 (DB predictions_lines 트리거와 같은 계산) */
export function atsPick(margin: number, line: number, sd = 13.5) {
  const p = phi((margin + line) / sd)
  const home = margin + line >= 0
  // 홈이 정배(line < 0)면 홈 쪽 = 마핸, 원정 쪽 = 플핸. line > 0이면 반대. line 0이면 둘 다 0 핸디
  const homeMinus = line < 0
  const kind = line === 0 ? '0' : (home === homeMinus ? '마핸' : '플핸')
  return { side: home ? 'home' as const : 'away' as const, kind, prob: Math.round(Math.max(p, 1 - p) * 1000) / 10, edge: Math.round((margin + line) * 10) / 10 }
}
export function ouPick(total: number, line: number, sdT = 18) {
  const p = phi((total - line) / sdT)
  return { side: total >= line ? 'over' as const : 'under' as const, prob: Math.round(Math.max(p, 1 - p) * 1000) / 10, edge: Math.round((total - line) * 10) / 10 }
}
/** 홈 기준점 표기: -12.5 → '홈 -12.5', 3.5 → '홈 +3.5' */
export const fmtLine = (v: number) => `${v > 0 ? '+' : ''}${v}`

// ─── 추천 (사용자 요청 2026-11-21 — 내 모델 확률을 지금 배당과 비교해 갈 만한 것만) ─────
// 추천 확률 = 시장 확률(양쪽 배당 마진 뺀 값) + REC_SHRINK × (모델 확률 − 시장 확률) — 검증 전 모델을 그대로 믿으면 다 추천이 돼서 반만 믿는다.
// 기대수익 = 추천 확률 × 배당 − 1. 추천 = +3% 이상 & 배당 1.30 이상 3.00 미만 (모든 종목 공통 배당 범위 — 사용자 규칙).
// DB 트리거(predictions_rec)도 같은 식으로 rec_* 칸에 저장·채점 — 바꾸면 둘 다 바꾼다.
export const REC_RULE = { minEv: 0.03, minOdds: 1.3, maxOdds: 3.0, shrink: 0.5 }
/** 모델 확률 p, 이 쪽 배당 o, 반대쪽 배당 oo → 추천 확률·기대수익(%)·추천 여부 */
export function recOf(p: number, o: number | null | undefined, oo: number | null | undefined) {
  if (!o || !oo || o <= 1 || oo <= 1) return null
  const q = (1 / o) / (1 / o + 1 / oo)
  const pr = q + REC_RULE.shrink * (p - q)
  const ev = pr * o - 1
  return { market: Math.round(q * 1000) / 10, prob: Math.round(pr * 1000) / 10, ev: Math.round(ev * 1000) / 10, rec: o >= REC_RULE.minOdds && o < REC_RULE.maxOdds && ev >= REC_RULE.minEv }
}
