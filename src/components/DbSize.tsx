import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { supabase } from '../lib/supabase'

// ─── 업데이트 현황 맨 위 'DB 용량' (2026-12-22 사용자 요청 — Supabase · 네온) ─────
// rpc db_size_status (supabase/db_size.sql): Supabase는 지금 값, 네온은 하루 한 번(05:07) 잰 값.
interface Size { bytes: number; at: string; tables: { name: string; bytes: number }[] | null }
interface Res { supabase: Size; neon: Size | null; log: { day: string; src: string; bytes: number; at: string }[] | null }

const MB = 1024 * 1024
const DBS = [
  { key: 'supabase', label: 'Supabase', sub: '앱 데이터', limit: 500 * MB },
  { key: 'neon', label: '네온', sub: '백테스트 보관', limit: 1024 * MB },
] as const
const mb = (b: number) => (b >= 10 * MB ? Math.round(b / MB) : (b / MB).toFixed(1))

export default function DbSize({ reloadKey }: { reloadKey: number }) {
  const [r, setR] = useState<Res | null>(null)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    supabase.rpc('db_size_status').then(({ data, error }) => {
      if (error) setErr(error.message); else { setR(data as Res); setErr(null) }
    })
  }, [reloadKey])

  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '12px 14px', background: 'var(--bg-elevated)', marginBottom: 10 }}>
      <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 8 }}>DB 용량</div>
      {err && <div style={{ fontSize: 12, color: 'var(--red)' }}>{err}</div>}
      {!r && !err && <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>불러오는 중…</div>}
      {r && <div style={{ display: 'flex', gap: 20, flexWrap: 'wrap' }}>
        {DBS.map(d => {
          const s = r[d.key]
          if (!s) return <div key={d.key} style={{ flex: '1 1 280px', fontSize: 12, color: 'var(--text-muted)' }}>{d.label} — 아직 잰 기록이 없어요</div>
          const pct = s.bytes / d.limit * 100
          const color = pct >= 85 ? 'var(--red)' : pct >= 65 ? 'var(--orange)' : 'var(--green)'
          // 하루 증가량 = 최근 일주일 기록의 첫 줄 → 지금 (기록이 하루 이상 벌어졌을 때만)
          const first = (r.log ?? []).find(l => l.src === d.key)
          const days = first ? (Date.parse(s.at) - Date.parse(first.at)) / 864e5 : 0
          const perDay = first && days >= 0.9 ? (s.bytes - first.bytes) / days : null
          const left = perDay && perDay > 0.05 * MB ? Math.floor((d.limit - s.bytes) / perDay) : null
          return (
            <div key={d.key} style={{ flex: '1 1 280px', minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, fontSize: 12 }}>
                <b>{d.label}</b><span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{d.sub}</span>
                <span style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}><b>{mb(s.bytes)}</b> / {d.limit / MB}MB <b style={{ color }}>{pct.toFixed(0)}%</b></span>
              </div>
              <div style={{ height: 8, borderRadius: 4, background: 'var(--border)', overflow: 'hidden', margin: '5px 0' }}>
                <div style={{ height: '100%', width: `${Math.min(100, pct)}%`, background: color }} />
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
                {perDay == null ? '하루 증가량은 내일부터 표시' : `하루 ${perDay >= 0 ? '+' : '−'}${Math.abs(perDay / MB).toFixed(1)}MB${left != null ? ` · 이 속도면 약 ${left}일 뒤 가득` : ''}`}
                <span style={{ color: 'var(--text-muted)' }}> · {dayjs(s.at).format('M/D HH:mm')} 기준</span>
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3, overflowWrap: 'anywhere' }}>
                큰 표: {(s.tables ?? []).map(t => `${t.name} ${mb(t.bytes)}MB`).join(' · ')}
              </div>
            </div>
          )
        })}
      </div>}
    </div>
  )
}
