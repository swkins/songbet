import type { NbaScorePick } from '../lib/nbaNotes'
import { fmtLine } from '../lib/odds'

// NBA 배지 점수 추천 (2027-01-01 사용자 요청) — 마우스 = 팀별 점수 내역. 7점 미만 홈 마핸은 과거 성적이 약해 바탕 없이 '약함'
export default function NbaScoreTag({ p, name }: { p: NbaScorePick | null; name: string }) {
  if (!p) return null
  return <span title={`배지 점수 추천 · ${p.verdict}\n${p.why}`} style={{ padding: '0 5px', borderRadius: 6, border: '1px solid var(--gold-border)', background: p.weak ? 'transparent' : 'var(--gold-bg)', color: 'var(--gold)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 10, whiteSpace: 'nowrap' }}>
    추천 {name} {fmtLine(p.betLine)} · 배지 +{p.diff}{p.weak ? ' · 약함' : ''}
  </span>
}
