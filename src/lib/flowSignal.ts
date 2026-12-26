// 축구 배당 흐름 신호 (2026-11-28 사용자 요청 — 배당이 떨어지는 쪽만 가리키고, 노이즈/신호/과함을 판단. 베팅 옵션은 사용자가 고른다)
// 기준은 football-data 2021-22~2025-26 백테스트(남긴 리그 10개, 경기 1~3일 전 → 마감 북 평균 배당) — 확률 변화(마진 뺀 값) 구간별:
//   정배  1~2%p  −4.4%  2~3.5 +1.1%  3.5~5 −0.3%  5~8 +5.4%  8%p+ +15.8% (133경기)   ← 축구는 '과하게 떨어진 정배'가 오히려 가장 잘 맞음
//   역배  1~2%p −12.1%  2~3.5 −10.0%  3.5~5 +6.0%  5~8 +6.7%  8%p+ +8.3% (61경기)    ← 역배 소폭 하락은 함정 (평균보다 더 잃음)
//   (수익률 = 10시간 전쯤 걸었다고 보고 1~3일 전·마감 배당의 중간으로 추정)
export type Side = 'home' | 'away'
export type Level = 'none' | 'noise' | 'trap' | 'signal' | 'strong'
export interface FlowPoint { t: string; ph: number; pa: number; h?: number; a?: number }
export interface FlowSignal {
  side: Side | null; fav: boolean; dp: number                 // 돈이 들어온 쪽 · 그쪽이 오픈 때 정배였나 · 확률 변화(0.03 = 3%p)
  level: Level; title: string; why: string
  oddsOpen?: number; oddsNow?: number
  streak: number; retrace: boolean                            // 마지막에 같은 방향으로 연속 몇 번 · 정점에서 40% 이상 되돌아오는 중
  changes: number; other: number                               // 반대쪽 확률 변화
}

export const FLOW_BANDS = {
  fav: [{ lo: 0, hi: 0.02, roi: '−4.4%' }, { lo: 0.02, hi: 0.05, roi: '+0.4%' }, { lo: 0.05, hi: 0.08, roi: '+5.4%' }, { lo: 0.08, hi: 1, roi: '+15.8%' }],
  dog: [{ lo: 0, hi: 0.035, roi: '−11%' }, { lo: 0.035, hi: 0.08, roi: '+6~7%' }, { lo: 0.08, hi: 1, roi: '+8.3%' }],
}

export function soccerSignal(hist: FlowPoint[]): FlowSignal | null {
  if (!hist.length) return null
  const o = hist[0], n = hist[hist.length - 1]
  const dh = n.ph - o.ph, da = n.pa - o.pa
  const changes = hist.length - 1
  if (Math.max(dh, da) < 0.01) {
    return { side: null, fav: false, dp: Math.max(dh, da), level: 'none', title: '흐름 없음', why: changes ? `오픈 이후 ${changes}번 바뀌었지만 어느 쪽도 1%p 넘게 안 움직임` : '아직 배당이 한 번도 안 바뀜',
      streak: 0, retrace: false, changes, other: 0 }
  }
  const side: Side = dh >= da ? 'home' : 'away'
  const p = (x: FlowPoint) => (side === 'home' ? x.ph : x.pa)
  const fav = side === 'home' ? o.ph >= o.pa : o.pa > o.ph
  const dp = p(n) - p(o), other = side === 'home' ? da : dh
  let streak = 0
  for (let i = hist.length - 1; i > 0; i--) { const d = p(hist[i]) - p(hist[i - 1]); if (d > 0.001) streak++; else if (d < -0.001) break }
  const peak = Math.max(...hist.map(p))
  const retrace = peak - p(o) >= 0.015 && (peak - p(n)) / (peak - p(o)) >= 0.4
  const pp = (x: number) => `${(x * 100).toFixed(1)}%p`
  let level: Level, title: string, why: string
  if (fav) {
    if (dp < 0.02) { level = 'noise'; title = '거의 노이즈'; why = `정배 쪽 +${pp(dp)} — 2%p 미만은 과거 평균과 같음(약 −4%)` }
    else if (dp < 0.05) { level = 'signal'; title = '신호 (약함)'; why = `정배 쪽 +${pp(dp)} — 과거 2~5%p 구간은 본전 근처(약 +0~1%)` }
    else { level = 'strong'; title = dp >= 0.08 ? '강한 신호 · 과하게 쏠림' : '강한 신호'; why = `정배 쪽 +${pp(dp)} — 과거 축구에선 크게 떨어진 정배가 오히려 더 맞음 (5~8%p 약 +5%, 8%p+ 약 +16%). 결장·선발 뉴스로 움직였다면 이미 반영됐을 수 있음` }
  } else {
    if (dp < 0.035) { level = 'trap'; title = '노이즈 · 함정 주의'; why = `역배 쪽 +${pp(dp)} — 역배 소폭 하락은 과거 오히려 더 잃음(약 −10~−12%)` }
    else if (dp < 0.08) { level = 'signal'; title = '확실한 신호'; why = `역배 쪽 +${pp(dp)} — 과거 3.5~8%p 구간 약 +6~7%` }
    else { level = 'strong'; title = '강한 신호 · 과하게 쏠림'; why = `역배 쪽 +${pp(dp)} — 과거 8%p+ 약 +8% (61경기, 표본 적음)` }
  }
  return { side, fav, dp, level, title, why, oddsOpen: side === 'home' ? o.h : o.a, oddsNow: side === 'home' ? n.h : n.a, streak, retrace, changes, other }
}

// 리그별 흐름 신뢰도 (같은 백테스트 — 10시간 전 따라가기 추정 수익률·플러스 시즌) — 화면에 한 줄
export const LEAGUE_FLOW: Record<string, { grade: '좋음' | '관찰' | '신호 약함' | '검증 전'; note: string }> = {
  '프리메이라리가': { grade: '좋음', note: '약 +4.8% · 시즌 3/5 (흔들림 큼)' },
  '프리미어리그': { grade: '좋음', note: '약 +4.0% · 시즌 3/5 (흔들림 큼)' },
  '에레디비시': { grade: '관찰', note: '약 +3.6% · 지난 시즌 −25%' },
  '챔피언쉽': { grade: '관찰', note: '약 +0.7% · 본전 근처' },
  '쥬필러리그': { grade: '관찰', note: '약 +0.2% · 본전 근처' },
  '터키': { grade: '관찰', note: '약 −0.7% · 최근 3시즌 하락' },
  '세리에A': { grade: '신호 약함', note: '약 −1.9% · 배당이 처음부터 정확 — 롤링용' },
  '분데스리가': { grade: '신호 약함', note: '약 −4.2% · 배당이 처음부터 정확 — 롤링용' },
  '라리가': { grade: '신호 약함', note: '약 −4.4% · 배당이 처음부터 정확 — 롤링용' },
  '리그1': { grade: '신호 약함', note: '약 −4.7% · 배당이 처음부터 정확 — 롤링용' },
}

// ─── 역배 플핸 추천 (2026-12-05 사용자 룰 — 정배 쪽 신호가 아닌 경기: 오픈 대비 정배 배당은 오르고 역배 배당은 떨어진 경기) ───
// 배당 = 피나클 승무패 (오픈 = 경기 시작 72시간 전 배당 (2026-12-06 사용자 결정, fairOdds `cutRows`), 지금 = 마지막 기록). 정배 = 지금 홈·원정 중 배당이 낮은 쪽. 움직임 크기는 안 봄 (조금이라도 오르고/떨어지면).
// 2026-12-06 사용자 요청으로 넓힘 (모의베팅용): 정배 그대로·오름 & 역배 그대로·떨어짐 (둘 다 그대로는 뺌), 역배 상한 없음
//   +0.5 : 정배 1.80 이상
//   +1.5 : 정배 1.40 ~ 1.79
//   +2.5 : 정배 1.10 ~ 1.39
//   (1.10 미만은 룰 없음)
// 2026-12-10 필터 (사용자 요청 — 11/28~12/9 모의베팅 fl_s_plus_rule_72 108건 +3.8% 검토): 룰(정배 그대로·↑ & 역배 그대로·↓) 위에 신호 둘 중 하나 이상
//   역배 신호 : 역배 승무패 확률(마진 뺀 비례, 오픈 → 지금) 0.5%p 이상 ↑ (2026-12-10 사용자 결정 — 처음 0.25%p; 0~0.25%p −27~−32% · 0.25~0.5%p −0~−2%)
//   +0.5에서 역배 4%p 이상 몰린 경기는 ★ 하나로 고정 (테스트 — 사용자 요청으로 빼지 않음; 모의베팅 3~5건뿐, 과거 5시즌 4~6%p는 다른 구간과 비슷·6%p+만 약 −6%p 나쁨)
//   무 신호   : 무 확률 1%p 이상 ↑ (처음 0.5%p) (무 배당 하락, 부가 신호 — 사용자 요청: 역배가 노이즈여도 무가 떨어지면 추천)
//   둘 다 ★★★ · 하나 ★★ · 마지막 움직임(0.2%p+)이 정배 쪽이면 ★ 하나 내림(빼지는 않음 — 정배 쪽 −3% vs 역배 쪽 +10%)
//   모의베팅: 예전 룰 fl_s_plus_rule · 처음 필터(0.25/0.5) fl_s_plus_filt · 지금 기준 fl_s_plus_sig · 구간별 fl_s_pb_dog_*·fl_s_pb_draw_* (supabase/plus_band_mock_bets.sql)
export interface PlusPick {
  line: 0.5 | 1.5 | 2.5 | null           // 구간 (null = 룰 밖)
  fav: Side; dog: Side
  favOpen: number; favNow: number; dogOpen: number; dogNow: number
  dogUp: number                           // 역배 승무패 확률 변화 %p (오픈 → 지금)
  drawUp: number | null                   // 무 확률 변화 %p (무배당 없으면 null)
  dogSig: boolean; drawSig: boolean
  recFav: boolean                         // 마지막 움직임이 정배 쪽
  rule: boolean                           // 예전 룰 (정배 그대로·↑ & 역배 그대로·↓)
  ok: boolean                             // 예전 룰 + 확률 필터
  stars: 0 | 1 | 2 | 3
  why: string
}
export type PlusPoint = { h: number; a: number; d?: number | null }
export function plusLineFor(fav: number, dog: number): 0.5 | 1.5 | 2.5 | null {
  void dog
  if (fav >= 1.8) return 0.5
  if (fav >= 1.4) return 1.5
  if (fav >= 1.1 && fav < 1.4) return 2.5
  return null
}
export const PLUS_MIN_UP = 0.5, PLUS_05_MAX_UP = 4, PLUS_DRAW_UP = 1
// 2026-12-20 사용자 요청 — 추천 경기를 늘림: 신호(역배 0.5%p·무 1%p) 필터를 끄고 룰에 맞는 경기 전부 추천. 모의베팅 룰 전부 fl_s_plus_rule_72 238건 −0.8% vs 필터 fl_s_plus_sig_72 204건 −1.2%, 과거 5시즌(마감) 룰 +0.5 적중 56.2% vs 공정 56.9%로 필터를 써도 차이 없음. 다시 켜려면 true
export const PLUS_SIG_FILTER = false
const pr3 = (x: PlusPoint) => {
  const ih = 1 / x.h, ia = 1 / x.a, id = x.d && x.d > 1 ? 1 / x.d : 0, s = ih + ia + id
  return { h: ih / s, a: ia / s, d: id / s }
}
export function plusPick(hist: PlusPoint[]): PlusPick | null {
  if (!hist.length) return null
  const o = hist[0], n = hist[hist.length - 1]
  const fav: Side = n.h <= n.a ? 'home' : 'away', dog: Side = fav === 'home' ? 'away' : 'home'
  const favOpen = fav === 'home' ? o.h : o.a, favNow = fav === 'home' ? n.h : n.a
  const dogOpen = dog === 'home' ? o.h : o.a, dogNow = dog === 'home' ? n.h : n.a
  const line = plusLineFor(favNow, dogNow)
  const up = favNow >= favOpen, down = dogNow <= dogOpen, same = favNow === favOpen && dogNow === dogOpen
  // 오픈·지금 모두 무배당이 있을 때만 3-way, 아니면 두 배당만으로
  const both = !!(o.d && n.d)
  const p0 = pr3(both ? o : { h: o.h, a: o.a }), p1 = pr3(both ? n : { h: n.h, a: n.a })
  const dogUp = +(((dog === 'home' ? p1.h - p0.h : p1.a - p0.a) * 100).toFixed(2))
  // 마지막 움직임 (홈−원정 확률 차가 0.2%p 이상 바뀐 마지막 구간)
  let rec = 0, prev: number | null = null
  for (const x of hist) { const q = pr3(both ? x : { h: x.h, a: x.a }), v = q.h - q.a; if (prev != null && Math.abs(v - prev) >= 0.002) rec = Math.sign(v - prev); prev = v }
  const recFav = rec !== 0 && (rec > 0) === (fav === 'home')
  const drawUp = both ? +(((p1.d - p0.d) * 100).toFixed(2)) : null
  const rule = !!line && up && down && !same
  const over05 = line === 0.5 && dogUp >= PLUS_05_MAX_UP
  const dogSig = dogUp >= PLUS_MIN_UP, drawSig = drawUp != null && drawUp >= PLUS_DRAW_UP
  const sig = rule && (!PLUS_SIG_FILTER || dogSig || drawSig)
  // 2026-12-13 사용자 요청: 정배 승(1.30~1.44)과 같이 뜨면 정배 승 하나만 — 과거 5시즌 이 구간 정배 승 75.7% +4.0%, 역배 +1.5 49.9%·+2.5 72.0%(평소보다 낮음)
  const favWin = FW_REC && favNow >= FW_MIN && favNow < FW_MAX
  const pass = sig && !favWin
  const stars = (pass ? (over05 ? 1 : Math.max(1, (dogSig && drawSig ? 3 : dogSig || drawSig ? 2 : 1) - (recFav ? 1 : 0))) : 0) as 0 | 1 | 2 | 3
  let why: string
  const mv = `정배 ${favOpen.toFixed(2)} → ${favNow.toFixed(2)} · 역배 ${dogOpen.toFixed(2)} → ${dogNow.toFixed(2)} · 역배 확률 ${dogUp >= 0 ? '+' : ''}${dogUp.toFixed(1)}%p${drawUp != null ? ` · 무 확률 ${drawUp >= 0 ? '+' : ''}${drawUp.toFixed(1)}%p` : ''}`
  if (!line) why = '정배 1.10 미만 — 룰 밖'
  else if (hist.length < 2 || same) why = '오픈 이후 배당 변동 없음'
  else if (!rule) why = `${up ? '' : `정배 안 오름(${favOpen.toFixed(2)} → ${favNow.toFixed(2)})`}${!up && !down ? ' · ' : ''}${down ? '' : `역배 안 떨어짐(${dogOpen.toFixed(2)} → ${dogNow.toFixed(2)})`}`
  else if (!sig) why = `${mv} — 역배 0.5%p·무 1%p 미만 노이즈`
  else if (!pass) why = `${mv} — 정배 ${favNow.toFixed(2)}(1.30~1.44)라 정배 승과 겹침 → 정배 승만 추천`
  else why = `${mv} · ${dogSig && drawSig ? '역배+무 신호' : dogSig ? '역배 신호' : drawSig ? '무 신호' : '신호 약함 (롤링)'}${over05 ? ' · 역배 4%p 이상 몰림 — ★ 하나 (테스트)' : recFav ? ' · 최근 움직임 정배 쪽 ★−1' : ''}`
  return { line, fav, dog, favOpen, favNow, dogOpen, dogNow, dogUp, drawUp, dogSig, drawSig, recFav, rule, ok: pass, stars, why }
}

// ─── 역배 플핸 사이트 최소 배당 (2026-12-22 사용자 요청 — 경기를 빼지 않고, 적중률이 낮은 만큼 받아야 할 배당을 올린다) ───
// 적중률 = a + x·정배 확률 + z·2.5 오버 확률 (둘 다 피나클 지금 배당에서 마진 뺀 비례 확률), 최소 배당 = 0.98 / 적중률 (기대수익 −2%까지), 최소 1.30.
// football-data 17개 리그 5시즌 피나클 마감 선형회귀 — +0.5 18,090경기 · +1.5 6,267 · +2.5 2,522. 앞 3시즌으로 맞춰 뒤 2시즌 예측 → 실제: 56.0 → 56.5 · 64.7 → 66.4 · 67.9 → 70.4%.
// 오버 배당이 낮을수록(골이 많을수록) +1.5·+2.5 적중률이 떨어진다. +0.5는 거의 영향 없음(승무패에 이미 반영) — 오버 배당이 없어도 계산.
// 맞춘 구간(plusLineFor)과 다른 핸디(예: 정배 1.90에 +1.5)는 값이 없다.
// 2026-12-26 Bet365 전환: 같은 자료의 Bet365 마감 배당으로 다시 맞춤 — +0.5 19,945경기 · +1.5 7,561 · +2.5 2,956. 앞 3시즌으로 맞춰 뒤 2시즌 예측 → 실제 56.3 → 56.2 · 65.4 → 67.6 · 68.7 → 70.1%.
const PLUS_FIT: Record<string, [number, number, number]> = { '0.5': [0.9951, -0.9531, -0.0426], '1.5': [1.4389, -1.0047, -0.3465], '2.5': [1.6138, -1.0107, -0.2702] }
export const PLUS_LOSS = 0.02, PLUS_SITE_MIN = 1.3
export interface PlusMin { p: number; min: number; even: number }   // 적중률 · 사이트 최소 배당 · 본전 배당
export function plusSiteMin(line: number | null | undefined, now: PlusPoint | null | undefined, ou: { o: number; u: number } | null | undefined): PlusMin | null {
  if (!line || !now || !(now.h > 1) || !(now.a > 1) || !now.d || !(now.d > 1)) return null
  const fav = Math.min(now.h, now.a)
  if (plusLineFor(fav, Math.max(now.h, now.a)) !== line) return null
  const hasOu = !!ou && ou.o > 1 && ou.u > 1
  if (!hasOu && line !== 0.5) return null
  const x = (1 / fav) / (1 / now.h + 1 / now.d + 1 / now.a), z = hasOu ? (1 / ou!.o) / (1 / ou!.o + 1 / ou!.u) : 0.5
  const [a, bx, bz] = PLUS_FIT[String(line)]
  const p = a + bx * x + bz * z, up = (v: number) => Math.ceil(v * 100 - 1e-9) / 100
  return { p, min: Math.max(PLUS_SITE_MIN, up((1 - PLUS_LOSS) / p)), even: up(1 / p) }
}

// ─── 롤링 정배 승 (2026-12-10 사용자 요청 — 롤링용) ───
// 지금 정배(홈·원정 중 낮은 배당) 1.30~1.44 & 정배 승무패 확률(마진 뺀 비례) 오픈 대비 0~5%p ↑ → 정배 승 ★, 2~4%p ★★
// 근거 football-data 17개 리그 5시즌 (피나클 1~3일 전 → 마감, 마감 배당, 1.30~1.44): 0~5%p 928건 +2.7% (5시즌 모두 +, 사이트 −0.03이면 +0.5%)
//   · 2~4%p 339건 +4.6% (사이트 −0.03 +2.3%, 한 시즌 −5.2%) · 5%p↑ 마이너스. 1.45~1.59는 −0.2%, 이 배당대는 무 1%p↓ 조건이 도움 안 됨(+2.3%) → 둘 다 뺌(모의베팅만).
// v3 (2026-12-11 사용자 요청 — 롤링용 넓힘): 1.30~1.44면 흐름 상관없이 ★, 2~4%p ★★. 1.30~1.44 전부 1,694건 74.4% +2.1% (사이트 −0.03 −0.1%, 5시즌 중 4 +) — 0~5%p만과 차이 없음.
// 모의베팅 fl_s_fw_rule(지금 룰)·fl_s_fw_v2(0~5%p) + 뺀 것·구간 비교 fl_s_fw_* (supabase/fav_win_mock_bets.sql, fav_win_v2_mock_bets.sql, fav_win_v3_mock_bets.sql). 확률 계산은 plusPick과 같은 방식.
// 2026-12-13 사용자 요청: 추천에서 뺌 (사이트 배당이 피나클보다 평균 0.026 낮아 본전 근처) — 모의베팅 fl_s_fw_*만 계속. 다시 켜려면 true.
// 2026-12-21 사용자 요청으로 다시 켬 — 사이트 최소 배당(fwSiteMin) 이상일 때만 간다 (기대수익 −2%까지).
// 2026-12-26 Bet365 전환: 같은 자료 Bet365 마감 1.30~1.44 정배 2,163경기 73.4% +0.4% (시즌 +2.9·+3.0·−3.3·+3.4·−4.2) → 구간·× 0.98 그대로 (약 −1.6%까지)
export const FW_REC = true
// 사이트 최소 배당 = 피나클 정배 배당 × 0.96 (최소 1.30) — 과거 5시즌 1.30~1.44 1,696경기 적중 74.4%·피나클 평균 1.374 → 0.98/0.744 = 1.318 = 피나클 × 0.96
// 2026-12-22 사용자 요청: 0.96 → 0.98 — 다른 리그까지 넓힌 33개 리그 5,157경기 피나클 마감 +0.1%(본전)라 −2%까지 = 피나클 × 0.98
export const FW_SITE_K = 0.98
export function fwSiteMin(pinOdds: number): number { return Math.max(FW_MIN, Math.ceil(pinOdds * FW_SITE_K * 100 - 1e-9) / 100) }
export const FW_MIN = 1.30, FW_MAX = 1.45, FW_UP_LO = 0, FW_UP_HI = 5, FW_STRONG_LO = 2, FW_STRONG_HI = 4
export interface FavWinPick { ok: boolean; stars: 0 | 1 | 2; fav: Side; favOpen: number; favNow: number; favUp: number; drawDn: number | null; why: string }
export function favWinPick(hist: PlusPoint[]): FavWinPick | null {
  if (hist.length < 1) return null
  const o = hist[0], n = hist[hist.length - 1]
  const fav: Side = n.h <= n.a ? 'home' : 'away'
  const favOpen = fav === 'home' ? o.h : o.a, favNow = fav === 'home' ? n.h : n.a
  const both = !!(o.d && n.d)
  const p0 = pr3(both ? o : { h: o.h, a: o.a }), p1 = pr3(both ? n : { h: n.h, a: n.a })
  const favUp = +(((fav === 'home' ? p1.h - p0.h : p1.a - p0.a) * 100).toFixed(2))
  const drawDn = both ? +(((p0.d - p1.d) * 100).toFixed(2)) : null
  const inOdds = favNow >= FW_MIN && favNow < FW_MAX
  const moved = hist.length >= 2
  const ok = FW_REC && inOdds   // v3 (2026-12-11): 흐름 조건 없음 — 1.30~1.44면 롤링 ★
  const stars = (ok ? (favUp >= FW_STRONG_LO && favUp < FW_STRONG_HI ? 2 : 1) : 0) as 0 | 1 | 2
  const mv = `정배 ${favOpen.toFixed(2)} → ${favNow.toFixed(2)} · 정배 확률 ${favUp >= 0 ? '+' : ''}${favUp.toFixed(1)}%p${drawDn != null ? ` · 무 확률 ${drawDn > 0 ? '−' : '+'}${Math.abs(drawDn).toFixed(1)}%p` : ''}`
  const why = !inOdds ? `정배 ${favNow.toFixed(2)} — 1.30~1.44 밖`
    : !moved ? `오픈 이후 배당 변동 없음 — 롤링 ★ · 사이트 ${fwSiteMin(favNow).toFixed(2)}↑`
    : `${mv}${stars === 2 ? ' · 2~4%p ★★' : ' — 롤링 ★'} · 사이트 ${fwSiteMin(favNow).toFixed(2)}↑`
  return { ok, stars, fav, favOpen, favNow, favUp, drawDn, why }
}

// ─── 2.5 오버 배당 흐름 (2026-12-09 사용자 요청) — 지금 피나클 2.5 오버 1.30~1.64 & 오픈 대비 오버 확률(마진 뺀 값) 4%p 이상 상승 → 2.5 오버
// 4~5%p ★★★ · 5%p 이상 ★ (롤링용 — 시장이 이미 다 반영). 3%p는 3~4%p 구간이 본전이라 안 씀.
// 근거 football-data 17개 리그 5시즌 (피나클 1~3일 전 → 마감): 1.30~1.64 & 4%p+ 813경기 70.0% +4.1% (5시즌 모두 +) · 4~5%p 317경기 73.8% +9.5% · 5%p+ +0.6%.
// 모의베팅 fl_s_o25_up4·fl_s_o25_up45 (supabase/o25_flow_mock_bets.sql). 확률은 백테스트와 같은 비례 방식.
// 2026-12-13 사용자 요청: 추천에서 뺌 — 모의베팅 fl_s_o25_*만 계속. 다시 켜려면 true.
// 2026-12-22 사용자 요청으로 다시 켬 — 사이트 최소 배당(o25SiteMin) 이상일 때만 간다.
export const O25_REC = true
export const O25_SITE_K = 0.97
// 2026-12-22 사용자 요청 (롤링용으로 넓힘): 4%p → 2%p. 같은 자료 2%p+ 1,901경기 68.1% +1.9% (시즌 +4.4·−0.7·+3.4·+1.0·−1.6), 2~4%p만 1,088경기 +0.3% → 사이트 최소를 더 높게(× 0.98).
//   안 넓힌 것: 오버 1.65~1.84(2%p+ −2.8%, 24-25 −3.1 · 25-26 −21.5%), 흐름 1%p·없이(뒤 두 시즌 −1.5·−1.3%, 25-26 −3.5·−4.1%).
export const O25_ROLL_K = 1
// 2026-12-26 Bet365 전환 (같은 자료 Bet365 1~3일 전 → 마감, 마감 배당): 예전 구간 1.30~1.64 & 2%p↑ −1.6%라 1.58 미만으로 줄임(1.58~1.64는 약 −12%) → 1,979건 69.0% +0.4%
//   2~4%p 1,016건 −1.2% → 사이트 최소 = Bet365 배당 그대로(× 1.0) ★ · 4%p↑ 963건 70.8% +2.2%(5시즌 중 4 플러스) → × 0.97 ★★. 예전 '4~5%p ★★★'는 Bet365로는 근거 없음(5%p↑가 오히려 +4.0%).
export const O25_MIN = 1.30, O25_MAX = 1.575, O25_UP = 0.02, O25_STRONG = 0.04
export function o25SiteMin(pinOdds: number, dp: number): number { return Math.max(1.3, Math.ceil(pinOdds * (dp >= O25_STRONG ? O25_SITE_K : O25_ROLL_K) * 100 - 1e-9) / 100) }
export interface O25Pick { ok: boolean; stars: 0 | 1 | 2; dp: number; overOpen: number; overNow: number; min: number; why: string }   // min = 사이트 최소 배당
export function o25Pick(open: { o: number; u: number }, now: { o: number; u: number }): O25Pick {
  const pr = (o: number, u: number) => (1 / o) / (1 / o + 1 / u)
  const dp = pr(now.o, now.u) - pr(open.o, open.u)
  const inBand = now.o >= O25_MIN && now.o <= O25_MAX
  const ok = O25_REC && inBand && dp >= O25_UP
  const stars = !ok ? 0 : dp >= O25_STRONG ? 2 : 1
  const min = o25SiteMin(now.o, dp)
  const mv = `오버 ${open.o.toFixed(2)} → ${now.o.toFixed(2)} (확률 ${dp >= 0 ? '+' : ''}${(dp * 100).toFixed(1)}%p)`
  const why = !inBand ? `${mv} · 오버 ${now.o.toFixed(2)} — 구간(1.30~1.57) 밖`
    : !ok ? `${mv} · 2%p 미만`
    : `${mv}${stars === 2 ? '' : ' · 2~4%p — 롤링용'} · 사이트 ${min.toFixed(2)}↑`
  return { ok, stars, dp, overOpen: open.o, overNow: now.o, min, why }
}

// ─── 흐름 반전 역배 플핸 (2026-12-20 사용자 요청 — 모의베팅 fl_reversal_sx_dog 추천으로) ───
// 오픈(72시간 전) → 지금 승무패 흐름(마진 뺀 비례, (홈 변화 − 원정 변화)/2)이 한쪽으로 0.5%p 이상인데,
// 마지막 움직임(홈−원정 확률 차 0.2%p 이상 바뀐 마지막 구간)이 반대쪽이면 → 최근 쪽.
// 그 쪽이 피나클 주력 핸디(양쪽 배당이 가장 비슷한 기준점)에서 플러스를 받는 쪽일 때만 (역배 쪽) → 그 플핸.
// 근거 11/28~12/19 모의베팅 (5시간 전, 피나클 배당): 24시간 판 102건 59.8% +12.4% · 72시간 판 105건 63.8% +17.5%, 3주 모두 +, 역배 플핸 추천과 겹치지 않는 경기 90~94건 +13~16%.
// 모의베팅 계산은 supabase/flow_mock_bets.sql fl_side_set (fl_reversal) + mock_derive (역배 쪽).
export const REV_REC = false   // 2026-12-20 사용자 요청으로 추천에서 뺌 — 모의베팅 fl_reversal_*만 계속
export const REV_MIN = 0.005, REV_STEP = 0.002
export interface MainAh { line: number; h: number; a: number }   // 홈 기준 핸디 · 홈·원정 배당
export interface RevPick { ok: boolean; side: Side | null; line: number | null; odds: number | null; why: string }
export function reversalPick(hist: PlusPoint[], main: MainAh | null): RevPick | null {
  if (hist.length < 2) return null
  const o = hist[0], n = hist[hist.length - 1]
  const both = !!(o.d && n.d)
  const P = (x: PlusPoint) => pr3(both ? x : { h: x.h, a: x.a })
  const p0 = P(o), p1 = P(n)
  const dp = ((p1.h - p0.h) - (p1.a - p0.a)) / 2
  const ms: Side | null = dp >= REV_MIN ? 'home' : dp <= -REV_MIN ? 'away' : null
  let rec = 0, prev: number | null = null
  for (const x of hist) { const q = P(x), v = q.h - q.a; if (prev != null && Math.abs(v - prev) >= REV_STEP) rec = Math.sign(v - prev); prev = v }
  const rs: Side | null = rec > 0 ? 'home' : rec < 0 ? 'away' : null
  const ko = (s: Side) => (s === 'home' ? '홈' : '원정')
  const pp = `${dp >= 0 ? '+' : ''}${(dp * 100).toFixed(1)}%p`
  if (!ms) return { ok: false, side: null, line: null, odds: null, why: `오픈 대비 흐름 ${pp} — 0.5%p 미만` }
  if (!rs || rs === ms) return { ok: false, side: null, line: null, odds: null, why: `흐름 ${ko(ms)} 쪽 ${pp} · 최근 움직임도 ${rs ? ko(rs) : '없음'} — 반전 아님` }
  if (!main) return { ok: false, side: rs, line: null, odds: null, why: `흐름 ${ko(ms)} 쪽 → 최근 ${ko(rs)} 쪽 반전 · 피나클 핸디 없음` }
  const line = rs === 'home' ? main.line : -main.line   // 그 팀 기준
  const odds = rs === 'home' ? main.h : main.a
  const ok = REV_REC && line > 0
  return { ok, side: rs, line, odds, why: `흐름 ${ko(ms)} 쪽 ${pp} → 최근 ${ko(rs)} 쪽으로 반전${ok ? '' : ` · ${ko(rs)} ${line} (마이너스 핸디) — 역배 쪽만 추천`}` }
}

// ─── 정배 쪽 돈 → 역배 주력 핸디 (2026-12-21 사용자 요청 — 롤링용, 모의베팅 fl_fade2_sx_dog를 추천으로) ───
// 오픈(72시간 전) → 지금 승무패 흐름(마진 뺀 비례, (홈 변화 − 원정 변화)/2)이 한쪽으로 2%p 이상이면 반대쪽,
// 그 반대쪽이 피나클 주력 핸디에서 플러스를 받는 쪽(역배)일 때만 → 그 플핸 (정배 쪽으로 몰린 돈의 반대). 역배 쪽으로 몰렸으면 추천 없음(정배 마핸은 과거·모의 모두 마이너스).
// 근거: football-data 17개 리그 5시즌 (피나클 1~3일 전 → 마감, 주력 .5 핸디 실제 마감 배당) 2,920경기 +1.3% (시즌 +2.6·−3.1·−2.0·+4.8·+8.5),
//   모의베팅(5시간 전, 피나클) 24시간 판 153건 59.5% +8.5% · 72시간 판 194건 60.8% +11.5% (전·후반 모두 +). 역배 플핸 룰(정배 배당 그대로·↑)과는 거의 안 겹침.
export const FS_REC = true
export const FS_MIN = 0.02
export interface FavSteamPick { ok: boolean; side: Side | null; line: number | null; odds: number | null; dp: number; why: string }
export function favSteamPick(hist: PlusPoint[], main: MainAh | null): FavSteamPick | null {
  if (hist.length < 2) return null
  const o = hist[0], n = hist[hist.length - 1]
  const both = !!(o.d && n.d)
  const P = (x: PlusPoint) => pr3(both ? x : { h: x.h, a: x.a })
  const p0 = P(o), p1 = P(n)
  const dp = ((p1.h - p0.h) - (p1.a - p0.a)) / 2
  const ko = (s: Side) => (s === 'home' ? '홈' : '원정')
  const pp = `${(Math.abs(dp) * 100).toFixed(1)}%p`
  const ms: Side | null = dp >= FS_MIN ? 'home' : dp <= -FS_MIN ? 'away' : null
  if (!ms) return { ok: false, side: null, line: null, odds: null, dp, why: `오픈 대비 흐름 ${pp} — 2%p 미만` }
  const os: Side = ms === 'home' ? 'away' : 'home'
  if (!main) return { ok: false, side: os, line: null, odds: null, dp, why: `${ko(ms)} 쪽으로 ${pp} 몰림 · 피나클 핸디 없음` }
  const line = os === 'home' ? main.line : -main.line
  const odds = os === 'home' ? main.h : main.a
  const ok = FS_REC && line > 0
  return { ok, side: os, line, odds, dp, why: ok ? `${ko(ms)}(정배) 쪽으로 ${pp} 몰림 → 반대 ${ko(os)} +${line} — 롤링` : `${ko(ms)} 쪽으로 ${pp} 몰림 · 반대쪽이 마이너스 핸디 — 역배 쪽만 추천` }
}

// ─── 역배 플핸 추천 = 구간 + 사이트 최소 배당, 배당 흐름은 안 봄 (2026-12-22 사용자 요청) ───
// 정배 1.80↑ → +0.5 · 1.45~1.79 → +1.5 · 1.10~1.29 → +2.5 (1.30~1.44는 정배 승 추천이라 뺌).
// 근거: 피나클 배당 수익률 흐름 맞음 vs 안 맞음 — 과거 4시즌 +0.5 실제 핸디 −2.2%(1,410) vs −2.1%(2,646) · 11/28~12/21 세 핸디 −0.2%(245) vs +0.8%(580). 구간 전체 = 약 −2%(롤링용).
// 최소 배당 = 0.98 ÷ 그 경기 피나클 핸디 확률(마진 뺀 비례), 피나클에 그 핸디가 없으면 plusSiteMin(과거 적중률 식) — 식으로 고른 경기가 더 맞지는 않았다(+0.5 넘은 경기 −2.8% · 못 넘은 −1.8%).
// 흐름 모의베팅(fl_s_plus_*·fl_fade2_* 등)은 그대로 계속, 구간 모의베팅 fl_s_zn_* (supabase/soccer_zone_mock_bets.sql).
// 2026-12-26 사용자 요청: +0.5(정배 1.80↑)는 추천 안 함 — 축구 추천은 정배 승 · 2.5 오버 · 역배 +1.5 · +2.5만. 다시 켜려면 true
export const DOG05_REC = false
export interface DogPick { side: Side; line: number; min: PlusMin | null; pin: number | null; fav: number }
/** 피나클 핸디 양쪽 배당(me = 고른 쪽) → 사이트 최소 배당, 없으면 과거 적중률 식 */
export function dogMin(line: number, now: PlusPoint | null | undefined, pair: { me: number; op: number } | null | undefined, ou: { o: number; u: number } | null | undefined): PlusMin | null {
  // 2026-12-26: Bet365엔 ±1.5·±2.5 핸디가 없어서 구간에 맞는 핸디는 늘 과거 적중률 식, 식이 없는 핸디만 그 핸디 배당으로
  const fit = plusSiteMin(line, now, ou)
  if (fit || !pair || !(pair.me > 1) || !(pair.op > 1)) return fit
  const p = (1 / pair.me) / (1 / pair.me + 1 / pair.op), up = (v: number) => Math.ceil(v * 100 - 1e-9) / 100
  return { p, min: Math.max(PLUS_SITE_MIN, up((1 - PLUS_LOSS) / p)), even: up(1 / p) }
}
/** lines = 피나클 핸디 (키 = 홈 기준 '-0.5'·'1.5' …) */
export type AhLines = Record<string, { h: number; a: number }>
export function ahPair(lines: AhLines | null | undefined, side: Side, line: number) {
  const r = lines?.[String(side === 'home' ? line : -line)]
  return r ? (side === 'home' ? { me: r.h, op: r.a } : { me: r.a, op: r.h }) : null
}
// 위험구간 필터 (2026-12-26 사용자 요청 — 경기가 많으니 조금 타이트하게): Bet365 마감 5시즌, 최소 배당에 걸었을 때. 앞 3시즌·뒤 2시즌 모두 나빴던 것만 뺌.
//   +1.5: 정배 1.65~1.79 & 2.5 오버 1.70~1.89 → 783건 −8.8% (시즌 −8·−12·−9·0·−14, 앞 −9.6 · 뒤 −7.8)
//   +2.5: 분데스리가 138건 −13.5%(앞 −12 · 뒤 −17) · 프리메이라리가 244건 −9.5%(앞 −6 · 뒤 −14)
//   골 많이 나는 경기: 2.5 오버 1.40 미만(언오버 기준점 3.25~4쯤, 평균 3.7~3.9골)은 +1.5·+2.5 모두 뺌 — 사용자 결정(12/26 서시드니–뉴캐슬 4:2, 오버 1.32). 과거 성적으로는 +1.5 126건 +5.9% · +2.5 580건 −0.1%로 더 나쁘지 않았음.
//   세 가지 다 빼면: +1.5 6,671 → 5,762건 −1.1 → −0.2% · +2.5 1,683 → 861건 −1.9 → −0.8%
//   안 뺀 것: +1.5 리그별(앞에서 나빴던 스코틀랜드·그리스 등은 뒤 시즌 괜찮음), +2.5 그리스(뒤 +0.8%), 정배 1.55~1.59.
// 2.5 오버 배당이 아직 없으면 걸러 볼 수 없어 추천 보류. 뺀 경기는 모의베팅 fl_s_min_out으로 비교 (supabase/soccer_min_mock.sql — 고치면 같이).
export const DOG_OVER_MIN = 1.395
// +1.5: 챔피언스리그 167건 −13.4% · 터키 322건 −7.4% (2026-12-26 사용자 결정 — 전력 격차가 커서 나아지기 어려운 리그)
export const DOG15_SKIP = ['챔피언스리그', '터키']
export const DOG25_SKIP = ['분데스리가', '프리메이라리가']
/** 플핸 위험구간이면 이유, 아니면 null */
export function dogSkip(line: number, fav: number, over: number | null | undefined, league: string | null | undefined): string | null {
  if (line !== 1.5 && line !== 2.5) return null
  if (!over || !(over > 1)) return '2.5 오버 배당 기다림'
  if (over < DOG_OVER_MIN) return `골 많이 나는 경기 — 2.5 오버 ${over.toFixed(2)} (1.40 미만)`
  if (line === 1.5 && fav >= 1.65 && over >= 1.695 && over < 1.895) return `위험구간 — 정배 ${fav.toFixed(2)}(1.65~1.79) & 2.5 오버 ${over.toFixed(2)}(1.70~1.89)`
  if (line === 1.5 && league && DOG15_SKIP.includes(league)) return `위험구간 — ${league} +1.5`
  if (line === 2.5 && league && DOG25_SKIP.includes(league)) return `위험구간 — ${league} +2.5`
  return null
}
export function dogPick(hist: PlusPoint[], lines: AhLines | null | undefined, ou: { o: number; u: number } | null | undefined, league: string | null | undefined): DogPick | null {
  const now = hist[hist.length - 1]
  if (!now) return null
  const side: Side = now.h <= now.a ? 'away' : 'home', fav = Math.min(now.h, now.a), line = plusLineFor(fav, Math.max(now.h, now.a))
  if (!line || (line === 0.5 && !DOG05_REC) || (FW_REC && fav >= FW_MIN && fav < FW_MAX)) return null
  if (dogSkip(line, fav, ou?.o, league)) return null
  const pair = ahPair(lines, side, line)
  return { side, line, min: dogMin(line, now, pair, ou), pin: pair?.me ?? null, fav }
}
export function dogTip(d: DogPick, team: string): string {
  return `${team} +${d.line} · 정배 ${d.fav.toFixed(2)} 구간${d.pin ? ` · 해외 ${d.pin.toFixed(2)}` : ''}${d.min ? ` · 적중 확률 ${(d.min.p * 100).toFixed(1)}%(과거 적중률) · 사이트 배당 ${d.min.min.toFixed(2)} 이상이면 감 (본전 ${d.min.even.toFixed(2)})` : ''}`
}

// ─── 2.5 언오버 과한 흐름 반대 (2026-12-20 사용자 요청 — 모의베팅 fl_t_excess_fade 추천으로) ───
// 피나클 2.5 오버 확률(마진 뺀 비례, 오픈 72시간 전 → 지금)이 5%p 이상 움직이면 반대쪽: 오버 쪽 5%p↑ → 2.5 언더, 언더 쪽 5%p↑ → 2.5 오버.
// 근거 11/28~12/19 모의베팅: 24시간 판 52건 63.5% 평균 2.14 +34.2% · 72시간 판 56건 57.1% +15.4% (표본 작음 — 역배 플핸 추천과 같은 경기에선 13~14건 −26~−46%).
export const OUF_REC = false   // 2026-12-21 사용자 요청으로 끔 — 과거 5시즌(17개 리그 마감 배당) 오버 5%p↑ → 언더 −7.6%(1,073) · 언더 5%p↑ → 오버 −6.9%(1,252), 모의베팅 fl_t_excess_fade만 계속
export const OUF_MIN = 0.05
export interface OuFadePick { ok: boolean; pick: 'over' | 'under' | null; dp: number; odds: number | null; why: string }
export function ouFadePick(open: { o: number; u: number }, now: { o: number; u: number }): OuFadePick {
  const pr = (o: number, u: number) => (1 / o) / (1 / o + 1 / u)
  const dp = pr(now.o, now.u) - pr(open.o, open.u)
  const pick = dp >= OUF_MIN ? 'under' : dp <= -OUF_MIN ? 'over' : null
  const ok = OUF_REC && pick != null
  const mv = `오버 ${open.o.toFixed(2)} → ${now.o.toFixed(2)} (오버 확률 ${dp >= 0 ? '+' : ''}${(dp * 100).toFixed(1)}%p)`
  const why = !pick ? `${mv} · 5%p 미만` : `${mv} — ${dp > 0 ? '오버' : '언더'} 쪽으로 과하게 몰림 → 반대 ${pick === 'over' ? '오버' : '언더'}`
  return { ok, pick, dp, odds: pick === 'over' ? now.o : pick === 'under' ? now.u : null, why }
}
