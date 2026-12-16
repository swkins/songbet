// 베팅슬립 베팅옵션별 기본 금액 (2026-12-16 사용자 요청)
// 슬립의 ⚙ 버튼 → 그 종목 베팅옵션 목록 + 금액 입력 → 그 옵션을 고르면 금액 칸이 그 금액으로.
// 옵션을 안 골랐거나 금액을 안 정한 옵션은 5,000원. 저장 = Supabase stake_defaults(sport, opt, amount) — PC·모바일 같이.
// 달러 사이트는 예전 그대로(사이트 기본 금액, 없으면 $5).
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

export const BASE_STAKE = 5000

type Map = Record<string, number>   // `${sport}|${opt}` → 금액
let cache: Map | null = null
let loading: Promise<Map> | null = null
const subs = new Set<(m: Map) => void>()

function load(): Promise<Map> {
  if (cache) return Promise.resolve(cache)
  if (!loading) loading = (async () => {
    const { data } = await supabase.from('stake_defaults').select('sport,opt,amount')
    const m: Map = {}
    for (const r of data ?? []) m[`${r.sport}|${r.opt}`] = Number(r.amount)
    cache = m
    return m
  })().catch(() => { loading = null; return {} as Map })
  return loading
}

export function useStakeDefaults(): Map | null {
  const [m, setM] = useState<Map | null>(cache)
  useEffect(() => {
    let off = false
    load().then(v => { if (!off) setM(v) })
    const f = (v: Map) => setM(v)
    subs.add(f)
    return () => { off = true; subs.delete(f) }
  }, [])
  return m
}

async function save(sport: string, vals: Record<string, number | null>) {
  // 비운 칸은 0으로 저장 = 5,000원
  const rows = Object.entries(vals).map(([opt, v]) => ({ sport, opt, amount: v != null && v > 0 ? v : 0, updated_at: new Date().toISOString() }))
  const { error } = await supabase.from('stake_defaults').upsert(rows)
  if (error) throw error
  const m: Map = { ...(cache ?? {}) }
  for (const [opt, v] of Object.entries(vals)) m[`${sport}|${opt}`] = v != null && v > 0 ? v : 0
  cache = m
  subs.forEach(f => f(m))
}

/** 옵션의 기본 금액 (원). 옵션 없음·안 정함 = 5,000원 */
export function stakeOf(m: Map | null, sport: string, opt: string | null): number {
  if (!opt || !m) return BASE_STAKE
  const v = m[`${sport}|${opt}`]
  return v && v > 0 ? v : BASE_STAKE
}

const SPORT_KO: Record<string, string> = { soccer: '축구', basketball: '농구', volleyball: '배구', baseball: '야구', lol: 'LOL' }

export function StakeSettingsButton({ sport, opts }: { sport: string; opts: string[] }) {
  const [open, setOpen] = useState(false)
  return <>
    <button type="button" title="베팅옵션별 기본 금액 설정" onClick={() => setOpen(true)}
      style={{ padding: '3px 8px', borderRadius: 'var(--radius-sm)', cursor: 'pointer', border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-secondary)', fontSize: 11, fontWeight: 700 }}>
      ⚙ 기본 금액
    </button>
    {open && <StakeModal sport={sport} opts={opts} onClose={() => setOpen(false)} />}
  </>
}

function StakeModal({ sport, opts, onClose }: { sport: string; opts: string[]; onClose: () => void }) {
  const m = useStakeDefaults()
  const [vals, setVals] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    if (!m) return
    const v: Record<string, string> = {}
    for (const o of opts) { const a = m[`${sport}|${o}`]; v[o] = a && a > 0 ? String(a) : '' }
    setVals(v)
  }, [m, sport]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [onClose])
  const fmt = (raw: string) => raw ? Number(raw).toLocaleString() : ''
  async function onSave() {
    setBusy(true); setErr(null)
    try {
      const out: Record<string, number | null> = {}
      for (const o of opts) { const n = Number((vals[o] ?? '').replace(/,/g, '')); out[o] = n > 0 ? n : null }
      await save(sport, out)
      onClose()
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) } finally { setBusy(false) }
  }
  return (
    <div className="modal-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="modal" style={{ maxWidth: 380 }}>
        <div className="modal-title">{SPORT_KO[sport] ?? sport} · 베팅옵션별 기본 금액</div>
        <div style={{ fontSize: 11, color: 'var(--text-muted)', marginBottom: 10 }}>
          옵션을 고르면 금액 칸이 이 금액으로 바뀝니다. 비워 두거나 옵션을 안 고르면 {BASE_STAKE.toLocaleString()}원 (달러 사이트는 예전 그대로).
        </div>
        {!m ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>불러오는 중…</div> : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {opts.map(o => (
              <div key={o} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ flex: 1, fontSize: 12, fontWeight: 700 }}>{o}</span>
                <input className="form-input" inputMode="numeric" placeholder={BASE_STAKE.toLocaleString()} value={fmt(vals[o] ?? '')}
                  onChange={e => setVals(v => ({ ...v, [o]: e.target.value.replace(/[^0-9]/g, '') }))}
                  onKeyDown={e => { if (e.key === 'Enter') onSave() }}
                  style={{ width: 120, textAlign: 'right', fontFamily: 'var(--font-num)', fontSize: 12, padding: '4px 8px' }} />
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>원</span>
              </div>
            ))}
          </div>
        )}
        {err && <div style={{ fontSize: 11, color: 'var(--red)', marginTop: 8 }}>저장 실패: {err}</div>}
        <div className="modal-actions">
          <button type="button" className="btn" onClick={onClose}>취소</button>
          <button type="button" className="btn btn-primary" disabled={busy || !m} onClick={onSave}>{busy ? '저장 중…' : '저장'}</button>
        </div>
      </div>
    </div>
  )
}
