// node --test supabase/functions/chart-analyst/lib.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { facts, validate, ruleRead, allowedLevels, parseObj, SYS } from "./lib.mjs";

function walk(n, step, seed = 7) {
  let x = seed, p = 3000; const out = [];
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < n; i++) {
    const o = p, c = o + (rnd() - 0.5) * 12 * Math.sqrt(step / 3600) + Math.sin(i / 40) * 2, h = Math.max(o, c) + rnd() * 3, l = Math.min(o, c) - rnd() * 3;
    out.push({ t: 1767225600 + i * step, o, h, l, c }); p = c;
  }
  return out;
}
const h1 = walk(1200, 3600), m15 = walk(600, 900, 11).map((b, i) => ({ ...b, t: h1[h1.length - 1].t - (600 - i) * 900 }));

test("not enough candles -> null", () => {
  assert.equal(facts({ tf: 15, m: m15.slice(0, 30), h1 }), null);
  assert.equal(facts({ tf: 15, m: m15, h1: null }), null);
});

test("facts: numbers only, levels on the right side of price, no NaN", () => {
  const F = facts({ tf: 15, m: m15, h1 });
  assert.ok(F && F.timeframe === "15m");
  assert.ok(F.swing_above.every((v) => v > F.price) && F.swing_below.every((v) => v < F.price));
  assert.ok(F.resistance.length <= 3 && F.support.length <= 3);
  assert.ok(!JSON.stringify(F).includes("NaN"));
  assert.ok(allowedLevels(F).includes(F.price));
});

test("validate keeps real levels, drops made-up prices and trade calls", () => {
  const F = facts({ tf: 15, m: m15, h1 }), up = [...F.resistance, ...F.swing_above].sort((a, b) => a - b), dn = [...F.support, ...F.swing_below].sort((a, b) => b - a);
  const o = { bias: "bullish", headline: "Gold holds above EMA 50", summary: "Trend is up on 1h and 4h.",
    levels: [{ price: up[0], note: "nearest resistance" }, { price: F.price * 1.5, note: "made up" }, { price: dn[0], note: "Buy at this support with stop loss below" }],
    scenarios: [{ if: "above", level: up[0], then: up[1], text: "A close above opens the next level." }, { if: "below", level: dn[0], then: F.price + 50, text: "wrong direction" }],
    watch: ["New York session", "Enter long now"] };
  const v = validate(o, F);
  assert.equal(v.levels.length, 1);                              // made-up price and the trade call are gone
  assert.equal(v.scenarios.length, 1);                           // the "below" scenario pointed up: dropped
  assert.deepEqual(v.watch, ["New York session"]);
  assert.equal(validate({ bias: "x", summary: "", levels: [] }, F), null);
});

test("rule read: valid without a model, both directions", () => {
  const F = facts({ tf: 15, m: m15, h1 });
  for (const lang of ["en", "km"]) {
    const r = ruleRead(F, lang), v = validate(r, F);
    assert.ok(v, "the rule read passes its own check");
    assert.ok(["bullish", "bearish", "neutral"].includes(r.bias));
    for (const s of r.scenarios) assert.ok(s.if === "above" ? s.then > s.level : s.then < s.level);
  }
});

test("prompt forbids trades; parseObj reads fenced JSON", () => {
  assert.match(SYS("km"), /never give an entry, stop loss, take profit/);
  assert.deepEqual(parseObj('```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(parseObj("no json"), null);
});
