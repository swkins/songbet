import type { NbaNote } from '../lib/nbaNotes'
import type { NbaFat } from '../lib/flowPick'
import B2bTag from './B2bTag'

// NBA 팀 이름 아래 참고용 배지 (2026-12-30 사용자 요청) — NBA는 점수 추천에 씀(nbaStarPick, 2027-01-01), 국내 리그는 참고용. 버프 = 초록 · 디버프 = 빨강 (2026-12-31)
// 점선 테두리 = 작은 배지(별만 조절, 2027-01-02)
// 위 줄 = 버프, 아래 줄 = 디버프 (2027-01-02 사용자 요청) — 백투백도 아래 줄로, 회색(참고)은 연승이면 위·나머지는 아래 줄 끝
const C: Record<NbaNote['tone'], string> = { buff: 'var(--green)', debuff: 'var(--red)', mute: 'var(--text-secondary)' }
export default function NbaNotes({ notes, fat }: { notes: NbaNote[]; fat?: NbaFat | null }) {
  const of = (t: NbaNote['tone']) => notes.filter(n => n.tone === t)
  const good = (n: NbaNote) => /연승/.test(n.text)
  const up = [...of('buff'), ...of('mute').filter(good)], down = [...of('debuff'), ...of('mute').filter(n => !good(n))]
  if (!up.length && !down.length && !fat?.b2b) return null
  const row = (ns: NbaNote[], b2b?: NbaFat | null) => (ns.length > 0 || b2b?.b2b) && <span style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
    <B2bTag fat={b2b} />
    {ns.map(n => <span key={n.key} title={n.title} style={{ padding: '0 4px', borderRadius: 4, border: `1px ${n.small ? 'dashed' : 'solid'} ${n.tone === 'mute' ? 'var(--border)' : C[n.tone]}`, color: C[n.tone], fontFamily: 'var(--font-body)', fontSize: 9, fontWeight: 700, lineHeight: '14px', whiteSpace: 'nowrap' }}>{n.text}</span>)}
  </span>
  return <span style={{ display: 'flex', flexDirection: 'column', gap: 2, gridColumn: '1 / -1', margin: '1px 0 3px' }}>{row(up)}{row(down, fat)}</span>
}
