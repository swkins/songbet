// 2026-12-26부터 NBA는 오픈·흐름·기준점 모두 Bet365 (DB 뷰 main_lines·main_odds, source 'bet365') — 아래 withB365Open은 Bet365 기준점이 아직 없어 피나클을 쓰는 경기에만 걸린다.
// (그 전 방식) NBA 오픈 기준 = Bet365 오픈배당, 그 뒤 흐름 추적 = 피나클 (2026-12-26 사용자 요청).
// 피나클은 지금 배당만 줘서 첫 기록(시작 24시간 전)이 진짜 오픈이 아니다. Bet365 오픈은 365Scores originalRate → 표 b365_odds.
// supabase를 안 쓰는 순수 함수만 — 엣지 함수 flow-pick-mock도 같이 묶어 쓴다.
interface Row { id: number; fetched_at: string; source: string; home_odds: number | null; away_odds: number | null; b365?: boolean }

/** 추천 기준 출처: 피나클 · Bet365(NBA) — 첫 기록이 오픈 */
export const isMain = (s: string | null | undefined) => s === 'pinnacle' || s === 'bet365'

/** 피나클 기록 맨 앞에 Bet365 오픈 한 줄 (피나클 기록이나 오픈배당이 없으면 그대로 = 예전처럼 피나클 첫 기록이 오픈). 두 번 불러도 한 줄 */
export function withB365Open<T extends Row>(list: T[], b: { open_home: number | string | null; open_away: number | string | null } | null | undefined): T[] {
  const h = Number(b?.open_home), a = Number(b?.open_away)
  const i = list.findIndex(r => r.source === 'pinnacle')
  if (i < 0 || list[i].b365 || !(h > 1) || !(a > 1)) return list
  const p = list[i]
  const open = { ...p, id: -365, home_odds: h, away_odds: a, open_home: null, open_away: null, home_tickets: null, b365: true, fetched_at: new Date(Date.parse(p.fetched_at) - 60000).toISOString() }
  return [...list.slice(0, i), open, ...list.slice(i)]
}

/** Bet365 오픈을 비교할 배당의 마진으로 맞춘 값 (화면 ▲▼·색 비교용 — 확률 계산은 마진을 빼고 해서 필요 없음) */
export function eqOpen(h: number, a: number, curH: number | null, curA: number | null) {
  const k = curH && curA ? (1 / h + 1 / a) / (1 / curH + 1 / curA) : 1
  return { h: h * k, a: a * k }
}
