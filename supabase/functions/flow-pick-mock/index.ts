// @ts-nocheck
// 자동 생성 (build.mjs) — 직접 고치지 말고 src/main.ts·src/lib/flowPick.ts를 고친 뒤 다시 묶는다

// supabase/functions/flow-pick-mock/src/main.ts
import { createClient } from "npm:@supabase/supabase-js@2.45.0";

// src/lib/b365Open.ts
function withB365Open(list, b) {
  const h = Number(b?.open_home), a = Number(b?.open_away);
  const i = list.findIndex((r) => r.source === "pinnacle");
  if (i < 0 || list[i].b365 || !(h > 1) || !(a > 1)) return list;
  const p = list[i];
  const open = { ...p, id: -365, home_odds: h, away_odds: a, open_home: null, open_away: null, home_tickets: null, b365: true, fetched_at: new Date(Date.parse(p.fetched_at) - 6e4).toISOString() };
  return [...list.slice(0, i), open, ...list.slice(i)];
}

// src/lib/fatigue.ts
var NBA_ARENA = {
  "Atlanta Hawks": [33.757, -84.396, 0],
  "Boston Celtics": [42.366, -71.062, 0],
  "Brooklyn Nets": [40.683, -73.976, 0],
  "Charlotte Hornets": [35.225, -80.839, 0],
  "Chicago Bulls": [41.881, -87.674, -1],
  "Cleveland Cavaliers": [41.497, -81.688, 0],
  "Dallas Mavericks": [32.79, -96.81, -1],
  "Denver Nuggets": [39.749, -105.008, -2],
  "Detroit Pistons": [42.341, -83.055, 0],
  "Golden State Warriors": [37.768, -122.388, -3],
  "Houston Rockets": [29.751, -95.362, -1],
  "Indiana Pacers": [39.764, -86.155, 0],
  "LA Clippers": [33.945, -118.343, -3],
  "Los Angeles Lakers": [34.043, -118.267, -3],
  "Memphis Grizzlies": [35.138, -90.051, -1],
  "Miami Heat": [25.781, -80.188, 0],
  "Milwaukee Bucks": [43.045, -87.917, -1],
  "Minnesota Timberwolves": [44.979, -93.276, -1],
  "New Orleans Pelicans": [29.949, -90.082, -1],
  "New York Knicks": [40.751, -73.993, 0],
  "Oklahoma City Thunder": [35.463, -97.515, -1],
  "Orlando Magic": [28.539, -81.384, 0],
  "Philadelphia 76ers": [39.901, -75.172, 0],
  "Phoenix Suns": [33.446, -112.071, -2],
  "Portland Trail Blazers": [45.532, -122.667, -3],
  "Sacramento Kings": [38.58, -121.5, -3],
  "San Antonio Spurs": [29.427, -98.438, -1],
  "Toronto Raptors": [43.643, -79.379, 0],
  "Utah Jazz": [40.768, -111.901, -2],
  "Washington Wizards": [38.898, -77.021, 0]
};
function km(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function nbaArenaKm(a, b) {
  const x = NBA_ARENA[a], y = NBA_ARENA[b];
  return x && y ? Math.round(km(x, y)) : null;
}

// src/lib/flowPick.ts
var LINE_MIN = 1;
var SAME_MIN = 1.5;
var ML_MIN = 2;
var ML_STRONG = 4.5;
var RUN_FOLLOW = false;
var STREAK_N = 3;
var NEAR_P = 1;
var CLASH_P = 2;
var GOLD = [
  { tier: "S", lo: 6.5, hi: 9.5, stars: 3 },
  { tier: "A", lo: 10.5, hi: 12.5, stars: 2 },
  { tier: "B", lo: 5.5, hi: 5.5, stars: 2 },
  { tier: "B", lo: 13.5, hi: 14.5, stars: 2 }
];
var SMALL_PLUS = 4.5;
var RECENT_H = 6;
var REV_WARN = 0.75;
var halfLine = (x) => Number.isInteger(x) ? x + 0.5 : x;
var prob = (h, a) => 1 / h / (1 / h + 1 / a);
var clampS = (n) => Math.max(0, Math.min(5, n));
var r1 = (x) => Math.round(x * 10) / 10;
function pathOf(steps, side) {
  const d = steps.filter((x) => x !== 0);
  let streak = 0;
  for (let i = d.length - 1; i >= 0; i--) {
    if (Math.sign(d[i]) === side) streak++;
    else break;
  }
  let flips = 0;
  for (let i = 1; i < d.length; i++) if (Math.sign(d[i]) !== Math.sign(d[i - 1])) flips++;
  const last4 = d.slice(-4);
  let f4 = 0;
  for (let i = 1; i < last4.length; i++) if (Math.sign(last4[i]) !== Math.sign(last4[i - 1])) f4++;
  return { streak, flips, choppy: flips >= 2 && (streak === 0 || f4 >= 2) };
}
function lastRun(steps, scale = 1) {
  const d = steps.filter((x) => x !== 0);
  if (!d.length) return { dir: 0, n: 0, sum: 0 };
  const dir = Math.sign(d[d.length - 1]);
  let n = 0, sum = 0;
  for (let i = d.length - 1; i >= 0 && Math.sign(d[i]) === dir; i--) {
    n++;
    sum += d[i];
  }
  return { dir, n, sum: r1(sum * scale) };
}
function mlFlow(odds, start) {
  const cut = start ? Date.parse(start) : Infinity;
  const rows0 = (odds ?? []).filter((r) => r.home_odds && r.away_odds && Date.parse(r.fetched_at) < cut);
  if (!rows0.length) return null;
  const source = rows0[rows0.length - 1].source;
  const rows = rows0.filter((r) => r.source === source);
  const first = rows[0], last = rows[rows.length - 1];
  const pin = source === "pinnacle";
  const openH = Number(pin ? first.home_odds : last.open_home ?? first.open_home ?? first.home_odds), openA = Number(pin ? first.away_odds : last.open_away ?? first.open_away ?? first.away_odds);
  const nowH = Number(last.home_odds), nowA = Number(last.away_odds);
  if (!openH || !openA) return null;
  const ps = [prob(openH, openA), ...rows.map((r) => prob(Number(r.home_odds), Number(r.away_odds)))];
  const dHome = r1((ps[ps.length - 1] - ps[0]) * 100);
  const side = dHome > 0 ? "home" : dHome < 0 ? "away" : null;
  const steps = ps.slice(1).map((p, i) => Math.abs(p - ps[i]) < 2e-3 ? 0 : p - ps[i]);
  const pa = side ? pathOf(steps, side === "home" ? 1 : -1) : { streak: 0, choppy: false };
  return { source, openH, openA, nowH, nowA, dHome, side, pp: Math.abs(dHome), streak: pa.streak, choppy: pa.choppy, run: lastRun(steps, 100), b365: !!first.b365 };
}
function nbaFlow(lines, odds, startAt) {
  const cut = startAt ? Date.parse(startAt) : Infinity;
  const sp = (lines ?? []).filter((l) => l.market === "spread" && Date.parse(l.fetched_at) < cut);
  const ml = mlFlow(odds, startAt);
  if (!sp.length && !ml) return null;
  const first = sp[0], last = sp[sp.length - 1];
  const pin = first?.source === "pinnacle";
  const open = sp.length ? pin ? first.line : first.open_line ?? last.open_line ?? first.line : null;
  const start = sp.length ? first.line : null;
  const now = sp.length ? last.line : null;
  const move = start != null && now != null ? r1(now - start) : 0;
  const openMove = open != null && now != null ? r1(now - open) : 0;
  const changes = sp.reduce((n, r, i) => n + (i && r.line !== sp[i - 1].line ? 1 : 0), 0);
  const notes = [];
  if (open != null && start != null && open !== start) notes.push(`오픈 ${fmt(open)} → 실제 시작 ${fmt(start)} (오픈은 미리 잡은 값으로 보고 실제 시작 기준)`);
  const useOpen = Math.abs(move) < LINE_MIN && Math.abs(openMove) >= 1.5;
  const lm = useOpen ? openMove : move;
  const lineSide = lm < 0 ? "home" : lm > 0 ? "away" : null;
  const fav = open != null && open !== 0 ? open < 0 ? "home" : "away" : ml ? ml.openH < ml.openA ? "home" : ml.openH > ml.openA ? "away" : null : null;
  const lv = [];
  sp.forEach((r, i) => {
    const prev = lv[lv.length - 1], next = sp[i + 1]?.line;
    if (prev != null && r.line === prev) return;
    if (prev != null && next != null && next === prev && sp.slice(i + 1).length > 0 && sp.filter((x) => x.line === r.line).length === 1) return;
    lv.push(r.line);
  });
  const lsteps = lv.slice(1).map((v, i) => -(v - lv[i]));
  let same = null;
  if (now != null) {
    let k = sp.length - 1;
    while (k > 0 && sp[k - 1].line === now) k--;
    const seg2 = sp.slice(k).filter((r) => r.home_odds && r.away_odds);
    if (seg2.length >= 2) {
      const ps = seg2.map((r) => prob(Number(r.home_odds), Number(r.away_odds)));
      const dHome = r1((ps[ps.length - 1] - ps[0]) * 100);
      const steps = ps.slice(1).map((p, i) => Math.abs(p - ps[i]) < 2e-3 ? 0 : p - ps[i]);
      const pa = dHome ? pathOf(steps, dHome > 0 ? 1 : -1) : { streak: 0, choppy: false };
      same = { line: now, dHome, streak: pa.streak, choppy: pa.choppy, run: lastRun(steps, 100) };
    }
  }
  const sameSide = same && Math.abs(same.dHome) >= SAME_MIN ? same.dHome > 0 ? "home" : "away" : null;
  const mlSide = ml?.side && ml.pp >= ML_MIN ? ml.side : null;
  const sideTxt = (s) => s === "home" ? "홈" : "원정";
  const dirSide = (d) => d > 0 ? "home" : d < 0 ? "away" : null;
  const micOf = (name, net, streak, run) => Math.abs(net) >= NEAR_P ? { name, side: dirSide(net), pp: Math.abs(net), streak, run, net } : null;
  const mics = [same ? micOf("핸디 배당", same.dHome, same.streak, same.run) : null, ml ? micOf("일반승", ml.dHome, ml.streak, ml.run) : null].filter((x) => !!x);
  const micBest = mics.length ? mics.reduce((a, b) => b.pp > a.pp ? b : a) : null;
  const microAgree = mics.length === 2 && mics[0].side === mics[1].side;
  const microClash = mics.length === 2 && !microAgree;
  const lineRun = lastRun(lsteps);
  const mlRows = ml ? (odds ?? []).filter((r) => r.home_odds && r.away_odds && r.source === ml.source && Date.parse(r.fetched_at) < cut) : [];
  const lastT = Math.max(...[...sp, ...mlRows].map((r) => Date.parse(r.fetched_at)));
  let seg = [];
  if (now != null) {
    let k = sp.length - 1;
    while (k > 0 && sp[k - 1].line === now) k--;
    seg = sp.slice(k);
  }
  const changeT = changes && seg.length ? Date.parse(seg[0].fetched_at) : -Infinity;
  const fromT = Math.max(changeT, lastT - RECENT_H * 36e5);
  const winOf = (rows) => {
    const v = rows.filter((r) => r.home_odds && r.away_odds);
    if (!v.length) return null;
    let base = v[0];
    for (const r of v) {
      if (Date.parse(r.fetched_at) <= fromT) base = r;
      else break;
    }
    const inW = v.filter((r) => Date.parse(r.fetched_at) > fromT);
    if (!inW.length) return null;
    const ps = [base, ...inW].map((r) => prob(Number(r.home_odds), Number(r.away_odds)));
    const steps = ps.slice(1).map((p, i) => Math.abs(p - ps[i]) < 2e-3 ? 0 : p - ps[i]);
    return { d: r1((ps[ps.length - 1] - ps[0]) * 100), run: lastRun(steps, 100) };
  };
  const recHc = winOf(seg), recMl = winOf(mlRows);
  const recent = recHc || recMl ? { from: new Date(fromT).toISOString(), hc: recHc?.d ?? null, ml: recMl?.d ?? null } : null;
  let flipped = false;
  let side = "home", level = 0, stars = 0, verdict = "", why = "";
  let clash = false, watch = false;
  let gold = null;
  const lower = [];
  if (lineSide && Math.abs(lm) >= LINE_MIN) {
    level = 1;
    side = lineSide;
    const m = Math.abs(lm);
    stars = m >= 2 ? 4 : 3;
    const pa = pathOf(lsteps, side === "home" ? 1 : -1);
    verdict = `1순위 라인 변경 ${m}점`;
    why = `기준점 ${sideTxt(side)} 쪽으로 ${m}점${useOpen ? " (오픈 기준)" : ""}`;
    if (useOpen) {
      stars--;
      notes.push("실제 시작 이후엔 거의 안 움직임 — 오픈 기준이라 ★−1");
    }
    if (pa.choppy) {
      stars--;
      watch = true;
      notes.push(`라인이 왔다갔다 (방향 ${pa.flips}번 바뀜) → 지켜보기 ★−1`);
    }
    const toward2 = fav ? fav === side ? "fav" : "dog" : null;
    if (toward2 === "dog" && m >= 2.5) notes.push("역배 쪽 2.5점+ — 과거 두 기간 모두 55~57%");
    lower.push({ name: "같은 라인 배당", side: sameSide, pp: Math.abs(same?.dHome ?? 0) }, { name: "일반승", side: mlSide, pp: ml?.pp ?? 0 });
  } else if (sameSide && same) {
    level = 2;
    side = sameSide;
    stars = Math.abs(same.dHome) >= 3 ? 3 : 2;
    verdict = "2순위 같은 라인 배당 하락";
    why = `기준점 ${fmt(same.line)} 그대로인데 ${sideTxt(side)} 쪽 배당 하락 (확률 +${Math.abs(same.dHome)}%p)`;
    if (same.choppy) {
      stars--;
      watch = true;
      notes.push("배당이 왔다갔다 → 지켜보기 ★−1");
    }
    lower.push({ name: "일반승", side: mlSide, pp: ml?.pp ?? 0 });
  } else if (mlSide && ml) {
    level = 3;
    side = mlSide;
    stars = ml.pp >= ML_STRONG ? 2 : 1;
    verdict = "3순위 일반승 배당 하락";
    why = `기준점·핸디 배당 그대로인데 일반승 ${sideTxt(side)} 쪽 확률 +${ml.pp}%p`;
    if (ml.choppy) {
      stars--;
      watch = true;
      notes.push("일반승이 왔다갔다 → 지켜보기 ★−1");
    }
  } else if (lineSide) {
    level = 4;
    side = lineSide;
    stars = 1;
    verdict = "4순위 라인 미세 신호";
    why = `기준점 오픈 대비 ${sideTxt(side)} 쪽으로 ${Math.abs(lm)}점 (1점 미만 — 미세)`;
    if (mics.length && mics.every((m) => m.side === side)) {
      stars++;
      notes.push("배당도 오픈 대비 같은 쪽 → ★+1");
    } else if (mics.some((m) => m.side !== side)) notes.push("배당은 오픈 대비 반대로 조금 — 라인 우선");
  } else if (micBest) {
    level = 5;
    side = micBest.side;
    stars = 1;
    verdict = "5순위 배당 미세 신호";
    why = `기준점 그대로 · ${mics.map((m) => `${m.name} 오픈 대비 ${sideTxt(m.side)} 쪽 +${m.pp}%p`).join(" · ")}`;
    if (microAgree) {
      stars++;
      notes.push("핸디 배당·일반승 둘 다 같은 쪽 → ★+1");
    } else if (microClash) notes.push(`핸디 배당과 일반승이 반대 — 오픈 대비 더 크게 움직인 쪽(${micBest.name})`);
  } else {
    const nets = [same ? { name: "핸디 배당", net: same.dHome } : null, ml ? { name: "일반승", net: ml.dHome } : null].filter((x) => !!x && x.net !== 0);
    if (nets.length) {
      const nb = nets.reduce((a, b) => Math.abs(b.net) > Math.abs(a.net) ? b : a);
      level = 5;
      side = dirSide(nb.net);
      stars = 1;
      verdict = "5순위 배당 미세 신호";
      why = `기준점 그대로 · ${nb.name} 오픈 대비 ${sideTxt(side)} 쪽 +${Math.abs(nb.net)}%p (아주 작음)`;
    } else {
      const L = now ?? open;
      const dogSide = L != null && L !== 0 ? L > 0 ? "home" : "away" : null;
      const g = L != null ? GOLD.find((z) => Math.abs(L) >= z.lo && Math.abs(L) <= z.hi) : void 0;
      if (dogSide && g && L != null) {
        level = 6;
        side = dogSide;
        stars = g.stars;
        gold = { tier: g.tier, line: Math.abs(L) };
        verdict = `6순위 황금 플핸 ${g.tier}구간`;
        why = `배당 변동 없음 · 역배 ${sideTxt(side)} +${Math.abs(L)} — 룰북 플핸 ${g.tier}구간, 플핸 배당 1.90 이상일 때만`;
      } else {
        side = "home";
        stars = 0;
        verdict = "롤링 — 홈";
        why = `배당 변동 없음${L != null ? ` · 기준점 ${fmt(L)}는 황금 플핸 구간 밖` : ""} — 홈 위주`;
      }
    }
  }
  if (RUN_FOLLOW && !flipped) {
    const rns = [];
    if (lineRun.dir && Math.abs(lineRun.sum) >= 0.5) rns.push({ name: "라인", side: dirSide(lineRun.dir), n: lineRun.n, sum: Math.abs(lineRun.sum), unit: "점", big: Math.abs(lineRun.sum) >= 1 });
    for (const [name, run] of [["핸디 배당", same?.run], ["일반승", ml?.run]])
      if (run?.dir && Math.abs(run.sum) >= 0.5) rns.push({ name, side: dirSide(run.dir), n: run.n, sum: Math.abs(run.sum), unit: "%p", big: Math.abs(run.sum) >= 2 });
    {
      const keep = rns.filter((r) => !fav || r.side !== fav);
      rns.length = 0;
      rns.push(...keep);
    }
    const best = rns.length ? rns.reduce((x, y) => y.n > x.n || y.n === x.n && y.name === "라인" && x.name !== "라인" || y.n === x.n && y.unit === x.unit && y.sum > x.sum ? y : x) : null;
    const txt = (r) => `${r.name} 최근 ${sideTxt(r.side)} 쪽 ${r.n}번 연속 (${r.sum}${r.unit})`;
    if (best && best.n >= 2) {
      if (best.side === side) {
        const add = best.n >= STREAK_N ? 2 : 1;
        stars += add;
        notes.push(`${txt(best)} → ★+${add}`);
      } else {
        const old = { side, verdict, stars };
        flipped = true;
        side = best.side;
        stars = (best.big ? 3 : 2) + (best.n >= STREAK_N ? 1 : 0);
        if (level === 0 || level === 6) level = 5;
        notes.unshift(`처음 판단: ${sideTxt(old.side)} ${old.verdict} ★${clampS(old.stars)} (오픈 대비)`);
        notes.push(`${txt(best)} → 최근 연속 흐름 우선이라 그쪽으로${best.big ? " · 크게 움직여 ★3" : ""}${best.n >= STREAK_N ? " · 3번+ 연속 ★+1" : ""}`);
        verdict = `최근 ${best.n}번 연속 반대 → 뒤집기 (${old.verdict.replace(/^\d순위 /, "")} 반대)`;
        why = `오픈 대비는 ${sideTxt(old.side)} 쪽이지만 ${txt(best)}`;
        lower.length = 0;
        watch = false;
      }
    }
  }
  if (level === 5 && !flipped && fav && side === fav) {
    notes.unshift(`처음 판단: ${sideTxt(side)} 5순위 배당 미세 신호 (정배 쪽)`);
    notes.push("미세 신호가 정배 쪽 — 모의베팅 40건 38% → 역배 플핸으로");
    side = fav === "home" ? "away" : "home";
    stars = 1;
    verdict = "5순위 미세 신호 정배 쪽 → 역배 플핸";
    lower.length = 0;
  }
  if (level >= 1 && level <= 5 && recent) {
    const sg = side === "home" ? 1 : -1;
    const opp = r1([recHc, recMl].reduce((a, w) => a - (w ? sg * w.d : 0), 0));
    const since = changes && Date.parse(seg[0]?.fetched_at ?? "") === fromT ? "마지막 라인 변경 이후" : `최근 ${RECENT_H}시간`;
    if (opp >= REV_WARN) notes.push(`${since} 반대 쪽으로 ${opp}%p (참고)`);
    else if (opp <= -REV_WARN) notes.push(`${since}도 같은 쪽 (+${-opp}%p) — 최근 흐름 일치`);
  }
  for (const x of lower) {
    if (x.side && x.side !== side && x.pp >= CLASH_P) {
      clash = true;
      stars--;
      notes.push(`${x.name}은 반대(${sideTxt(x.side)} 쪽 +${x.pp}%p) → 엇갈림 ★−1`);
    } else if (x.side === side) notes.push(`${x.name}도 같은 쪽 (+${x.pp}%p)`);
  }
  const toward = fav ? fav === side ? "fav" : "dog" : null;
  if (level >= 1 && level <= 5 && toward === "fav") {
    stars--;
    notes.push("정배 쪽 흐름 — 역배 쪽보다 약함 (모의베팅 52% vs 66%) → ★−1");
  }
  const sideLineOpen = (start ?? open) == null ? null : side === "home" ? start ?? open : -(start ?? open);
  const sideLineNow = now == null ? null : side === "home" ? now : -now;
  const betLine = sideLineNow == null ? null : halfLine(sideLineNow);
  if (betLine != null && sideLineNow != null && betLine !== sideLineNow) notes.push(`기준점 ${fmt(sideLineNow)}는 정수(적특 가능) → ${fmt(betLine)}로 추천`);
  if (level && level < 6 && betLine != null && betLine > 0) {
    const g = GOLD.find((z) => betLine >= z.lo && betLine <= z.hi);
    if (g) {
      stars++;
      gold = { tier: g.tier, line: betLine };
      notes.push(`플핸 +${betLine}는 황금 ${g.tier}구간 → ★+1`);
    } else if (betLine <= SMALL_PLUS) {
      stars--;
      notes.push(`작은 플핸 +${betLine}는 약함 (황금 구간 밖) → ★−1`);
    }
  }
  if (level && level < 6) stars = Math.max(1, stars);
  if (watch) verdict += " · 지켜보기";
  if (clash) verdict += " · 엇갈림 주의";
  const st = sp.filter((r) => r.max_stake != null);
  const stake = st.length ? { first: Number(st[0].max_stake), now: Number(st[st.length - 1].max_stake) } : null;
  return { stake, open, start, now, move, openMove, side, level, toward, stars: clampS(stars), verdict, why, notes, sideLineOpen, sideLineNow, betLine, recent, flipped, changes, same, ml, clash, watch, gold };
}
var fmt = (l) => l > 0 ? `+${l}` : `${l}`;
var OU_MOVE = [2.5, 4.5];
var OU_FLOW_LEAGUES = ["NBA", "KBL", "WKBL"];
function ouFlow(lines, startAt) {
  const cut = startAt ? Date.parse(startAt) : Infinity;
  const tl = (lines ?? []).filter((l) => l.market === "total" && Date.parse(l.fetched_at) < cut && l.line != null);
  if (tl.length < 2) return null;
  const first = tl[0], last = tl[tl.length - 1];
  const p = (l) => l.home_odds && l.away_odds ? 1 / l.home_odds / (1 / l.home_odds + 1 / l.away_odds) : null;
  const move = Math.round((last.line - first.line) * 10) / 10;
  const sameFirst = tl.find((l) => l.line === last.line);
  const p0 = p(sameFirst), p1 = p(last);
  const dSame = p0 != null && p1 != null ? Math.round((p1 - p0) * 1e3) / 10 : 0;
  const dt = Math.round((move * 2 + dSame) * 10) / 10;
  const am = Math.abs(move);
  if (am < OU_MOVE[0] || am > OU_MOVE[1]) return null;
  const side = move > 0 ? "over" : "under";
  const stars = 3;
  const betLine = Number.isInteger(last.line) ? side === "over" ? last.line - 0.5 : last.line + 0.5 : last.line;
  const changes = tl.reduce((n, r, i) => n + (i && r.line !== tl[i - 1].line ? 1 : 0), 0);
  const why = [
    move ? `총점 ${first.line} → ${last.line} (${move > 0 ? "+" : ""}${move}점, ${changes}번 바뀜)` : `총점 ${last.line} 그대로`,
    dSame ? `${last.line}에서 오버 확률 ${dSame > 0 ? "+" : ""}${dSame}%p` : ""
  ].filter(Boolean).join(" · ");
  return { side, stars, betLine, now: last.line, start: first.line, move, dSame, dt, changes, overOdds: last.home_odds ?? null, underOdds: last.away_odds ?? null, why };
}
var OU_MICRO = 0.2;
var OU_SD = { KBL: 18, WKBL: 12.5, NBA: 19 };
function ouMicro(league, lines, startAt) {
  const cut = startAt ? Date.parse(startAt) : Infinity;
  const tl = (lines ?? []).filter((l) => l.market === "total" && Date.parse(l.fetched_at) < cut && l.line != null && l.home_odds && l.away_odds);
  if (tl.length < 2) return null;
  const k = (OU_SD[league] ?? 18) * Math.sqrt(2 * Math.PI);
  const p = (l) => 1 / l.home_odds / (1 / l.home_odds + 1 / l.away_odds);
  const mu = (l) => l.line + (p(l) - 0.5) * k;
  const first = tl[0], last = tl[tl.length - 1];
  if (Math.abs(last.line - first.line) >= OU_MOVE[0]) return null;
  const net = mu(last) - mu(first);
  if (Math.abs(net) < OU_MICRO) return null;
  let step = 0;
  for (let i = tl.length - 1; i > 0 && !step; i--) {
    const d = mu(tl[i]) - mu(tl[i - 1]);
    if (Math.abs(d) >= OU_MICRO) step = d;
  }
  const side = net > 0 ? "over" : "under";
  const back = step * net < 0;
  const half = Number.isInteger(last.line);
  const betLine = half ? last.line + (side === "over" ? -0.5 : 0.5) : last.line;
  const adj = (o) => half ? Math.round(100 / (1 / o + 0.5 / k)) / 100 : o;
  const o2 = (l) => `${l.home_odds.toFixed(2)}/${l.away_odds.toFixed(2)}`;
  const ko = side === "over" ? "오버" : "언더";
  return {
    side,
    stars: step * net > 0 ? 2 : 1,
    betLine,
    now: last.line,
    start: first.line,
    move: Math.round((last.line - first.line) * 10) / 10,
    dSame: Math.round((p(last) - p(first)) * 1e3) / 10,
    dt: Math.round(net * 10) / 10,
    changes: tl.length - 1,
    overOdds: adj(last.home_odds),
    underOdds: adj(last.away_odds),
    oddsEst: half,
    why: `오픈 ${first.line} (${o2(first)}) → 지금 ${last.line} (${o2(last)}) · ${ko} 쪽 ${Math.abs(net).toFixed(1)}점${step * net > 0 ? " · 마지막 움직임도 같은 쪽" : back ? " · 마지막은 반대로 되돌아오는 중" : ""}`
  };
}
var ouRec = (league, lines, startAt) => ouFlow(lines, startAt) ?? ouMicro(league, lines, startAt);
function preRecord(g, side) {
  const m = /^(\d+)-(\d+)$/.exec(g[side].record ?? "");
  if (!m) return { wp: null, gp: 0 };
  let w = Number(m[1]), l = Number(m[2]);
  if (/^final/i.test(g.status ?? "")) {
    if (Number(g[side].score) > Number(g[side === "home" ? "away" : "home"].score)) w--;
    else l--;
  }
  return { wp: w + l > 0 ? w / (w + l) : null, gp: w + l };
}
var etDay = (iso) => new Date(Date.parse(iso) - 5 * 36e5).toISOString().slice(0, 10);
function nbaFatigue(games, id) {
  const g = games.find((x) => x.id === id);
  if (!g) return null;
  const t0 = Date.parse(g.start), day = etDay(g.start), host = g.home.name ?? "";
  const one = (side) => {
    const team = g[side].name;
    if (!team) return null;
    const prev = games.filter((x) => x.id !== id && Date.parse(x.start) < t0 && (x.home.name === team || x.away.name === team)).sort((a, b) => Date.parse(b.start) - Date.parse(a.start))[0];
    if (!prev) return null;
    const gap = Math.round((Date.parse(day) - Date.parse(etDay(prev.start))) / 864e5);
    return { b2b: gap === 1, km: nbaArenaKm(prev.home.name ?? "", host), prev: prev.start, ...preRecord(g, side) };
  };
  return { home: one("home"), away: one("away") };
}
var NBA_WEAK_WP = 0.3;
var NBA_WEAK_GP = 10;
var NBA_PLUS_FROM = 7;
var NBA_MINUS_TO = 3.5;
var NBA_TIRED_FROM = 9;
var NBA_TIRED_KM = 800;
function nbaSizeRule(f, fat, ver = 3) {
  if (!f) return null;
  const raw = f.now;
  if (raw == null || raw === 0) return { ...f, zone: "flow" };
  const sz = Math.abs(raw);
  if (sz > NBA_MINUS_TO && sz < NBA_PLUS_FROM) return { ...f, zone: "flow" };
  const big = sz >= NBA_PLUS_FROM;
  const homeFav = raw < 0;
  const favSide = homeFav ? "home" : "away", dogSide = homeFav ? "away" : "home";
  const o = f.open ?? f.start;
  const favOpen = o == null ? null : homeFav ? -o : o;
  const dF = fat?.[dogSide] ?? null, fF = fat?.[favSide] ?? null;
  const b2bOn = ver >= 3;
  const weak = b2bOn && big && sz >= NBA_TIRED_FROM && dogSide === "away" && !!dF?.b2b && !!fF && !fF.b2b && dF.gp >= NBA_WEAK_GP && dF.wp != null && dF.wp < NBA_WEAK_WP;
  const tired = b2bOn && big && !weak && sz >= NBA_TIRED_FROM && !!dF?.b2b && (dF.km ?? 0) >= NBA_TIRED_KM && !!fF && !fF.b2b && favOpen != null && favOpen >= sz;
  const steam = big && !tired && sz < NBA_TIRED_FROM && !!dF && !dF.b2b && favOpen != null && favOpen <= sz - 3;
  const favB2b = b2bOn && big && !weak && sz >= 11 && !!fF?.b2b && !!dF && !dF.b2b;
  const minus = weak || tired || steam;
  const side = big && !minus ? dogSide : favSide;
  const sideLine = side === "home" ? raw : -raw;
  const betLine = halfLine(sideLine);
  const agree = side === f.side;
  const stars = clampS((minus ? agree ? 3 : 2 : agree ? 3 : 1) + (favB2b ? 1 : 0));
  const zoneTxt = weak ? `정배 ${fmtL(-sz)} · 역배 승률 ${Math.round(dF.wp * 100)}% + 백투백 원정 · 정배는 백투백 아님 → 정배 마핸 (약팀 백투백 예외)` : tired ? `정배 ${fmtL(-sz)} · 역배 백투백 + 전날 ${dF.km}km 이동 · 오픈 ${fmtL(-favOpen)}에서 안 커짐 → 정배 마핸 (피로 예외)` : steam ? `정배 ${fmtL(-sz)} · 처음 ${fmtL(-favOpen)}에서 정배 쪽으로 ${r1(sz - favOpen)}점 커짐 · 역배 백투백 아님 → 정배 마핸 (7~8.5 쏠림 예외)` : big ? `정배 ${fmtL(-sz)} (7점 이상) → 역배 플핸${favB2b ? " · 정배 백투백 ★+1" : ""}` : `정배 ${fmtL(-sz)} (3.5 이하) → 정배 마핸`;
  return {
    ...f,
    zone: weak ? "weak_minus" : tired ? "tired_minus" : steam ? "steam_minus" : big ? "big_plus" : "small_minus",
    side,
    betLine,
    stars,
    verdict: `${weak ? "정배 마핸 (약팀 백투백 예외)" : tired ? "정배 마핸 (피로 예외)" : steam ? "정배 마핸 (쏠림 예외)" : big ? "역배 플핸" : "정배 마핸"} (구간 룰) · 흐름 ${agree ? "같은 쪽" : "반대"} ★${stars}`,
    why: `${zoneTxt} · 흐름 추천: ${f.verdict}`
  };
}
var fmtL = (x) => `${x > 0 ? "+" : ""}${x}`;

// supabase/functions/flow-pick-mock/src/main.ts
var LEAD_H = { NBA: 12, KBL: 4, WKBL: 4, CBA: 4 };
var OU_LEAD_H = { KBL: 6, WKBL: 6 };
var LEAD_ON = false;
var LEAD_HOURS = Array.from({ length: 15 }, (_, i) => i + 1);
var LEAD_FROM = "2026-12-22";
var leadKey = (h) => `nba_lead_${String(h).padStart(2, "0")}`;
var sb = createClient(Deno.env.get("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"));
var kst = (ms) => new Date(ms + 9 * 36e5).toISOString().slice(0, 10);
var num = (r) => ({ ...r, line: r.line == null ? null : Number(r.line), home_odds: r.home_odds == null ? null : Number(r.home_odds), away_odds: r.away_odds == null ? null : Number(r.away_odds) });
async function placeLeads(now) {
  const { data: sch } = await sb.from("game_schedules").select("game_date, games").eq("sport", "basketball").eq("league", "NBA").gte("game_date", kst(now - 4 * 864e5));
  const games = [], all = [];
  for (const s of sch ?? []) for (const g of s.games ?? []) {
    all.push(g);
    const st = Date.parse(g.start);
    if (!st || st <= now || kst(st) < LEAD_FROM) continue;
    games.push({ id: g.id, st, start: g.start, home: g.home?.name, away: g.away?.name, date: kst(st) });
  }
  const due = games.flatMap((g) => LEAD_HOURS.filter((h) => g.st - h * 36e5 <= now).map((h) => ({ g, h })));
  if (!due.length) return 0;
  const ids = [...new Set(due.map((d) => d.g.id))];
  const { data: done } = await sb.from("mock_bets").select("game_id, strategy").eq("timing", "lead").in("game_id", ids);
  const have = new Set((done ?? []).map((r) => `${r.game_id}|${r.strategy}`));
  const todo = due.filter((d) => !have.has(`${d.g.id}|${leadKey(d.h)}`));
  if (!todo.length) return 0;
  const tids = [...new Set(todo.map((d) => d.g.id))];
  const { data: L } = await sb.from("odds_lines").select("*").eq("source", "pinnacle").eq("market", "spread").in("game_id", tids).order("fetched_at").order("id");
  const { data: M } = await sb.from("odds_snapshots").select("*").eq("source", "pinnacle").in("game_id", tids).order("fetched_at").order("id");
  const rows = [];
  for (const { g, h } of todo) {
    const iso = new Date(g.st - h * 36e5).toISOString();
    const lines = (L ?? []).filter((r) => r.game_id === g.id && r.fetched_at <= iso).map(num);
    const odds = (M ?? []).filter((r) => r.game_id === g.id && r.fetched_at <= iso).map(num);
    const f = nbaSizeRule(nbaFlow(lines, odds, g.start), nbaFatigue(all, g.id));
    if (!f || f.betLine == null) continue;
    const last = lines[lines.length - 1];
    const hl = f.side === "home" ? f.betLine : -f.betLine;
    const exact = last && last.line === hl;
    rows.push({
      sport: "basketball",
      league: "NBA",
      game_id: g.id,
      game_date: g.date,
      start_at: g.start,
      home: g.home,
      away: g.away,
      timing: "lead",
      strategy: leadKey(h),
      market: "spread",
      side: f.side,
      line: hl,
      odds: exact ? f.side === "home" ? last.home_odds : last.away_odds : 1.91,
      placed_at: iso,
      ctx: { lead_h: h, zone: f.zone, stars: f.stars, verdict: f.verdict, why: f.why, open: f.open, start: f.start, now: f.now, line_at: last?.fetched_at, odds_est: !exact }
    });
  }
  if (!rows.length) return 0;
  const { error } = await sb.from("mock_bets").upsert(rows, { onConflict: "game_id,timing,strategy", ignoreDuplicates: true });
  return error ? `error: ${error.message}` : rows.length;
}
Deno.serve(async (req) => {
  let body = {};
  try {
    body = await req.json();
  } catch {
  }
  const now = Date.now();
  const from = body.from ?? kst(now - 864e5);
  const { data: sch } = await sb.from("game_schedules").select("league, game_date, games").eq("sport", "basketball").in("league", Object.keys(LEAD_H)).gte("game_date", from);
  const games = [];
  for (const s of sch ?? []) for (const g of s.games ?? []) {
    const st = Date.parse(g.start);
    if (!st) continue;
    const betT = st - LEAD_H[s.league] * 36e5;
    const ouT = st - (OU_LEAD_H[s.league] ?? LEAD_H[s.league]) * 36e5;
    if (Math.min(betT, ouT) > now) continue;
    if (!body.from && st <= now) continue;
    games.push({ league: s.league, id: g.id, st, betT, ouT, start: g.start, home: g.home?.name, away: g.away?.name, date: kst(st) });
  }
  const leadPlaced = LEAD_ON ? await placeLeads(now) : "off";
  if (!games.length) return Response.json({ placed: 0, lead: leadPlaced });
  const ids = games.map((g) => g.id);
  const { data: done } = await sb.from("mock_bets").select("game_id, strategy").in("strategy", ["flow_pick", "flow_pick_ou", "kr_ou", "nba_ou"]).in("game_id", ids);
  const have = new Set((done ?? []).filter((r) => r.strategy === "flow_pick").map((r) => r.game_id));
  const haveOu = new Set((done ?? []).filter((r) => r.strategy !== "flow_pick").map((r) => r.game_id));
  const ouKey = (league, stars) => stars === 3 ? "flow_pick_ou" : league === "NBA" ? "nba_ou" : "kr_ou";
  const todo = games.filter((g) => g.betT <= now && !have.has(g.id) || g.ouT <= now && OU_FLOW_LEAGUES.includes(g.league) && !haveOu.has(g.id));
  if (!todo.length) return Response.json({ placed: 0, lead: leadPlaced });
  const tids = todo.map((g) => g.id);
  const all = async (q) => {
    const out = [];
    for (let f = 0; ; f += 1e3) {
      const { data } = await q().range(f, f + 999);
      out.push(...data ?? []);
      if (!data || data.length < 1e3) return out;
    }
  };
  const L = await all(() => sb.from("odds_lines").select("*").eq("source", "pinnacle").eq("market", "spread").in("game_id", tids).order("fetched_at").order("id"));
  const T = await all(() => sb.from("odds_lines").select("*").eq("source", "pinnacle").eq("market", "total").in("game_id", tids).order("fetched_at").order("id"));
  const M = await all(() => sb.from("odds_snapshots").select("*").eq("source", "pinnacle").in("game_id", tids).order("fetched_at").order("id"));
  const nbaIds = todo.filter((g) => g.league === "NBA").map((g) => g.id);
  const B = nbaIds.length ? await all(() => sb.from("b365_odds").select("game_id,open_home,open_away,fetched_at").in("game_id", nbaIds).order("id")) : [];
  const rows = [], skipped = [];
  for (const g of todo) {
    const iso = new Date(g.betT).toISOString();
    const lines = (L ?? []).filter((r) => r.game_id === g.id && r.fetched_at <= iso).map((r) => ({ ...r, line: Number(r.line), home_odds: r.home_odds == null ? null : Number(r.home_odds), away_odds: r.away_odds == null ? null : Number(r.away_odds) }));
    const odds = (M ?? []).filter((r) => r.game_id === g.id && r.fetched_at <= iso).map((r) => ({ ...r, home_odds: r.home_odds == null ? null : Number(r.home_odds), away_odds: r.away_odds == null ? null : Number(r.away_odds) }));
    const ouIso = new Date(g.ouT).toISOString();
    if (g.ouT <= now && OU_FLOW_LEAGUES.includes(g.league) && !haveOu.has(g.id)) {
      const tl = (T ?? []).filter((r) => r.game_id === g.id && r.fetched_at <= ouIso).map((r) => ({ ...r, line: Number(r.line), home_odds: r.home_odds == null ? null : Number(r.home_odds), away_odds: r.away_odds == null ? null : Number(r.away_odds) }));
      const o = ouRec(g.league, tl, g.start);
      if (o) rows.push({
        sport: "basketball",
        league: g.league,
        game_id: g.id,
        game_date: g.date,
        start_at: g.start,
        home: g.home,
        away: g.away,
        timing: "pick",
        strategy: ouKey(g.league, o.stars),
        market: "total",
        side: o.side,
        line: o.betLine,
        odds: o.side === "over" ? o.overOdds : o.underOdds,
        placed_at: body.from ? ouIso : new Date(now).toISOString(),
        ctx: { stars: o.stars, why: o.why, start: o.start, now: o.now, move: o.move, d_same: o.dSame, dt: o.dt, odds_est: o.oddsEst ?? false, line_at: tl[tl.length - 1]?.fetched_at }
      });
    }
    if (g.betT > now || have.has(g.id)) continue;
    const f = nbaFlow(lines, withB365Open(odds, B.find((b) => b.game_id === g.id && b.fetched_at <= iso)), g.start);
    if (!f || f.betLine == null) {
      skipped.push(g.id);
      continue;
    }
    const last = lines[lines.length - 1];
    rows.push({
      sport: "basketball",
      league: g.league,
      game_id: g.id,
      game_date: g.date,
      start_at: g.start,
      home: g.home,
      away: g.away,
      timing: "pick",
      strategy: "flow_pick",
      market: "spread",
      side: f.side,
      line: f.side === "home" ? f.betLine : -f.betLine,
      // 홈 기준 (채점: 점수차 + line > 0 = 홈)
      odds: f.side === "home" ? last?.home_odds : last?.away_odds,
      placed_at: body.from ? iso : new Date(now).toISOString(),
      ctx: { b365_open: f.ml?.b365 ?? false, stars: f.stars, level: f.level, verdict: f.verdict, why: f.why, toward: f.toward, flipped: f.flipped, open: f.open, start: f.start, now: f.now, line_at: last?.fetched_at, notes: f.notes }
    });
  }
  if (rows.length) {
    const { error } = await sb.from("mock_bets").upsert(rows, { onConflict: "game_id,timing,strategy", ignoreDuplicates: true });
    if (error) return Response.json({ error: error.message }, { status: 500 });
  }
  return Response.json({ placed: rows.length, skipped: skipped.length, lead: leadPlaced });
});
