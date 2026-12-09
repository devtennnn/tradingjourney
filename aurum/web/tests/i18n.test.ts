import assert from "node:assert/strict";
import { test } from "node:test";
import { DICTS, SECTION_KM, translate } from "../src/lib/i18n.ts";
import { SECTIONS } from "../src/lib/nav.ts";

test("Khmer dictionary covers every English key with non-empty text", () => {
  for (const k of Object.keys(DICTS.en)) assert.ok((DICTS.km as Record<string, string>)[k]?.trim(), k);
});

test("every section has Khmer label, summary and planned items", () => {
  for (const s of SECTIONS) {
    const km = SECTION_KM[s.slug];
    assert.ok(km && km.label && km.summary, s.slug);
    assert.equal(km.planned.length, s.planned.length, s.slug);
  }
});

test("placeholders are filled and footer keeps the disclaimer", () => {
  assert.equal(translate("en", "lastClose", { tf: "M1" }), "last closed M1 candle");
  assert.ok(translate("km", "lastClose", { tf: "M5" }).includes("M5"));
  assert.ok(translate("km", "footer").includes("មិនមែនជាដំបូន្មានហិរញ្ញវត្ថុទេ"));
});

test("Phase 3 keeps the no-signal notice in both languages", () => {
  assert.ok(translate("en", "analysisOnly").includes("No BUY / SELL signal"));
  assert.ok(translate("km", "analysisOnly").includes("BUY / SELL"));
});
