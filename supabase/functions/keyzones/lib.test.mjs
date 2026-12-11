// node --test supabase/functions/keyzones/lib.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { keyZones, formatPost } from "./lib.mjs";

function walk(n, seed = 7) {
  let x = seed, p = 3000; const out = [];
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < n; i++) {
    const o = p, c = o + (rnd() - 0.5) * 12 + Math.sin(i / 40) * 3, h = Math.max(o, c) + rnd() * 4, l = Math.min(o, c) - rnd() * 4;
    out.push({ t: 1767225600 + i * 3600, o, h, l, c }); p = c;
  }
  return out;
}

test("not enough candles -> null", () => { assert.equal(keyZones(walk(100)), null); assert.equal(keyZones(null), null); });

test("supply above price, demand below, at most 3, no overlaps", () => {
  for (const seed of [1, 7, 42, 99]) {
    const k = keyZones(walk(1200, seed));
    assert.ok(k);
    assert.ok(k.supply.length <= 3 && k.demand.length <= 3);
    for (const z of k.supply) assert.ok(z.bottom > k.price && z.top >= z.bottom);
    for (const z of k.demand) assert.ok(z.top < k.price && z.top >= z.bottom);
    for (const side of [k.supply, k.demand]) for (let i = 0; i < side.length; i++) for (let j = i + 1; j < side.length; j++)
      assert.ok(side[i].top < side[j].bottom || side[j].top < side[i].bottom, "zones overlap");
    assert.ok(["BULLISH", "BEARISH", "MIXED"].includes(k.bias));
  }
});

test("post text has the header, bias and disclaimer", () => {
  const t = formatPost(keyZones(walk(1200)), "Fri 11 Dec");
  assert.match(t, /KEYZONE · XAUUSD/); assert.match(t, /Bias:/); assert.match(t, /SUPPLY/); assert.match(t, /DEMAND/);
  assert.match(t, /មិនមែនជាដំបូន្មានហិរញ្ញវត្ថុទេ។/); assert.match(t, /https:\/\/t\.me\/aromxtrade$/);
});
