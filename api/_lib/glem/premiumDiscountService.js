// GLEM premium / discount from a confirmed dealing range.
// The range is the most recent confirmed swing high and the most recent confirmed swing low of the chosen set
// ('external' 5/5 swings by default, 'internal' 2/2), named in the output so it is clear which swings define it.
// Equilibrium = 50 %. Above = premium (bearish setups prefer it), below = discount (bullish setups prefer it).
// If price has closed outside the range, the range is reported as broken: a new range forms with the next swing.
'use strict';

function premiumDiscount(c, swings, source = 'external') {
  const hs = swings.filter((s) => s.type === 'high'), ls = swings.filter((s) => s.type === 'low');
  const H = hs[hs.length - 1], L = ls[ls.length - 1];
  if (!H || !L || !c.length || H.price <= L.price) return { source, available: false, reason: !H || !L ? 'no confirmed swing high and low yet' : 'swing high not above swing low' };
  const px = c[c.length - 1].c, eq = (H.price + L.price) / 2, pos = (px - L.price) / (H.price - L.price);
  return {
    source, available: true,
    range_high: { price: H.price, swing_time: H.time, confirmed_at: H.confirmedAt },
    range_low: { price: L.price, swing_time: L.time, confirmed_at: L.confirmedAt },
    equilibrium: eq,
    premium: { bottom: eq, top: H.price },
    discount: { bottom: L.price, top: eq },
    current_price: px,
    position_pct: Math.round(pos * 1000) / 10,
    current_zone: pos > 1 ? 'above_range' : pos < 0 ? 'below_range' : pos > 0.5 ? 'premium' : pos < 0.5 ? 'discount' : 'equilibrium',
    range_broken: pos > 1 || pos < 0,
  };
}

module.exports = { premiumDiscount };
