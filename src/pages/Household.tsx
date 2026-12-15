// 가계부 (2026-12-15 사용자 요청 — 분석 오른쪽 탭, 지출 위주, 매달 고정 항목은 금액만 입력)
// 표: household_entries(내역) · household_fixed(고정 항목) — SQL supabase/household.sql
import { useEffect, useMemo, useRef, useState } from 'react'
import dayjs from 'dayjs'
import { supabase } from '../lib/supabase'
import { ChevronLeft, ChevronRight, Trash2, Pencil, Check, X, Plus, Settings, RotateCcw } from 'lucide-react'

interface Entry {
  id: number; entry_date: string; type: 'expense' | 'income'; amount: number
  category: string; memo: string | null; fixed_id: number | null; fixed_month: string | null; created_at: string
}
interface Fixed {
  id: number; name: string; category: string; default_amount: number | null
  pay_day: number | null; sort_order: number; active: boolean
}

const EXP_CATS = ['식비', '카페·간식', '교통', '쇼핑', '생활', '의료', '여가', '경조사', '공과금', '통신', '구독', '기타']
const INC_CATS = ['급여', '용돈', '부수입', '기타']
const CAT_COLORS = ['#F5A623', '#FF4D6D', '#3498DB', '#9B59B6', '#1ABC9C', '#E67E22', '#00E87A', '#FFD166', '#5DADE2', '#AF7AC5', '#48C9B0', '#A0AACC']
const catColor = (c: string) => { const i = EXP_CATS.indexOf(c); return CAT_COLORS[(i < 0 ? EXP_CATS.length - 1 : i) % CAT_COLORS.length] }

const fmt = (n: number) => n.toLocaleString('ko-KR')
const parseAmt = (s: string) => Number(s.replace(/[^0-9]/g, '')) || 0
const commas = (s: string) => { const n = parseAmt(s); return n ? fmt(n) : '' }
const DOW = ['일', '월', '화', '수', '목', '금', '토']

// 고정 항목을 그 달에 넣을 때의 날짜 — 나가는 날이 있으면 그 날(말일 넘으면 말일), 없으면 이번 달은 오늘·다른 달은 1일
function fixedDate(month: string, payDay: number | null) {
  const m = dayjs(month + '-01')
  if (payDay) return m.date(Math.min(payDay, m.daysInMonth())).format('YYYY-MM-DD')
  return month === dayjs().format('YYYY-MM') ? dayjs().format('YYYY-MM-DD') : m.format('YYYY-MM-DD')
}

export default function Household() {
  const [month, setMonth] = useState(dayjs().format('YYYY-MM'))
  const [entries, setEntries] = useState<Entry[]>([])
  const [prevEntries, setPrevEntries] = useState<Entry[]>([])
  const [fixed, setFixed] = useState<Fixed[]>([])
  const [err, setErr] = useState('')

  async function load() {
    const start = dayjs(month + '-01')
    const prevMonth = start.subtract(1, 'month').format('YYYY-MM')
    const [cur, prev, fx] = await Promise.all([
      supabase.from('household_entries').select('*')
        .gte('entry_date', start.format('YYYY-MM-DD')).lte('entry_date', start.endOf('month').format('YYYY-MM-DD'))
        .order('entry_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('household_entries').select('*').eq('fixed_month', prevMonth),
      supabase.from('household_fixed').select('*').order('sort_order').order('id'),
    ])
    if (cur.error || fx.error) setErr((cur.error || fx.error)!.message)
    setEntries((cur.data ?? []) as Entry[])
    setPrevEntries((prev.data ?? []) as Entry[])
    setFixed((fx.data ?? []) as Fixed[])
  }
  useEffect(() => { load() }, [month])

  const exp = entries.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0)
  const inc = entries.filter(e => e.type === 'income').reduce((s, e) => s + e.amount, 0)
  const fixedExp = entries.filter(e => e.fixed_id != null && e.type === 'expense').reduce((s, e) => s + e.amount, 0)
  const isCur = month === dayjs().format('YYYY-MM')
  const daysPassed = isCur ? dayjs().date() : dayjs(month + '-01').daysInMonth()
  const varExp = exp - fixedExp

  return (
    <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* 달 · 요약 */}
      <div className="card" style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button className="btn btn-ghost btn-icon" onClick={() => setMonth(dayjs(month + '-01').subtract(1, 'month').format('YYYY-MM'))}><ChevronLeft size={16} /></button>
          <span style={{ fontSize: 16, fontWeight: 700, minWidth: 92, textAlign: 'center' }}>{dayjs(month + '-01').format('YYYY년 M월')}</span>
          <button className="btn btn-ghost btn-icon" onClick={() => setMonth(dayjs(month + '-01').add(1, 'month').format('YYYY-MM'))}><ChevronRight size={16} /></button>
          {!isCur && <button className="btn btn-ghost btn-xs" onClick={() => setMonth(dayjs().format('YYYY-MM'))}>이번 달</button>}
        </div>
        <Stat label="지출" value={exp} color="var(--red)" big />
        <Stat label="고정 지출" value={fixedExp} color="var(--orange)" />
        <Stat label="변동 지출" value={varExp} color="var(--text-primary)" sub={`하루 평균 ${fmt(Math.round(varExp / Math.max(1, daysPassed)))}`} />
        <Stat label="수입" value={inc} color="var(--green)" />
        <Stat label="남은 돈" value={inc - exp} color={inc - exp >= 0 ? 'var(--green)' : 'var(--red)'} signed />
        {err && <span style={{ color: 'var(--red)', fontSize: 12 }}>불러오기 실패: {err}</span>}
      </div>

      <div className="household-grid">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <AddForm month={month} onSaved={load} />
          <FixedBox month={month} fixed={fixed} entries={entries} prevEntries={prevEntries} onChanged={load} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
          <CategoryBar entries={entries} />
          <EntryList entries={entries} fixed={fixed} onChanged={load} />
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, color, big, signed, sub }: { label: string; value: number; color: string; big?: boolean; signed?: boolean; sub?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{label}</span>
      <span style={{ fontSize: big ? 20 : 15, fontWeight: 700, color, fontFamily: 'var(--font-mono, monospace)' }}>
        {signed && value > 0 ? '+' : ''}{fmt(value)}
      </span>
      {sub && <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{sub}</span>}
    </div>
  )
}

// ── 빠른 입력 (지출 기본)
function AddForm({ month, onSaved }: { month: string; onSaved: () => void }) {
  const defDate = () => month === dayjs().format('YYYY-MM') ? dayjs().format('YYYY-MM-DD') : month + '-01'
  const [type, setType] = useState<'expense' | 'income'>('expense')
  const [date, setDate] = useState(defDate())
  const [amt, setAmt] = useState('')
  const [cat, setCat] = useState('식비')
  const [memo, setMemo] = useState('')
  const [saving, setSaving] = useState(false)
  const amtRef = useRef<HTMLInputElement>(null)
  useEffect(() => { setDate(defDate()) }, [month])
  useEffect(() => { setCat(type === 'expense' ? '식비' : '급여') }, [type])

  async function save() {
    const amount = parseAmt(amt)
    if (!amount || saving) { amtRef.current?.focus(); return }
    setSaving(true)
    const { error } = await supabase.from('household_entries').insert({ entry_date: date, type, amount, category: cat, memo: memo.trim() || null })
    setSaving(false)
    if (error) { alert('저장 실패: ' + error.message); return }
    setAmt(''); setMemo(''); amtRef.current?.focus(); onSaved()
  }
  const cats = type === 'expense' ? EXP_CATS : INC_CATS
  const onKey = (e: React.KeyboardEvent) => { if (e.key === 'Enter') save() }

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
        <span className="card-title" style={{ margin: 0 }}>입력</span>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
          {(['expense', 'income'] as const).map(t => (
            <button key={t} className="btn btn-sm" onClick={() => setType(t)} style={{
              background: type === t ? (t === 'expense' ? 'var(--red-bg)' : 'var(--green-bg)') : 'transparent',
              color: type === t ? (t === 'expense' ? 'var(--red)' : 'var(--green)') : 'var(--text-muted)',
              border: `1px solid ${type === t ? (t === 'expense' ? 'var(--red-border)' : 'var(--green-border)') : 'var(--border)'}`,
            }}>{t === 'expense' ? '지출' : '수입'}</button>
          ))}
        </div>
      </div>
      <input ref={amtRef} className="form-input" inputMode="numeric" placeholder="금액" autoFocus value={amt}
        onChange={e => setAmt(commas(e.target.value))} onKeyDown={onKey}
        style={{ fontSize: 18, fontWeight: 700, textAlign: 'right', color: type === 'expense' ? 'var(--red)' : 'var(--green)' }} />
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {[1000, 5000, 10000, 50000].map(v => (
          <button key={v} className="btn btn-ghost btn-xs" onClick={() => setAmt(fmt(parseAmt(amt) + v))}>+{fmt(v)}</button>
        ))}
        <button className="btn btn-ghost btn-xs" onClick={() => setAmt('')}>C</button>
      </div>
      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
        {cats.map(c => (
          <button key={c} className="btn btn-xs" onClick={() => setCat(c)} style={{
            background: cat === c ? 'var(--gold-bg)' : 'transparent', color: cat === c ? 'var(--gold)' : 'var(--text-secondary)',
            border: `1px solid ${cat === c ? 'var(--gold-border)' : 'var(--border)'}`,
          }}>{c}</button>
        ))}
      </div>
      <input className="form-input" placeholder="내용 (예: 점심 김치찌개)" value={memo} onChange={e => setMemo(e.target.value)} onKeyDown={onKey} />
      <div style={{ display: 'flex', gap: 6 }}>
        <input className="form-input" type="date" value={date} onChange={e => setDate(e.target.value)} style={{ flex: 1 }} />
        <button className="btn btn-primary" onClick={save} disabled={saving} style={{ minWidth: 80, justifyContent: 'center' }}>
          <Plus size={14} /> 저장
        </button>
      </div>
    </div>
  )
}

// ── 매달 고정 항목 — 이름은 박아 두고 금액만
function FixedBox({ month, fixed, entries, prevEntries, onChanged }: {
  month: string; fixed: Fixed[]; entries: Entry[]; prevEntries: Entry[]; onChanged: () => void
}) {
  const [manage, setManage] = useState(false)
  const active = fixed.filter(f => f.active)
  const done = active.filter(f => entries.some(e => e.fixed_id === f.id)).length
  const total = entries.filter(e => e.fixed_id != null).reduce((s, e) => s + e.amount, 0)

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="card-title" style={{ margin: 0 }}>매달 고정</span>
        <span style={{ fontSize: 11, color: done === active.length && active.length ? 'var(--green)' : 'var(--text-muted)' }}>{done}/{active.length} 입력</span>
        <span style={{ marginLeft: 'auto', fontSize: 13, fontWeight: 700, color: 'var(--orange)' }}>{fmt(total)}</span>
        <button className="btn btn-ghost btn-icon" title="고정 항목 관리" onClick={() => setManage(m => !m)}><Settings size={13} /></button>
      </div>
      {manage
        ? <FixedManage fixed={fixed} onChanged={onChanged} onClose={() => setManage(false)} />
        : active.length === 0
          ? <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>⚙ 를 눌러 고정 항목을 추가하세요</div>
          : active.map(f => (
            <FixedRow key={f.id + month} month={month} f={f}
              entry={entries.find(e => e.fixed_id === f.id)}
              prev={prevEntries.find(e => e.fixed_id === f.id)}
              onChanged={onChanged} />
          ))}
    </div>
  )
}

function FixedRow({ month, f, entry, prev, onChanged }: { month: string; f: Fixed; entry?: Entry; prev?: Entry; onChanged: () => void }) {
  const [val, setVal] = useState(entry ? fmt(entry.amount) : '')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setVal(entry ? fmt(entry.amount) : '') }, [entry?.id, entry?.amount])
  const hint = prev?.amount ?? f.default_amount ?? null

  async function save(amountStr = val) {
    const amount = parseAmt(amountStr)
    if (busy) return
    if (entry && amount === entry.amount) return
    setBusy(true)
    let error
    if (!amount && entry) error = (await supabase.from('household_entries').delete().eq('id', entry.id)).error
    else if (amount && entry) error = (await supabase.from('household_entries').update({ amount }).eq('id', entry.id)).error
    else if (amount) error = (await supabase.from('household_entries').insert({
      entry_date: fixedDate(month, f.pay_day), type: 'expense', amount, category: f.category,
      memo: f.name, fixed_id: f.id, fixed_month: month,
    })).error
    setBusy(false)
    if (error) { alert('저장 실패: ' + error.message); return }
    onChanged()
  }

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, padding: '5px 8px', borderRadius: 'var(--radius-sm)',
      background: entry ? 'var(--orange-bg)' : 'transparent', border: `1px solid ${entry ? 'var(--orange-border)' : 'var(--border-light)'}`,
    }}>
      <span style={{ width: 14, color: 'var(--green)' }}>{entry ? <Check size={13} /> : null}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.name}</div>
        <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
          {f.category}{f.pay_day ? ` · 매달 ${f.pay_day}일` : ''}{prev ? ` · 지난달 ${fmt(prev.amount)}` : ''}
        </div>
      </div>
      {!entry && hint != null && (
        <button className="btn btn-ghost btn-xs" title="지난달 금액 그대로" onClick={() => save(String(hint))}><RotateCcw size={10} /> {fmt(hint)}</button>
      )}
      <input className="form-input" inputMode="numeric" placeholder="금액" value={val} disabled={busy}
        onChange={e => setVal(commas(e.target.value))}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }}
        onBlur={() => save()}
        style={{ width: 110, textAlign: 'right', padding: '4px 8px', fontWeight: 600 }} />
    </div>
  )
}

function FixedManage({ fixed, onChanged, onClose }: { fixed: Fixed[]; onChanged: () => void; onClose: () => void }) {
  const [name, setName] = useState('')
  const [cat, setCat] = useState('구독')
  const [day, setDay] = useState('')

  async function add() {
    if (!name.trim()) return
    const { error } = await supabase.from('household_fixed').insert({
      name: name.trim(), category: cat, pay_day: Number(day) || null,
      sort_order: (fixed.reduce((m, f) => Math.max(m, f.sort_order), 0) + 1),
    })
    if (error) { alert(error.message); return }
    setName(''); setDay(''); onChanged()
  }
  async function patch(id: number, v: Partial<Fixed>) {
    const { error } = await supabase.from('household_fixed').update(v).eq('id', id)
    if (error) alert(error.message); else onChanged()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      {fixed.map(f => <FixedEditRow key={f.id} f={f} onPatch={v => patch(f.id, v)} />)}
      <div style={{ display: 'flex', gap: 4, marginTop: 4 }}>
        <input className="form-input" placeholder="새 항목 (예: 넷플릭스)" value={name} onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') add() }} style={{ flex: 2 }} />
        <select className="form-select" value={cat} onChange={e => setCat(e.target.value)} style={{ flex: 1 }}>
          {EXP_CATS.map(c => <option key={c}>{c}</option>)}
        </select>
        <input className="form-input" inputMode="numeric" placeholder="일" value={day} onChange={e => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))} style={{ width: 48 }} />
        <button className="btn btn-primary btn-sm" onClick={add}><Plus size={12} /></button>
      </div>
      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>끄면 이번 달부터 목록에서 빠집니다 (지난 내역은 그대로). '일'은 매달 나가는 날 — 비우면 입력한 날로.</div>
      <button className="btn btn-ghost btn-sm" onClick={onClose} style={{ alignSelf: 'flex-end' }}>완료</button>
    </div>
  )
}

function FixedEditRow({ f, onPatch }: { f: Fixed; onPatch: (v: Partial<Fixed>) => void }) {
  const [name, setName] = useState(f.name)
  const [day, setDay] = useState(f.pay_day ? String(f.pay_day) : '')
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center', opacity: f.active ? 1 : 0.45 }}>
      <input className="form-input" value={name} onChange={e => setName(e.target.value)}
        onBlur={() => name.trim() && name !== f.name && onPatch({ name: name.trim() })} style={{ flex: 2, padding: '4px 8px' }} />
      <select className="form-select" value={f.category} onChange={e => onPatch({ category: e.target.value })} style={{ flex: 1, padding: '4px 6px' }}>
        {[...new Set([...EXP_CATS, f.category])].map(c => <option key={c}>{c}</option>)}
      </select>
      <input className="form-input" inputMode="numeric" placeholder="일" value={day}
        onChange={e => setDay(e.target.value.replace(/\D/g, '').slice(0, 2))}
        onBlur={() => (Number(day) || null) !== f.pay_day && onPatch({ pay_day: Number(day) || null })} style={{ width: 48, padding: '4px 6px' }} />
      <button className="btn btn-ghost btn-xs" onClick={() => onPatch({ active: !f.active })}>{f.active ? '끄기' : '켜기'}</button>
    </div>
  )
}

// ── 분류별 지출 막대
function CategoryBar({ entries }: { entries: Entry[] }) {
  const rows = useMemo(() => {
    const m = new Map<string, number>()
    entries.filter(e => e.type === 'expense').forEach(e => m.set(e.category, (m.get(e.category) ?? 0) + e.amount))
    return [...m.entries()].sort((a, b) => b[1] - a[1])
  }, [entries])
  const total = rows.reduce((s, r) => s + r[1], 0)
  if (!total) return null
  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span className="card-title" style={{ margin: 0 }}>분류별 지출</span>
      <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', background: 'var(--bg)' }}>
        {rows.map(([c, v]) => <div key={c} title={`${c} ${fmt(v)}`} style={{ width: `${v / total * 100}%`, background: catColor(c) }} />)}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px' }}>
        {rows.map(([c, v]) => (
          <span key={c} style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 8, height: 8, borderRadius: 2, background: catColor(c) }} />
            <span style={{ color: 'var(--text-secondary)' }}>{c}</span>
            <b>{fmt(v)}</b>
            <span style={{ color: 'var(--text-muted)', fontSize: 10 }}>{Math.round(v / total * 100)}%</span>
          </span>
        ))}
      </div>
    </div>
  )
}

// ── 내역 (날짜별 묶음)
function EntryList({ entries, fixed, onChanged }: { entries: Entry[]; fixed: Fixed[]; onChanged: () => void }) {
  const [filter, setFilter] = useState<'all' | 'expense' | 'income' | 'fixed'>('all')
  const [cat, setCat] = useState('')
  const [q, setQ] = useState('')
  const [editId, setEditId] = useState<number | null>(null)

  const shown = entries.filter(e =>
    (filter === 'all' || (filter === 'fixed' ? e.fixed_id != null : e.type === filter)) &&
    (!cat || e.category === cat) &&
    (!q || (e.memo ?? '').includes(q) || e.category.includes(q)))
  const groups = useMemo(() => {
    const m = new Map<string, Entry[]>()
    shown.forEach(e => { if (!m.has(e.entry_date)) m.set(e.entry_date, []); m.get(e.entry_date)!.push(e) })
    return [...m.entries()]
  }, [shown])
  const cats = [...new Set(entries.map(e => e.category))]
  const shownExp = shown.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0)

  async function remove(e: Entry) {
    if (!confirm(`${e.memo || e.category} ${fmt(e.amount)}원을 지울까요?`)) return
    const { error } = await supabase.from('household_entries').delete().eq('id', e.id)
    if (error) alert(error.message); else onChanged()
  }

  return (
    <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <span className="card-title" style={{ margin: 0 }}>내역 {shown.length}건</span>
        {(['all', 'expense', 'income', 'fixed'] as const).map(f => (
          <button key={f} className={`btn btn-xs ${filter === f ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setFilter(f)}>
            {{ all: '전체', expense: '지출', income: '수입', fixed: '고정' }[f]}
          </button>
        ))}
        <select className="form-select" value={cat} onChange={e => setCat(e.target.value)} style={{ width: 'auto', padding: '2px 6px', fontSize: 11 }}>
          <option value="">분류 전체</option>
          {cats.map(c => <option key={c}>{c}</option>)}
        </select>
        <input className="form-input" placeholder="검색" value={q} onChange={e => setQ(e.target.value)} style={{ width: 120, padding: '2px 8px', fontSize: 11 }} />
        {(cat || q || filter !== 'all') && <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--red)' }}>지출 {fmt(shownExp)}</span>}
      </div>
      {groups.length === 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '12px 0' }}>내역이 없습니다</div>}
      {groups.map(([date, list]) => {
        const dayExp = list.filter(e => e.type === 'expense').reduce((s, e) => s + e.amount, 0)
        const dayInc = list.filter(e => e.type === 'income').reduce((s, e) => s + e.amount, 0)
        const d = dayjs(date)
        const isToday = date === dayjs().format('YYYY-MM-DD')
        return (
          <div key={date}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '6px 2px 4px', borderBottom: '1px solid var(--border)' }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: isToday ? 'var(--gold)' : d.day() === 0 ? 'var(--red)' : d.day() === 6 ? '#5DADE2' : 'var(--text-primary)' }}>
                {d.format('M/D')} ({DOW[d.day()]}){isToday ? ' 오늘' : ''}
              </span>
              <span style={{ marginLeft: 'auto', fontSize: 12 }}>
                {dayInc > 0 && <span style={{ color: 'var(--green)', marginRight: 10 }}>+{fmt(dayInc)}</span>}
                {dayExp > 0 && <span style={{ color: 'var(--red)' }}>−{fmt(dayExp)}</span>}
              </span>
            </div>
            {list.map(e => editId === e.id
              ? <EditRow key={e.id} e={e} onDone={() => { setEditId(null); onChanged() }} onCancel={() => setEditId(null)} />
              : (
                <div key={e.id} className="hh-row" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 4px', borderBottom: '1px solid var(--border-light)' }}>
                  <span style={{ fontSize: 10, padding: '1px 6px', borderRadius: 3, minWidth: 56, textAlign: 'center',
                    border: `1px solid ${e.type === 'income' ? 'var(--green-border)' : catColor(e.category)}`,
                    color: e.type === 'income' ? 'var(--green)' : catColor(e.category) }}>{e.category}</span>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {e.memo || <span style={{ color: 'var(--text-muted)' }}>—</span>}
                    {e.fixed_id != null && <span style={{ marginLeft: 6, fontSize: 9, color: 'var(--orange)' }}>고정{fixed.find(f => f.id === e.fixed_id) ? '' : '(삭제됨)'}</span>}
                  </span>
                  <span style={{ fontSize: 14, fontWeight: 700, color: e.type === 'income' ? 'var(--green)' : 'var(--text-primary)', fontFamily: 'var(--font-mono, monospace)' }}>
                    {e.type === 'income' ? '+' : ''}{fmt(e.amount)}
                  </span>
                  <span className="hh-actions" style={{ display: 'flex', gap: 2 }}>
                    <button className="btn btn-ghost btn-icon" title="고치기" onClick={() => setEditId(e.id)}><Pencil size={11} /></button>
                    <button className="btn btn-ghost btn-icon" title="지우기" onClick={() => remove(e)}><Trash2 size={11} /></button>
                  </span>
                </div>
              ))}
          </div>
        )
      })}
    </div>
  )
}

function EditRow({ e, onDone, onCancel }: { e: Entry; onDone: () => void; onCancel: () => void }) {
  const [amt, setAmt] = useState(fmt(e.amount))
  const [memo, setMemo] = useState(e.memo ?? '')
  const [cat, setCat] = useState(e.category)
  const [date, setDate] = useState(e.entry_date)
  async function save() {
    const amount = parseAmt(amt)
    if (!amount) return
    const { error } = await supabase.from('household_entries').update({ amount, memo: memo.trim() || null, category: cat, entry_date: date }).eq('id', e.id)
    if (error) alert(error.message); else onDone()
  }
  const onKey = (k: React.KeyboardEvent) => { if (k.key === 'Enter') save(); if (k.key === 'Escape') onCancel() }
  const cats = e.type === 'expense' ? EXP_CATS : INC_CATS
  return (
    <div style={{ display: 'flex', gap: 4, padding: '5px 0', alignItems: 'center', flexWrap: 'wrap' }}>
      <select className="form-select" value={cat} onChange={x => setCat(x.target.value)} style={{ width: 90, padding: '3px 6px' }}>
        {[...new Set([...cats, e.category])].map(c => <option key={c}>{c}</option>)}
      </select>
      <input className="form-input" value={memo} onChange={x => setMemo(x.target.value)} onKeyDown={onKey} placeholder="내용" style={{ flex: 1, minWidth: 100, padding: '3px 8px' }} />
      <input className="form-input" type="date" value={date} onChange={x => setDate(x.target.value)} style={{ width: 130, padding: '3px 6px' }} />
      <input className="form-input" inputMode="numeric" value={amt} onChange={x => setAmt(commas(x.target.value))} onKeyDown={onKey} autoFocus style={{ width: 100, textAlign: 'right', padding: '3px 8px' }} />
      <button className="btn btn-green btn-icon" onClick={save}><Check size={12} /></button>
      <button className="btn btn-ghost btn-icon" onClick={onCancel}><X size={12} /></button>
    </div>
  )
}
