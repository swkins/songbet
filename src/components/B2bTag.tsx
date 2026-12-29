import { NBA_TIRED_KM, type NbaFat } from '../lib/flowPick'

// NBA 일정 팀 이름 옆 '백투백' 표시 (2026-12-22 사용자 요청 — 이동 거리·승률은 마우스 올리면)
// + '피로' = 백투백 + 어제 경기장에서 800km↑ 이동 (2026-12-29 사용자 요청 — NBA v7 피로 예외와 같은 기준)
export default function B2bTag({ fat }: { fat?: NbaFat | null }) {
  if (!fat?.b2b) return null
  const tip = ['어제도 경기', fat.km ? `어제 경기장에서 ${fat.km.toLocaleString()}km 이동` : '이동 없음', fat.wp != null ? `승률 ${Math.round(fat.wp * 100)}%` : ''].filter(Boolean).join(' · ')
  const tired = (fat.km ?? 0) >= NBA_TIRED_KM
  const tag = (txt: string, title: string, c: string) => <span title={title} style={{ flexShrink: 0, padding: '0 4px', borderRadius: 4, border: `1px solid var(--${c})`, background: c === 'red' ? 'transparent' : 'var(--purple-bg)', color: `var(--${c})`, fontFamily: 'var(--font-body)', fontSize: 9, fontWeight: 700, lineHeight: '14px', whiteSpace: 'nowrap' }}>{txt}</span>
  return <>
    {tag('백투백', tip, 'purple')}
    {tired && tag('피로', `백투백 + ${fat.km!.toLocaleString()}km 이동 · 상대가 백투백 아니고 9점↑ 정배, 기준점이 오픈보다 안 커졌으면 상대 마핸 추천`, 'red')}
  </>
}
