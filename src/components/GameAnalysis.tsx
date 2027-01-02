import dayjs from 'dayjs'
import { useEffect, useState } from 'react'
import PlayerOverall from './PlayerOverall'
import PinFairBox from './PinFairBox'
import { VB_FLOW_REC, OU_REC, NBA_REC, OU_FLOW_LEAGUES, nbaFatigue, type NbaFatPair } from '../lib/flowPick'
import { FW_REC, O25_REC, REV_REC, OUF_REC } from '../lib/flowSignal'
import { OddsDirBox } from './OddsDirTag'
import NbaModelBox from './NbaModelBox'
import { useNbaModels } from '../lib/nbaModels'
import NbaFlowChart from './NbaFlowChart'
import { oddsDir } from '../lib/oddsDir'
import KrSongBox from './KrSongBox'
import { NbaFlowBox, CbaRuleBox, KrRuleBox, SoccerFavBox, SoccerOverBox, SoccerPlusBox, SoccerRevOuBox, VolleyFlowBox, VbRuleBox } from './FlowPickBox'
import OddsHistory, { LineHistory } from './OddsHistory'
import OverallAnalysisView, { type OverallAnalysis } from './OverallAnalysisView'
import { gameState, koName, loadNbaRecent, type ScheduleGame, type ScheduleTeam } from '../lib/gameSchedule'
import { isMain } from '../lib/b365Open'
import { lastLine, type OddsSnap, type OddsLine } from '../lib/odds'

// 경기 분석 화면 — 분석 탭 오른쪽 칸과 대시보드 베팅슬립 '분석 보기' 창(GameAnalysisModal)이 같이 쓴다.
export interface AnalysisGame extends ScheduleGame { sport: string; league: string; date: string }
type Team = ScheduleTeam
const KO_DAY = '일월화수목금토'
const mdDay = (d: string) => `${dayjs(d).format('M/D')} (${KO_DAY[dayjs(d).day()]})`

// 오른쪽 분석 칸 — 경기 정보 · 승패 배당 변동 · 선수 오버롤·출전 확률(PlayerOverall) · 오버롤 분석(있으면)
export default function GameAnalysis({ g, analysis, odds: odds0, lines: lines0, onGoBet }: { g: AnalysisGame; analysis: OverallAnalysis | null; odds?: OddsSnap[]; lines?: OddsLine[]; onGoBet?: (t: { sport: string; league: string; gameId: string }) => void }) {
  const st = gameState(g)
  const flowOnly = g.sport === 'soccer'
  const isNba = g.league === 'NBA'
  // NBA·KBL·WKBL = 배당 흐름 추천 + 오버롤(체급) 그대로, 예상 스코어 숨김 (2026-12-03 사용자 요청 — 국내 농구도 NBA와 같이)
  // CBA도 같음 (2026-12-07 사용자 요청 — 일정·결과 365Scores, 배당 Bet365 — 2026-12-30)
  const isFlowBasket = isNba || g.league === 'KBL' || g.league === 'WKBL' || g.league === 'CBA'
  const [fat, setFat] = useState<NbaFatPair | null>(null)   // NBA 백투백·이동 (크기 룰 피로 예외, 2026-12-21)
  useEffect(() => { setFat(null); if (!isNba) return; let off = false; loadNbaRecent().then(x => { if (!off) setFat(nbaFatigue(x, g.id)) }).catch(() => {}); return () => { off = true } }, [g.id, isNba])
  // 배구(V리그): 피나클 기록이 있으면 피나클만, 없으면 예전 출처 기록 (2026-12-02 사용자 요청 — 피나클 = 기준, 샤프머니 추적)
  // NBA는 Bet365 (2026-12-26 사용자 요청 — 피나클이 자주 막힘), KBL도 Bet365 (2026-12-29 사용자 요청), WKBL은 늘 피나클만 — 다른 출처로 채우지 않음 (2026-12-03 사용자 요청: 같은 곳 배당이어야 흐름이 진짜)
  const pinOnly = <T extends { source: string | null }>(xs?: T[]) => (isFlowBasket ? xs?.filter(x => isMain(x.source))   // NBA·KBL·CBA = Bet365 (없으면 피나클), WKBL = 피나클
    : g.sport !== 'soccer' && xs?.some(x => x.source === 'pinnacle') ? xs.filter(x => x.source === 'pinnacle') : xs)
  const odds = pinOnly(odds0), lines = pinOnly(lines0)
  const models = useNbaModels(g.id, isNba)
  const preSpread = isNba ? (lines ?? []).filter(x => x.market === 'spread' && x.line != null && dayjs(x.fetched_at).isBefore(g.start)) : []   // 시작 전 핸디 기준점
  const showScore = st !== 'pre' && g.home.score != null && g.away.score != null
  const side = (t: Team, label: string) => (
    <div style={{ flex: 1, textAlign: 'center', minWidth: 0 }}>
      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{label}</div>
      <div style={{ fontSize: 18, fontWeight: 700, marginTop: 2 }}>{koName(t.name)}</div>
      {t.record && <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>{t.record}</div>}
    </div>
  )
  return (
    <div>
      <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span>{g.league} · {mdDay(g.start)} {dayjs(g.start).format('HH:mm')}{g.venue ? ` · ${g.venue}` : ''}{g.note ? ` · ${g.note}` : ''}</span>
        {/* 베팅하기 → 대시보드 베팅 모드의 이 경기 베팅슬립 (사용자 요청). 끝난 경기는 없음 */}
        {onGoBet && st !== 'ended' && (
          <button type="button" className="btn btn-primary" onClick={() => onGoBet({ sport: g.sport, league: g.league, gameId: g.id })}
            style={{ marginLeft: 'auto', padding: '6px 14px', fontSize: 12, fontWeight: 700 }}>베팅하기 →</button>
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 0', borderBottom: '1px solid var(--border)' }}>
        {side(g.home, '홈')}
        <div style={{ textAlign: 'center', minWidth: 80 }}>
          <div style={{ fontSize: showScore ? 24 : 14, fontWeight: 700, color: showScore ? 'var(--text-primary)' : 'var(--text-muted)' }}>
            {showScore ? `${g.home.score} : ${g.away.score}` : 'vs'}
          </div>
          <div style={{ fontSize: 11, color: st === 'live' ? 'var(--gold)' : 'var(--text-muted)', marginTop: 2 }}>
            {st === 'ended' ? '경기 종료' : st === 'live' ? g.status : '경기 전'}
          </div>
        </div>
        {side(g.away, '원정')}
      </div>
      {/* 축구 = 배당 흐름만 (2026-11-28 사용자 요청). NBA는 배당 흐름 + 선수 오버롤 (2026-12-02 사용자 요청으로 오버롤 되살림). 국내 리그는 PlayerOverall 그대로 */}
      {(g.league === 'KBL' || g.league === 'WKBL') && <KrSongBox gameId={g.id} hName={koName(g.home.name)} aName={koName(g.away.name)} />}
      {(g.league === 'KBL' || g.league === 'WKBL') && <KrRuleBox aName={koName(g.away.name)} league={g.league} ou={OU_REC && OU_FLOW_LEAGUES.includes(g.league)} lines={lines} odds={odds} start={g.start} hName={koName(g.home.name)} />}
      {/* Bet365 핸디가 없는 경기도 움직임은 Bet365로 봐서 출처를 거르지 않은 원본을 넘긴다 */}
      {g.league === 'CBA' && <CbaRuleBox lines={lines0} odds={odds0} start={g.start} hName={koName(g.home.name)} aName={koName(g.away.name)} />}
      {isFlowBasket && (NBA_REC || !isNba) && g.league !== 'WKBL' && g.league !== 'KBL' && g.league !== 'CBA' && <NbaFlowBox sizeRule={g.league === 'NBA'} fat={fat} ou={OU_REC && OU_FLOW_LEAGUES.includes(g.league)} lines={lines} odds={odds} start={g.start} hName={koName(g.home.name)} aName={koName(g.away.name)} />}
      {/* V리그 배당 흐름 추천은 2026-12-22 사용자 요청으로 끔 (VB_FLOW_REC) */}
      {g.sport === 'volleyball' && <VbRuleBox gameId={g.id} league={g.league} odds={odds} start={g.start} home={g.home.name ?? ''} away={g.away.name ?? ''} />}
      {VB_FLOW_REC && g.sport === 'volleyball' && <VolleyFlowBox lines={lines} odds={odds} start={g.start} hName={koName(g.home.name)} aName={koName(g.away.name)} />}
      {flowOnly ? <>
        {g.sport === 'soccer' && <SoccerPlusBox league={g.league} gameId={g.id} H={koName(g.home.name)} A={koName(g.away.name)} />}
        {(REV_REC || OUF_REC) && g.sport === 'soccer' && <SoccerRevOuBox gameId={g.id} H={koName(g.home.name)} A={koName(g.away.name)} />}
        {O25_REC && g.sport === 'soccer' && <SoccerOverBox gameId={g.id} />}
        {FW_REC && g.sport === 'soccer' && <SoccerFavBox gameId={g.id} H={koName(g.home.name)} A={koName(g.away.name)} />}
        {/* 예전 '배당 흐름 추천' 칸(SoccerFlowSignal)은 2026-12-10 사용자 요청으로 뺐다 — 구간은 모의베팅 fl_s_sg_* 로 */}
        {g.sport === 'soccer' && <PinFairBox gameId={g.id} home={g.home} away={g.away} />}
        {/* 축구 배당 흐름은 피나클만 (PinFairBox 좌우 칸) — DraftKings 등 다른 출처 변동표는 뺌 (2026-12-03 사용자 요청) */}
      </> : isNba ? (
        // NBA = 배당 흐름(좌) + 외부 모델 3곳(우), 위에 둘을 겹친 그래프 (2027-01-02 사용자 요청). 선수 오버롤·결장은 수집을 꺼서 뺌
        <div style={{ marginTop: 10 }}>
          <NbaFlowChart lines={preSpread} models={models} start={g.start} hName={koName(g.home.name)} aName={koName(g.away.name)} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 420px), 1fr))', gap: 10, alignItems: 'start', marginTop: 10 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minWidth: 0 }}>
              {!NBA_REC && <OddsDirBox d={oddsDir(lines, odds, g.start)} hName={koName(g.home.name)} aName={koName(g.away.name)} />}
              {odds?.length ? <OddsHistory compact list={odds} homeName={koName(g.home.name)} awayName={koName(g.away.name)} /> : null}
              {lines?.length ? <LineHistory list={lines} homeName={koName(g.home.name)} awayName={koName(g.away.name)} /> : null}
            </div>
            <div style={{ minWidth: 0 }}>
              <NbaModelBox rows={models} line={preSpread.length ? Number(preSpread[preSpread.length - 1].line) : null} hName={koName(g.home.name)} aName={koName(g.away.name)} />
            </div>
          </div>
        </div>
      ) : <>
        {/* 좌: 배당 변동 + 예상 스코어 / 우: 선수 오버롤·출전 확률 / 아래: 뉴스 */}
        <PlayerOverall hideScore={isFlowBasket || g.sport === 'volleyball'} league={g.league} gameDate={g.date} home={g.home} away={g.away}
          left={odds?.length || lines?.length ? <>
            {odds?.length ? <OddsHistory compact list={odds} homeName={koName(g.home.name)} awayName={koName(g.away.name)} /> : null}
            {lines?.length ? <LineHistory list={lines} homeName={koName(g.home.name)} awayName={koName(g.away.name)} /> : null}
          </> : null}
          lines={lines?.length ? { spread: lastLine(lines, 'spread'), total: lastLine(lines, 'total') } : null}
          odds={(() => { const l = odds?.[odds.length - 1]; return l?.home_odds && l?.away_odds ? { home: Number(l.home_odds), away: Number(l.away_odds) } : null })()} />
        {/* NBA·KBL 예전 '모의베팅' 상자(MockBetsForGame)는 방법을 정리하면서 뺌 (2026-12-23 사용자 요청) */}
      </>}
      {analysis && !flowOnly && !isFlowBasket && g.sport !== 'volleyball' ? <OverallAnalysisView a={analysis} /> : null}
    </div>
  )
}
