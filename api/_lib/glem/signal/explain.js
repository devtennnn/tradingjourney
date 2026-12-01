// AROM AI Signal Engine · deterministic explanations (English + Khmer). Built only from the engine's own result, so every number
// in the text is an engine number. The optional OpenAI wording (arom-ai action "signal_explain") may rephrase this, never change it.
'use strict';

const f2 = (x) => (x == null ? '-' : Number(x).toFixed(2));

function explainEn(o) {
  const p = [];
  if (o.signal === 'BUY' || o.signal === 'SELL') {
    p.push(`${o.signal} XAUUSD: ${o.setup_type}. Bias ${o.market_bias}. Confluence score ${o.confidence_score}/100 (a rule score, not a probability).`);
    p.push(`Entry ${f2(o.entry.price)} (50% of the M5 FVG ${f2(o.entry.zone_low)}-${f2(o.entry.zone_high)}), stop ${f2(o.stop_loss)}, TP1 ${f2(o.take_profit_1)}, TP2 ${f2(o.take_profit_2)}, RR ${o.risk_reward}.`);
    p.push(`Invalidation: ${o.signal === 'BUY' ? 'a trade below' : 'a trade above'} the sweep extreme ${f2(o.invalidation_price)}. Entry is a level, not a guaranteed fill.`);
  } else if (o.signal === 'WAIT') {
    p.push(`WAIT: a ${o.market_bias.toLowerCase()} setup is developing (${o.lifecycle_status}).`);
    if (o.missing_conditions.length) p.push('Still missing: ' + o.missing_conditions.join('; ') + '.');
    if (o.entry.price != null) p.push(`Planned entry ${f2(o.entry.price)}, stop ${f2(o.stop_loss)}, TP1 ${f2(o.take_profit_1)}, TP2 ${f2(o.take_profit_2)}.`);
  } else {
    p.push('NO TRADE: ' + (o.rejection_reasons.length ? o.rejection_reasons.join('; ') : 'no qualifying setup') + '.');
    if (o.missing_conditions.length) p.push('Missing: ' + o.missing_conditions.join('; ') + '.');
  }
  if (o.confirmations.length) p.push('Passed: ' + o.confirmations.join('; ') + '.');
  return p.join(' ');
}

const KM_SIG = { BUY: 'ទិញ (BUY)', SELL: 'លក់ (SELL)', WAIT: 'រង់ចាំ (WAIT)', 'NO TRADE': 'មិនជួញដូរ (NO TRADE)' };
const KM_BIAS = { BULLISH: 'ឡើង (Bullish)', BEARISH: 'ចុះ (Bearish)', NEUTRAL: 'អព្យាក្រឹត (Neutral)', CONFLICTING: 'ផ្ទុយគ្នា (Conflicting)' };
function explainKm(o) {
  const p = [`សញ្ញា៖ ${KM_SIG[o.signal]} · ទិសដៅ H1៖ ${KM_BIAS[o.market_bias] || o.market_bias} · ពិន្ទុ confluence ${o.confidence_score}/100 (ពិន្ទុតាមច្បាប់ មិនមែនប្រូបាប៊ីលីតេ)។`];
  if (o.entry.price != null) p.push(`Entry ${f2(o.entry.price)} (50% នៃ FVG M5 ${f2(o.entry.zone_low)}-${f2(o.entry.zone_high)}), SL ${f2(o.stop_loss)}, TP1 ${f2(o.take_profit_1)}, TP2 ${f2(o.take_profit_2)}${o.risk_reward ? `, RR ${o.risk_reward}` : ''}។`);
  if (o.invalidation_price != null) p.push(`Setup ខូចបើតម្លៃកាត់ sweep extreme ${f2(o.invalidation_price)}។`);
  if (o.missing_conditions.length) p.push('លក្ខខណ្ឌដែលនៅខ្វះ៖ ' + o.missing_conditions.join('; ') + '។');
  if (o.rejection_reasons.length) p.push('មូលហេតុបដិសេធ៖ ' + o.rejection_reasons.join('; ') + '។');
  p.push('Entry ជាកម្រិតតម្លៃ មិនធានាថាបានចូលតម្លៃនោះទេ។ មិនមែនជាដំបូន្មានហិរញ្ញវត្ថុទេ។');
  return p.join(' ');
}

module.exports = { explainEn, explainKm };
