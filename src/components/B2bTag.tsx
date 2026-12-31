import { NBA_TIRED_KM, type NbaFat } from '../lib/flowPick'

// NBA 일정 팀 이름 옆 '백투백' 표시 (2026-12-22 사용자 요청 — 이동 거리·승률은 마우스 올리면)
// + '피로' = 백투백 + 어제 경기장에서 800km↑ 이동 (2026-12-29 사용자 요청 — NBA v7 피로 예외와 같은 기준)
// 디버프라 둘 다 빨강 (2026-12-31 사용자 요청 — 버프 초록·디버프 빨강), 피로는 채운 빨강
export default function B2bTag({ fat }: { fat?: NbaFat | null }) {
  if (!fat?.b2b) return null
  const tip = ['어제도 경기', fat.km ? `어제 경기장에서 ${fat.km.toLocaleString()}km 이동` : '이동 없음', fat.wp != null ? `승률 ${Math.round(fat.wp * 100)}%` : ''].filter(Boolean).join(' · ')
  const tired = (fat.km ?? 0) >= NBA_TIRED_KM
  const tag = (txt: string, title: string, fill = false) => <span title={title} style={{ flexShrink: 0, padding: '0 4px', borderRadius: 4, border: '1px solid var(--red)', background: fill ? 'var(--red)' : 'transparent', color: fill ? '#fff' : 'var(--red)', fontFamily: 'var(--font-body)', fontSize: 9, fontWeight: 700, lineHeight: '14px', whiteSpace: 'nowrap' }}>{txt}</span>
  return <>
    {tag('백투백', tip)}
    {tired && tag('피로', `백투백 + ${fat.km!.toLocaleString()}km 이동`, true)}
  </>
}
