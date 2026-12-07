// 농구(NBA·KBL·WKBL) 배당 흐름 추천 백테스트 — 사용: npx tsx scripts/flow_backtest.ts games.json
// games.json = [{lg, id, st(시작), h, a, rh, ra(최종 점수), L: [[fetched_at, 홈 기준점, 홈 배당, 원정 배당]...] (피나클 spread), M: [[fetched_at, 홈, 원정]...] (피나클 승패)}]
// 베팅 시점 NBA 12시간 전·국내 4시간 전까지 받은 배당만 씀. 예전 판과 비교하려면 oldF import를 git show <커밋>:src/lib/flowPick.ts 복사본으로.
import { readFileSync } from 'fs'
import { nbaFlow as oldF } from '../src/lib/flowPick.ts'
import { nbaFlow as newF } from '../src/lib/flowPick.ts'
const games = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const out: string[] = []
const tally: Record<string, number[]> = {}
for (const g of games) {
  const st = Date.parse(g.st)
  const betT = st - (g.lg === 'NBA' ? 12 : 4) * 3600e3
  const L = (g.L ?? []).filter((r: any) => Date.parse(r[0]) <= betT).map((r: any) => ({ market: 'spread', source: 'pinnacle', fetched_at: r[0], line: +r[1], home_odds: r[2], away_odds: r[3] }))
  const M = (g.M ?? []).filter((r: any) => Date.parse(r[0]) <= betT).map((r: any) => ({ source: 'pinnacle', fetched_at: r[0], home_odds: r[1], away_odds: r[2] }))
  if (!L.length) continue
  const grade = (f: any) => {
    if (!f || f.betLine == null) return null
    const m = g.rh - g.ra, v = f.side === 'home' ? m + f.betLine : -m + f.betLine
    return v > 0 ? 1 : 0
  }
  const a = oldF(L as any, M as any, g.st), b = newF(L as any, M as any, g.st)
  const ha = grade(a), hb = grade(b)
  for (const [k, h] of [['old', ha], ['new', hb]] as const) { if (h == null) continue; (tally[g.lg + ' ' + k] ??= [0, 0]); tally[g.lg + ' ' + k][0] += h; tally[g.lg + ' ' + k][1]++ }
  const tag = a?.side !== b?.side ? (ha === 0 && hb === 1 ? '★바뀌어서 적중' : ha === 1 && hb === 0 ? '✗바뀌어서 미적중' : '바뀜') : ''
  out.push(`${g.lg}\t${g.st.slice(5, 10)}\t${g.h}–${g.a} ${g.rh}:${g.ra}\t예전 ${a?.side} ${a?.betLine} ★${a?.stars} ${ha ? 'O' : 'X'} [${a?.verdict}]\t새 ${b?.side} ${b?.betLine} ★${b?.stars} ${hb ? 'O' : 'X'} [${b?.verdict}]\t${tag}`)
}
console.log(out.join('\n'))
console.log(tally)
