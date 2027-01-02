import { useEffect, useState } from 'react'
import { loadKrSong, type KrSong, type KrSongTeam } from '../lib/krSong'
import { koName } from '../lib/gameSchedule'
import { songBets } from '../lib/songOdds'
import SongOddsTable from './SongOddsTable'

// 농구 송모델 칸 (KBL·WKBL 시험, 2027-01-02 사용자 요청): 배당 승률 vs 송모델 승률 막대 + 이유 + 팀마다 최근 4경기
const num: React.CSSProperties = { fontFamily: 'var(--font-num)', fontWeight: 700 }
const sgn = (v: number, d = 1) => `${v > 0 ? '+' : ''}${v.toFixed(d)}`
const sg = (z: number) => 1 / (1 + Math.exp(-z))

function Team({ name, t }: { name: string; t: KrSongTeam }) {
  const w = [4, 3, 2, 1]
  return (
    <div style={{ flex: '1 1 260px', minWidth: 0, border: '1px solid var(--border)', borderRadius: 6, padding: '6px 8px' }}>
      <div style={{ fontSize: 13, fontWeight: 800 }}>{name} <span style={{ ...num, color: t.v == null ? 'var(--text-muted)' : t.v > 0 ? 'var(--green)' : 'var(--red)' }}>{t.v == null ? '기록 부족' : sgn(t.v)}</span>
        {t.b2b && <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--red)' }}>백투백</span>}{t.out && <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--red)' }}>{t.out} 직전 경기 결장</span>}</div>
      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 3 }} title="접전을 많이 이긴 팀, 3점이 평소보다 잘 들어간 팀은 운이 좋았다고 보고 깎음">시즌 5점 이내 접전 {t.cw}승 {t.cl}패 · 3점슛 운(최근 2경기 평균) {sgn(t.three)}점</div>
      {t.games.map((g, i) => (
        <div key={g.d} style={{ display: 'grid', gridTemplateColumns: '38px 1fr 76px 66px 40px', gap: 4, fontSize: 11, marginTop: 3, color: 'var(--text-secondary)' }}>
          <span style={num}>{g.d.slice(5).replace('-', '/')}</span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{koName(g.opp)} {g.h ? '홈' : '원정'} <span style={{ color: 'var(--text-muted)' }}>×{w[i]}</span></span>
          <span>예상 {sgn(g.e)}</span><span>실제 {sgn(g.m, 0)}</span>
          <b style={{ ...num, textAlign: 'right', color: g.m - g.e > 0 ? 'var(--green)' : 'var(--red)' }}>{sgn(g.m - g.e)}</b>
        </div>
      ))}
    </div>
  )
}

export default function KrSongBox({ gameId, hName, aName }: { gameId: string; hName: string; aName: string }) {
  const [r, setR] = useState<KrSong | null | undefined>()
  useEffect(() => { let off = false; setR(undefined); loadKrSong().then(m => { if (!off) setR(m[gameId] ?? null) }).catch(() => { if (!off) setR(null) }); return () => { off = true } }, [gameId])
  if (!r) return null
  const s = r.side === 'home' ? 1 : -1, me = r.side === 'home' ? hName : aName
  const q = r.p == null ? null : s > 0 ? r.p : 1 - r.p, m = s > 0 ? r.pm : 1 - r.pm
  let z = q ? Math.log(q / (1 - q)) : 0
  const parts = q == null ? [] : ['최근 경기력', '백투백', '외국인 결장', '시즌 접전 운', '3점슛 운'].map((k, i) => { const a = sg(z); z += s * r.z[i]; return { k, d: 100 * (sg(z) - a) } }).filter(x => Math.abs(x.d) >= 0.05)
  const bar = (label: string, p: number, c: string) => (
    <div style={{ display: 'grid', gridTemplateColumns: '48px 1fr 48px', gap: 8, alignItems: 'center', marginTop: 4, fontSize: 11 }}>
      <span style={{ color: 'var(--text-secondary)' }}>{label}</span>
      <span style={{ position: 'relative', height: 12, background: 'var(--border-light)', borderRadius: 4 }}><span style={{ position: 'absolute', inset: 0, right: 'auto', width: `${100 * p}%`, background: c, borderRadius: '0 4px 4px 0' }} /><span style={{ position: 'absolute', left: '50%', top: -2, bottom: -2, width: 1, background: 'var(--text-muted)' }} /></span>
      <span style={{ ...num, textAlign: 'right' }}>{(100 * p).toFixed(1)}%</span>
    </div>
  )
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', background: 'var(--bg-elevated)', marginTop: 10 }}>
      <div style={{ fontSize: 13, fontWeight: 800 }}>송모델 <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-muted)' }}>농구 시험 중 · 배당 승률 + 최근 4경기(기준점 예상보다 몇 점 잘했나) · 백투백 · 외국인 결장 · 시즌 접전 운 · 3점슛 운</span></div>
      {q == null ? <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>배당이 나오면 승률을 비교합니다.</div> : <>
        <div style={{ fontSize: 16, fontWeight: 800, marginTop: 4 }}>{me} 쪽 <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>{r.lv} · 배당보다 +{r.d.toFixed(1)}%p</span></div>
        {r.p != null && r.ho && r.ao ? <SongOddsTable hName={hName} aName={aName} bets={songBets(r.p, r.pm, r.ho, r.ao, r.line != null && r.lh && r.la ? { line: r.line, h: r.lh, a: r.la } : null)} /> : null}
        {bar('배당', q, '#7C8AB5')}{bar('송모델', m, 'var(--gold)')}
        <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 5 }}>{parts.length ? parts.map(x => `${x.k} ${sgn(x.d)}%p`).join(' · ') : '두 팀 차이 거의 없음'}</div>
      </>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}><Team name={hName} t={r.home} /><Team name={aName} t={r.away} /></div>
    </div>
  )
}
