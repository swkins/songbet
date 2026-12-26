// 농구(NBA·KBL·WKBL) 배당 흐름 추천(화면 '배당 흐름 추천'과 같은 계산 nbaFlow)을 모의베팅에 자동 기록 (2026-12-07 사용자 요청 —
// 지금 추천이 실제로 몇 % 맞는지 매일 쌓기). mock_bets timing 'pick' · strategy 'flow_pick', 채점은 grade_flow_mock_bets.
// 베팅 시점 = NBA 시작 12시간 전 · KBL·WKBL·CBA 4시간 전 (사용자 베팅 시각 근처, scripts/flow_backtest.ts와 같음), 그때까지 받은 피나클 기록만.
// body: { from?: 'YYYY-MM-DD' } — 주면 그 날짜(KST) 이후 이미 시작한 경기도 그 시점 기록으로 소급. pg_cron 'flow-pick-mock' 10분마다.
// 언오버 흐름 따라가기 (2026-12-09 사용자 요청 — NBA·KBL·WKBL·CBA): 같은 시점 ouFlow → strategy 'flow_pick_ou' (market total, 총점 2.5~4.5점 이동일 때만 — 2026-12-10, 그 밖은 안 걸음).
// 2026-12-25 사용자 요청: 총점 2.5점 미만 이동은 오픈 대비 지금 방향(ouMicro) → 'kr_ou'(KBL·WKBL)·'nba_ou', 2.5~4.5점 이동(★★★)은 예전 'flow_pick_ou'. 언오버 시점 KBL·WKBL 6시간 전·NBA 12시간 전.
// 묶기: node supabase/functions/flow-pick-mock/build.mjs → index.ts
import { createClient } from 'npm:@supabase/supabase-js@2.45.0'
import { withB365Open } from '../../../../src/lib/b365Open'
import { nbaFlow, nbaSizeRule, nbaFatigue, ouRec, OU_FLOW_LEAGUES } from '../../../../src/lib/flowPick'

const LEAD_H: Record<string, number> = { NBA: 12, KBL: 4, WKBL: 4, CBA: 4 }
const OU_LEAD_H: Record<string, number> = { KBL: 6, WKBL: 6 }   // 언오버만 다른 시점 (없으면 LEAD_H)
// NBA 베팅 시각 비교 (2026-12-21 사용자 요청 — 지금 룰(nbaSizeRule: 핸디 크기 구간 + 배당 흐름)로 시작 1~15시간 전 매시간 하나씩):
// strategy 'nba_lead_01'~'nba_lead_15' (숫자 = 몇 시간 전), timing 'lead', 그 시각까지 받은 피나클 기록만. 2026-12-22(KST) 경기부터.
// 2026-12-23 사용자 요청으로 끔 — 저장된 배당 기록으로 언제든 한 번에 계산할 수 있어서. 다시 켜려면 true로 바꾸고 묶어서 배포.
const LEAD_ON: boolean = false
const LEAD_HOURS = Array.from({ length: 15 }, (_, i) => i + 1)
const LEAD_FROM = '2026-12-22'
const leadKey = (h: number) => `nba_lead_${String(h).padStart(2, '0')}`
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const kst = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10)

const num = (r: any) => ({ ...r, line: r.line == null ? null : Number(r.line), home_odds: r.home_odds == null ? null : Number(r.home_odds), away_odds: r.away_odds == null ? null : Number(r.away_odds) })

// NBA 시작 n시간 전 베팅 (시작 전 경기만, 그 시각이 지난 칸만 — 10분마다 돌아서 실제 기록은 그 시각 기준으로 자름)
async function placeLeads(now: number): Promise<number | string> {
  const { data: sch } = await sb.from('game_schedules').select('game_date, games').eq('sport', 'basketball').eq('league', 'NBA').gte('game_date', kst(now - 4 * 86400e3))
  const games: any[] = [], all: any[] = []                                  // all = 백투백·이동 계산용 최근 일정 (크기 룰 피로 예외)
  for (const s of sch ?? []) for (const g of s.games ?? []) {
    all.push(g)
    const st = Date.parse(g.start); if (!st || st <= now || kst(st) < LEAD_FROM) continue
    games.push({ id: g.id, st, start: g.start, home: g.home?.name, away: g.away?.name, date: kst(st) })
  }
  const due = games.flatMap(g => LEAD_HOURS.filter(h => g.st - h * 3600e3 <= now).map(h => ({ g, h })))
  if (!due.length) return 0
  const ids = [...new Set(due.map(d => d.g.id))]
  const { data: done } = await sb.from('mock_bets').select('game_id, strategy').eq('timing', 'lead').in('game_id', ids)
  const have = new Set((done ?? []).map((r: any) => `${r.game_id}|${r.strategy}`))
  const todo = due.filter(d => !have.has(`${d.g.id}|${leadKey(d.h)}`))
  if (!todo.length) return 0
  const tids = [...new Set(todo.map(d => d.g.id))]
  const { data: L } = await sb.from('odds_lines').select('*').eq('source', 'pinnacle').eq('market', 'spread').in('game_id', tids).order('fetched_at').order('id')
  const { data: M } = await sb.from('odds_snapshots').select('*').eq('source', 'pinnacle').in('game_id', tids).order('fetched_at').order('id')
  const rows: any[] = []
  for (const { g, h } of todo) {
    const iso = new Date(g.st - h * 3600e3).toISOString()
    const lines = (L ?? []).filter((r: any) => r.game_id === g.id && r.fetched_at <= iso).map(num)
    const odds = (M ?? []).filter((r: any) => r.game_id === g.id && r.fetched_at <= iso).map(num)
    const f = nbaSizeRule(nbaFlow(lines, odds, g.start), nbaFatigue(all, g.id))
    if (!f || f.betLine == null) continue                                  // 그 시각 피나클 기준점 없음 — 그 칸은 안 검
    const last = lines[lines.length - 1]
    const hl = f.side === 'home' ? f.betLine : -f.betLine                  // 홈 기준
    const exact = last && last.line === hl                                 // 기준점 그대로면 그 배당, .5로 옮겼으면 1.91 가정
    rows.push({
      sport: 'basketball', league: 'NBA', game_id: g.id, game_date: g.date, start_at: g.start, home: g.home, away: g.away,
      timing: 'lead', strategy: leadKey(h), market: 'spread', side: f.side, line: hl,
      odds: exact ? (f.side === 'home' ? last.home_odds : last.away_odds) : 1.91,
      placed_at: iso,
      ctx: { lead_h: h, zone: f.zone, stars: f.stars, verdict: f.verdict, why: f.why, open: f.open, start: f.start, now: f.now, line_at: last?.fetched_at, odds_est: !exact },
    })
  }
  if (!rows.length) return 0
  const { error } = await sb.from('mock_bets').upsert(rows, { onConflict: 'game_id,timing,strategy', ignoreDuplicates: true })
  return error ? `error: ${error.message}` : rows.length
}

Deno.serve(async req => {
  let body: any = {}; try { body = await req.json() } catch { /* */ }
  const now = Date.now()
  const from = body.from ?? kst(now - 86400e3)
  const { data: sch } = await sb.from('game_schedules').select('league, game_date, games').eq('sport', 'basketball').in('league', Object.keys(LEAD_H)).gte('game_date', from)
  const games: any[] = []
  for (const s of sch ?? []) for (const g of s.games ?? []) {
    const st = Date.parse(g.start); if (!st) continue
    const betT = st - LEAD_H[s.league] * 3600e3
    const ouT = st - (OU_LEAD_H[s.league] ?? LEAD_H[s.league]) * 3600e3
    if (Math.min(betT, ouT) > now) continue                                   // 아직 베팅 시점 전
    if (!body.from && st <= now) continue                      // 평소엔 시작 전 경기만
    games.push({ league: s.league, id: g.id, st, betT, ouT, start: g.start, home: g.home?.name, away: g.away?.name, date: kst(st) })
  }
  const leadPlaced = LEAD_ON ? await placeLeads(now) : 'off'
  if (!games.length) return Response.json({ placed: 0, lead: leadPlaced })
  const ids = games.map(g => g.id)
  const { data: done } = await sb.from('mock_bets').select('game_id, strategy').in('strategy', ['flow_pick', 'flow_pick_ou', 'kr_ou', 'nba_ou']).in('game_id', ids)
  const have = new Set((done ?? []).filter((r: any) => r.strategy === 'flow_pick').map((r: any) => r.game_id))
  const haveOu = new Set((done ?? []).filter((r: any) => r.strategy !== 'flow_pick').map((r: any) => r.game_id))
  const ouKey = (league: string, stars: number) => (stars === 3 ? 'flow_pick_ou' : league === 'NBA' ? 'nba_ou' : 'kr_ou')
  const todo = games.filter(g => (g.betT <= now && !have.has(g.id)) || (g.ouT <= now && OU_FLOW_LEAGUES.includes(g.league) && !haveOu.has(g.id)))
  if (!todo.length) return Response.json({ placed: 0, lead: leadPlaced })
  const tids = todo.map(g => g.id)
  // 1,000줄씩 나눠 받음 (소급 때 경기가 많으면 한 번에 1,000줄까지만 옴)
  const all = async (q: () => any) => { const out: any[] = []; for (let f = 0; ; f += 1000) { const { data } = await q().range(f, f + 999); out.push(...(data ?? [])); if (!data || data.length < 1000) return out } }
  const L = await all(() => sb.from('odds_lines').select('*').eq('source', 'pinnacle').eq('market', 'spread').in('game_id', tids).order('fetched_at').order('id'))
  const T = await all(() => sb.from('odds_lines').select('*').eq('source', 'pinnacle').eq('market', 'total').in('game_id', tids).order('fetched_at').order('id'))
  const M = await all(() => sb.from('odds_snapshots').select('*').eq('source', 'pinnacle').in('game_id', tids).order('fetched_at').order('id'))
  // NBA 오픈 = Bet365 오픈배당 (화면과 같음, 2026-12-26 사용자 요청) — 거는 시점까지 받은 것만
  const nbaIds = todo.filter(g => g.league === 'NBA').map(g => g.id)
  const B = nbaIds.length ? await all(() => sb.from('b365_odds').select('game_id,open_home,open_away,fetched_at').in('game_id', nbaIds).order('id')) : []
  const rows: any[] = [], skipped: string[] = []
  for (const g of todo) {
    const iso = new Date(g.betT).toISOString()
    const lines = (L ?? []).filter((r: any) => r.game_id === g.id && r.fetched_at <= iso).map((r: any) => ({ ...r, line: Number(r.line), home_odds: r.home_odds == null ? null : Number(r.home_odds), away_odds: r.away_odds == null ? null : Number(r.away_odds) }))
    const odds = (M ?? []).filter((r: any) => r.game_id === g.id && r.fetched_at <= iso).map((r: any) => ({ ...r, home_odds: r.home_odds == null ? null : Number(r.home_odds), away_odds: r.away_odds == null ? null : Number(r.away_odds) }))
    // 언오버 (흐름 0.5%p 미만이면 추천 없음 → 걸지 않음; 시작 전까지 다음 실행에 다시 봄 — 시점 기록만 쓰므로 결과는 같음)
    const ouIso = new Date(g.ouT).toISOString()
    if (g.ouT <= now && OU_FLOW_LEAGUES.includes(g.league) && !haveOu.has(g.id)) {
      const tl = (T ?? []).filter((r: any) => r.game_id === g.id && r.fetched_at <= ouIso).map((r: any) => ({ ...r, line: Number(r.line), home_odds: r.home_odds == null ? null : Number(r.home_odds), away_odds: r.away_odds == null ? null : Number(r.away_odds) }))
      const o = ouRec(g.league, tl, g.start)
      if (o) rows.push({
        sport: 'basketball', league: g.league, game_id: g.id, game_date: g.date, start_at: g.start, home: g.home, away: g.away,
        timing: 'pick', strategy: ouKey(g.league, o.stars), market: 'total', side: o.side, line: o.betLine,
        odds: o.side === 'over' ? o.overOdds : o.underOdds,
        placed_at: body.from ? ouIso : new Date(now).toISOString(),
        ctx: { stars: o.stars, why: o.why, start: o.start, now: o.now, move: o.move, d_same: o.dSame, dt: o.dt, odds_est: o.oddsEst ?? false, line_at: tl[tl.length - 1]?.fetched_at },
      })
    }
    if (g.betT > now || have.has(g.id)) continue
    const f = nbaFlow(lines, withB365Open(odds, B.find((b: any) => b.game_id === g.id && b.fetched_at <= iso)), g.start)
    if (!f || f.betLine == null) { skipped.push(g.id); continue }          // 그 시점 피나클 기준점 없음 — 다음 실행에 다시 (소급이면 건너뜀)
    const last = lines[lines.length - 1]
    rows.push({
      sport: 'basketball', league: g.league, game_id: g.id, game_date: g.date, start_at: g.start, home: g.home, away: g.away,
      timing: 'pick', strategy: 'flow_pick', market: 'spread', side: f.side,
      line: f.side === 'home' ? f.betLine : -f.betLine,                     // 홈 기준 (채점: 점수차 + line > 0 = 홈)
      odds: f.side === 'home' ? last?.home_odds : last?.away_odds,
      placed_at: body.from ? iso : new Date(now).toISOString(),
      ctx: { b365_open: f.ml?.b365 ?? false, stars: f.stars, level: f.level, verdict: f.verdict, why: f.why, toward: f.toward, flipped: f.flipped, open: f.open, start: f.start, now: f.now, line_at: last?.fetched_at, notes: f.notes },
    })
  }
  if (rows.length) {
    const { error } = await sb.from('mock_bets').upsert(rows, { onConflict: 'game_id,timing,strategy', ignoreDuplicates: true })
    if (error) return Response.json({ error: error.message }, { status: 500 })
  }
  return Response.json({ placed: rows.length, skipped: skipped.length, lead: leadPlaced })
})
