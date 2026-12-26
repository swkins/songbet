// 축구 기준 배당 = Bet365, Bet365 배당이 없는 경기만 피나클 (2026-12-26 사용자 요청 — 보기 soc_matchups·soc_odds, SQL supabase/soccer_b365.sql). 아래 '피나클' 설명은 그 기준 배당을 뜻함.
// 피나클 공정 배당 (2026-11-28 사용자 요청 — 롤링 위주라 "손실이 가장 적은 베팅"을 고르는 도구)
// 데이터: collect-soccer가 5대 리그마다 저장하는 pin_matchups(game_id 연결)·pin_odds(바뀐 때만 = 변동 기록, SQL supabase/pin_odds.sql)
// 공정 확률 = 피나클 배당에서 마진을 뺀 값 (파워 방식 — 마진을 고배당 쪽에 더 많이 얹는 북메이커 습성 반영, 비례 방식보다 정확하다고 알려짐)
// 기대수익 = 공정 확률 × 사이트 배당 − 1  (−2% = 100만 원 돌리면 평균 2만 원 손해)
import { supabase } from './supabase'

export interface PinRow { matchup_id: number; market: 'ml' | 'spread' | 'total'; line: number | null; p1: number; p2: number | null; p3: number; fetched_at: string }
export interface PinPrice { p: number; fair: number; odds: number; open?: number }   // p 공정 확률 · fair 공정 배당 · odds 피나클 배당 · open 피나클 첫 배당
export interface PinFair {
  src?: string                                  // 'bet365' | 'pinnacle' — srcName
  fetched_at: string
  margin: number                                // 승무패 마진 (예 0.025 = 2.5%)
  ml?: { home: PinPrice; draw: PinPrice; away: PinPrice }
  spread: Record<string, { home: PinPrice; away: PinPrice }>   // 키 = 홈 기준 핸디 ('-0.5', '1.5' …)
  total: Record<string, { over: PinPrice; under: PinPrice }>   // 키 = 기준점 ('2.5' …)
  /** 승무패 배당 흐름 (오래된 것 → 최신, 바뀐 때만) — 피나클 배당과 마진 뺀 확률 (2026-11-28 사용자 요청) */
  history: { t: string; h: number; d: number; a: number; ph: number; pd: number; pa: number }[]
  /** 핸디·언오버 기준점별 흐름 (키 'spread|-0.5' · 'total|2.5', 오래된 것 → 최신) — a = 홈/오버, b = 원정/언더, pa·pb = 마진 뺀 확률 (2026-12-03 사용자 요청) */
  lineHist: Record<string, { t: string; a: number; b: number; pa: number; pb: number }[]>
  /** 오픈 기준 시각 = 경기 시작 72시간 전 (2026-12-06 사용자 결정 — 24시간 → 72시간) · beforeOpen = 아직 그 전이라 흐름 없음 */
  openAt?: string; beforeOpen?: boolean
}

/** 축구 오픈 = 경기 시작 72시간 전 (2026-12-06 사용자 결정 — 처음 24시간으로 정했다가 '축구는 2~3일 전부터 큰 흐름으로' 72시간으로 바꿈; 그 전 배당은 안 봄).
 *  기준점(시장·라인)마다 그 시각 직전 마지막 배당 = 오픈(시각은 72시간 전으로 표시), 그 뒤 기록만 남김.
 *  그 전에 받은 기록이 없으면 첫 기록이 오픈. 아직 72시간 전이 안 됐으면 마지막 배당 하나만(흐름 없음). */
export const OPEN_BEFORE_H = 72
export function openCut(startAt: string): string { return new Date(Date.parse(startAt) - OPEN_BEFORE_H * 3600000).toISOString() }
export function cutRows<T extends { fetched_at: string }>(rows: T[], keyOf: (r: T) => string, startAt: string, now = Date.now()): T[] {
  const cut = openCut(startAt), before = now < Date.parse(cut)
  const groups = new Map<string, T[]>()
  for (const r of rows) { const k = keyOf(r); (groups.get(k) ?? groups.set(k, []).get(k)!).push(r) }
  const out: T[] = []
  for (const g of groups.values()) {
    g.sort((a, b) => a.fetched_at.localeCompare(b.fetched_at))
    if (before) { out.push(g[g.length - 1]); continue }
    let i = -1
    for (let j = 0; j < g.length; j++) if (g[j].fetched_at <= cut) i = j
    if (i < 0) { out.push(...g); continue }
    out.push({ ...g[i], fetched_at: cut }, ...g.slice(i + 1))
  }
  return out.sort((a, b) => a.fetched_at.localeCompare(b.fetched_at))
}

/** 파워 방식 마진 제거: Σ (1/o)^k = 1 이 되는 k를 찾아 p = (1/o)^k */
export function devig(odds: number[]): number[] {
  const q = odds.map(o => 1 / o)
  let lo = 0.5, hi = 2
  for (let i = 0; i < 60; i++) {
    const k = (lo + hi) / 2
    const s = q.reduce((a, x) => a + x ** k, 0)
    if (s > 1) lo = k; else hi = k
  }
  const k = (lo + hi) / 2
  return q.map(x => x ** k)
}

export const srcName = (f: { src?: string } | null | undefined) => (f?.src === 'pinnacle' ? '피나클' : 'Bet365')
const key = (l: number | null) => (l == null ? '' : String(Number(l)))
const price = (p: number, odds: number, open?: number): PinPrice => ({ p, fair: 1 / p, odds, open })

function build(rows: PinRow[]): PinFair | null {
  if (!rows.length) return null
  // rows: 오래된 것 → 최신 순
  const first = new Map<string, PinRow>(), last = new Map<string, PinRow>()
  for (const r of rows) { const k = `${r.market}|${key(r.line)}`; if (!first.has(k)) first.set(k, r); last.set(k, r) }
  const out: PinFair = { fetched_at: rows[rows.length - 1].fetched_at, margin: 0, spread: {}, total: {}, history: [], lineHist: {} }
  for (const r of rows) if (r.market === 'ml' && r.p2) {
    const [ph, pd, pa] = devig([Number(r.p1), Number(r.p2), Number(r.p3)])
    out.history.push({ t: r.fetched_at, h: Number(r.p1), d: Number(r.p2), a: Number(r.p3), ph, pd, pa })
  }
  for (const r of rows) if (r.market !== 'ml' && r.p1 && r.p3) {
    const k = `${r.market}|${key(r.line)}`, [pa, pb] = devig([Number(r.p1), Number(r.p3)])
    ;(out.lineHist[k] ??= []).push({ t: r.fetched_at, a: Number(r.p1), b: Number(r.p3), pa, pb })
  }
  for (const [k, r] of last) {
    const o = first.get(k)!
    if (r.market === 'ml' && r.p2) {
      const [h, d, a] = devig([Number(r.p1), Number(r.p2), Number(r.p3)])
      out.ml = { home: price(h, Number(r.p1), Number(o.p1)), draw: price(d, Number(r.p2), Number(o.p2)), away: price(a, Number(r.p3), Number(o.p3)) }
      out.margin = 1 / Number(r.p1) + 1 / Number(r.p2) + 1 / Number(r.p3) - 1
    } else if (r.market === 'spread') {
      const [h, a] = devig([Number(r.p1), Number(r.p3)])
      out.spread[key(r.line)] = { home: price(h, Number(r.p1), Number(o.p1)), away: price(a, Number(r.p3), Number(o.p3)) }
    } else if (r.market === 'total') {
      const [ov, un] = devig([Number(r.p1), Number(r.p3)])
      out.total[key(r.line)] = { over: price(ov, Number(r.p1), Number(o.p1)), under: price(un, Number(r.p3), Number(o.p3)) }
    }
    if (r.fetched_at > out.fetched_at) out.fetched_at = r.fetched_at
  }
  return out
}

/** 경기(game_schedules id)별 피나클 공정 배당. 경기 시작 전 마지막 기록까지만 (시작 후 = 마감 배당 그대로). */
export async function loadPinFair(gameIds: string[]): Promise<Record<string, PinFair>> {
  if (!gameIds.length) return {}
  const { data: mus } = await supabase.from('soc_matchups').select('matchup_id,game_id,start_at,src').in('game_id', gameIds)
  const byMu = new Map<number, { game_id: string; start_at: string; src: string }>()
  for (const m of (mus ?? []) as { matchup_id: number; game_id: string; start_at: string; src: string }[]) byMu.set(m.matchup_id, m)
  if (!byMu.size) return {}
  const rows: PinRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data } = await supabase.from('soc_odds').select('matchup_id,market,line,p1,p2,p3,fetched_at')
      .in('matchup_id', [...byMu.keys()]).order('fetched_at', { ascending: true }).range(from, from + 999)
    rows.push(...((data ?? []) as PinRow[]))
    if (!data || data.length < 1000) break
  }
  const grouped = new Map<string, PinRow[]>()
  for (const r of rows) {
    const m = byMu.get(r.matchup_id); if (!m || r.fetched_at > m.start_at) continue
    const g = grouped.get(m.game_id) ?? []; g.push(r); grouped.set(m.game_id, g)
  }
  const out: Record<string, PinFair> = {}
  const startOf = new Map([...byMu.values()].map(m => [m.game_id, m.start_at])), srcOf = new Map([...byMu.values()].map(m => [m.game_id, m.src]))
  for (const [g, rs0] of grouped) {
    const st = startOf.get(g)!
    const rs = cutRows(rs0, r => `${r.market}|${key(r.line)}`, st)
    const f = build(rs)
    if (f) out[g] = { ...f, src: srcOf.get(g), openAt: openCut(st), beforeOpen: Date.now() < Date.parse(openCut(st)) }
  }
  return out
}

/** 베팅 옵션 → 피나클 공정 가격. side = 'home' | 'away' | 'game', opt = 저장 문구의 옵션 부분 ('승리' · '0.5 H' · '-1.5 H' · '2.5 오버' …) */
export function fairFor(f: PinFair | undefined, side: 'home' | 'away' | 'game', opt: string): PinPrice | null {
  if (!f) return null
  const o = opt.trim()
  if (o === '승리' && side !== 'game') return f.ml?.[side] ?? null
  if (o === '무승부' || o === '무') return f.ml?.draw ?? null
  const h = o.match(/^([+-]?\d+(?:\.\d+)?)\s*H$/)
  if (h && side !== 'game') {
    const L = Number(h[1])            // 고른 팀 기준 핸디 (+0.5 = 비기거나 이기면 적중)
    const homeLine = side === 'home' ? L : -L
    const sp = f.spread[String(homeLine)]
    if (sp) return sp[side]
    // ±0.5는 승무패로도 계산 (피나클 핸디에 ±0.5 줄이 없을 때)
    if (Math.abs(L) === 0.5 && f.ml) {
      const me = f.ml[side], op = f.ml[side === 'home' ? 'away' : 'home']
      const p = L < 0 ? me.p : 1 - op.p
      return { p, fair: 1 / p, odds: NaN }
    }
    return null
  }
  const t = o.match(/(\d+(?:\.\d+)?)\s*(오버|언더)$/)
  if (t) { const tt = f.total[String(Number(t[1]))]; return tt ? (t[2] === '오버' ? tt.over : tt.under) : null }
  return null
}

/** 사이트 배당의 기대수익 (공정 확률 기준) */
export const evOf = (p: number, odds: number) => p * odds - 1
/** 기대 손실이 lossPct(예 0.03 = 3%) 이내가 되는 최소 배당 */
export const minOddsFor = (p: number, lossPct: number) => (1 - lossPct) / p

/** 경기별 피나클 2.5 언오버 오픈(시작 72시간 전 기준, cutRows) → 지금 — 일정 카드 2.5 오버 흐름 표시용 (2026-12-09 사용자 요청). 가벼운 버전: total 2.5 줄만. */
export async function loadO25(gameIds: string[]): Promise<Record<string, { open: { o: number; u: number }; now: { o: number; u: number } }>> {
  if (!gameIds.length) return {}
  const mus: { matchup_id: number; game_id: string; start_at: string }[] = []
  for (let i = 0; i < gameIds.length; i += 200) {
    const { data } = await supabase.from('soc_matchups').select('matchup_id,game_id,start_at').in('game_id', gameIds.slice(i, i + 200))
    mus.push(...((data ?? []) as typeof mus))
  }
  const byMu = new Map(mus.map(m => [m.matchup_id, m]))
  if (!byMu.size) return {}
  const ids = [...byMu.keys()], rows: PinRow[] = []
  for (let i = 0; i < ids.length; i += 200) {
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from('soc_odds').select('matchup_id,market,line,p1,p2,p3,fetched_at')
        .in('matchup_id', ids.slice(i, i + 200)).eq('market', 'total').eq('line', 2.5)
        .order('fetched_at', { ascending: true }).range(from, from + 999)
      rows.push(...((data ?? []) as PinRow[]))
      if (!data || data.length < 1000) break
    }
  }
  const grouped = new Map<string, PinRow[]>()
  for (const r of rows) {
    const m = byMu.get(r.matchup_id); if (!m || r.fetched_at > m.start_at || !(Number(r.p1) > 1 && Number(r.p3) > 1)) continue
    const g = grouped.get(m.game_id) ?? []; g.push(r); grouped.set(m.game_id, g)
  }
  const out: Record<string, { open: { o: number; u: number }; now: { o: number; u: number } }> = {}
  const startOf = new Map(mus.map(m => [m.game_id, m.start_at]))
  for (const [g, rs0] of grouped) {
    const rs = cutRows(rs0, () => 'total|2.5', startOf.get(g)!)
    if (!rs.length) continue
    const a = rs[0], b = rs[rs.length - 1]
    out[g] = { open: { o: Number(a.p1), u: Number(a.p3) }, now: { o: Number(b.p1), u: Number(b.p3) } }
  }
  return out
}

/** 피나클 주력 아시안 핸디 (2026-12-20 — 흐름 반전 역배 플핸 추천용): 최근 이틀 안 기록 중 기준점마다 마지막 줄, 양쪽 배당이 가장 비슷한 것.
 *  모의베팅(fl_place_soccer)과 같은 방식. line = 홈 기준 (+0.5 = 홈 플핸), h·a = 홈·원정 배당 */
export function mainAhOf(f: PinFair | null | undefined, now = Date.now()): { line: number; h: number; a: number } | null {
  if (!f) return null
  let best: { line: number; h: number; a: number } | null = null
  for (const [k, rows] of Object.entries(f.lineHist)) {
    if (!k.startsWith('spread|') || !rows.length) continue
    const r = rows[rows.length - 1]
    if (Date.parse(r.t) < now - 2 * 86400000) continue
    const c = { line: Number(k.slice(7)), h: r.a, a: r.b }
    if (!best || Math.abs(c.h - c.a) < Math.abs(best.h - best.a)) best = c
  }
  return best
}
/** 경기별 피나클 주력 아시안 핸디 — 일정 카드·베팅 모드 뱃지용 (가벼운 버전: 최근 이틀 spread 줄만, 경기 시작 전까지) */
export async function loadPinAh(gameIds: string[]): Promise<Record<string, { line: number; h: number; a: number; lines: Record<string, { h: number; a: number }> }>> {
  if (!gameIds.length) return {}
  const mus: { matchup_id: number; game_id: string; start_at: string }[] = []
  for (let i = 0; i < gameIds.length; i += 200) {
    const { data } = await supabase.from('soc_matchups').select('matchup_id,game_id,start_at').in('game_id', gameIds.slice(i, i + 200))
    mus.push(...((data ?? []) as typeof mus))
  }
  const byMu = new Map(mus.map(m => [m.matchup_id, m]))
  if (!byMu.size) return {}
  const since = new Date(Date.now() - 2 * 86400000).toISOString()
  const ids = [...byMu.keys()], last = new Map<string, PinRow>()   // `${game}|${line}` → 마지막 줄
  for (let i = 0; i < ids.length; i += 200) {
    for (let from = 0; ; from += 1000) {
      const { data } = await supabase.from('soc_odds').select('matchup_id,market,line,p1,p2,p3,fetched_at')
        .in('matchup_id', ids.slice(i, i + 200)).eq('market', 'spread').gt('fetched_at', since)
        .order('fetched_at', { ascending: true }).range(from, from + 999)
      for (const r of (data ?? []) as PinRow[]) {
        const m = byMu.get(r.matchup_id)
        if (!m || r.fetched_at > m.start_at || !(Number(r.p1) > 1 && Number(r.p3) > 1)) continue
        last.set(`${m.game_id}|${Number(r.line)}`, r)
      }
      if (!data || data.length < 1000) break
    }
  }
  const out: Awaited<ReturnType<typeof loadPinAh>> = {}   // lines = 기준점별 마지막 배당 (홈 기준 키)
  for (const [k, r] of last) {
    const g = k.slice(0, k.lastIndexOf('|')), c = { line: Number(r.line), h: Number(r.p1), a: Number(r.p3) }
    const b = out[g]
    const lines = b?.lines ?? {}; lines[String(c.line)] = { h: c.h, a: c.a }
    out[g] = !b || Math.abs(c.h - c.a) < Math.abs(b.h - b.a) ? { ...c, lines } : b
  }
  return out
}
