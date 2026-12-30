import type { NbaNote } from '../lib/nbaNotes'

// NBA 팀 이름 아래 참고용 배지 (2026-12-30 사용자 요청) — 추천에는 안 쓴다
const C: Record<NbaNote['tone'], string> = { win: 'var(--green)', lose: 'var(--blue)', out: 'var(--red)', maybe: 'var(--gold)', mute: 'var(--text-secondary)' }
export default function NbaNotes({ notes }: { notes: NbaNote[] }) {
  if (!notes.length) return null
  return <span style={{ display: 'flex', flexWrap: 'wrap', gap: 3, gridColumn: '1 / -1', margin: '1px 0 3px' }}>
    {notes.map(n => <span key={n.key} title={n.title} style={{ padding: '0 4px', borderRadius: 4, border: `1px solid ${n.tone === 'mute' ? 'var(--border)' : C[n.tone]}`, background: n.tone === 'out' ? 'var(--red-bg)' : 'transparent', color: C[n.tone], fontFamily: 'var(--font-body)', fontSize: 9, fontWeight: 700, lineHeight: '14px', whiteSpace: 'nowrap' }}>{n.text}</span>)}
  </span>
}
