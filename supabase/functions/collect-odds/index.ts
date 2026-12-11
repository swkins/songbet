// 배당 수집 → odds_snapshots(승패) · odds_lines(핸디·언오버) — 바뀌었을 때만 한 줄 + odds_fetch_log (매 요청 결과).
// body: { league: 'NBA' | 'KBL' | 'WKBL' | 'CBA' | 'V리그 남자' | 'V리그 여자' }
// **피나클만** (2026-12-03 사용자 요청 — 백업 출처가 섞이면 헷갈림: Action Network·365Scores·Oddsportal·BetExplorer 안 받음).
//  guest.api.arcadia.pinnacle.com 리그 matchups + markets/straight (요청 2번), 주력 라인(isAlternate false)의 승패·핸디·언오버 + 배팅 한도(maxRiskStake → max_stake).
//  리그 id: NBA 487 · KBL 482 · WKBL 481 · V리그 남 4147 · 여 4146. 시작 전 경기만 (라이브 저장 안 함).
//  NBA 팀 = 홈팀 이름 마지막 단어, 국내 팀 = ALIAS (한쪽만 맞으면 같은 시각 그 팀 경기가 하나일 때 연결, 로그 pn~). 소노 = 'Goyang Skygunners'.
//  배구 = 'Regular' 묶음(승패·세트 핸디 = spread·세트 수 = total) + 'Points' 묶음 총득점(market 'pts_total').
//  v13 (2026-12-06): 경기 시작 24시간 전부터만 받음 (오픈 = 24시간 전, 사용자 결정).
//  v14 (2026-12-07): CBA (피나클 303 'China - CBA', 'China - NBL'은 2부라 안 씀).
//  v15 (2026-12-11): 두 팀 이름이 다 맞으면 시작 시각 6시간 차이까지 연결, 못 맞춘 로그에 피나클 시작 시각, CBA 'Shanxi Loongs'가 광저우로 잡히던 것 고침.
//  odds_lines open_line = 그 경기 처음 받은 피나클 기준점 (모의베팅 '이동' 계산용).
//  부르는 주기: public.run_collect_odds — 시작 24시간 안 경기 있으면 20~40분 랜덤 (supabase/cron_20_40.sql).
import { createClient } from 'npm:@supabase/supabase-js@2.45.0'

const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' }
const KST = 9 * 3600000
const kstDate = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10)
// 피나클 영어 팀 이름 → 일정(공식 사이트) 한글 팀 이름에 들어 있는 글자. 못 찾으면 로그에 unmatched로 남는다.
const ALIAS: Record<string, [RegExp, string][]> = {
  KBL: [[/thunders/i, '삼성'], [/sakers/i, 'LG'], [/knights/i, 'SK'], [/mobis|phoebus/i, '현대모비스'], [/sono|skygunners/i, '소노'], [/wonju|promy/i, 'DB'],
        [/kcc|egis/i, 'KCC'], [/kogas|pegasus/i, '가스공사'], [/suwon|\bkt\b|sonicboom/i, 'KT'], [/jungkwanjang|anyang|red boosters/i, '정관장']],
  WKBL: [[/s-birds|shinhan/i, '신한'], [/kb stars/i, 'KB'], [/hana/i, '하나'], [/woori/i, '우리'], [/samsung|blue minx/i, '삼성'], [/bnk/i, 'BNK']],
  'V리그 남자': [[/blue fangs|samsung/i, '삼성화재'], [/woori/i, '우리카드'], [/korean air|jumbos/i, '대한항공'], [/hyundai|skywalkers/i, '현대캐피탈'],
                [/\bkb\b|insurance/i, 'KB'], [/\bok\b|savings|financial/i, 'OK'], [/kepco|vixtorm/i, '한국전력']],
  'V리그 여자': [[/soop/i, 'SOOP'], [/hillstate|hyundai/i, '현대건설'], [/ibk|altos/i, 'IBK'], [/red sparks|jung ?kwan ?jang|jkj|daejeon/i, '정관장'],
                [/pink spiders|he?ungkuk/i, '흥국'], [/gs caltex|kixx/i, 'GS'], [/expressway|hi-?pass/i, '도로공사'], [/pepper/i, '페퍼']],
  // CBA: 일정 full = 365Scores 영어 이름이라 그 이름 조각으로 맞춤 (순서 중요 — 먼저 맞는 것)
  CBA: [[/liaoning|flying leopards/i, 'Liaoning'], [/golden bulls|chouzhou|jinhua/i, 'Golden Bulls'], [/guangsha|zhejiang lions|dongyang/i, 'Zhejiang Lions'],
        [/guangzhou|loong lions/i, 'Guangzhou'], [/guangdong|southern tigers/i, 'Guangdong'], [/royal|fighters|beikong|fly dragons/i, 'Royal Fighters'],
        [/beijing|ducks|shougang/i, 'Ducks'], [/shanghai|sharks/i, 'Shanghai'], [/shenzhen|marco/i, 'Shenzhen'], [/shanxi|brave dragons/i, 'Shanxi'],
        [/jiangsu|kentier/i, 'Jiangsu'], [/shandong|kirin|golden stars/i, 'Shandong'], [/qingdao|eagles/i, 'Qingdao'], [/fujian|sturgeons|xunxing/i, 'Fujian'],
        [/jilin|northeast tigers|jiutai/i, 'Jilin'], [/xinjiang|flying tigers/i, 'Xinjiang'], [/nanjing|monkey|tongxi/i, 'Nanjing'], [/tianjin/i, 'Tianjin'],
        [/sichuan|blue whales|jinqiang/i, 'Sichuan'], [/ningbo|rockets|tinko/i, 'Ningbo']],
}
const dec = (am: number) => +(am > 0 ? 1 + am / 100 : 1 + 100 / Math.abs(am)).toFixed(2)
const PIN_KEY = 'CmX2KcMrXuFmNg6YFbmTxE0y9CIrOi0R'   // collect-soccer와 같은 사이트 공개 키
const PIN_URL = 'https://guest.api.arcadia.pinnacle.com/0.1'
const PIN_LG: Record<string, number> = { NBA: 487, KBL: 482, WKBL: 481, 'V리그 남자': 4147, 'V리그 여자': 4146, CBA: 303 }
const PIN_H = { 'User-Agent': UA['User-Agent'], Accept: 'application/json', 'x-api-key': PIN_KEY, Referer: 'https://www.pinnacle.com/', Origin: 'https://www.pinnacle.com' }
const OPEN_MS = 24 * 3600000   // 배당은 경기 시작 24시간 전부터만 저장
const lastWord = (s: string) => (s ?? '').trim().split(/\s+/).pop()?.toLowerCase() ?? ''

interface Game { id: string; start: string; home: string; away: string; date: string }
interface Line { game: Game; market: 'spread' | 'total' | 'pts_total'; line: number; h: number; a: number; open: number | null; oh: number | null; oa: number | null; books: number; src?: string; stake?: number | null }
interface Odds { game: Game; home: number; away: number; openH?: number | null; openA?: number | null; tix?: number | null; books?: number; name: string; src?: string; stake?: number | null }

Deno.serve(async (req) => {
  let body: any = {}
  try { body = await req.json() } catch { /* 빈 body */ }
  const league: string = body.league
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const log = async (status: string, note: Record<string, unknown>) => { await db.from('odds_fetch_log').insert({ league, status, note }) ; return new Response(JSON.stringify({ league, status, ...note }), { headers: { 'Content-Type': 'application/json' } }) }
  if (!league || !PIN_LG[league]) return log('error', { message: 'unknown league' })

  // 오늘·내일 아직 시작 안 한 경기만 — 시작하면 배당 안 받음 (2026-12-03 사용자 요청)
  const today = kstDate(Date.now()), tomorrow = kstDate(Date.now() + 86400000)
  const { data: rows } = await db.from('game_schedules').select('game_date, games').eq('league', league).in('game_date', [today, tomorrow])
  const games: Game[] = (rows ?? []).flatMap((r: any) => (r.games ?? []).map((g: any) => ({ id: g.id, start: g.start, home: g.home?.full || g.home?.name, away: g.away?.full || g.away?.name, date: r.game_date })))
    .filter(g => Date.parse(g.start) > Date.now() && Date.parse(g.start) - Date.now() <= OPEN_MS)   // 시작 24시간 전부터만 (2026-12-06 사용자 결정 — 오픈 = 24시간 전)
  if (!games.length) return log('skipped', { message: '24시간 안 남은 경기 없음' })
  // 국내 피나클 — 다른 출처보다 먼저, 따로 저장 (2026-12-02 사용자 요청)
  let pinDom: Record<string, unknown> | null = null
  if (league !== 'NBA' && PIN_LG[league] && ALIAS[league]) {
    const kw = (n: string) => ALIAS[league].find(([re]) => re.test(n ?? ''))?.[1]
    const po: Odds[] = [], pl: Line[] = [], pu: string[] = []
    try {
      const mr = await fetch(`${PIN_URL}/leagues/${PIN_LG[league]}/matchups`, { headers: PIN_H })
      if (!mr.ok) pu.push(`pinnacle ${mr.status}`)
      else {
        const mus: any[] = await mr.json()
        const mks: any[] = mus.length ? await (await fetch(`${PIN_URL}/leagues/${PIN_LG[league]}/markets/straight`, { headers: PIN_H })).json() : []
        const stakeOf = (m: any) => { const l = (m?.limits ?? []).find((x: any) => x.type === 'maxRiskStake'); return l ? Number(l.amount) : null }
        const pr = (mk: any, d: string) => mk?.prices?.find((x: any) => x.designation === d)
        for (const m of mus) {
          if (m.special || m.isLive || m.participants?.length !== 2) continue
          const t = Date.parse(m.startTime); if (!(t > Date.now()) || t - Date.now() > OPEN_MS) continue
          const units = m.units ?? 'Regular'
          if (units !== 'Regular' && units !== 'Points') continue
          const nm = (a: string) => (m.participants.find((p: any) => p.alignment === a)?.name ?? '').replace(/\s*\(.*\)\s*$/, '')
          const hn = nm('home'), an = nm('away'), kh = kw(hn), ka = kw(an)
          const near = games.filter(x => Math.abs(Date.parse(x.start) - t) <= 40 * 60000)
          let g = kh && ka ? near.find(x => x.home?.includes(kh) && x.away?.includes(ka)) : undefined
          // 두 팀 이름이 다 맞으면 시각이 6시간 안이면 연결 (2026-12-11 — CBA 6경기가 피나클·365 시작 시각이 40분 넘게 달라 하루 종일 못 맞췄다)
          if (!g && kh && ka) g = games.find(x => Math.abs(Date.parse(x.start) - t) <= 6 * 3600000 && x.home?.includes(kh) && x.away?.includes(ka))
          // 한쪽 팀 이름만 맞아도 같은 시각 그 팀 경기가 하나뿐이면 연결 (2026-12-03 — 피나클이 이름을 바꿔도 끊기지 않게, 로그에 남김)
          if (!g && (kh || ka)) {
            const c = near.filter(x => (kh && x.home?.includes(kh)) || (ka && x.away?.includes(ka)))
            if (c.length === 1) { g = c[0]; pu.push(`pn~:${hn} - ${an}`) }
          }
          if (!g) { pu.push(`pn:${hn} - ${an} ${m.startTime}`); continue }
          const ms = mks.filter(x => x.matchupId === m.id && x.period === 0 && x.isAlternate === false && x.status !== 'closed')
          const ml = ms.find(x => x.type === 'moneyline'), sp = ms.find(x => x.type === 'spread'), tt = ms.find(x => x.type === 'total')
          if (units === 'Points') {
            const A = pr(tt, 'over'), B = pr(tt, 'under')
            if (A && B && A.points != null) pl.push({ game: g, market: 'pts_total', line: Number(A.points), h: dec(A.price), a: dec(B.price), open: null, oh: null, oa: null, books: 1, src: 'pinnacle', stake: stakeOf(tt) })
            continue
          }
          if (pr(ml, 'home') && pr(ml, 'away')) po.push({ game: g, home: dec(pr(ml, 'home').price), away: dec(pr(ml, 'away').price), books: 1, name: `${hn} - ${an}`, src: 'pinnacle', stake: stakeOf(ml) })
          for (const [market, mk, sa, sb] of [['spread', sp, 'home', 'away'], ['total', tt, 'over', 'under']] as const) {
            const A = pr(mk, sa), B = pr(mk, sb); if (!A || !B || A.points == null) continue
            pl.push({ game: g, market, line: Number(A.points), h: dec(A.price), a: dec(B.price), open: null, oh: null, oa: null, books: 1, src: 'pinnacle', stake: stakeOf(mk) })
          }
        }
      }
    } catch (e) { pu.push(`pinnacle ${String(e).slice(0, 60)}`) }
    const c = await saveOdds(po), lc = await saveLines(pl)
    pinDom = { odds: po.length, lines: pl.length, changed: c, lineChanged: lc, unmatched: pu }
  }
  if (league !== 'NBA') {
    const blk = ((pinDom?.unmatched as string[] | undefined) ?? []).some(x => /^pinnacle (403|429)/.test(x))
    return log(blk ? 'blocked' : pinDom && (pinDom.odds || pinDom.lines) ? 'ok' : 'skipped', { src: 'pinnacle', pinnacle: pinDom })
  }

  const found: Odds[] = []; const unmatched: string[] = []; const lines: Line[] = []
  try {
    if (league === 'NBA') {
      // 피나클 (기준) — 시작 전 경기만
      let pinNote: string | null = null
      try {
        const H = PIN_H
        const mr = await fetch(`${PIN_URL}/leagues/487/matchups`, { headers: H })
        if (!mr.ok) pinNote = `pinnacle ${mr.status}`
        else {
          const mus: any[] = await mr.json()
          const kr = await fetch(`${PIN_URL}/leagues/487/markets/straight`, { headers: H })
          const mks: any[] = kr.ok ? await kr.json() : []
          if (!kr.ok) pinNote = `pinnacle markets ${kr.status}`
          const stakeOf = (m: any) => { const l = (m?.limits ?? []).find((x: any) => x.type === 'maxRiskStake'); return l ? Number(l.amount) : null }
          let pm = 0
          for (const m of mus) {
            if (m.parentId || m.special || m.isLive || m.participants?.length !== 2) continue
            const t = Date.parse(m.startTime); if (!(t > Date.now()) || t - Date.now() > OPEN_MS) continue
            const ph = m.participants.find((p: any) => p.alignment === 'home'), pa = m.participants.find((p: any) => p.alignment === 'away'); if (!ph || !pa) continue
            const g = games.find(x => Math.abs(Date.parse(x.start) - t) < 30 * 60000 && lastWord(x.home) === lastWord(ph.name))
            if (!g) { unmatched.push(`pn:${pa.name} @ ${ph.name}`); continue }
            const ms = mks.filter(x => x.matchupId === m.id && x.period === 0 && x.isAlternate === false && x.status !== 'closed')
            const ml = ms.find(x => x.type === 'moneyline'), sp = ms.find(x => x.type === 'spread'), tt = ms.find(x => x.type === 'total')
            const pr = (mk: any, d: string) => mk?.prices?.find((x: any) => x.designation === d)
            const an = found.find(f => f.game.id === g.id)
            if (pr(ml, 'home') && pr(ml, 'away')) {
              const row: Odds = { game: g, home: dec(pr(ml, 'home').price), away: dec(pr(ml, 'away').price), openH: an?.openH ?? null, openA: an?.openA ?? null, tix: an?.tix ?? null,
                books: 1, name: `${pa.name} @ ${ph.name}`, src: 'pinnacle', stake: stakeOf(ml) }
              if (an) Object.assign(an, row); else found.push(row)
              pm++
            }
            for (const [market, mk, sa, sb] of [['spread', sp, 'home', 'away'], ['total', tt, 'over', 'under']] as const) {
              const A = pr(mk, sa), B = pr(mk, sb); if (!A || !B || A.points == null) continue
              const anl = lines.find(l => l.game.id === g.id && l.market === market)
              const row: Line = { game: g, market, line: Number(A.points), h: dec(A.price), a: dec(B.price), open: anl?.open ?? null, oh: anl?.oh ?? null, oa: anl?.oa ?? null,
                books: 1, src: 'pinnacle', stake: stakeOf(mk) }
              if (anl) Object.assign(anl, row); else lines.push(row)
            }
          }
          if (!pm) pinNote = pinNote ?? 'pinnacle 0경기'
        }
      } catch (e) { pinNote = `pinnacle ${String(e).slice(0, 60)}` }
      if (pinNote) unmatched.push(pinNote)
      // 시작한 경기(라이브)는 저장 안 함
      for (const arr of [found, lines] as any[][]) for (let i = arr.length - 1; i >= 0; i--) if (!(Date.parse(arr[i].game.start) > Date.now())) arr.splice(i, 1)
    }
  } catch (e) { return log('error', { message: String(e) }) }

  // 바뀐 것만 저장
  const changed = await saveOdds(found)
  const lineChanged = await saveLines(lines)
  async function saveOdds(list: Odds[]) {
  let changed = 0
  for (const o of list) {
    const src = o.src ?? 'pinnacle'
    // 같은 출처 마지막 값과 비교 (출처가 섞여도 오르내림이 생기지 않게)
    const { data: prev } = await db.from('odds_snapshots').select('home_odds, away_odds, max_stake').eq('game_id', o.game.id).eq('source', src).order('fetched_at', { ascending: false }).limit(1)
    const p = prev?.[0]
    if (p && Number(p.home_odds) === o.home && Number(p.away_odds) === o.away && (o.stake == null || Number(p.max_stake) === o.stake)) continue
    const { error } = await db.from('odds_snapshots').insert({ league, game_date: o.game.date, game_id: o.game.id, source: src,
      home_odds: o.home, away_odds: o.away, open_home: o.openH ?? null, open_away: o.openA ?? null, home_tickets: o.tix ?? null, books: o.books ?? null, match_name: o.name, max_stake: o.stake ?? null })
    if (!error) changed++
  }
  return changed
  }
  // 기준점: 라인이나 배당이 바뀐 것만 (변경 히스토리)
  async function saveLines(list: Line[]) {
  let lineChanged = 0
  for (const l of list) {
    const lsrc = l.src ?? 'pinnacle'
    const { data: prev } = await db.from('odds_lines').select('line, home_odds, away_odds, max_stake').eq('game_id', l.game.id).eq('market', l.market).eq('source', lsrc).order('fetched_at', { ascending: false }).limit(1)
    const p = prev?.[0]
    // 오픈 = 그 경기 처음 받은 기준점 (피나클은 오픈 값을 따로 안 줌)
    if (l.open == null) {
      const { data: f } = await db.from('odds_lines').select('line, home_odds, away_odds').eq('game_id', l.game.id).eq('market', l.market).eq('source', lsrc).order('fetched_at').limit(1)
      const f0 = f?.[0]; if (f0) { l.open = Number(f0.line); l.oh = Number(f0.home_odds); l.oa = Number(f0.away_odds) } else { l.open = l.line; l.oh = l.h; l.oa = l.a }
    }
    if (p && Number(p.line) === l.line && Number(p.home_odds) === l.h && Number(p.away_odds) === l.a && (l.stake == null || Number(p.max_stake) === l.stake)) continue
    const { error } = await db.from('odds_lines').insert({ league, game_date: l.game.date, game_id: l.game.id, market: l.market, line: l.line, home_odds: l.h, away_odds: l.a,
      open_line: l.open, open_home: l.oh, open_away: l.oa, books: l.books, source: lsrc, max_stake: l.stake ?? null })
    if (!error) lineChanged++
  }
  return lineChanged
  }
  // 보관: 경기 7일 지난 배당, 7일 지난 로그
  await db.from('odds_snapshots').delete().lt('game_date', kstDate(Date.now() - 7 * 86400000))
  await db.from('odds_fetch_log').delete().lt('fetched_at', new Date(Date.now() - 7 * 86400000).toISOString())
  const blk = unmatched.some(x => /^pinnacle (markets )?(403|429)/.test(x))
  return log(blk ? 'blocked' : 'ok', { src: 'pinnacle', games: games.length, matched: found.length, changed, lines: lines.length, lineChanged, unmatched })
})
