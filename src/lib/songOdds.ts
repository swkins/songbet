// 송모델 배당 vs 현재 배당 (2027-01-02 사용자 요청): 송모델 배당 = 1 ÷ 송모델 확률(마진 없음), 기대수익 = 현재 배당 × 송모델 확률 − 1
//  핸디 확률 = 현재 핸디 배당(마진 뺌)에 승률과 같은 만큼(logit)만 더한 것. 정수 기준점은 .5로 옮기고 배당은 추정 (모의베팅 kr_song과 같은 식)
export interface SongBet { side: 'home' | 'away'; line: number | null; odds: number; p: number; fair: number; ev: number; est: boolean }
const lg = (p: number) => Math.log(p / (1 - p)), sg = (z: number) => 1 / (1 + Math.exp(-z))
export const SONG_MIN_ODDS = 1.3

/** p·pm = 배당·송모델 홈 승률, line = 홈 기준 핸디. line은 그 팀 기준으로 바꿔서 돌려준다 */
export function songBets(p: number, pm: number, ho: number, ao: number, sp?: { line: number; h: number; a: number } | null): SongBet[] {
  const z = lg(pm) - lg(p), mk = (side: 'home' | 'away', line: number | null, odds: number, q: number, est = false): SongBet => ({ side, line, odds, p: q, fair: 1 / q, ev: odds * q - 1, est })
  const out = [mk('home', null, ho, pm), mk('away', null, ao, 1 - pm)]
  if (sp && sp.line && sp.h > 1 && sp.a > 1) {
    const whole = sp.line === Math.trunc(sp.line), l = whole ? sp.line + 0.5 * Math.sign(sp.line) : sp.line, s = (l - sp.line) * 2 * 0.0175
    const h = 1 / (1 / sp.h + s), a = 1 / (1 / sp.a - s), q = sg(lg(a / (h + a)) + z)
    out.push(mk('home', l, h, q, whole), mk('away', -l, a, 1 - q, whole))
  }
  return out
}
/** 기대수익이 가장 높은 것 (배당 1.30 이상만) */
export const bestSongBet = (l: SongBet[]): SongBet | null => l.filter(x => x.odds >= SONG_MIN_ODDS - 1e-9).sort((a, b) => b.ev - a.ev)[0] ?? null
