// node --test supabase/functions/ai-brain/brain.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { marketRead, panelPrompt, parseVote, consensus, report, sessionOf } from "./brain.mjs";

function walk(n, step, seed = 7, t0 = 1767225600) {
  let x = seed, p = 3000; const out = [];
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < n; i++) { const o = p, c = o + (rnd() - 0.5) * 12 * Math.sqrt(step / 3600), h = Math.max(o, c) + rnd() * 3, l = Math.min(o, c) - rnd() * 3; out.push({ t: t0 + i * step, o, h, l, c }); p = c; }
  return out;
}
const h1 = walk(1200, 3600), T = h1.at(-1).t + 3600, m15 = walk(400, 900, 3, T - 400 * 900);
const px = h1.at(-1).c, sig = { side: "BUY", entry: px, sl: px - 6, tp1: px + 9, tp2: px + 18, t: T, mode: "intraday_v2", tf: 900 };

test("not enough history -> null", () => { assert.equal(marketRead(h1.slice(0, 100), m15, sig), null); assert.equal(marketRead(h1, [], sig), null); });

test("read has every block, sane numbers, flags array", () => {
  const r = marketRead(h1, m15, sig);
  for (const k of ["when", "plan", "trend", "regime", "momentum", "location", "levels", "flags"]) assert.ok(k in r, k);
  assert.equal(r.plan.tp1_r, 1.5); assert.equal(r.plan.breakeven_win_pct, 40);
  assert.ok(r.location.pct_in_5d_range >= 0 && r.location.pct_in_5d_range <= 100);
  assert.ok(Array.isArray(r.flags));
  for (const v of r.levels.resistance_atr) assert.ok(v > 0, "resistance above entry"); for (const v of r.levels.support_atr) assert.ok(v < 0, "support below entry");
});

test("prompt is anonymised: no raw prices, no dates", () => {
  const r = marketRead(h1, m15, sig), p = panelPrompt(r, h1, m15, px);
  assert.ok(!p.includes(px.toFixed(2)) && !/\b[23]\d{3}\.\d/.test(p), "no raw price");
  assert.ok(!/20\d\d-\d\d|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/.test(p), "no date");
  assert.match(p, /entry = 0\.00/);
});

test("parseVote / consensus / report", () => {
  assert.deepEqual(parseVote('x {"p_tp1": 61, "verdict":"TAKE","reason":"ok"} y'), { verdict: "take", p: 61, reason: "ok" });
  assert.equal(parseVote("no json"), null); assert.equal(parseVote('{"verdict":"maybe"}'), null);
  const v = { a: { verdict: "take", p: 60 }, b: { verdict: "take", p: 55 }, c: { verdict: "skip", p: 30 }, d: { verdict: "error" }, e: { verdict: "take", p: 50 } };
  assert.deepEqual(consensus(v, 3), { valid: 4, takes: 3, approved: true, avg_p: 49 });
  assert.equal(consensus(v, 4).approved, false);
  const ms = ["a", "b", "c"], rows = [
    { mode: "x", net: 1, votes: { a: { verdict: "take" }, b: { verdict: "take" }, c: { verdict: "skip" } } },
    { mode: "x", net: -1, votes: { a: { verdict: "skip" }, b: { verdict: "skip" }, c: { verdict: "take" } } },
    { mode: "x", net: 2, votes: { a: { verdict: "take" } } }];
  const rep = report(rows, ms, [2]);
  assert.equal(rep.fully_voted, 2); assert.equal(rep.all_signals.avg_r, 0); assert.equal(rep.panel.approved_2of3.n, 1); assert.equal(rep.panel.approved_2of3.avg_r, 1);
  assert.equal(rep.models.a.take.n, 2);
});

test("sessions by UTC hour", () => { assert.equal(sessionOf(Date.UTC(2026, 0, 5, 3) / 1000), "Asia"); assert.equal(sessionOf(Date.UTC(2026, 0, 5, 13) / 1000), "London-NY overlap"); });
