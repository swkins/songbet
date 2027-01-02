import type { NbaModelPick } from '../lib/nbaModels'
import { fmtLine } from '../lib/odds'

// NBA 추천 = 외부 모델 3곳 합친 것 (2027-01-02 사용자 요청 — 배지 대신), 별 3단계. 마우스 = 모델별 기준점 대비. ★ 하나는 바탕 없이
export default function NbaScoreTag({ p, name }: { p: NbaModelPick | null; name: string }) {
  if (!p) return null
  return <span title={`NBA 추천 · ${p.verdict}\n${p.why}`} style={{ padding: '0 5px', borderRadius: 6, border: '1px solid var(--gold-border)', background: p.stars === 1 ? 'transparent' : 'var(--gold-bg)', color: 'var(--gold)', fontFamily: 'var(--font-body)', fontWeight: 800, fontSize: 10, whiteSpace: 'nowrap' }}>
    추천 {name} {p.win ? '승' : fmtLine(p.betLine)} {'★'.repeat(p.stars)}
  </span>
}
