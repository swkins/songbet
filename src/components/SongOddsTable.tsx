import { bestSongBet, type SongBet } from '../lib/songOdds'

// 현재 배당 · 송모델 배당 나란히 + 어디가 이득인지 (2027-01-02 사용자 요청, 농구·배구 송모델 칸 공용)
const num: React.CSSProperties = { fontFamily: 'var(--font-num)', fontWeight: 700, textAlign: 'right' }
export default function SongOddsTable({ bets, hName, aName }: { bets: SongBet[]; hName: string; aName: string }) {
  const b = bestSongBet(bets), win = !!b && b.ev > 0
  const nm = (x: SongBet) => `${x.side === 'home' ? hName : aName} ${x.line == null ? '승' : `${x.line > 0 ? '+' : ''}${x.line}`}`
  const ev = (x: SongBet) => `${x.ev > 0 ? '+' : ''}${(100 * x.ev).toFixed(1)}%`
  const grid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 62px 70px 62px', gap: 6, padding: '4px 6px', alignItems: 'center' }
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 6, padding: '8px 10px', marginTop: 8, fontSize: 12, maxWidth: 520 }}>
      {b && <div style={{ fontSize: 14, fontWeight: 800, color: win ? 'var(--green)' : 'var(--text-secondary)' }}>
        {win ? `이득: ${nm(b)}` : `이득인 곳 없음 · 가장 덜 잃는 쪽: ${nm(b)}`} <span style={{ fontSize: 12 }}>({ev(b)})</span></div>}
      <div style={{ ...grid, fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}><span>베팅</span><span style={{ textAlign: 'right' }}>현재 배당</span><span style={{ textAlign: 'right' }}>송모델 배당</span><span style={{ textAlign: 'right' }}>기대수익</span></div>
      {bets.map(x => (
        <div key={`${x.side}${x.line}`} style={{ ...grid, borderTop: '1px solid var(--border)', background: x === b ? (win ? 'var(--gold-bg)' : 'var(--border-light)') : undefined, fontWeight: x === b ? 800 : 400 }}>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nm(x)}{x.est && <span style={{ fontSize: 10, color: 'var(--text-muted)' }}> 추정</span>}</span>
          <span style={num}>{x.odds.toFixed(2)}</span><span style={num}>{x.fair.toFixed(2)}</span><span style={{ ...num, color: x.ev > 0 ? 'var(--green)' : 'var(--red)' }}>{ev(x)}</span>
        </div>
      ))}
      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 5 }}>사이트 배당이 송모델 배당보다 높으면 이득. 송모델이 맞다고 봤을 때의 계산이고 1.30 미만은 고르지 않음.</div>
    </div>
  )
}
