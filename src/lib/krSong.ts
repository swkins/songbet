// 농구 송모델 (KBL·WKBL 시험, 2027-01-02 사용자 요청) — 계산은 DB 함수 kr_song_calc 한 곳(supabase/kr_song.sql), 여기는 받아서 보여 주기만
import { supabase } from './supabase'

export interface KrSongTeam { v: number | null; n: number; games: { d: string; opp: string; h: boolean; m: number; e: number }[]; b2b: boolean; out: string | null; cw: number; cl: number; three: number }
export interface KrSong { gid: string; home: KrSongTeam; away: KrSongTeam; p: number | null; pm: number; /** 경기력·백투백·외국인 결장·시즌 접전 운·3점슛 운 (홈 쪽 logit) */ z: number[]; side: 'home' | 'away'; d: number; lv: '강' | '중' | '미세'; line: number | null; /** 지금 승 배당·핸디 배당 */ ho?: number; ao?: number; lh?: number | null; la?: number | null }

let cache: { at: number; p: Promise<Record<string, KrSong>> } | null = null
/** 경기 id → 송모델 (5분 캐시) */
export function loadKrSong(): Promise<Record<string, KrSong>> {
  if (cache && Date.now() - cache.at < 300e3) return cache.p
  const p = (async () => {
    const { data, error } = await supabase.rpc('kr_song_now')
    if (error) throw error
    return Object.fromEntries(((data ?? []) as KrSong[]).map(x => [x.gid, x]))
  })()
  cache = { at: Date.now(), p }
  p.catch(() => { cache = null })
  return p
}
