// node --test supabase/functions/ai-brain/gen.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { parseGen, genConsensus, simTrade, genReport } from "./gen.mjs";

test("parseGen clamps and rejects junk", () => {
  assert.deepEqual(parseGen('x {"action":"BUY","sl_atr":9,"tp_r":0.2,"p":70,"reason":"ok"}'), { verdict: "buy", sl_atr: 2.5, tp_r: 1, p: 70, reason: "ok" });
  assert.equal(parseGen('{"action":"none","p":10}').sl_atr, null);
  assert.equal(parseGen('{"action":"hold"}'), null); assert.equal(parseGen("no json"), null);
});
test("consensus needs the same side from enough models; median stop / target", () => {
  const b = (sl, tp) => ({ verdict: "buy", sl_atr: sl, tp_r: tp }), n = { verdict: "none" }, e = { verdict: "error" };
  assert.deepEqual(genConsensus({ a: b(1, 2), b: b(2, 1), c: b(1.5, 3), d: n, e }, 3), { side: "buy", n: 3, valid: 4, sl_atr: 1.5, tp_r: 2 });
  assert.equal(genConsensus({ a: b(1, 2), b: b(1, 2), c: { verdict: "sell", sl_atr: 1, tp_r: 2 }, d: n }, 3).side, null);
});
test("simTrade: stop first inside one candle, target, timeout, spread", () => {
  assert.equal(simTrade([[2, -2, 0]], "buy", 1, 1.5), -1);
  assert.equal(simTrade([[0.5, -0.5, 0.2], [1.6, 0, 1.2]], "buy", 1, 1.5), 1.5);
  assert.equal(simTrade([[0.3, -1.6, -1.2]], "sell", 1, 1.5), 1.5);
  assert.equal(simTrade([[0.2, -0.2, 0.5]], "buy", 1, 2), 0.5);
  assert.equal(simTrade([[2, 0, 1]], "buy", 1, 1.5, 0.1), 1.4);
});
test("report counts panel trades and baselines", () => {
  const row = (side, win) => ({ t: 1, cost_atr: 0, trend: { H4: "BULLISH", H1: "BULLISH" }, fut: win ? [[2, 0, 1]] : [[0, -2, -1]],
    votes: Object.fromEntries(["a", "b", "c"].map((m) => [m, { verdict: side, sl_atr: 1, tp_r: 1.5 }])) });
  const r = genReport([row("buy", true), row("buy", false), row("none", true)], ["a", "b", "c"], [3]);
  assert.equal(r.panel["3of3"].trades, 2); assert.equal(r.panel["3of3"].total_r, 0.5); assert.equal(r.baselines.h4_trend.trades, 3);
});
