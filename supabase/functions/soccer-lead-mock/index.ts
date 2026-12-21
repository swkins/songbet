// @ts-nocheck
// 자동 생성 (build.mjs) — 직접 고치지 말고 src/main.ts·src/lib/flowSignal.ts를 고친 뒤 다시 묶는다

// supabase/functions/soccer-lead-mock/src/main.ts
import { createClient } from "npm:@supabase/supabase-js@2.45.0";

// src/lib/flowSignal.ts
function plusLineFor(fav, dog) {
  if (fav >= 1.8) return 0.5;
  if (fav >= 1.4) return 1.5;
  if (fav >= 1.1 && fav < 1.4) return 2.5;
  return null;
}
var PLUS_MIN_UP = 0.5;
var PLUS_05_MAX_UP = 4;
var PLUS_DRAW_UP = 1;
var PLUS_SIG_FILTER = false;
var pr3 = (x) => {
  const ih = 1 / x.h, ia = 1 / x.a, id = x.d && x.d > 1 ? 1 / x.d : 0, s = ih + ia + id;
  return { h: ih / s, a: ia / s, d: id / s };
};
function plusPick(hist) {
  if (!hist.length) return null;
  const o = hist[0], n2 = hist[hist.length - 1];
  const fav = n2.h <= n2.a ? "home" : "away", dog = fav === "home" ? "away" : "home";
  const favOpen = fav === "home" ? o.h : o.a, favNow = fav === "home" ? n2.h : n2.a;
  const dogOpen = dog === "home" ? o.h : o.a, dogNow = dog === "home" ? n2.h : n2.a;
  const line = plusLineFor(favNow, dogNow);
  const up = favNow >= favOpen, down = dogNow <= dogOpen, same = favNow === favOpen && dogNow === dogOpen;
  const both = !!(o.d && n2.d);
  const p0 = pr3(both ? o : { h: o.h, a: o.a }), p1 = pr3(both ? n2 : { h: n2.h, a: n2.a });
  const dogUp = +((dog === "home" ? p1.h - p0.h : p1.a - p0.a) * 100).toFixed(2);
  let rec = 0, prev = null;
  for (const x of hist) {
    const q = pr3(both ? x : { h: x.h, a: x.a }), v = q.h - q.a;
    if (prev != null && Math.abs(v - prev) >= 2e-3) rec = Math.sign(v - prev);
    prev = v;
  }
  const recFav = rec !== 0 && rec > 0 === (fav === "home");
  const drawUp = both ? +((p1.d - p0.d) * 100).toFixed(2) : null;
  const rule = !!line && up && down && !same;
  const over05 = line === 0.5 && dogUp >= PLUS_05_MAX_UP;
  const dogSig = dogUp >= PLUS_MIN_UP, drawSig = drawUp != null && drawUp >= PLUS_DRAW_UP;
  const sig = rule && (!PLUS_SIG_FILTER || dogSig || drawSig);
  const favWin = FW_REC && favNow >= FW_MIN && favNow < FW_MAX;
  const pass = sig && !favWin;
  const stars = pass ? over05 ? 1 : Math.max(1, (dogSig && drawSig ? 3 : dogSig || drawSig ? 2 : 1) - (recFav ? 1 : 0)) : 0;
  let why;
  const mv = `정배 ${favOpen.toFixed(2)} → ${favNow.toFixed(2)} · 역배 ${dogOpen.toFixed(2)} → ${dogNow.toFixed(2)} · 역배 확률 ${dogUp >= 0 ? "+" : ""}${dogUp.toFixed(1)}%p${drawUp != null ? ` · 무 확률 ${drawUp >= 0 ? "+" : ""}${drawUp.toFixed(1)}%p` : ""}`;
  if (!line) why = "정배 1.10 미만 — 룰 밖";
  else if (hist.length < 2 || same) why = "오픈 이후 배당 변동 없음";
  else if (!rule) why = `${up ? "" : `정배 안 오름(${favOpen.toFixed(2)} → ${favNow.toFixed(2)})`}${!up && !down ? " · " : ""}${down ? "" : `역배 안 떨어짐(${dogOpen.toFixed(2)} → ${dogNow.toFixed(2)})`}`;
  else if (!sig) why = `${mv} — 역배 0.5%p·무 1%p 미만 노이즈`;
  else if (!pass) why = `${mv} — 정배 ${favNow.toFixed(2)}(1.30~1.44)라 정배 승과 겹침 → 정배 승만 추천`;
  else why = `${mv} · ${dogSig && drawSig ? "역배+무 신호" : dogSig ? "역배 신호" : drawSig ? "무 신호" : "신호 약함 (롤링)"}${over05 ? " · 역배 4%p 이상 몰림 — ★ 하나 (테스트)" : recFav ? " · 최근 움직임 정배 쪽 ★−1" : ""}`;
  return { line, fav, dog, favOpen, favNow, dogOpen, dogNow, dogUp, drawUp, dogSig, drawSig, recFav, rule, ok: pass, stars, why };
}
var FW_REC = true;
var FW_SITE_K = 0.96;
function fwSiteMin(pinOdds) {
  return Math.max(FW_MIN, Math.ceil(pinOdds * FW_SITE_K * 100 - 1e-9) / 100);
}
var FW_MIN = 1.3;
var FW_MAX = 1.45;
var FW_STRONG_LO = 2;
var FW_STRONG_HI = 4;
function favWinPick(hist) {
  if (hist.length < 1) return null;
  const o = hist[0], n2 = hist[hist.length - 1];
  const fav = n2.h <= n2.a ? "home" : "away";
  const favOpen = fav === "home" ? o.h : o.a, favNow = fav === "home" ? n2.h : n2.a;
  const both = !!(o.d && n2.d);
  const p0 = pr3(both ? o : { h: o.h, a: o.a }), p1 = pr3(both ? n2 : { h: n2.h, a: n2.a });
  const favUp = +((fav === "home" ? p1.h - p0.h : p1.a - p0.a) * 100).toFixed(2);
  const drawDn = both ? +((p0.d - p1.d) * 100).toFixed(2) : null;
  const inOdds = favNow >= FW_MIN && favNow < FW_MAX;
  const moved = hist.length >= 2;
  const ok = FW_REC && inOdds;
  const stars = ok ? favUp >= FW_STRONG_LO && favUp < FW_STRONG_HI ? 2 : 1 : 0;
  const mv = `정배 ${favOpen.toFixed(2)} → ${favNow.toFixed(2)} · 정배 확률 ${favUp >= 0 ? "+" : ""}${favUp.toFixed(1)}%p${drawDn != null ? ` · 무 확률 ${drawDn > 0 ? "−" : "+"}${Math.abs(drawDn).toFixed(1)}%p` : ""}`;
  const why = !inOdds ? `정배 ${favNow.toFixed(2)} — 1.30~1.44 밖` : !moved ? `오픈 이후 배당 변동 없음 — 롤링 ★ · 사이트 ${fwSiteMin(favNow).toFixed(2)}↑` : `${mv}${stars === 2 ? " · 2~4%p ★★" : " — 롤링 ★"} · 사이트 ${fwSiteMin(favNow).toFixed(2)}↑`;
  return { ok, stars, fav, favOpen, favNow, favUp, drawDn, why };
}
var FS_REC = true;
var FS_MIN = 0.02;
function favSteamPick(hist, main) {
  if (hist.length < 2) return null;
  const o = hist[0], n2 = hist[hist.length - 1];
  const both = !!(o.d && n2.d);
  const P = (x) => pr3(both ? x : { h: x.h, a: x.a });
  const p0 = P(o), p1 = P(n2);
  const dp = (p1.h - p0.h - (p1.a - p0.a)) / 2;
  const ko = (s) => s === "home" ? "홈" : "원정";
  const pp = `${(Math.abs(dp) * 100).toFixed(1)}%p`;
  const ms = dp >= FS_MIN ? "home" : dp <= -FS_MIN ? "away" : null;
  if (!ms) return { ok: false, side: null, line: null, odds: null, dp, why: `오픈 대비 흐름 ${pp} — 2%p 미만` };
  const os = ms === "home" ? "away" : "home";
  if (!main) return { ok: false, side: os, line: null, odds: null, dp, why: `${ko(ms)} 쪽으로 ${pp} 몰림 · 피나클 핸디 없음` };
  const line = os === "home" ? main.line : -main.line;
  const odds = os === "home" ? main.h : main.a;
  const ok = FS_REC && line > 0;
  return { ok, side: os, line, odds, dp, why: ok ? `${ko(ms)}(정배) 쪽으로 ${pp} 몰림 → 반대 ${ko(os)} +${line} — 롤링` : `${ko(ms)} 쪽으로 ${pp} 몰림 · 반대쪽이 마이너스 핸디 — 역배 쪽만 추천` };
}

// supabase/functions/soccer-lead-mock/src/main.ts
var HOURS = Array.from({ length: 24 }, (_, i) => i + 1);
var OPEN_H = 72;
var sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
var kst = (ms) => new Date(ms + 9 * 36e5).toISOString().slice(0, 10);
var key = (r, h) => `soc_lead_${r}_${String(h).padStart(2, "0")}`;
var n = (v) => v == null ? null : Number(v);
Deno.serve(async (req) => {
  let body = {};
  try {
    body = await req.json();
  } catch {
  }
  const now = Date.now();
  const from = body.from ? Date.parse(body.from) : now;
  const { data: sch } = await sb.from("game_schedules").select("league, games").eq("sport", "soccer").gte("game_date", kst(Math.min(from, now) - 864e5));
  const info = /* @__PURE__ */ new Map();
  for (const s of sch ?? []) for (const g of s.games ?? []) info.set(g.id, { league: s.league, home: g.home?.name, away: g.away?.name });
  const { data: mus } = await sb.from("pin_matchups").select("matchup_id, game_id, start_at").not("game_id", "is", null).gt("start_at", new Date(from).toISOString()).lte("start_at", new Date(now + 24 * 36e5).toISOString());
  const games = (mus ?? []).filter((m) => info.has(m.game_id)).map((m) => ({ ...m, st: Date.parse(m.start_at) }));
  const due = games.flatMap((g) => HOURS.filter((h) => g.st - h * 36e5 <= now).map((h) => ({ g, h })));
  if (!due.length) return Response.json({ placed: 0 });
  const gids = [...new Set(due.map((d) => d.g.game_id))];
  const done = /* @__PURE__ */ new Set();
  for (let i = 0; i < gids.length; i += 100) {
    for (let f = 0; ; f += 1e3) {
      const { data } = await sb.from("mock_bets").select("game_id, strategy").eq("timing", "lead").like("strategy", "soc_lead_%").in("game_id", gids.slice(i, i + 100)).range(f, f + 999);
      for (const r of data ?? []) done.add(`${r.game_id}|${r.strategy.slice(-2)}`);
      if (!data || data.length < 1e3) break;
    }
  }
  const todo = due.filter((d) => !done.has(`${d.g.game_id}|${String(d.h).padStart(2, "0")}`));
  if (!todo.length) return Response.json({ placed: 0 });
  const muIds = [...new Set(todo.map((d) => d.g.matchup_id))];
  const P = [];
  for (let i = 0; i < muIds.length; i += 100) {
    for (let f = 0; ; f += 1e3) {
      const { data } = await sb.from("pin_odds").select("matchup_id, market, line, p1, p2, p3, fetched_at").in("matchup_id", muIds.slice(i, i + 100)).in("market", ["ml", "spread"]).order("fetched_at").order("id").range(f, f + 999);
      P.push(...data ?? []);
      if (!data || data.length < 1e3) break;
    }
  }
  const rows = [];
  for (const { g, h } of todo) {
    const betT = g.st - h * 36e5, bt = new Date(betT).toISOString(), cut = new Date(g.st - OPEN_H * 36e5).toISOString();
    const mine = P.filter((r) => r.matchup_id === g.matchup_id && Date.parse(r.fetched_at) <= betT);
    const ml = mine.filter((r) => r.market === "ml" && n(r.p1) > 1 && n(r.p3) > 1);
    if (!ml.length) continue;
    let bi = -1;
    ml.forEach((r, i) => {
      if (Date.parse(r.fetched_at) <= Date.parse(cut)) bi = i;
    });
    const seq = bi < 0 ? ml : ml.slice(bi);
    const hist = seq.map((r) => ({ h: n(r.p1), a: n(r.p3), d: n(r.p2) }));
    const ah = /* @__PURE__ */ new Map();
    for (const r of mine) if (r.market === "spread" && n(r.p1) > 1 && n(r.p3) > 1) ah.set(Number(r.line), { h: n(r.p1), a: n(r.p3), t: r.fetched_at });
    let main = null;
    for (const [line, v] of ah) {
      if (Date.parse(v.t) < betT - 2 * 864e5) continue;
      if (!main || Math.abs(v.h - v.a) < Math.abs(main.h - main.a)) main = { line, h: v.h, a: v.a };
    }
    const last = ml[ml.length - 1];
    const base = {
      sport: "soccer",
      league: info.get(g.game_id).league,
      game_id: g.game_id,
      game_date: kst(g.st),
      start_at: g.start_at,
      home: info.get(g.game_id).home,
      away: info.get(g.game_id).away,
      timing: "lead",
      market: "spread",
      placed_at: bt
    };
    const picks = {};
    const fw = favWinPick(hist);
    if (fw?.ok) picks.fw = { side: fw.fav, line: fw.fav === "home" ? -0.5 : 0.5, odds: fw.fav === "home" ? n(last.p1) : n(last.p3), ctx: { stars: fw.stars, why: fw.why, fav_up: fw.favUp } };
    const pl = plusPick(hist);
    if (pl?.ok && pl.line) {
      const hl = pl.dog === "home" ? pl.line : -pl.line, a = ah.get(hl);
      picks.plus = { side: pl.dog, line: hl, odds: a ? pl.dog === "home" ? a.h : a.a : 1.91, ctx: { stars: pl.stars, why: pl.why, dog_up: pl.dogUp, draw_up: pl.drawUp, odds_est: !a } };
    }
    const fs = favSteamPick(hist, main);
    if (fs?.ok && fs.side && fs.line != null) picks.fs = { side: fs.side, line: fs.side === "home" ? fs.line : -fs.line, odds: fs.odds, ctx: { why: fs.why, dp: +(fs.dp * 100).toFixed(2) } };
    const first = picks.fw ? "fw" : picks.plus ? "plus" : picks.fs ? "fs" : null;
    if (first) picks.all = { ...picks[first], ctx: { ...picks[first].ctx, rule: first } };
    for (const [r, p] of Object.entries(picks)) {
      if (!p.odds) continue;
      rows.push({ ...base, strategy: key(r, h), side: p.side, line: p.line, odds: p.odds, ctx: { ...p.ctx, lead_h: h, open_at: seq[0].fetched_at, rows: hist.length, ml_at: last.fetched_at } });
    }
  }
  const real = rows;
  for (let i = 0; i < real.length; i += 500) {
    const { error } = await sb.from("mock_bets").upsert(real.slice(i, i + 500), { onConflict: "game_id,timing,strategy", ignoreDuplicates: true });
    if (error) return Response.json({ error: error.message }, { status: 500 });
  }
  return Response.json({ placed: real.length, checked: todo.length });
});
