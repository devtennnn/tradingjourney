// GLEM real-data check (not a unit test): runs the engine on REAL candles and prints a short summary.
//   node tools/glem/real-check.js --live [origin]          fetch from <origin>/api/candles (default https://aromx.trade)
//   node tools/glem/real-check.js --dir <folder>           read saved provider responses xau_1.json, xau_5.json, xau_15.json, xau_60.json
// Never generates candles: if a feed is missing, the engine reports it in missing_data.
'use strict';
const fs = require('fs');
const path = require('path');
const { analyze, runFromProvider } = require('../../api/_lib/glem/glemCoreEngine');

function summary(o) {
  const L = (x) => (x && x.local) || '-';
  console.log(`${o.engine} ${o.symbol}  status=${o.data_status}  as-of ${L(o.timestamp)}`);
  for (const [tf, t] of Object.entries(o.timeframes)) console.log(`  ${tf.padEnd(3)} ${t.status.padEnd(12)} ${String(t.candles).padStart(5)} candles  last ${t.last_price ?? '-'}  trend ${t.trend ? t.trend.external : '-'}`);
  console.log(`  trend H1=${o.market_structure.trend.primary} alignment=${o.market_structure.trend.alignment}`);
  const b = (x) => `${x.timeframe} ${x.kind} ${x.direction} ${x.scope} @${x.level} ${L(x.break_time)}`;
  console.log('  latest BOS:', o.market_structure.bos.slice(0, 3).map(b));
  console.log('  latest MSS:', o.market_structure.mss.slice(0, 3).map(b));
  console.log('  reference levels:', o.liquidity.levels.filter((l) => !l.timeframe).map((l) => `${l.name} ${l.price} ${l.status}`));
  console.log('  sweeps:', o.liquidity.sweeps.slice(0, 5).map((s) => `${s.timeframe} ${s.sweep_type} ${s.liquidity_level.name} ${s.liquidity_level.price} ${s.status}`));
  console.log('  FVG:', o.fair_value_gaps.slice(0, 5).map((g) => `${g.timeframe} ${g.type} ${g.lower}-${g.upper} ${g.status}`));
  console.log('  OB:', o.order_blocks.slice(0, 5).map((g) => `${g.timeframe} ${g.direction} ${g.bottom}-${g.top} ${g.status}`));
  for (const [tf, p] of Object.entries(o.premium_discount)) if (p.available) console.log(`  P/D ${tf}: ${p.current_zone} ${p.position_pct}% of ${p.range_low.price}-${p.range_high.price}`);
  console.log('  warnings:', o.warnings);
  console.log('  missing:', o.missing_data);
}

(async () => {
  const a = process.argv.slice(2);
  if (a[0] === '--live') return summary(await runFromProvider(a[1] || 'https://aromx.trade'));
  if (a[0] === '--dir' && a[1]) {
    const rd = (f) => { const p = path.join(a[1], f); if (!fs.existsSync(p)) return undefined; const j = JSON.parse(fs.readFileSync(p, 'utf8')); return Array.isArray(j) ? j : j.candles; };
    const candles = { M1: rd('xau_1.json'), M5: rd('xau_5.json'), M15: rd('xau_15.json'), H1: rd('xau_60.json') };
    const last = Math.max(...Object.values(candles).filter(Boolean).map((c) => c[c.length - 1].t + 60));
    // saved files: judge them as of just after their last candle closed, so old files are not reported as stale
    return summary(analyze({ candles, now: a.includes('--now') ? undefined : last + 30 }));
  }
  console.log('usage: node tools/glem/real-check.js --live [origin] | --dir <folder> [--now]');
})().catch((e) => { console.error(e); process.exit(1); });
