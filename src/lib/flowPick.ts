// 배당 흐름 추천 (2026-11-28 사용자 요청 — NBA·축구는 배당 흐름만으로 추천, 국내 리그는 뉴스·오버롤로 직접 분석)
// 모델·결장·뉴스는 안 씀. 시장(피나클·미국 북)이 이미 다 반영한다고 보고, 돈이 어디로 움직였는지만 본다.
import type { OddsLine, OddsSnap } from './odds'
import { nbaArenaKm } from './fatigue'

// ─── NBA 배당 흐름 (2026-12-02 사용자 룰) ───────────────────────────────
// 기본 = 오픈(처음 받은 기록) 대비 지금 떨어진 쪽 — 돈이 몰린 쪽 (2026-12-07 사용자 요청: 오픈 대비가 가장 중요).
// 우선순위: 1 라인 변경 → 2 같은 라인 배당 하락 → 3 일반승 배당 하락 → 4 라인 미세(1점 미만) → 5 배당 미세(오픈 대비 NEAR_P+)
// → 오픈과 거의 같으면 오픈 대비 아주 작은 움직임 → 6 황금 플핸 → 롤링 홈 (최근 한 번 움직인 것은 안 봄 — 2026-12-15 사용자 요청).
// 단 역배 쪽 최근 연속 흐름(라인·핸디 배당·일반승 중 2번+ 연속, 정배 쪽 연속은 무시)이 있으면 그게 최우선 — 반대면 뒤집음 (2026-12-13 사용자 요청). 한 번만 바뀐 건 오픈 대비 그대로.
// 최근 연속 흐름(라인·핸디 배당·일반승 중 연속이 가장 긴 것): 같은 쪽 2번 ★+1·3번+ ★+2, 반대 2번 ★−1·3번+ 최근 흐름 쪽으로 뒤집음.
// 왔다갔다하면 지켜보기 −★. 추천도 ★5~★1, 신호 없으면 롤링 홈.
// 시작 배당: 오픈(Action Network book 30)은 며칠 전 대략 잡은 값일 수 있어, 우리가 처음 받은 기준점이 오픈과 다르면 그걸 '실제 시작'으로 본다.
// 과거 근거(오픈→마감, 손익분기 52.4%): 역배 쪽 2.5점+ 55~57% (2011-22·2025-26 둘 다) · 정배 쪽 2.5점+ 49~51% (신호 없음) · 1.5~2점 엇갈림.
// 2·3·4순위와 연속/되돌림 가중은 검증 전 (지난 시즌 중간 배당 자료 없음 — 이번 시즌 기록이 쌓이면 확인).
export type Stars = 0 | 1 | 2 | 3 | 4 | 5
export const LINE_MIN = 1          // 점 — 1순위 라인 변경
export const SAME_MIN = 1.5        // %p — 2순위 같은 라인 배당 하락 (마진 뺀 확률)
export const ML_MIN = 2            // %p — 3순위 일반승 배당 하락
export const ML_STRONG = 4.5       // %p — 일반승 크게
export const STREAK_N = 3          // 연속 횟수 — 이 이상이면 +★
export const MICRO_P = 0.25       // %p — 피나클 한 칸 정도 (이보다 작으면 안 움직인 것)
export const NEAR_P = 1           // %p — 오픈 대비 배당 변화가 이보다 작으면 '오픈과 거의 같음' → 그때만 최근 흐름 (2026-12-07 사용자 요청)
export const CLASH_P = 2           // %p — 아래 순위가 반대로 이만큼 움직이면 엇갈림
// 황금 플핸 구간 (룰북 NBA 플핸, 플핸 배당 1.90 이상) — 2026-12-04 사용자 요청으로 강화: 각 구간 ★+1,
// 흐름 추천이 역배 플핸 황금 구간에 걸리면 ★+1, 작은 플핸(+4.5 이하 — 시카고 +3.5 실패)은 ★−1
export const GOLD = [
  { tier: 'S', lo: 6.5, hi: 9.5, stars: 3 as Stars },
  { tier: 'A', lo: 10.5, hi: 12.5, stars: 2 as Stars },
  { tier: 'B', lo: 5.5, hi: 5.5, stars: 2 as Stars },
  { tier: 'B', lo: 13.5, hi: 14.5, stars: 2 as Stars },
]
export const SMALL_PLUS = 4.5      // 이 이하 플핸은 약함
// 최근 구간(마지막 라인 변경 이후, 길어도 RECENT_H시간) 흐름은 표시·참고용. REV_WARN%p+ 반대면 메모만.
// (2026-12-04엔 최근 반대 REV_FLIP%p+면 뒤집었지만 2026-12-07 사용자 요청으로 오픈 대비 우선 — REV_FLIP은 안 씀)
export const RECENT_H = 6
export const REV_FLIP = 1.5
export const REV_WARN = 0.75
// 정수 기준점(−4·+4)은 적특 — 추천은 늘 0.5 붙은 기준점: 마핸 −4 → −3.5, 플핸 +4 → +4.5
export const halfLine = (x: number) => (Number.isInteger(x) ? x + 0.5 : x)
const prob = (h: number, a: number) => (1 / h) / (1 / h + 1 / a)
const clampS = (n: number) => Math.max(0, Math.min(5, n)) as Stars
const r1 = (x: number) => Math.round(x * 10) / 10

// 움직임 흐름: 값 목록(+ = 홈 쪽)에서 마지막 연속 횟수와 되돌림
interface Path { streak: number; flips: number; choppy: boolean }
function pathOf(steps: number[], side: 1 | -1): Path {
  const d = steps.filter(x => x !== 0)
  let streak = 0
  for (let i = d.length - 1; i >= 0; i--) { if (Math.sign(d[i]) === side) streak++; else break }
  let flips = 0
  for (let i = 1; i < d.length; i++) if (Math.sign(d[i]) !== Math.sign(d[i - 1])) flips++
  // 왔다갔다: 방향이 2번 이상 바뀌었고 마지막 움직임이 추천 쪽이 아니거나, 최근 4번 안에서 바뀜이 2번 이상
  const last4 = d.slice(-4); let f4 = 0
  for (let i = 1; i < last4.length; i++) if (Math.sign(last4[i]) !== Math.sign(last4[i - 1])) f4++
  return { streak, flips, choppy: flips >= 2 && (streak === 0 || f4 >= 2) }
}

// 최근 연속 흐름: 마지막으로 같은 쪽으로 이어진 움직임 (2026-12-04 사용자 요청 — 처음 대비 거의 그대로여도
// 1.25 → 1.30 → … → 1.25처럼 오갔으면 최근에 내렸는지 올랐는지로 판단, 최근 연속 흐름이 제일 중요)
export interface Run { dir: 1 | -1 | 0; n: number; sum: number }   // dir + = 홈 쪽, sum = 그 연속 구간 합(확률 %p 또는 점)
function lastRun(steps: number[], scale = 1): Run {
  const d = steps.filter(x => x !== 0)
  if (!d.length) return { dir: 0, n: 0, sum: 0 }
  const dir = Math.sign(d[d.length - 1]) as 1 | -1
  let n = 0, sum = 0
  for (let i = d.length - 1; i >= 0 && Math.sign(d[i]) === dir; i--) { n++; sum += d[i] }
  return { dir, n, sum: r1(sum * scale) }
}

export interface MlFlow {
  source: string; openH: number; openA: number; nowH: number; nowA: number
  dHome: number                    // 홈 승률 변화 %p (+ = 홈으로 돈)
  side: 'home' | 'away' | null; pp: number
  streak: number; choppy: boolean
  run: Run                          // 최근 연속 흐름
}
export function mlFlow(odds: OddsSnap[] | undefined, start?: string): MlFlow | null {
  const cut = start ? Date.parse(start) : Infinity   // 시작 뒤(라이브) 기록은 뺌
  const rows0 = (odds ?? []).filter(r => r.home_odds && r.away_odds && Date.parse(r.fetched_at) < cut)
  if (!rows0.length) return null
  const source = rows0[rows0.length - 1].source
  const rows = rows0.filter(r => r.source === source)
  const first = rows[0], last = rows[rows.length - 1]
  // 피나클은 오픈 값을 따로 안 씀 (2026-12-02 사용자 요청) — 첫 기록이 시작점
  const pin = source === 'pinnacle'
  const openH = Number(pin ? first.home_odds : (last.open_home ?? first.open_home ?? first.home_odds)), openA = Number(pin ? first.away_odds : (last.open_away ?? first.open_away ?? first.away_odds))
  const nowH = Number(last.home_odds), nowA = Number(last.away_odds)
  if (!openH || !openA) return null
  const ps = [prob(openH, openA), ...rows.map(r => prob(Number(r.home_odds), Number(r.away_odds)))]
  const dHome = r1((ps[ps.length - 1] - ps[0]) * 100)
  const side = dHome > 0 ? 'home' : dHome < 0 ? 'away' : null
  const steps = ps.slice(1).map((p, i) => (Math.abs(p - ps[i]) < 0.002 ? 0 : p - ps[i]))
  const pa = side ? pathOf(steps, side === 'home' ? 1 : -1) : { streak: 0, choppy: false }
  return { source, openH, openA, nowH, nowA, dHome, side, pp: Math.abs(dHome), streak: pa.streak, choppy: pa.choppy, run: lastRun(steps, 100) }
}

export interface NbaFlow {
  open: number | null; start: number | null; now: number | null; move: number   // 홈 기준점, move = now − start
  openMove: number                                   // now − open (오픈 기준)
  side: 'home' | 'away'
  level: 1 | 2 | 3 | 4 | 5 | 6 | 0                   // 어느 순위로 정했나 (0 = 신호 없음 롤링)
  toward: 'fav' | 'dog' | null
  stars: Stars
  verdict: string; why: string
  notes: string[]                                    // 연속·되돌림·엇갈림 등
  sideLineOpen: number | null; sideLineNow: number | null
  betLine: number | null                             // 실제 추천 기준점 (정수면 0.5 붙임 — 적특 없음)
  recent: { from: string; hc: number | null; ml: number | null } | null   // 최근 구간 확률 변화 (+ = 홈으로)
  flipped: boolean
  changes: number
  same: { line: number; dHome: number; streak: number; choppy: boolean; run: Run } | null   // 같은 라인 배당 흐름 (+ = 홈으로)
  ml: MlFlow | null; clash: boolean; watch: boolean
  gold: { tier: string; line: number } | null
  stake: { first: number; now: number } | null      // 피나클 핸디 배팅 한도 (첫 기록 → 지금)
}

export function nbaFlow(lines: OddsLine[] | undefined, odds?: OddsSnap[], startAt?: string): NbaFlow | null {
  const cut = startAt ? Date.parse(startAt) : Infinity   // 수집기가 시작 후 3시간까지 받아서 라이브 라인이 섞임 — 시작 전 기록만
  const sp = (lines ?? []).filter(l => l.market === 'spread' && Date.parse(l.fetched_at) < cut)
  const ml = mlFlow(odds, startAt)
  if (!sp.length && !ml) return null
  const first = sp[0], last = sp[sp.length - 1]
  const pin = first?.source === 'pinnacle'
  const open = sp.length ? (pin ? first.line : (first.open_line ?? last.open_line ?? first.line)) : null
  const start = sp.length ? first.line : null
  const now = sp.length ? last.line : null
  const move = start != null && now != null ? r1(now - start) : 0
  const openMove = open != null && now != null ? r1(now - open) : 0
  const changes = sp.reduce((n, r, i) => n + (i && r.line !== sp[i - 1].line ? 1 : 0), 0)
  const notes: string[] = []
  if (open != null && start != null && open !== start) notes.push(`오픈 ${fmt(open)} → 실제 시작 ${fmt(start)} (오픈은 미리 잡은 값으로 보고 실제 시작 기준)`)
  // 기준점 이동: 실제 시작 기준, 그게 작으면 오픈 기준도 봄
  const useOpen = Math.abs(move) < LINE_MIN && Math.abs(openMove) >= 1.5
  const lm = useOpen ? openMove : move
  const lineSide: 'home' | 'away' | null = lm < 0 ? 'home' : lm > 0 ? 'away' : null
  const fav: 'home' | 'away' | null = open != null && open !== 0 ? (open < 0 ? 'home' : 'away') : ml ? (ml.openH < ml.openA ? 'home' : ml.openH > ml.openA ? 'away' : null) : null
  // 라인 걸음 (+ = 홈 쪽 = 홈 기준점이 내려감)
  // 한 번만 찍히고 바로 이전 값으로 돌아간 라인은 잡음으로 뺌 (주력 라인 고르기에서 0.5씩 튀는 것)
  const lv: number[] = []
  sp.forEach((r, i) => {
    const prev = lv[lv.length - 1], next = sp[i + 1]?.line
    if (prev != null && r.line === prev) return
    if (prev != null && next != null && next === prev && sp.slice(i + 1).length > 0 && sp.filter(x => x.line === r.line).length === 1) return
    lv.push(r.line)
  })
  const lsteps = lv.slice(1).map((v, i) => -(v - lv[i]))
  // 같은 라인(지금 기준점) 배당 흐름
  let same: NbaFlow['same'] = null
  if (now != null) {
    let k = sp.length - 1
    while (k > 0 && sp[k - 1].line === now) k--
    const seg = sp.slice(k).filter(r => r.home_odds && r.away_odds)
    if (seg.length >= 2) {
      const ps = seg.map(r => prob(Number(r.home_odds), Number(r.away_odds)))
      const dHome = r1((ps[ps.length - 1] - ps[0]) * 100)
      const steps = ps.slice(1).map((p, i) => (Math.abs(p - ps[i]) < 0.002 ? 0 : p - ps[i]))
      const pa = dHome ? pathOf(steps, dHome > 0 ? 1 : -1) : { streak: 0, choppy: false }
      same = { line: now, dHome, streak: pa.streak, choppy: pa.choppy, run: lastRun(steps, 100) }
    }
  }
  const sameSide = same && Math.abs(same.dHome) >= SAME_MIN ? (same.dHome > 0 ? 'home' : 'away') : null
  const mlSide = ml?.side && ml.pp >= ML_MIN ? ml.side : null
  const sideTxt = (s: 'home' | 'away') => (s === 'home' ? '홈' : '원정')
  const dirSide = (d: number): 'home' | 'away' | null => (d > 0 ? 'home' : d < 0 ? 'away' : null)
  // 배당 미세 신호 (같은 라인 배당·일반승, 2·3순위 기준 미만) — 오픈 대비 지금이 기본 (2026-12-07 사용자 요청:
  // 오픈보다 떨어져 있으면 떨어진 쪽, 최근 흐름은 반대로 돌아와 오픈과 거의 같을 때(NEAR_P 미만)만 본다)
  type Mic = { name: string; side: 'home' | 'away'; pp: number; streak: number; run: Run; net: number }
  const micOf = (name: string, net: number, streak: number, run: Run): Mic | null =>
    Math.abs(net) >= NEAR_P ? { name, side: dirSide(net)!, pp: Math.abs(net), streak, run, net } : null
  const mics = [same ? micOf('핸디 배당', same.dHome, same.streak, same.run) : null, ml ? micOf('일반승', ml.dHome, ml.streak, ml.run) : null].filter((x): x is Mic => !!x)
  const micBest = mics.length ? mics.reduce((a, b) => (b.pp > a.pp ? b : a)) : null
  const microAgree = mics.length === 2 && mics[0].side === mics[1].side
  const microClash = mics.length === 2 && !microAgree
  // 라인·배당 최근 연속 흐름 (마지막으로 같은 쪽으로 이어진 움직임)
  const lineRun = lastRun(lsteps)

  // 최근 구간 흐름 (+ = 홈으로) — 표시·참고용
  const mlRows = ml ? (odds ?? []).filter(r => r.home_odds && r.away_odds && r.source === ml.source && Date.parse(r.fetched_at) < cut) : []
  const lastT = Math.max(...[...sp, ...mlRows].map(r => Date.parse(r.fetched_at)))
  let seg: OddsLine[] = []
  if (now != null) { let k = sp.length - 1; while (k > 0 && sp[k - 1].line === now) k--; seg = sp.slice(k) }
  const changeT = changes && seg.length ? Date.parse(seg[0].fetched_at) : -Infinity
  const fromT = Math.max(changeT, lastT - RECENT_H * 3600e3)
  const winOf = (rows: { fetched_at: string; home_odds: number | null; away_odds: number | null }[]) => {
    const v = rows.filter(r => r.home_odds && r.away_odds)
    if (!v.length) return null
    let base = v[0]
    for (const r of v) { if (Date.parse(r.fetched_at) <= fromT) base = r; else break }
    const inW = v.filter(r => Date.parse(r.fetched_at) > fromT)
    if (!inW.length) return null
    const ps = [base, ...inW].map(r => prob(Number(r.home_odds), Number(r.away_odds)))
    const steps = ps.slice(1).map((p, i) => (Math.abs(p - ps[i]) < 0.002 ? 0 : p - ps[i]))
    return { d: r1((ps[ps.length - 1] - ps[0]) * 100), run: lastRun(steps, 100) }
  }
  const recHc = winOf(seg as never), recMl = winOf(mlRows as never)
  const recent: NbaFlow['recent'] = recHc || recMl ? { from: new Date(fromT).toISOString(), hc: recHc?.d ?? null, ml: recMl?.d ?? null } : null
  let flipped = false

  let side: 'home' | 'away' = 'home', level: NbaFlow['level'] = 0, stars = 0, verdict = '', why = ''
  let clash = false, watch = false
  let gold: NbaFlow['gold'] = null
  const lower: { name: string; side: 'home' | 'away' | null; pp: number }[] = []
  if (lineSide && Math.abs(lm) >= LINE_MIN) {
    // 1순위 라인 변경 (오픈 대비)
    level = 1; side = lineSide
    const m = Math.abs(lm)
    stars = m >= 2 ? 4 : 3
    const pa = pathOf(lsteps, side === 'home' ? 1 : -1)
    verdict = `1순위 라인 변경 ${m}점`
    why = `기준점 ${sideTxt(side)} 쪽으로 ${m}점${useOpen ? ' (오픈 기준)' : ''}`
    if (useOpen) { stars--; notes.push('실제 시작 이후엔 거의 안 움직임 — 오픈 기준이라 ★−1') }
    if (pa.choppy) { stars--; watch = true; notes.push(`라인이 왔다갔다 (방향 ${pa.flips}번 바뀜) → 지켜보기 ★−1`) }
    const toward = fav ? (fav === side ? 'fav' : 'dog') : null
    if (toward === 'dog' && m >= 2.5) notes.push('역배 쪽 2.5점+ — 과거 두 기간 모두 55~57%')
    lower.push({ name: '같은 라인 배당', side: sameSide, pp: Math.abs(same?.dHome ?? 0) }, { name: '일반승', side: mlSide, pp: ml?.pp ?? 0 })
  } else if (sameSide && same) {
    // 2순위 같은 라인 배당 하락 (그 기준점 첫 기록 대비)
    level = 2; side = sameSide
    stars = Math.abs(same.dHome) >= 3 ? 3 : 2
    verdict = '2순위 같은 라인 배당 하락'
    why = `기준점 ${fmt(same.line)} 그대로인데 ${sideTxt(side)} 쪽 배당 하락 (확률 +${Math.abs(same.dHome)}%p)`
    if (same.choppy) { stars--; watch = true; notes.push('배당이 왔다갔다 → 지켜보기 ★−1') }
    lower.push({ name: '일반승', side: mlSide, pp: ml?.pp ?? 0 })
  } else if (mlSide && ml) {
    // 3순위 일반승 배당 하락 (오픈 대비)
    level = 3; side = mlSide
    stars = ml.pp >= ML_STRONG ? 2 : 1
    verdict = '3순위 일반승 배당 하락'
    why = `기준점·핸디 배당 그대로인데 일반승 ${sideTxt(side)} 쪽 확률 +${ml.pp}%p`
    if (ml.choppy) { stars--; watch = true; notes.push('일반승이 왔다갔다 → 지켜보기 ★−1') }
  } else if (lineSide) {
    // 4순위 라인 미세 신호 (오픈 대비 1점 미만 — 움직여 있는 쪽)
    level = 4; side = lineSide; stars = 1
    verdict = '4순위 라인 미세 신호'
    why = `기준점 오픈 대비 ${sideTxt(side)} 쪽으로 ${Math.abs(lm)}점 (1점 미만 — 미세)`
    if (mics.length && mics.every(m => m.side === side)) { stars++; notes.push('배당도 오픈 대비 같은 쪽 → ★+1') }
    else if (mics.some(m => m.side !== side)) notes.push('배당은 오픈 대비 반대로 조금 — 라인 우선')
  } else if (micBest) {
    // 5순위 배당 미세 신호 (오픈 대비 NEAR_P 이상, 2·3순위 기준 미만)
    level = 5; side = micBest.side; stars = 1
    verdict = '5순위 배당 미세 신호'
    why = `기준점 그대로 · ${mics.map(m => `${m.name} 오픈 대비 ${sideTxt(m.side)} 쪽 +${m.pp}%p`).join(' · ')}`
    if (microAgree) { stars++; notes.push('핸디 배당·일반승 둘 다 같은 쪽 → ★+1') }
    else if (microClash) notes.push(`핸디 배당과 일반승이 반대 — 오픈 대비 더 크게 움직인 쪽(${micBest.name})`)
  } else {
    // 오픈과 거의 같음 (라인 그대로·배당 NEAR_P 미만) — 오픈 대비 조금이라도 움직인 쪽(0.1%p+) → 황금 플핸 → 롤링 홈.
    // 최근 한 번 움직인 것은 안 봄 — 최근 흐름은 아래 '역배 쪽 2번+ 연속'만 (2026-12-15 사용자 요청)
    const nets = [same ? { name: '핸디 배당', net: same.dHome } : null, ml ? { name: '일반승', net: ml.dHome } : null]
      .filter((x): x is { name: string; net: number } => !!x && x.net !== 0)   // 아주 작아도 움직임은 움직임 — 롤링 홈보다 먼저 (2026-12-16 사용자 요청)
    if (nets.length) {
      const nb = nets.reduce((a, b) => (Math.abs(b.net) > Math.abs(a.net) ? b : a))
      level = 5; side = dirSide(nb.net)!; stars = 1
      verdict = '5순위 배당 미세 신호'
      why = `기준점 그대로 · ${nb.name} 오픈 대비 ${sideTxt(side)} 쪽 +${Math.abs(nb.net)}%p (아주 작음)`
    } else {
      // 6순위 황금 플핸 구간 (변동 없음)
      const L = now ?? open
      const dogSide: 'home' | 'away' | null = L != null && L !== 0 ? (L > 0 ? 'home' : 'away') : null
      const g = L != null ? GOLD.find(z => Math.abs(L) >= z.lo && Math.abs(L) <= z.hi) : undefined
      if (dogSide && g && L != null) {
        level = 6; side = dogSide; stars = g.stars; gold = { tier: g.tier, line: Math.abs(L) }
        verdict = `6순위 황금 플핸 ${g.tier}구간`
        why = `배당 변동 없음 · 역배 ${sideTxt(side)} +${Math.abs(L)} — 룰북 플핸 ${g.tier}구간, 플핸 배당 1.90 이상일 때만`
      } else {
        side = 'home'; stars = 0
        verdict = '롤링 — 홈'
        why = `배당 변동 없음${L != null ? ` · 기준점 ${fmt(L)}는 황금 플핸 구간 밖` : ''} — 홈 위주`
      }
    }
  }
  // 최근 연속 흐름 = 최우선 (2026-12-13 사용자 요청 — 연속 흐름이 중요, 한 번만 바뀐 건 오픈 대비 그대로):
  // 라인(0.5점+)·핸디 배당·일반승(0.5%p+) 중 연속 횟수가 가장 긴 것이 2번+면 그 방향을 따른다 —
  // 같은 쪽 2번 ★+1·3번+ ★+2 / 반대면 정배·역배·크기 상관없이 최근 흐름 쪽으로 뒤집음 (★2, 합 2%p+·라인 1점+ ★3, 3번+ ★+1).
  // 황금 플핸·롤링 홈(신호 없음)에도 적용.
  if (!flipped) {
    type Rn = { name: string; side: 'home' | 'away'; n: number; sum: number; unit: string; big: boolean }
    const rns: Rn[] = []
    if (lineRun.dir && Math.abs(lineRun.sum) >= 0.5) rns.push({ name: '라인', side: dirSide(lineRun.dir)!, n: lineRun.n, sum: Math.abs(lineRun.sum), unit: '점', big: Math.abs(lineRun.sum) >= 1 })
    for (const [name, run] of [['핸디 배당', same?.run], ['일반승', ml?.run]] as const)
      if (run?.dir && Math.abs(run.sum) >= 0.5) rns.push({ name, side: dirSide(run.dir)!, n: run.n, sum: Math.abs(run.sum), unit: '%p', big: Math.abs(run.sum) >= 2 })
    // 정배 쪽 연속 흐름은 무시 — 역배 쪽 연속만 최우선 (2026-12-13 사용자 요청: 정배는 대중 돈이 몰릴 수 있다)
    { const keep = rns.filter(r => !fav || r.side !== fav); rns.length = 0; rns.push(...keep) }
    const best = rns.length ? rns.reduce((x, y) => (y.n > x.n || (y.n === x.n && y.name === '라인' && x.name !== '라인') || (y.n === x.n && y.unit === x.unit && y.sum > x.sum) ? y : x)) : null
    const txt = (r: Rn) => `${r.name} 최근 ${sideTxt(r.side)} 쪽 ${r.n}번 연속 (${r.sum}${r.unit})`
    if (best && best.n >= 2) {
      if (best.side === side) {
        const add = best.n >= STREAK_N ? 2 : 1
        stars += add; notes.push(`${txt(best)} → ★+${add}`)
      } else {
        const old = { side, verdict, stars }
        flipped = true
        side = best.side
        stars = (best.big ? 3 : 2) + (best.n >= STREAK_N ? 1 : 0)
        if (level === 0 || level === 6) level = 5
        notes.unshift(`처음 판단: ${sideTxt(old.side)} ${old.verdict} ★${clampS(old.stars)} (오픈 대비)`)
        notes.push(`${txt(best)} → 최근 연속 흐름 우선이라 그쪽으로${best.big ? ' · 크게 움직여 ★3' : ''}${best.n >= STREAK_N ? ' · 3번+ 연속 ★+1' : ''}`)
        verdict = `최근 ${best.n}번 연속 반대 → 뒤집기 (${old.verdict.replace(/^\d순위 /, '')} 반대)`
        why = `오픈 대비는 ${sideTxt(old.side)} 쪽이지만 ${txt(best)}`
        lower.length = 0; watch = false
      }
    }
  }
  // 5순위 미세 신호가 정배 쪽이면 역배 플핸 (2026-12-20 사용자 요청 — 모의 flow_pick 5순위 정배 쪽 40건 38% −28.0% vs 역배 쪽 36건 50% −4.3%)
  if (level === 5 && !flipped && fav && side === fav) {
    notes.unshift(`처음 판단: ${sideTxt(side)} 5순위 배당 미세 신호 (정배 쪽)`)
    notes.push('미세 신호가 정배 쪽 — 모의베팅 40건 38% → 역배 플핸으로')
    side = fav === 'home' ? 'away' : 'home'; stars = 1
    verdict = '5순위 미세 신호 정배 쪽 → 역배 플핸'
    lower.length = 0
  }
  if (level >= 1 && level <= 5 && recent) {
    const sg = side === 'home' ? 1 : -1
    const opp = r1([recHc, recMl].reduce((a, w) => a - (w ? sg * w.d : 0), 0))
    const since = changes && Date.parse(seg[0]?.fetched_at ?? '') === fromT ? '마지막 라인 변경 이후' : `최근 ${RECENT_H}시간`
    if (opp >= REV_WARN) notes.push(`${since} 반대 쪽으로 ${opp}%p (참고)`)
    else if (opp <= -REV_WARN) notes.push(`${since}도 같은 쪽 (+${-opp}%p) — 최근 흐름 일치`)
  }
  // 아래 순위 신호가 반대면 엇갈림
  for (const x of lower) {
    if (x.side && x.side !== side && x.pp >= CLASH_P) { clash = true; stars--; notes.push(`${x.name}은 반대(${sideTxt(x.side)} 쪽 +${x.pp}%p) → 엇갈림 ★−1`) }
    else if (x.side === side) notes.push(`${x.name}도 같은 쪽 (+${x.pp}%p)`)
  }
  const toward: 'fav' | 'dog' | null = fav ? (fav === side ? 'fav' : 'dog') : null
  // 정배 쪽 흐름은 약함 (2026-12-07 사용자 요청 — 모의베팅 라인 1점+ 따라가기: 역배 쪽 66% vs 정배 쪽 52%, 과거 정배 쪽 2.5점+ 49~51%)
  if (level >= 1 && level <= 5 && toward === 'fav') { stars--; notes.push('정배 쪽 흐름 — 역배 쪽보다 약함 (모의베팅 52% vs 66%) → ★−1') }
  const sideLineOpen = (start ?? open) == null ? null : side === 'home' ? (start ?? open)! : -(start ?? open)!
  const sideLineNow = now == null ? null : side === 'home' ? now : -now
  const betLine = sideLineNow == null ? null : halfLine(sideLineNow)
  if (betLine != null && sideLineNow != null && betLine !== sideLineNow) notes.push(`기준점 ${fmt(sideLineNow)}는 정수(적특 가능) → ${fmt(betLine)}로 추천`)
  // 황금 구간 강화: 흐름 추천(1~5순위)이 플핸이면 구간에 따라 ★±1
  if (level && level < 6 && betLine != null && betLine > 0) {
    const g = GOLD.find(z => betLine >= z.lo && betLine <= z.hi)
    if (g) { stars++; gold = { tier: g.tier, line: betLine }; notes.push(`플핸 +${betLine}는 황금 ${g.tier}구간 → ★+1`) }
    else if (betLine <= SMALL_PLUS) { stars--; notes.push(`작은 플핸 +${betLine}는 약함 (황금 구간 밖) → ★−1`) }
  }
  if (level && level < 6) stars = Math.max(1, stars)   // 신호가 있으면 최소 ★1 (롤링용)
  if (watch) verdict += ' · 지켜보기'
  if (clash) verdict += ' · 엇갈림 주의'
  const st = sp.filter(r => r.max_stake != null)
  const stake = st.length ? { first: Number(st[0].max_stake), now: Number(st[st.length - 1].max_stake) } : null
  return { stake, open, start, now, move, openMove, side, level, toward, stars: clampS(stars), verdict, why, notes, sideLineOpen, sideLineNow, betLine, recent, flipped, changes, same, ml, clash, watch, gold }
}
const fmt = (l: number) => (l > 0 ? `+${l}` : `${l}`)

// ─── V리그 배당 흐름 (2026-12-03 사용자 요청 — 배당 위주 분석, 초안·검증 전) ─────────────
// 피나클(경기 당일 올라옴) 기준, 돈이 들어온 쪽(배당이 떨어진 쪽)을 따라간다.
// 우선순위: 1 세트 핸디 기준점 변경(-1.5 → -2.5·정배가 바뀜) ★4 → 2 승패 배당 하락(마진 뺀 확률 2%p+ ★2·4%p+ ★3)
//  → 3 세트 핸디 같은 기준점 배당 하락(2%p+ ★1·4%p+ ★2) → 4 변동 없음 = 롤링 정배.
// 승패와 세트 핸디가 같은 쪽이면 ★+1, 반대로 2%p+면 엇갈림 ★−1, 같은 쪽 3번+ 연속 하락 ★+1, 왔다갔다 ★−1.
// 세트 수 언오버(5순위, 따로 한 줄): 오버/언더 배당 확률 2%p+ ★1·4%p+ ★2, 총득점 기준점 1점+ 이동은 참고.
// 옵션(적특 없음): 정배 쪽 = 정배 승(배당 1.30 미만이면 -1.5), 역배 쪽 = 역배 +1.5(피나클 역배 +2 이상이면 +2.5),
// 세트 수 정수 기준점은 오버 −0.5·언더 +0.5 (4세트 → 3.5 오버 / 4.5 언더).
export const VB_ML = [2, 4]        // %p — 승패 ★2 / ★3
export const VB_HC = [2, 4]        // %p — 세트 핸디 같은 기준점 ★1 / ★2
export const VB_OU = [2, 4]        // %p — 세트 수 언오버 ★1 / ★2

interface SegFlow { line: number; d: number; streak: number; choppy: boolean; first: [number, number]; last: [number, number] }
// 마지막 기준점 구간의 배당 흐름 (d = 홈/오버 확률 변화 %p)
function segFlow(rows: OddsLine[]): SegFlow | null {
  if (!rows.length) return null
  const now = rows[rows.length - 1].line
  let k = rows.length - 1
  while (k > 0 && rows[k - 1].line === now) k--
  const seg = rows.slice(k).filter(r => r.home_odds && r.away_odds)
  if (!seg.length) return null
  const ps = seg.map(r => prob(Number(r.home_odds), Number(r.away_odds)))
  const d = r1((ps[ps.length - 1] - ps[0]) * 100)
  const steps = ps.slice(1).map((p, i) => (Math.abs(p - ps[i]) < 0.002 ? 0 : p - ps[i]))
  const pa = d ? pathOf(steps, d > 0 ? 1 : -1) : { streak: 0, choppy: false }
  const f = seg[0], l = seg[seg.length - 1]
  return { line: now, d, streak: pa.streak, choppy: pa.choppy, first: [Number(f.home_odds), Number(f.away_odds)], last: [Number(l.home_odds), Number(l.away_odds)] }
}

export interface VolleyFlow {
  side: 'home' | 'away'; fav: 'home' | 'away' | null
  level: 0 | 1 | 2 | 3
  stars: Stars; verdict: string; why: string; notes: string[]
  option: string; optionOdds: number | null
  ml: MlFlow | null
  hcStart: number | null; hcNow: number | null; hcChanges: number
  hc: SegFlow | null
  ou: { line: number; betLine: number | null; pick: 'over' | 'under' | null; pp: number; stars: Stars; streak: number; first: [number, number]; last: [number, number] } | null
  pts: { start: number; now: number } | null
  clash: boolean; watch: boolean
}

export function volleyFlow(lines: OddsLine[] | undefined, odds?: OddsSnap[], startAt?: string): VolleyFlow | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const pre = (lines ?? []).filter(l => Date.parse(l.fetched_at) < cut)
  const sp = pre.filter(l => l.market === 'spread'), tot = pre.filter(l => l.market === 'total'), pt = pre.filter(l => (l.market as string) === 'pts_total')
  const ml = mlFlow(odds, startAt)
  if (!sp.length && !ml && !tot.length) return null
  const sideTxt = (s: 'home' | 'away') => (s === 'home' ? '홈' : '원정')
  const hcStart = sp.length ? sp[0].line : null, hcNow = sp.length ? sp[sp.length - 1].line : null
  const hcChanges = sp.reduce((n, r, i) => n + (i && r.line !== sp[i - 1].line ? 1 : 0), 0)
  const fav: 'home' | 'away' | null = ml ? (ml.nowH < ml.nowA ? 'home' : ml.nowH > ml.nowA ? 'away' : null)
    : hcNow != null && hcNow !== 0 ? (hcNow < 0 ? 'home' : 'away') : null
  const hc = segFlow(sp)
  const mlSide = ml?.side && ml.pp >= VB_ML[0] ? ml.side : null
  const hcSide: 'home' | 'away' | null = hc && Math.abs(hc.d) >= VB_HC[0] ? (hc.d > 0 ? 'home' : 'away') : null
  const notes: string[] = []
  let side: 'home' | 'away' = fav ?? 'home', level: VolleyFlow['level'] = 0, stars = 0, verdict = '', why = ''
  let clash = false, watch = false
  const lineMove = hcStart != null && hcNow != null ? r1(hcNow - hcStart) : 0
  if (lineMove !== 0) {
    // 1순위 세트 핸디 기준점 변경 (홈 기준점이 내려가면 홈 쪽으로 돈)
    level = 1; side = lineMove < 0 ? 'home' : 'away'; stars = 4
    verdict = '1순위 세트 핸디 기준점 변경'
    why = `세트 핸디 홈 ${fmt(hcStart!)} → ${fmt(hcNow!)} — ${sideTxt(side)} 쪽으로 돈`
    if (mlSide === side) { stars++; notes.push(`승패도 같은 쪽 (+${ml!.pp}%p) → ★+1`) }
    else if (mlSide && ml!.pp >= CLASH_P) { stars--; clash = true; notes.push(`승패는 반대(${sideTxt(mlSide)} 쪽 +${ml!.pp}%p) → 엇갈림 ★−1`) }
  } else if (mlSide && ml) {
    // 2순위 승패 배당 하락
    level = 2; side = mlSide; stars = ml.pp >= VB_ML[1] ? 3 : 2
    verdict = '2순위 승패 배당 하락'
    why = `승패 ${sideTxt(side)} 쪽 확률 +${ml.pp}%p (${ml.openH.toFixed(2)}/${ml.openA.toFixed(2)} → ${ml.nowH.toFixed(2)}/${ml.nowA.toFixed(2)})`
    if (ml.streak >= STREAK_N) { stars++; notes.push(`승패 ${ml.streak}번 연속 하락 → ★+1`) }
    if (ml.choppy) { stars--; watch = true; notes.push('승패 배당이 왔다갔다 → 지켜보기 ★−1') }
    if (hcSide === side) { stars++; notes.push(`세트 핸디 ${fmt(hc!.line)} 배당도 같은 쪽 (+${Math.abs(hc!.d)}%p) → ★+1`) }
    else if (hcSide && hc && Math.abs(hc.d) >= CLASH_P) { stars--; clash = true; notes.push(`세트 핸디 배당은 반대(${sideTxt(hcSide)} 쪽 +${Math.abs(hc.d)}%p) → 엇갈림 ★−1`) }
  } else if (hcSide && hc) {
    // 3순위 세트 핸디 같은 기준점 배당 하락
    level = 3; side = hcSide; stars = Math.abs(hc.d) >= VB_HC[1] ? 2 : 1
    verdict = '3순위 세트 핸디 배당 하락'
    why = `승패는 그대로인데 세트 핸디 홈 ${fmt(hc.line)}에서 ${sideTxt(side)} 쪽 확률 +${Math.abs(hc.d)}%p (${hc.first[0].toFixed(2)}/${hc.first[1].toFixed(2)} → ${hc.last[0].toFixed(2)}/${hc.last[1].toFixed(2)})`
    if (hc.streak >= STREAK_N) { stars++; notes.push(`${hc.streak}번 연속 하락 → ★+1`) }
    if (hc.choppy) { stars--; watch = true; notes.push('핸디 배당이 왔다갔다 → 지켜보기 ★−1') }
    if (ml?.side && ml.side !== side && ml.pp >= 1) notes.push(`승패는 반대로 조금(${sideTxt(ml.side)} +${ml.pp}%p)`)
  } else {
    side = fav ?? 'home'; stars = 0
    verdict = '롤링 — 정배'
    why = '승패·세트 핸디 배당 변동 거의 없음 (2%p 미만) — 정배 쪽 롤링'
  }
  if (level) stars = Math.max(1, stars)
  // 옵션
  const sideMl = ml ? (side === 'home' ? ml.nowH : ml.nowA) : null
  let option = '', optionOdds: number | null = null
  const hcSideLine = hcNow == null ? null : side === 'home' ? hcNow : -hcNow
  const hcSideOdds = hc ? (side === 'home' ? hc.last[0] : hc.last[1]) : null
  // 적특 없는 상품만 (2026-12-10 사용자 요청 — 피나클은 ±1·±2·4세트처럼 정수 기준점도 내서 그대로 쓰면 적특):
  //  정배 쪽 = 정배 승 (승 배당 1.30 미만이면 -1.5) · 역배 쪽 = +1.5 (피나클 기준점이 역배 +2 이상이면 +2.5)
  if (!fav || side === fav) {
    if (sideMl != null && sideMl < 1.30) { option = '-1.5 세트 핸디'; optionOdds = hcSideLine === -1.5 ? hcSideOdds : null; notes.push(`승 배당 ${sideMl.toFixed(2)} (1.30 미만) → -1.5`) }
    else { option = '승'; optionOdds = sideMl }
  } else {
    const big = hcSideLine != null && hcSideLine >= 2
    option = big ? '+2.5 세트 핸디' : '+1.5 세트 핸디'
    optionOdds = hcSideLine === (big ? 2.5 : 1.5) ? hcSideOdds : null
  }
  // 세트 수 언오버 (home_odds = 오버)
  let ou: VolleyFlow['ou'] = null
  const o = segFlow(tot)
  if (o) {
    const pp = Math.abs(o.d)
    const pick = pp >= VB_OU[0] ? (o.d > 0 ? 'over' : 'under') : null
    let s = pick ? (pp >= VB_OU[1] ? 2 : 1) : 0
    if (pick && o.streak >= STREAK_N) s++
    if (pick && o.choppy) s--
    ou = { line: o.line, betLine: pick ? (Number.isInteger(o.line) ? o.line + (pick === 'over' ? -0.5 : 0.5) : o.line) : null, pick, pp, stars: clampS(pick ? Math.max(1, s) : 0), streak: o.streak, first: o.first, last: o.last }
  }
  const pts = pt.length ? { start: pt[0].line, now: pt[pt.length - 1].line } : null
  if (watch) verdict += ' · 지켜보기'
  if (clash) verdict += ' · 엇갈림 주의'
  return { side, fav, level, stars: clampS(stars), verdict, why, notes, option, optionOdds, ml, hcStart, hcNow, hcChanges, hc, ou, pts, clash, watch }
}

// ─── 농구 언오버 흐름 따라가기 (2026-12-09 사용자 요청 — NBA·KBL·WKBL·CBA, CBA는 소액 테스트) ─────────────────────────
// 2026-12-10 다시 백테스트 (사용자 요청 — 좋았던 구간만, 나머지는 노이즈): 피나클 총점 기준점이 처음 받은 기록 → 지금
// **2.5~4점 움직였을 때만** 그쪽(오버/언더)을 지금 기준점으로 추천 (정수 기준점은 적특 없게 오버 −0.5 · 언더 +0.5), 그 밖은 추천 없음.
// 근거: NBA 2011-22 오픈→마감 총점 이동 따라 마감 기준점 (−110 기준 수익률)
//   0.5~1점 50.0% −4.5% (3,904) · 1.5~2점 50.5% −3.5% (3,117) · **2.5~3점 53.0% +1.2% (2,152) · 3.5~4점 53.7% +2.5% (1,294)**
//   · 4.5~5점 50.5% −3.7% (666, 앞 시즌 44.4% · 뒤 55.3%로 엇갈림) · 5.5~7점 51.0% −2.6% · 7.5점+ 44.5%.
//   2.5~4점: 2011-16 52.7% · 2017-21 53.9% (두 기간 모두 +), 11시즌 중 8시즌 +, 오버 쪽 52.7% · 언더 쪽 53.9%.
//   이번 시즌 NBA 모의베팅(경기 직전·전날 22시 총점 이동): 2.5~4점 18-9 · 9-4, 0.5~2점 23-26 · 32-24, 5.5점+ 9-8 · 3-2.
//   기준점은 그대로고 배당만 움직인 경기는 근거 없음 → 추천 안 함. KBL·WKBL·CBA는 표본이 거의 없어 NBA 기준을 그대로 씀.
// 예전(12/9~12/10) 기준 = 흐름(이동×2 + 배당 %p) 0.5 이상이면 늘 추천 — 비교는 모의베팅 tmove_follow2·fl_t_follow로.
// 사용자는 1.91~1.94 배당으로 지금 기준점에서 건다 (손익분기 51.5~52.1%). 모의베팅 flow_pick_ou (flow-pick-mock).
export const OU_MOVE = [2.5, 4.5]   // 추천 구간 (점, 양 끝 포함) — 모두 같은 기본 추천 ★★★, NBA·KBL·WKBL·CBA 같은 기준
// 2026-12-10 롤링용으로 넓힘 (사용자 결정 2.5~4.5): 배당 1.92 기준 수익률 2.5~4 +2.3% (3,446) · 2.5~4.5 +2.1% (3,846, 앞 기간 +0.1 · 뒤 +4.3)
//   · 4.5점만 400건 52.5% +0.8% (앞 46.4% · 뒤 57.5%) — 사용자: 나누지 말고 기본 추천으로. 2점은 1,430건 50.1% −3.9% (11시즌 중 3시즌 +) — 노이즈라 안 넣음.
export const OU_FLOW_LEAGUES = ['NBA', 'KBL', 'WKBL']   // CBA는 2026-12-11 사용자 요청으로 뺌
export interface OuFlow {
  side: 'over' | 'under'; stars: Stars; betLine: number; now: number; start: number; move: number; dSame: number; dt: number
  changes: number; overOdds: number | null; underOdds: number | null; why: string
}
/** 총점 기준점 처음 → 지금 (추천 없을 때 화면 설명용) */
export function ouMove(lines: OddsLine[] | undefined, startAt?: string): { start: number; now: number; move: number } | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const tl = (lines ?? []).filter(l => l.market === 'total' && Date.parse(l.fetched_at) < cut && l.line != null)
  if (!tl.length) return null
  const start = tl[0].line, now = tl[tl.length - 1].line
  return { start, now, move: Math.round((now - start) * 10) / 10 }
}
export function ouFlow(lines: OddsLine[] | undefined, startAt?: string): OuFlow | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const tl = (lines ?? []).filter(l => l.market === 'total' && Date.parse(l.fetched_at) < cut && l.line != null)
  if (tl.length < 2) return null
  const first = tl[0], last = tl[tl.length - 1]
  const p = (l: OddsLine) => (l.home_odds && l.away_odds ? (1 / l.home_odds) / (1 / l.home_odds + 1 / l.away_odds) : null)
  const move = Math.round((last.line - first.line) * 10) / 10
  const sameFirst = tl.find(l => l.line === last.line)!
  const p0 = p(sameFirst), p1 = p(last)
  const dSame = p0 != null && p1 != null ? Math.round((p1 - p0) * 1000) / 10 : 0
  const dt = Math.round((move * 2 + dSame) * 10) / 10
  const am = Math.abs(move)
  if (am < OU_MOVE[0] || am > OU_MOVE[1]) return null
  const side: 'over' | 'under' = move > 0 ? 'over' : 'under'
  const stars: Stars = 3
  const betLine = Number.isInteger(last.line) ? (side === 'over' ? last.line - 0.5 : last.line + 0.5) : last.line
  const changes = tl.reduce((n, r, i) => n + (i && r.line !== tl[i - 1].line ? 1 : 0), 0)
  const why = [
    move ? `총점 ${first.line} → ${last.line} (${move > 0 ? '+' : ''}${move}점, ${changes}번 바뀜)` : `총점 ${last.line} 그대로`,
    dSame ? `${last.line}에서 오버 확률 ${dSame > 0 ? '+' : ''}${dSame}%p` : '',
  ].filter(Boolean).join(' · ')
  return { side, stars, betLine, now: last.line, start: first.line, move, dSame, dt, changes, overOdds: last.home_odds ?? null, underOdds: last.away_odds ?? null, why }
}

// WKBL 고정 룰 (2026-12-20 사용자 요청 — 흐름 추천 16경기 −42%, 올 플핸 +20% / 2.5부터 플핸, 그 아래는 생역배):
//  피나클 지금 핸디 기준점(시작 전 마지막)으로 역배를 정하고, 역배 +2.5 이상 → 역배 플핸(정수면 .5 붙임), +2 이하 → 역배 승.
//  기준점이 없으면 승패 배당 높은 쪽 승. 흐름은 보지 않는다.
export const WKBL_PLUS_FROM = 2.5
export interface WkblRule {
  side: 'home' | 'away'; win: boolean; betLine: number | null; lineNow: number | null
  dogMl: number | null; stars: Stars; verdict: string; why: string
}
export function wkblRule(lines: OddsLine[] | undefined, odds?: OddsSnap[], startAt?: string): WkblRule | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const sp = (lines ?? []).filter(l => l.market === 'spread' && Date.parse(l.fetched_at) < cut)
  const ml = (odds ?? []).filter(o => Date.parse(o.fetched_at) < cut && o.home_odds && o.away_odds)
  const last = sp[sp.length - 1], m = ml[ml.length - 1]
  if (!last && !m) return null
  let side: 'home' | 'away'
  let dogLine: number | null = null
  if (last && last.line !== 0) { side = last.line > 0 ? 'home' : 'away'; dogLine = Math.abs(last.line) }
  else if (m) { side = m.home_odds! >= m.away_odds! ? 'home' : 'away'; dogLine = last ? 0 : null }
  else return null
  const dogMl = m ? Number(side === 'home' ? m.home_odds : m.away_odds) : null
  const plus = dogLine != null && dogLine >= WKBL_PLUS_FROM
  const betLine = plus ? halfLine(dogLine!) : null
  const why = dogLine == null
    ? '핸디 기준점 없음 → 승패 배당 높은 쪽 승'
    : plus ? `역배 핸디 +${dogLine} (2.5 이상) → 역배 플핸${betLine !== dogLine ? ` (정수라 +${betLine})` : ''}`
      : `역배 핸디 +${dogLine} (2 이하) → 생역배${dogMl ? ` @${dogMl.toFixed(2)}` : ''}`
  return { side, win: !plus, betLine, lineNow: last ? last.line : null, dogMl, stars: 1, verdict: plus ? '역배 플핸 (WKBL 룰)' : '생역배 (WKBL 룰)', why }
}

// KBL = 크게 움직인 경기만 (2026-12-22 사용자 요청 — 작은 움직임은 추천 없음): 처음 받은 피나클 대비 지금 승패 확률(마진 뺀 값)이 2%p 이상 오른 쪽의 핸디
//  승패 배당 기록이 없으면 핸디 기준점 이동 × 3%p. 모의베팅 fl_follow2와 같은 기준 — 5시간 전 KBL 2%p↑ 11/18 +17% · 0.5~2%p 1/5 (12/3~21, 표본 작음)
export const KBL_FLOW_MIN = 2
export interface KblFlow { side: 'home' | 'away' | null; betLine: number | null; lineStart: number | null; lineNow: number | null; pp: number; stars: Stars; verdict: string; why: string }
export function kblFlow(lines: OddsLine[] | undefined, odds?: OddsSnap[], startAt?: string): KblFlow | null {
  const cut = startAt ? Date.parse(startAt) : Infinity
  const byT = <T extends { fetched_at: string }>(a: T[]) => a.filter(x => Date.parse(x.fetched_at) < cut).sort((x, y) => Date.parse(x.fetched_at) - Date.parse(y.fetched_at))
  const sp = byT((lines ?? []).filter(l => l.market === 'spread' && l.source === 'pinnacle'))
  const ml = byT((odds ?? []).filter(o => o.source === 'pinnacle' && Number(o.home_odds) > 1 && Number(o.away_odds) > 1))
  const s0 = sp[0], s1 = sp[sp.length - 1]
  if (!s1) return null
  const nv = (h: number, a: number) => (1 / h) / (1 / h + 1 / a) * 100
  const l0 = Number(s0.line), l1 = Number(s1.line)
  const d = ml.length
    ? nv(Number(ml[ml.length - 1].home_odds), Number(ml[ml.length - 1].away_odds)) - nv(Number(ml[0].home_odds), Number(ml[0].away_odds))
    : (l0 - l1) * 3
  const pp = Math.round(d * 10) / 10, big = Math.abs(d) >= KBL_FLOW_MIN
  const side = big ? (d > 0 ? 'home' as const : 'away' as const) : null
  return { side, betLine: side ? halfLine(side === 'home' ? l1 : -l1) : null, lineStart: l0, lineNow: l1, pp, stars: 2,
    verdict: side ? '크게 움직인 쪽' : '추천 없음 (움직임 작음)',
    why: `${ml.length ? '승패 확률' : '기준점 환산'} 홈 ${pp > 0 ? '+' : ''}${pp}%p (처음 → 지금) · ${KBL_FLOW_MIN}%p 이상일 때만 추천` }
}

// 배구 흐름 추천은 끔 (2026-12-22 사용자 요청 — 5시간 전 따라가기 10/23 −18%, 근거 없음). 흐름 모의베팅(fl_*)은 계속. 다시 켜려면 true
export const VB_FLOW_REC = false

// NBA 백투백·이동 (2026-12-21 — 크기 룰 피로 예외용): 일정(game_schedules, 영어 팀 이름)으로 팀마다 백투백(미국 동부 날짜 기준 전날 경기)·직전 경기장 → 오늘 경기장 km
// wp·gp = 이 경기 전까지 승률·경기 수 (일정의 record, 끝난 경기는 그 경기 결과를 뺀다 — 약팀 백투백 예외용)
export interface NbaFat { b2b: boolean; km: number | null; prev: string | null; wp: number | null; gp: number }
export type NbaFatPair = { home: NbaFat | null; away: NbaFat | null }
interface FatTeam { name?: string; record?: string | null; score?: string | number | null }
interface FatGame { id: string; start: string; status?: string | null; home: FatTeam; away: FatTeam }
function preRecord(g: FatGame, side: 'home' | 'away'): { wp: number | null; gp: number } {
  const m = /^(\d+)-(\d+)$/.exec(g[side].record ?? '')
  if (!m) return { wp: null, gp: 0 }
  let w = Number(m[1]), l = Number(m[2])
  if (/^final/i.test(g.status ?? '')) {
    if (Number(g[side].score) > Number(g[side === 'home' ? 'away' : 'home'].score)) w--; else l--
  }
  return { wp: w + l > 0 ? w / (w + l) : null, gp: w + l }
}
const etDay = (iso: string) => new Date(Date.parse(iso) - 5 * 3600e3).toISOString().slice(0, 10)
export function nbaFatigue(games: FatGame[], id: string): NbaFatPair | null {
  const g = games.find(x => x.id === id)
  if (!g) return null
  const t0 = Date.parse(g.start), day = etDay(g.start), host = g.home.name ?? ''
  const one = (side: 'home' | 'away'): NbaFat | null => {
    const team = g[side].name
    if (!team) return null
    const prev = games.filter(x => x.id !== id && Date.parse(x.start) < t0 && (x.home.name === team || x.away.name === team))
      .sort((a, b) => Date.parse(b.start) - Date.parse(a.start))[0]
    if (!prev) return null
    const gap = Math.round((Date.parse(day) - Date.parse(etDay(prev.start))) / 86400000)
    return { b2b: gap === 1, km: nbaArenaKm(prev.home.name ?? '', host), prev: prev.start, ...preRecord(g, side) }
  }
  return { home: one('home'), away: one('away') }
}

// NBA 핸디 크기 룰 (2026-12-20 사용자 요청 — 구간 최우선, 배당 흐름은 보조):
//  지금 피나클 기준점(시작 전 마지막)으로 정배 7점 이상 → 역배 플핸 · 정배 3.5 이하 → 정배 마핸 · 4.5~6.5 → 흐름 추천 그대로.
//  구간이 정한 쪽과 흐름 추천 쪽이 같으면 ★3, 반대면 ★1. 정수 기준점은 .5 (적특 없음).
//  근거: 과거 10시즌 플핸 적중 7점↑ 50.6~53.4% · 오픈 −1~2 마핸 54.6% · 이번 시즌 피나클 12시간 전 103경기 +5.3% → +20.3% (같은 자료로 고름)
// 피로 예외 (2026-12-21 사용자 요청 — 7↑ 플핸은 역배가 안 피곤하다는 전제, `scripts/nba_bigline_fatigue.py`):
//  ① 역배 백투백 + 전날 800km↑ 이동 · 정배 백투백 아님 · 정배 9점↑ · 오픈(처음 받은 피나클) 대비 정배 기준점이 안 커짐(그대로·역배 쪽) → 정배 마핸
//     (2011-21 마감 104경기 63.5%, 앞 58 · 뒤 70 — 기준점이 정배 쪽으로 움직였으면 피로가 이미 반영돼 35~52%라 플핸 그대로)
//  ② 정배 백투백 · 역배 아님 · 정배 11점↑ → 역배 플핸 ★+1 (68경기 플핸 64.7%)
//  ③ 역배 백투백 아님 · 정배 7~8.5 · 처음 받은 피나클 대비 정배 쪽으로 3점↑ 커짐 → 정배 마핸 (58경기 약 62%, 사용자 요청으로 추천에 넣음)
//  ④ 약팀 백투백 (2026-12-22 사용자 요청 — 새크라멘토, `scripts/nba_b2b_spot_backtest.py`): 역배 승률 30% 미만(10경기↑) · 역배 백투백 원정 · 정배 백투백 아님 · 정배 9점↑ → 정배 마핸
//     (이동 거리·기준점 이동은 안 봄. 2011-21 마감 168경기 60.1%, 오픈 62.5% · 2025-26 15/17 · 같은 약팀 백투백 아님은 46.4%. 승률 30~35%는 37%라 넓히지 말 것)
// 버전 (2026-12-22 사용자 요청): v1 = nbaFlow만 · v2 = 구간 + 쏠림 예외 ③ + 흐름 · v3 = v2 + 백투백 ①②④ — 실제 추천은 v4(`nbaV4`, 박빙 3.5 이하만 일반승), v1~v3는 모의베팅으로 같이 (`supabase/nba_versions.sql`)
export const NBA_WEAK_WP = 0.3
export const NBA_WEAK_GP = 10
export const NBA_PLUS_FROM = 7
export const NBA_MINUS_TO = 3.5
export const NBA_TIRED_FROM = 9
export const NBA_TIRED_KM = 800
export function nbaSizeRule(f: NbaFlow | null, fat?: NbaFatPair | null, ver: 2 | 3 = 3): (NbaFlow & { zone: 'big_plus' | 'small_minus' | 'weak_minus' | 'tired_minus' | 'steam_minus' | 'flow' }) | null {
  if (!f) return null
  const raw = f.now
  if (raw == null || raw === 0) return { ...f, zone: 'flow' }
  const sz = Math.abs(raw)
  if (sz > NBA_MINUS_TO && sz < NBA_PLUS_FROM) return { ...f, zone: 'flow' }
  const big = sz >= NBA_PLUS_FROM
  const homeFav = raw < 0
  const favSide: 'home' | 'away' = homeFav ? 'home' : 'away', dogSide: 'home' | 'away' = homeFav ? 'away' : 'home'
  const o = f.open ?? f.start
  const favOpen = o == null ? null : (homeFav ? -o : o)          // 오픈 때 지금 정배 쪽 핸디 크기 (반대쪽 정배였으면 음수)
  const dF = fat?.[dogSide] ?? null, fF = fat?.[favSide] ?? null
  const b2bOn = ver >= 3
  const weak = b2bOn && big && sz >= NBA_TIRED_FROM && dogSide === 'away' && !!dF?.b2b && !!fF && !fF.b2b && dF.gp >= NBA_WEAK_GP && dF.wp != null && dF.wp < NBA_WEAK_WP
  const tired = b2bOn && big && !weak && sz >= NBA_TIRED_FROM && !!dF?.b2b && (dF.km ?? 0) >= NBA_TIRED_KM && !!fF && !fF.b2b && favOpen != null && favOpen >= sz
  const steam = big && !tired && sz < NBA_TIRED_FROM && !!dF && !dF.b2b && favOpen != null && favOpen <= sz - 3
  const favB2b = b2bOn && big && !weak && sz >= 11 && !!fF?.b2b && !!dF && !dF.b2b
  const minus = weak || tired || steam
  const side: 'home' | 'away' = big && !minus ? dogSide : favSide
  const sideLine = side === 'home' ? raw : -raw          // 고른 쪽 기준 (플핸 +, 마핸 −)
  const betLine = halfLine(sideLine)
  const agree = side === f.side
  const stars = clampS((minus ? (agree ? 3 : 2) : agree ? 3 : 1) + (favB2b ? 1 : 0))
  const zoneTxt = weak ? `정배 ${fmtL(-sz)} · 역배 승률 ${Math.round(dF!.wp! * 100)}% + 백투백 원정 · 정배는 백투백 아님 → 정배 마핸 (약팀 백투백 예외)`
    : tired ? `정배 ${fmtL(-sz)} · 역배 백투백 + 전날 ${dF!.km}km 이동 · 오픈 ${fmtL(-favOpen!)}에서 안 커짐 → 정배 마핸 (피로 예외)`
    : steam ? `정배 ${fmtL(-sz)} · 처음 ${fmtL(-favOpen!)}에서 정배 쪽으로 ${r1(sz - favOpen!)}점 커짐 · 역배 백투백 아님 → 정배 마핸 (7~8.5 쏠림 예외)`
    : big ? `정배 ${fmtL(-sz)} (7점 이상) → 역배 플핸${favB2b ? ' · 정배 백투백 ★+1' : ''}` : `정배 ${fmtL(-sz)} (3.5 이하) → 정배 마핸`
  return {
    ...f, zone: weak ? 'weak_minus' : tired ? 'tired_minus' : steam ? 'steam_minus' : big ? 'big_plus' : 'small_minus', side, betLine, stars,
    verdict: `${weak ? '정배 마핸 (약팀 백투백 예외)' : tired ? '정배 마핸 (피로 예외)' : steam ? '정배 마핸 (쏠림 예외)' : big ? '역배 플핸' : '정배 마핸'} (구간 룰) · 흐름 ${agree ? '같은 쪽' : '반대'} ★${stars}`,
    why: `${zoneTxt} · 흐름 추천: ${f.verdict}`,
  }
}

// NBA v4 (2026-12-22 사용자 요청 — 박빙은 핸디 말고 일반승으로, 소액 테스트): 지금 피나클 기준점 3.5 이하만 바꾸고 그 밖은 v3 그대로.
//  ① 처음 받은 기준점 대비 역배 쪽으로 1점↑ 움직임 → 역배 승 (역배 배당 2.20↑ ★2, 아니면 ★1)
//  ② 그 밖 → 오버롤 높은 팀 승 ★1 (ov = predictions.raw ovDiff + injDiff, 홈 − 원정, 결장 반영 · 저장 전이면 wait)
//  근거: ① 2011-21 마감 승 배당 737건 47.4% +4.1% (배당 2.20↑ 368건 +11.9%), 2025-26 114건 57.9%
//        ② 이번 시즌 52건 32적중 +18.8% — 표본 작음·과거 검증 불가 · 비교: 정배 마핸 2011-21 −3.9%
//  배당만 떨어진 쪽(라인 그대로)은 33건 36% −32%라 안 쓴다 (모의베팅 nba_cl_drop으로 비교). DB 같은 계산 `supabase/nba_v4.sql`
export const NBA_CLOSE_MOVE = 1
export const NBA_CLOSE_DOG_ODDS = 2.2
export type NbaPick = NbaFlow & { zone: string; win: boolean; wait: boolean; ovGap?: number }   // ovGap = 오버롤 차 (박빙 오버롤 추천만)
export const NBA_OV_GAP = 2   // 오버롤 차 2점↑/미만 — 표시·모의베팅(nba_cl_ov2·nba_cl_ov0)만, 추천은 그대로
export function nbaV4(f: NbaFlow | null, fat?: NbaFatPair | null, ov?: number | null): NbaPick | null {
  const r = nbaSizeRule(f, fat)
  if (!f || !r) return null
  const raw = f.now
  if (raw == null || Math.abs(raw) > NBA_MINUS_TO) return { ...r, win: false, wait: false }
  const o = f.open ?? f.start ?? raw
  const favSide: 'home' | 'away' = raw < 0 ? 'home' : 'away', dogSide: 'home' | 'away' = raw < 0 ? 'away' : 'home'
  const toDog = raw === 0 ? 0 : r1(raw < 0 ? raw - o : o - raw)      // 역배 쪽으로 움직인 점수 (정배 쪽이면 마이너스)
  const mlOf = (s: 'home' | 'away') => (f.ml ? (s === 'home' ? f.ml.nowH : f.ml.nowA) : null)
  const base = { ...f, betLine: null, win: true, wait: false, notes: [] as string[], flipped: false, clash: false, watch: false }
  const at = (s: 'home' | 'away') => { const m = mlOf(s); return m ? ` @${m.toFixed(2)}` : '' }
  const head = `박빙 (기준점 ${Math.abs(raw)} · 3.5 이하)`
  if (toDog >= NBA_CLOSE_MOVE) {
    const hi = (mlOf(dogSide) ?? 0) >= NBA_CLOSE_DOG_ODDS
    return { ...base, zone: 'close_flow', side: dogSide, stars: hi ? 2 : 1, verdict: `역배 승${at(dogSide)} (박빙 · 소액)`,
      why: `${head} · 기준점이 역배 쪽으로 ${toDog}점 움직임 (홈 ${fmtL(o)} → ${fmtL(raw)}) → 생역배${hi ? ' · 배당 2.20 이상 ★+1' : ''}` }
  }
  const mvTxt = toDog < 0 ? `기준점 정배 쪽 ${-toDog}점` : toDog > 0 ? `기준점 역배 쪽 ${toDog}점(1점 미만)` : '기준점 그대로'
  if (ov == null) return { ...base, zone: 'close_wait', side: favSide, stars: 1, wait: true, verdict: '오버롤 저장 전 — 매일 20:50쯤 나옴', why: `${head} · ${mvTxt} → 오버롤 높은 팀 승` }
  const side = ov === 0 ? favSide : ov > 0 ? 'home' : 'away'
  const ovGap = Math.abs(r1(ov))
  return { ...base, zone: 'close_ov', side, stars: 1, ovGap, verdict: `오버롤 높은 팀 승${at(side)} (박빙 · 소액) · 오버롤 차 ${ovGap}${ovGap < NBA_OV_GAP ? ' (2점 미만)' : ''}`,
    why: `${head} · ${mvTxt} → 오버롤 차 ${ovGap} (결장 반영)${raw === 0 ? '' : side === favSide ? ' · 정배' : ' · 역배'}` }
}
const fmtL = (x: number) => `${x > 0 ? '+' : ''}${x}`
