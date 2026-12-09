import assert from "node:assert/strict";
import { test } from "node:test";
import { SECTIONS, sectionBySlug } from "../src/lib/nav.ts";

test("all 11 spec sections, in order, with unique slugs", () => {
  assert.deepEqual(SECTIONS.map((s) => s.label), ["Dashboard", "AI Engine", "Signal Center", "Market Analysis", "Liquidity Scanner",
    "News Intelligence", "Strategy Lab", "Backtesting", "Trading Journal", "Performance", "Settings"]);
  assert.equal(new Set(SECTIONS.map((s) => s.slug)).size, SECTIONS.length);
});

test("every section has a phase 1-8 and planned items", () => {
  for (const s of SECTIONS) {
    assert.ok(s.phase >= 1 && s.phase <= 8, s.label);
    assert.ok(s.planned.length > 0, s.label);
  }
  assert.equal(sectionBySlug("engine")?.label, "AI Engine");
  assert.equal(sectionBySlug("nope"), undefined);
});
