import type { NbaStarPick } from '../lib/nbaNotes'
import { fmtLine } from '../lib/odds'

// NBA 추천 v11 (2027-01-02 사용자 요청) — 모든 경기, 별 3단계. 마우스 = 팀별 배지 점수·구간. ★ 하나는 바탕 없이
export default function NbaScoreTag({ p, name }: { p: NbaStarPick | null; name: string }) {
  if (!p) return null
  return <span title={`NBA 추천 · ${p.verdict}\n${p.why}`} style={{ padding: '0 5px', borderRadius: 6, border: '1px solid var(--gold-border)', background: p.stars === 1 ? 'transparent' : 'var(--gold-bg)', color: 'var(--gold)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 10, whiteSpace: 'nowrap' }}>
    추천 {name} {fmtLine(p.betLine)} {'★'.repeat(p.stars)}
  </span>
}
