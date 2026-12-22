import type { NbaFat } from '../lib/flowPick'

// NBA 일정 팀 이름 옆 '백투백' 표시 (2026-12-22 사용자 요청 — 이동 거리·승률은 마우스 올리면)
export default function B2bTag({ fat }: { fat?: NbaFat | null }) {
  if (!fat?.b2b) return null
  const tip = ['어제도 경기', fat.km ? `어제 경기장에서 ${fat.km.toLocaleString()}km 이동` : '이동 없음', fat.wp != null ? `승률 ${Math.round(fat.wp * 100)}%` : ''].filter(Boolean).join(' · ')
  return <span title={tip} style={{ flexShrink: 0, padding: '0 4px', borderRadius: 4, border: '1px solid var(--purple-border)', background: 'var(--purple-bg)', color: 'var(--purple)', fontFamily: 'var(--font-body)', fontSize: 9, fontWeight: 700, lineHeight: '14px', whiteSpace: 'nowrap' }}>백투백</span>
}
