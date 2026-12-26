// 축구 Bet365 배당 (2026-12-26 사용자 요청 — 축구 추천 기준을 피나클 → Bet365로). 출처 365Scores 비공식 주소, 표·보기는 supabase/soccer_b365.sql.
//  ① 승무패: web/games/?competitions=<여러 리그>&showOdds=true — 리그 40개를 8개씩 요청 5번, 20~35분에 한 번. 시작 80시간 안 경기만.
//  ② 언오버 1.5·2.5·3.5 · 더블찬스(±0.5) · 아시안 핸디 .5: web/bets/lines/?games=<하나> — 경기마다 요청 하나라 아껴 받음:
//     처음 본 경기 · 승무패가 바뀌었으면 1시간 뒤 · 24시간 안 3시간마다 · 그 밖 12시간마다, 한 번에 최대 25경기.
//  바뀐 값만 한 줄. 경기를 72시간 안에 처음 봤으면(늦게 올라온 배당) Bet365 오픈배당(originalRate)을 맨 앞 줄로.
import { createClient } from 'npm:@supabase/supabase-js@2.45.0'
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36', Accept: 'application/json' }
const LG = '축구 Bet365', H = 3600000, BET365 = 14
// 켜져 있는 축구 리그 (collect-soccer S365와 같은 id — 리그를 더하거나 빼면 여기도)
const COMP: Record<string, number> = {
  '프리미어리그': 7, '라리가': 11, '세리에A': 17, '분데스리가': 25, '리그1': 35, '챔피언스리그': 572, '유로파리그': 573, '네이션스 리그': 7016,
  '챔피언쉽': 1, '프리메이라리가': 73, '에레디비시': 57, '쥬필러리그': 98, '터키': 78, 'K리그1': 618, 'K리그2': 5557, 'J리그1': 147, 'J리그2': 148, '미국': 104, '브라질': 113,
  '덴마크': 119, '스위스': 95, '라리가2': 12, '세리에B': 18, '분데스리가2': 26, '리그2': 36, '잉글랜드 리그1': 2, '폴란드': 153, '오스트리아': 111, '그리스': 84, '체코': 117,
  '호주': 151, '멕시코': 141, '컨퍼런스리그': 7685, '아시아 챔피언스리그': 623, '사우디': 649, '스코틀랜드': 61, '스웨덴': 122, '아르헨티나': 72, '콜롬비아': 620, '중국': 150,
}
const byComp = new Map(Object.entries(COMP).map(([l, id]) => [id, l]))
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const dmy = (ms: number) => { const d = new Date(ms + 9 * H).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` }
const Q = 'appTypeId=5&langId=1&timezoneName=Asia/Seoul&userCountryId=1'
// 바꾼 첫 3일은 72시간 전부터 받은 기록이 없다 — 오래된 오픈배당으로 2.5 오버 흐름을 부풀리지 않게 언오버·핸디엔 오픈 줄을 안 넣음 (승무패는 넣음)
const OPEN_LINES_FROM = Date.parse('2026-12-29T14:00:00Z')
class Blocked extends Error {}
async function get(url: string) {
  const r = await fetch(url, { headers: UA })
  if (r.status === 403 || r.status === 429) throw new Blocked(String(r.status))
  if (!r.ok) throw new Error(`http ${r.status}`)
  return await r.json()
}
type P = [number, number]                                  // [지금, 오픈]
const rate = (o: any): P | null => { const n = Number(o?.rate?.decimal), z = Number(o?.originalRate?.decimal); return n > 1 ? [n, z > 1 ? z : n] : null }

Deno.serve(async () => {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const now = Date.now(), iso = new Date(now).toISOString(), openIso = new Date(now - 1000).toISOString()
  const note: Record<string, unknown> = { src: '365' }
  const errs: string[] = []
  const log = (status: string) => db.from('odds_fetch_log').insert({ league: LG, status, note: { ...note, ...(errs.length ? { errs: errs.slice(0, 5) } : {}) } })
  const save = async (rows: any[]) => { if (rows.length) { const { error } = await db.from('b365_soc_odds').insert(rows); if (error) throw new Error(error.message) } }
  try {
    const { data: last } = await db.from('odds_fetch_log').select('fetched_at').eq('league', LG).eq('note->>kind', 'ml').order('fetched_at', { ascending: false }).limit(1)
    if (!last?.[0] || now - Date.parse(last[0].fetched_at) > (18 + Math.random() * 15) * 60000) {
      note.kind = 'ml'
      const ids = Object.values(COMP), found = new Map<number, any>()
      for (let i = 0; i < ids.length; i += 8) {
        if (i) await sleep(1000 + Math.random() * 1500)
        try {
          const j = await get(`https://webws.365scores.com/web/games/?${Q}&showOdds=true&competitions=${ids.slice(i, i + 8).join(',')}&startDate=${dmy(now)}&endDate=${dmy(now + 80 * H)}`)
          for (const g of j?.games ?? []) found.set(g.id, g)
        } catch (e) { if (e instanceof Blocked) throw e; errs.push(String(e).slice(0, 100)) }
      }
      const pre = [...found.values()].filter(g => g.statusGroup === 2 && byComp.has(g.competitionId) && Date.parse(g.startTime) > now && Date.parse(g.startTime) < now + 80 * H)
      const { data: ex, error } = await db.from('b365_soc_games').select('id,h,d,a').gt('start_at', new Date(now - 24 * H).toISOString()).limit(1000)
      if (error) throw new Error(error.message)
      const old = new Map((ex ?? []).map((r: any) => [Number(r.id), r]))
      const ups: any[] = [], rows: any[] = []; let withOdds = 0
      for (const g of pre) {
        const o = g.odds?.bookmakerId === BET365 || g.odds?.bookmakerId == null ? g.odds?.options : null
        const [h, d, a] = [1, 2, 3].map(n => rate(o?.find((x: any) => x.num === n)))
        const p = old.get(g.id), base = { id: g.id, game_id: `s365-${g.id}`, league: byComp.get(g.competitionId), start_at: new Date(g.startTime).toISOString(), home: g.homeCompetitor?.name ?? null, away: g.awayCompetitor?.name ?? null, last_seen: iso }
        if (!h || !d || !a) continue
        withOdds++
        const same = p && Number(p.h) === h[0] && Number(p.d) === d[0] && Number(p.a) === a[0]
        ups.push({ ...base, h: h[0], d: d[0], a: a[0], ...(same ? {} : { ml_at: iso }) })
        if (same) continue
        if (!p?.h && Date.parse(g.startTime) - now < 72 * H && (h[0] !== h[1] || d[0] !== d[1] || a[0] !== a[1])) rows.push({ matchup_id: -g.id, market: 'ml', line: null, p1: h[1], p2: d[1], p3: a[1], open0: true, fetched_at: openIso })
        rows.push({ matchup_id: -g.id, market: 'ml', line: null, p1: h[0], p2: d[0], p3: a[0], open0: false, fetched_at: iso })
      }
      // 칸이 다른 줄을 한 번에 넣으면 빠진 칸이 null로 덮여서 따로
      for (const part of [ups.filter(u => u.ml_at), ups.filter(u => !u.ml_at)]) if (part.length) { const { error: e } = await db.from('b365_soc_games').upsert(part, { onConflict: 'id' }); if (e) throw new Error(e.message) }
      await save(rows)
      Object.assign(note, { games: pre.length, odds: withOdds, changed: rows.length })
    } else note.kind = 'lines'

    // ② 경기별 언오버·더블찬스
    const { data: gs, error: ge } = await db.from('b365_soc_games').select('id,start_at,ml_at,lines_at,lines').gt('start_at', iso).order('start_at').limit(1000)
    if (ge) throw new Error(ge.message)
    const due = (gs ?? []).filter((g: any) => {
      if (!g.lines_at) return true
      const age = now - Date.parse(g.lines_at), left = Date.parse(g.start_at) - now
      return age > (left < 24 * H ? 3 : 12) * H || (g.ml_at > g.lines_at && age > H)
    }).slice(0, 25)
    let changed = 0, got = 0
    for (const [i, g] of due.entries()) {
      if (i) await sleep(500 + Math.random() * 700)
      let ls: any[]
      try { ls = ((await get(`https://webws.365scores.com/web/bets/lines/?${Q}&games=${g.id}`))?.lines ?? []).filter((l: any) => l.bookmakerId === BET365) } catch (e) { if (e instanceof Blocked) throw e; errs.push(String(e).slice(0, 100)); continue }
      const opt = (l: any, n: string) => rate(l?.options?.find((o: any) => String(o.name).toLowerCase() === n))
      const cur: Record<string, [P, P]> = {}
      for (const l of ls) if (l.lineTypeId === 3) { const n = parseFloat(l.internalOption), o = opt(l, 'over'), u = opt(l, 'under'); if ([1.5, 2.5, 3.5].includes(n) && o && u) cur[`total|${n}`] = [o, u] }
      const ml = ls.find(l => l.lineTypeId === 1), dc = ls.find(l => l.lineTypeId === 14)
      const mh = opt(ml, '1'), ma = opt(ml, '2'), hx = opt(dc, '1x'), xa = opt(dc, 'x2')
      if (hx && ma) cur['spread|0.5'] = [hx, ma]
      if (xa && mh) cur['spread|-0.5'] = [mh, xa]
      for (const l of ls) if (l.lineTypeId === 11) { const n = parseFloat(l.internalOption), h = opt(l, 'home'), a = opt(l, 'away'); if (h && a && Math.abs(n) % 1 === 0.5) cur[`spread|${n}`] = [h, a] }
      const rows: any[] = [], next: Record<string, number[]> = { ...(g.lines ?? {}) }
      for (const [k, [x, y]] of Object.entries(cur)) {
        const p = next[k]; if (p && p[0] === x[0] && p[1] === y[0]) continue
        const [market, line] = k.split('|')
        if (!p && now > OPEN_LINES_FROM && Date.parse(g.start_at) - now < 72 * H && (x[0] !== x[1] || y[0] !== y[1])) rows.push({ matchup_id: -g.id, market, line: Number(line), p1: x[1], p2: null, p3: y[1], open0: true, fetched_at: openIso })
        rows.push({ matchup_id: -g.id, market, line: Number(line), p1: x[0], p2: null, p3: y[0], open0: false, fetched_at: new Date().toISOString() })
        next[k] = [x[0], y[0]]
      }
      await save(rows)
      const { error: e } = await db.from('b365_soc_games').update({ lines: next, lines_at: new Date().toISOString() }).eq('id', g.id); if (e) throw new Error(e.message)
      changed += rows.length; got++
    }
    Object.assign(note, { due: due.length, got, lineRows: changed })
    if (note.kind === 'ml' || due.length) await log(errs.length ? 'error' : 'ok')
  } catch (e) { errs.push(String(e).slice(0, 160)); await log(e instanceof Blocked ? 'blocked' : 'error') }
  return new Response(JSON.stringify({ ...note, errs }), { headers: { 'Content-Type': 'application/json' } })
})
