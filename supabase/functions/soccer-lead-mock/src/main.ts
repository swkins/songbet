// 축구 베팅 시각 비교 모의베팅 (2026-12-21 사용자 요청 — 지금 룰대로 시작 몇 시간 전에 거는 게 가장 좋은지, 1~24시간 전 매시간)
// 지금 추천 룰 (src/lib/flowSignal.ts, 화면 추천과 같은 계산 — 오픈 = 시작 72시간 전 피나클 승무패, 그 시각까지 받은 pin_odds만):
//   fw  = 롤링 정배 승 (favWinPick, 피나클 정배 1.30~1.44) — 홈 기준 line ∓0.5 + 승무패 정배 배당 (무 = 실패)
//   plus = 역배 플핸 (plusPick) — 피나클 그 핸디 배당 (없으면 1.91 가정)
//   fs  = 정배 쪽 돈 → 역배 주력 핸디 (favSteamPick)
//   all = 실제로 하나만 건다면 (베팅 모드 자동옵션 순서: 정배 승 → 역배 플핸 → 역배 핸디)
// mock_bets timing 'lead', strategy 'soc_lead_<fw|plus|fs|all>_<01~24>', 채점 grade_flow_mock_bets. pg_cron 'soccer-lead-mock' 10분마다.
// body: { from?: ISO } — 주면 그 시각 이후 시작한 경기도 소급 (각 시각까지 받은 기록만 쓰므로 결과는 같음).
// 묶기: node supabase/functions/soccer-lead-mock/build.mjs → index.ts
import { createClient } from 'npm:@supabase/supabase-js@2.45.0'
import { plusPick, favWinPick, favSteamPick, type PlusPoint, type MainAh } from '../../../../src/lib/flowSignal'

const HOURS = Array.from({ length: 24 }, (_, i) => i + 1)
const OPEN_H = 72
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const kst = (ms: number) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10)
const key = (r: string, h: number) => `soc_lead_${r}_${String(h).padStart(2, '0')}`
const n = (v: any) => (v == null ? null : Number(v))

Deno.serve(async req => {
  let body: any = {}; try { body = await req.json() } catch { /* */ }
  const now = Date.now()
  const from = body.from ? Date.parse(body.from) : now
  // 일정 (켜져 있는 리그만 일정 줄이 있음) — 한글 팀 이름·리그
  const { data: sch } = await sb.from('game_schedules').select('league, games').eq('sport', 'soccer').gte('game_date', kst(Math.min(from, now) - 86400e3))
  const info = new Map<string, any>()
  for (const s of sch ?? []) for (const g of s.games ?? []) info.set(g.id, { league: s.league, home: g.home?.name, away: g.away?.name })
  const { data: mus } = await sb.from('pin_matchups').select('matchup_id, game_id, start_at').not('game_id', 'is', null)
    .gt('start_at', new Date(from).toISOString()).lte('start_at', new Date(now + 24 * 3600e3).toISOString())
  const games = (mus ?? []).filter((m: any) => info.has(m.game_id)).map((m: any) => ({ ...m, st: Date.parse(m.start_at) }))
  const due = games.flatMap((g: any) => HOURS.filter(h => g.st - h * 3600e3 <= now).map(h => ({ g, h })))
  if (!due.length) return Response.json({ placed: 0 })
  const gids = [...new Set(due.map(d => d.g.game_id))]
  const done = new Set<string>()
  for (let i = 0; i < gids.length; i += 100) {
    for (let f = 0; ; f += 1000) {
      const { data } = await sb.from('mock_bets').select('game_id, strategy').eq('timing', 'lead').like('strategy', 'soc_lead_%').in('game_id', gids.slice(i, i + 100)).range(f, f + 999)
      for (const r of data ?? []) done.add(`${r.game_id}|${r.strategy.slice(-2)}`)
      if (!data || data.length < 1000) break
    }
  }
  const todo = due.filter(d => !done.has(`${d.g.game_id}|${String(d.h).padStart(2, '0')}`))
  if (!todo.length) return Response.json({ placed: 0 })
  const muIds = [...new Set(todo.map(d => d.g.matchup_id))]
  const P: any[] = []
  for (let i = 0; i < muIds.length; i += 100) {
    for (let f = 0; ; f += 1000) {
      const { data } = await sb.from('pin_odds').select('matchup_id, market, line, p1, p2, p3, fetched_at').in('matchup_id', muIds.slice(i, i + 100))
        .in('market', ['ml', 'spread']).order('fetched_at').order('id').range(f, f + 999)
      P.push(...(data ?? [])); if (!data || data.length < 1000) break
    }
  }
  const rows: any[] = []
  for (const { g, h } of todo) {
    const betT = g.st - h * 3600e3, bt = new Date(betT).toISOString(), cut = new Date(g.st - OPEN_H * 3600e3).toISOString()
    const mine = P.filter(r => r.matchup_id === g.matchup_id && Date.parse(r.fetched_at) <= betT)
    // 승무패 흐름: 오픈 = 72시간 전 직전 마지막 줄 (없으면 첫 기록), 그 뒤 기록
    const ml = mine.filter(r => r.market === 'ml' && n(r.p1)! > 1 && n(r.p3)! > 1)
    if (!ml.length) continue
    let bi = -1; ml.forEach((r, i) => { if (Date.parse(r.fetched_at) <= Date.parse(cut)) bi = i })
    const seq = bi < 0 ? ml : ml.slice(bi)
    const hist: PlusPoint[] = seq.map(r => ({ h: n(r.p1)!, a: n(r.p3)!, d: n(r.p2) }))
    // 주력 아시안 핸디 (베팅 시각 전 이틀 안, 기준점마다 마지막 줄, 양쪽 배당 가장 비슷한 것) + 기준점별 마지막 배당
    const ah = new Map<number, { h: number; a: number; t: string }>()
    for (const r of mine) if (r.market === 'spread' && n(r.p1)! > 1 && n(r.p3)! > 1) ah.set(Number(r.line), { h: n(r.p1)!, a: n(r.p3)!, t: r.fetched_at })
    let main: MainAh | null = null
    for (const [line, v] of ah) {
      if (Date.parse(v.t) < betT - 2 * 86400e3) continue
      if (!main || Math.abs(v.h - v.a) < Math.abs(main.h - main.a)) main = { line, h: v.h, a: v.a }
    }
    const last = ml[ml.length - 1]
    const base = { sport: 'soccer', league: info.get(g.game_id).league, game_id: g.game_id, game_date: kst(g.st), start_at: g.start_at,
      home: info.get(g.game_id).home, away: info.get(g.game_id).away, timing: 'lead', market: 'spread', placed_at: bt }
    const picks: Record<string, any> = {}
    const fw = favWinPick(hist)
    if (fw?.ok) picks.fw = { side: fw.fav, line: fw.fav === 'home' ? -0.5 : 0.5, odds: fw.fav === 'home' ? n(last.p1) : n(last.p3), ctx: { stars: fw.stars, why: fw.why, fav_up: fw.favUp } }
    const pl = plusPick(hist)
    if (pl?.ok && pl.line) {
      const hl = pl.dog === 'home' ? pl.line : -pl.line, a = ah.get(hl)
      picks.plus = { side: pl.dog, line: hl, odds: a ? (pl.dog === 'home' ? a.h : a.a) : 1.91, ctx: { stars: pl.stars, why: pl.why, dog_up: pl.dogUp, draw_up: pl.drawUp, odds_est: !a } }
    }
    const fs = favSteamPick(hist, main)
    if (fs?.ok && fs.side && fs.line != null) picks.fs = { side: fs.side, line: fs.side === 'home' ? fs.line : -fs.line, odds: fs.odds, ctx: { why: fs.why, dp: +(fs.dp * 100).toFixed(2) } }
    const first = picks.fw ? 'fw' : picks.plus ? 'plus' : picks.fs ? 'fs' : null
    if (first) picks.all = { ...picks[first], ctx: { ...picks[first].ctx, rule: first } }
    for (const [r, p] of Object.entries(picks)) {
      if (!p.odds) continue
      rows.push({ ...base, strategy: key(r, h), side: p.side, line: p.line, odds: p.odds, ctx: { ...p.ctx, lead_h: h, open_at: seq[0].fetched_at, rows: hist.length, ml_at: last.fetched_at } })
    }
  }
  // 추천이 없던 시각은 줄이 없어 다음 실행에 다시 계산된다 (그 시각까지 기록만 쓰므로 결과는 같음)
  const real = rows
  for (let i = 0; i < real.length; i += 500) {
    const { error } = await sb.from('mock_bets').upsert(real.slice(i, i + 500), { onConflict: 'game_id,timing,strategy', ignoreDuplicates: true })
    if (error) return Response.json({ error: error.message }, { status: 500 })
  }
  return Response.json({ placed: real.length, checked: todo.length })
})
