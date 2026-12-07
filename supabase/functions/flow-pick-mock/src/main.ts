// 농구(NBA·KBL·WKBL) 배당 흐름 추천(화면 '배당 흐름 추천'과 같은 계산 nbaFlow)을 모의베팅에 자동 기록 (2026-12-07 사용자 요청 —
// 지금 추천이 실제로 몇 % 맞는지 매일 쌓기). mock_bets timing 'pick' · strategy 'flow_pick', 채점은 grade_flow_mock_bets.
// 베팅 시점 = NBA 시작 12시간 전 · KBL·WKBL·CBA 4시간 전 (사용자 베팅 시각 근처, scripts/flow_backtest.ts와 같음), 그때까지 받은 피나클 기록만.
// body: { from?: 'YYYY-MM-DD' } — 주면 그 날짜(KST) 이후 이미 시작한 경기도 그 시점 기록으로 소급. pg_cron 'flow-pick-mock' 10분마다.
// 묶기: node supabase/functions/flow-pick-mock/build.mjs → index.ts
import { createClient } from 'npm:@supabase/supabase-js@2.45.0'
import { nbaFlow } from '../../../../src/lib/flowPick'

const LEAD_H: Record<string, number> = { NBA: 12, KBL: 4, WKBL: 4, CBA: 4 }
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const kst = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10)

Deno.serve(async req => {
  let body: any = {}; try { body = await req.json() } catch { /* */ }
  const now = Date.now()
  const from = body.from ?? kst(now - 86400e3)
  const { data: sch } = await sb.from('game_schedules').select('league, game_date, games').eq('sport', 'basketball').in('league', Object.keys(LEAD_H)).gte('game_date', from)
  const games: any[] = []
  for (const s of sch ?? []) for (const g of s.games ?? []) {
    const st = Date.parse(g.start); if (!st) continue
    const betT = st - LEAD_H[s.league] * 3600e3
    if (betT > now) continue                                   // 아직 베팅 시점 전
    if (!body.from && st <= now) continue                      // 평소엔 시작 전 경기만
    games.push({ league: s.league, id: g.id, st, betT, start: g.start, home: g.home?.name, away: g.away?.name, date: kst(st) })
  }
  if (!games.length) return Response.json({ placed: 0 })
  const ids = games.map(g => g.id)
  const { data: done } = await sb.from('mock_bets').select('game_id').eq('strategy', 'flow_pick').in('game_id', ids)
  const have = new Set((done ?? []).map((r: any) => r.game_id))
  const todo = games.filter(g => !have.has(g.id))
  if (!todo.length) return Response.json({ placed: 0 })
  const tids = todo.map(g => g.id)
  const { data: L } = await sb.from('odds_lines').select('*').eq('source', 'pinnacle').eq('market', 'spread').in('game_id', tids).order('fetched_at')
  const { data: M } = await sb.from('odds_snapshots').select('*').eq('source', 'pinnacle').in('game_id', tids).order('fetched_at')
  const rows: any[] = [], skipped: string[] = []
  for (const g of todo) {
    const iso = new Date(g.betT).toISOString()
    const lines = (L ?? []).filter((r: any) => r.game_id === g.id && r.fetched_at <= iso).map((r: any) => ({ ...r, line: Number(r.line), home_odds: r.home_odds == null ? null : Number(r.home_odds), away_odds: r.away_odds == null ? null : Number(r.away_odds) }))
    const odds = (M ?? []).filter((r: any) => r.game_id === g.id && r.fetched_at <= iso).map((r: any) => ({ ...r, home_odds: r.home_odds == null ? null : Number(r.home_odds), away_odds: r.away_odds == null ? null : Number(r.away_odds) }))
    const f = nbaFlow(lines, odds, g.start)
    if (!f || f.betLine == null) { skipped.push(g.id); continue }          // 그 시점 피나클 기준점 없음 — 다음 실행에 다시 (소급이면 건너뜀)
    const last = lines[lines.length - 1]
    rows.push({
      sport: 'basketball', league: g.league, game_id: g.id, game_date: g.date, start_at: g.start, home: g.home, away: g.away,
      timing: 'pick', strategy: 'flow_pick', market: 'spread', side: f.side,
      line: f.side === 'home' ? f.betLine : -f.betLine,                     // 홈 기준 (채점: 점수차 + line > 0 = 홈)
      odds: f.side === 'home' ? last?.home_odds : last?.away_odds,
      placed_at: body.from ? iso : new Date(now).toISOString(),
      ctx: { stars: f.stars, level: f.level, verdict: f.verdict, why: f.why, toward: f.toward, flipped: f.flipped, open: f.open, start: f.start, now: f.now, line_at: last?.fetched_at, notes: f.notes },
    })
  }
  if (rows.length) {
    const { error } = await sb.from('mock_bets').upsert(rows, { onConflict: 'game_id,timing,strategy', ignoreDuplicates: true })
    if (error) return Response.json({ error: error.message }, { status: 500 })
  }
  return Response.json({ placed: rows.length, skipped: skipped.length })
})
