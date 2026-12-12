"""Academy diagrams, part 3: the extra foundation lessons (markets, pips and lots, candle patterns, timeframes, news,
choosing a broker, the MT5 order window, RSI and ATR). Imported by tools/academy_diagrams.py (run that file, not this one).
Every chart is drawn from hand-written example candles and numbers (an illustration, not market data)."""
from academy_diagrams import Svg, G, R, GOLD, BLUE, PURP, TXT, MUT, W, H
from academy_diagrams2 import box, lines, arrow, num


def panel(s, lo, hi, n, left, right, top=96, bot=330):
    """a small chart area inside the main picture: draws into s"""
    p = Svg(lo, hi, n, top=top, bot=bot, left=left, right=right)
    p.parts = s.parts
    return p


# ---------- markets and symbols ----------
def markets(L):
    s = Svg(0, 1, 1)
    box(s, 40, 80, 640, 132, '#ffffff', .03, 14, .14)
    s.text(170, 140, 'EUR', BLUE, 'middle', 38, 800)
    s.text(250, 140, '/', MUT, 'middle', 34, 600)
    s.text(330, 140, 'USD', GOLD, 'middle', 38, 800)
    s.text(550, 140, '1.0850', '#ffffff', 'middle', 30, 800)
    s.text(170, 176, L['base'], BLUE, 'middle', 12, 700)
    s.text(330, 200, L['quote'], GOLD, 'middle', 12, 700)
    s.text(550, 176, L['price'], TXT, 'middle', 12, 700)
    cards = [(L['fx'], ['EURUSD', 'GBPUSD', 'USDJPY'], BLUE), (L['metal'], ['XAUUSD', 'XAGUSD'], GOLD),
             (L['crypto'], ['BTCUSD', 'ETHUSD'], PURP), (L['index'], ['US30', 'NAS100', 'US500'], G)]
    for k, (t, syms, col) in enumerate(cards):
        x0 = 36 + k * 166
        box(s, x0, 228, 152, 130, col, .08)
        s.text(x0 + 76, 252, t, col, 'middle', 13, 800)
        lines(s, x0 + 76, 284, syms, '#ffffff', 14, 700, 24, 'middle')
    s.text(360, 388, L['note'], MUT, 'middle', 12, 600)
    return s.svg(L['t'], L['s'])


# ---------- pips, points and lot value ----------
def pips(L):
    s = Svg(0, 1, 1)
    def table(x0, col, head, sub, rows):
        box(s, x0, 80, 312, 214, col, .07)
        s.text(x0 + 156, 108, head, col, 'middle', 16, 800)
        s.text(x0 + 156, 130, sub, TXT, 'middle', 12, 600)
        s.text(x0 + 70, 162, 'Lot', MUT, 'middle', 12, 700)
        s.text(x0 + 220, 162, L['per'], MUT, 'middle', 12, 700)
        for k, (lot, v) in enumerate(rows):
            y = 194 + k * 34
            s.add(f'<line x1="{x0 + 20}" y1="{y - 22}" x2="{x0 + 292}" y2="{y - 22}" stroke="#ffffff" stroke-opacity=".08"/>')
            s.text(x0 + 70, y, lot, '#ffffff', 'middle', 17, 800)
            s.text(x0 + 220, y, v, col, 'middle', 17, 800)
    table(36, GOLD, 'XAUUSD', L['gsub'], [('1.00', '$100'), ('0.10', '$10'), ('0.01', '$1')])
    table(372, BLUE, 'EURUSD', L['fsub'], [('1.00', '$10'), ('0.10', '$1'), ('0.01', '$0.10')])
    box(s, 36, 310, 648, 54, G, .08, 10)
    s.text(360, 343, L['eg'], '#ffffff', 'middle', 14, 700)
    s.text(360, 390, L['note'], MUT, 'middle', 12, 600)
    return s.svg(L['t'], L['s'])


# ---------- candlestick patterns ----------
def patterns(L):
    s = Svg(0, 1, 1)
    groups = [
        (L['pin'], L['pind'], [(64, 65, 58, 59), (59, 60, 54, 55), (55, 56, 50, 51), (51, 52.5, 42, 52), (52, 58, 51.5, 57.5)], 3, G),
        (L['eng'], L['engd'], [(64, 65, 59, 60), (60, 61, 55, 56), (56, 57, 52, 53), (53, 54, 50, 51), (50.5, 59, 50, 58.5)], 4, G),
        (L['doji'], L['dojid'], [(50, 55, 49, 54.5), (54.5, 59, 54, 58.5), (58.5, 63, 58, 62.5), (62.5, 66, 59, 62.6), (62.5, 63, 57, 57.5)], 3, GOLD),
    ]
    for k, (t, d, cs, hi, col) in enumerate(groups):
        x0 = 36 + k * 222
        box(s, x0, 78, 206, 286, col, .05)
        s.text(x0 + 103, 104, t, col, 'middle', 15, 800)
        p = panel(s, 40, 68, len(cs), x0 + 14, x0 + 192, top=124, bot=290)
        p.candles(cs)
        x = p.x(hi)
        s.add(f'<rect x="{x - p.cw / 2 - 8:.1f}" y="118" width="{p.cw + 16:.1f}" height="180" rx="8" fill="none" stroke="{col}" stroke-opacity=".75" stroke-dasharray="5 4"/>')
        lines(s, x0 + 103, 322, d, TXT, 12, 600, 20, 'middle')
    s.text(360, 388, L['note'], GOLD, 'middle', 13, 700)
    return s.svg(L['t'], L['s'])


# ---------- timeframes, top-down ----------
def timeframes(L):
    s = Svg(0, 1, 1)
    up = [(40, 46, 39, 45), (45, 47, 42, 43), (43, 50, 42, 49), (49, 54, 48, 53), (53, 54, 49, 50), (50, 57, 49, 56), (56, 61, 55, 60), (60, 61, 56, 57)]
    pull = [(66, 68, 63, 64), (64, 65, 60, 61), (61, 62, 57, 58), (58, 59, 55, 56), (56, 57.5, 53, 56.5), (56.5, 58, 55, 57.5)]
    entry = [(60, 61, 56, 57), (57, 58, 54, 55), (55, 56, 52.5, 54), (54, 54.5, 51, 52), (52, 53, 50.5, 52.5), (52.5, 57, 52, 56.5), (56.5, 60, 56, 59.5)]
    specs = [(L['d1'], L['d1d'], up, 36, 38, 64, BLUE), (L['h1'], L['h1d'], pull, 258, 50, 70, GOLD), (L['m15'], L['m15d'], entry, 480, 48, 64, G)]
    for k, (t, d, cs, x0, lo, hi, col) in enumerate(specs):
        box(s, x0, 78, 204, 296, col, .05)
        s.text(x0 + 102, 104, t, col, 'middle', 15, 800)
        p = panel(s, lo, hi, len(cs), x0 + 12, x0 + 192, top=122, bot=290)
        if k == 0:
            s.add(f'<line x1="{p.x(0):.1f}" y1="{p.y(41):.1f}" x2="{p.x(7):.1f}" y2="{p.y(55):.1f}" stroke="{BLUE}" stroke-width="2.5" stroke-opacity=".8"/>')
        if k == 1:
            p.zone(3, 5, 53, 56, GOLD, op=.16)
        if k == 2:
            p.zone(0, 6, 50.5, 52.5, GOLD, op=.10, dash=True)
        p.candles(cs)
        if k == 2:
            p.badge(5, 57, '✓', col=G, dy=-16)
        lines(s, x0 + 102, 318, d, TXT, 12, 600, 20, 'middle')
        if k < 2: arrow(s, x0 + 206, 220, x0 + 220, 220, MUT)
    s.text(360, 398, L['note'], GOLD, 'middle', 13, 700)
    return s.svg(L['t'], L['s'])


# ---------- economic news ----------
def news(L):
    cs = [(50, 51, 49, 50.5), (50.5, 51.5, 50, 51), (51, 51.5, 50, 50.4), (50.4, 51.2, 49.8, 51), (51, 51.6, 50.5, 50.8),
          (50.8, 51.4, 50.2, 51.2), (51.2, 52, 40, 43), (43, 49, 42, 48), (48, 50, 45, 46), (46, 48, 45.2, 47.5)]
    s = Svg(36, 58, len(cs), top=112, bot=350, left=40, right=420)
    s.add(f'<rect x="{s.x(6) - s.cw:.1f}" y="{s.top - 10}" width="{s.x(7) - s.x(6) + 2 * s.cw:.1f}" height="{s.bot - s.top + 20}" rx="8" fill="{R}" fill-opacity=".08"/>')
    s.add(f'<line x1="{s.x(6):.1f}" y1="{s.top - 12}" x2="{s.x(6):.1f}" y2="{s.bot + 8}" stroke="{R}" stroke-width="2" stroke-dasharray="5 4"/>')
    s.text(s.x(6), s.top - 18, L['rel'], R, 'middle', 12, 800)
    s.candles(cs)
    s.call(2, 51.5, 120, 150, L['calm'], TXT, 'middle')
    s.call(6, 40, 210, 340, L['spike'], R, 'end')
    s.text(s.x(9), s.y(51.5), L['spread'], GOLD, 'end', 12, 700)
    box(s, 444, 84, 240, 290, '#ffffff', .03, 12, .14)
    s.text(564, 110, L['head'], '#ffffff', 'middle', 14, 800)
    rows = [('NFP', L['nfp'], L['nfpt']), ('CPI', L['cpi'], L['cpit']), ('FOMC', L['fomc'], L['fomct'])]
    for k, (n, d, tm) in enumerate(rows):
        y = 136 + k * 70
        s.add(f'<rect x="460" y="{y}" width="208" height="58" rx="10" fill="{R}" fill-opacity=".09" stroke="{R}" stroke-opacity=".35"/>')
        s.text(474, y + 23, n, R, 'start', 15, 800)
        s.text(654, y + 23, tm, GOLD, 'end', 13, 800)
        s.text(474, y + 45, d, TXT, 'start', 12, 500)
    s.text(564, 362, L['tz'], MUT, 'middle', 11, 600)
    s.text(40, 398, L['note'], MUT, 'start', 12, 600)
    return s.svg(L['t'], L['s'])


# ---------- choosing a broker ----------
def broker(L):
    s = Svg(0, 1, 1)
    s.text(48, 92, L['okh'], G, 'start', 14, 800); s.text(372, 92, L['badh'], R, 'start', 14, 800)
    for k, (ok, bad) in enumerate(zip(L['ok'], L['bad'])):
        y = 104 + k * 56
        box(s, 36, y, 312, 46, G, .08, 10); box(s, 372, y, 312, 46, R, .08, 10)
        s.add(f'<path d="M50,{y + 23} l6,6 l11,-12" fill="none" stroke="{G}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>')
        s.add(f'<path d="M388,{y + 15} l14,16 M402,{y + 15} l-14,16" fill="none" stroke="{R}" stroke-width="3" stroke-linecap="round"/>')
        s.text(76, y + 29, ok, '#ffffff', 'start', 13, 700)
        s.text(414, y + 29, bad, '#ffffff', 'start', 13, 700)
    s.text(340, 392, L['rule'], GOLD, 'middle', 13, 800)
    return s.svg(L['t'], L['s'])


# ---------- the MT5 order window (a simplified drawing, not a screenshot) ----------
def mt5(L):
    s = Svg(0, 1, 1)
    box(s, 90, 78, 330, 300, '#ffffff', .04, 12, .2)
    s.add('<rect x="90" y="78" width="330" height="30" rx="12" fill="#ffffff" fill-opacity=".08"/>')
    s.text(106, 98, L['win'], '#ffffff', 'start', 12, 700)
    rows = [(L['sym'], 'XAUUSD', 1), (L['type'], L['market'], 2), (L['vol'], '0.01', 3), ('Stop Loss', '3,695.00', 4), ('Take Profit', '3,710.00', 5)]
    for k, (lab, val, n) in enumerate(rows):
        y = 124 + k * 40
        s.text(106, y + 20, lab, TXT, 'start', 12, 600)
        s.add(f'<rect x="230" y="{y + 2}" width="174" height="28" rx="6" fill="#0b1118" stroke="#ffffff" stroke-opacity=".18"/>')
        col = R if n == 4 else (G if n == 5 else '#ffffff')
        s.text(240, y + 21, val, col, 'start', 13, 700)
        num(s, 70, y + 16, n)
    s.add(f'<rect x="106" y="330" width="140" height="36" rx="8" fill="{R}"/><rect x="264" y="330" width="140" height="36" rx="8" fill="{G}"/>')
    s.text(176, 353, L['sell'], '#ffffff', 'middle', 13, 800)
    s.text(334, 353, L['buy'], '#0b1118', 'middle', 13, 800)
    num(s, 70, 348, 6)
    lines(s, 446, 136, L['steps'], TXT, 12, 600, 22)
    s.text(446, 380, L['note'], MUT, 'start', 11, 600)
    return s.svg(L['t'], L['s'])


# ---------- RSI and ATR ----------
def indicators(L):
    cs = [(50, 52, 49, 51.5), (51.5, 54, 51, 53.5), (53.5, 56, 53, 55.5), (55.5, 58, 55, 57.5), (57.5, 61, 57, 60.5), (60.5, 63, 60, 62.5),
          (62.5, 64, 61, 63), (63, 63.5, 59, 59.5), (59.5, 60, 56, 56.5), (56.5, 57.5, 54, 55), (55, 58, 54.5, 57.5), (57.5, 60, 57, 59.5)]
    s = Svg(46, 66, len(cs), top=78, bot=220, left=40, right=560)
    s.candles(cs)
    s.call(9, 54, 410, 214, L['range'], GOLD, 'middle')
    top, bot = 256, 372
    ry = lambda v: bot - (v - 15) / 75 * (bot - top)
    s.add(f'<rect x="40" y="{top}" width="520" height="{bot - top}" rx="8" fill="#ffffff" fill-opacity=".03" stroke="#ffffff" stroke-opacity=".1"/>')
    for v, c, t in [(70, R, L['ob']), (30, G, L['os'])]:
        s.add(f'<line x1="40" y1="{ry(v):.1f}" x2="560" y2="{ry(v):.1f}" stroke="{c}" stroke-width="1.4" stroke-dasharray="5 4"/>')
        s.text(556, ry(v) - 5, t, c, 'end', 11, 700)
    rsi = [52, 62, 70, 78, 84, 86, 80, 60, 44, 34, 48, 56]
    pts = ' '.join(f'{s.x(i):.1f},{ry(v):.1f}' for i, v in enumerate(rsi))
    s.add(f'<polyline points="{pts}" fill="none" stroke="{PURP}" stroke-width="2.5"/>')
    s.text(48, top + 16, 'RSI (14)', PURP, 'start', 12, 800)
    box(s, 576, 78, 112, 142, PURP, .08, 10)
    lines(s, 632, 104, L['rsi'], TXT, 11, 600, 18, 'middle')
    box(s, 576, 232, 112, 140, GOLD, .08, 10)
    lines(s, 632, 258, L['atr'], TXT, 11, 600, 18, 'middle')
    s.text(40, 400, L['note'], MUT, 'start', 12, 600)
    return s.svg(L['t'], L['s'])


D3 = {
 'markets': (markets, {
   'en': dict(t='Markets and symbols', s='A symbol names what you trade. The price is in the second part.', base='base: what you buy or sell', quote='quote: the price is in this', price='1 EUR = 1.0850 USD',
              fx='Forex', metal='Metals', crypto='Crypto', index='Indices', note='XAUUSD 3,700.00 = one ounce of gold costs 3,700 US dollars (example price)'),
   'km': dict(t='ទីផ្សារ និង Symbol', s='Symbol ប្រាប់ថាអ្នក trade អ្វី។ តម្លៃគិតជាផ្នែកទីពីរ។', base='Base: អ្វីដែលអ្នកទិញ ឬលក់', quote='Quote: តម្លៃគិតជារូបិយប័ណ្ណនេះ', price='1 EUR = 1.0850 USD',
              fx='Forex', metal='លោហៈ', crypto='Crypto', index='Index', note='XAUUSD 3,700.00 = មាស 1 អោន ថ្លៃ 3,700 ដុល្លារ (តម្លៃឧទាហរណ៍)')}),
 'pip-value': (pips, {
   'en': dict(t='Pips, points and lot value', s='How much one move is worth depends on the lot size', per='Profit or loss', gsub='per $1 move in the gold price', fsub='per 1 pip (0.0001)',
              eg='Gold 3,700 → 3,705 = $5 move × 0.10 lot ($10 per $1) = $50', note='Contract sizes can differ by broker: check the symbol specification in MT5.'),
   'km': dict(t='Pip, Point និងតម្លៃ Lot', s='ចលនាមួយមានតម្លៃប៉ុន្មាន អាស្រ័យលើទំហំ Lot', per='ចំណេញ ឬខាត', gsub='ក្នុងតម្លៃមាសដើរ $1', fsub='ក្នុង 1 pip (0.0001)',
              eg='មាស 3,700 → 3,705 = ដើរ $5 × 0.10 lot ($10 ក្នុង $1) = $50', note='ទំហំ contract អាចខុសគ្នាតាម broker៖ ពិនិត្យ Specification របស់ symbol ក្នុង MT5។')}),
 'candle-patterns': (patterns, {
   'en': dict(t='Three candle patterns', s='A pattern means more at a level, after a move', pin='Pin bar (hammer)', pind=['Long lower wick, small body', 'sellers pushed, buyers won'],
              eng='Bullish engulfing', engd=['Green body covers the', 'whole red body before it'], doji='Doji', dojid=['Open ≈ close', 'indecision, wait for the next'],
              note='A pattern alone is not a reason to trade: check trend and location first.'),
   'km': dict(t='គំរូទៀន 3', s='គំរូមានន័យច្រើនជាង ពេលនៅកម្រិតសំខាន់ ក្រោយចលនាមួយ', pin='Pin bar (Hammer)', pind=['Wick ក្រោមវែង តួតូច', 'អ្នកលក់រុញ អ្នកទិញឈ្នះ'],
              eng='Bullish engulfing', engd=['តួបៃតង គ្របពេញ', 'តួក្រហមមុនវា'], doji='Doji', dojid=['Open ≈ Close', 'មិនច្បាស់ រង់ចាំទៀនបន្ទាប់'],
              note='គំរូទៀនតែឯង មិនមែនជាហេតុផល trade ទេ៖ មើល trend និងទីតាំងមុន។')}),
 'timeframes': (timeframes, {
   'en': dict(t='Top-down: three timeframes', s='Big picture first, then the level, then the entry', d1='D1 / H4', d1d=['Direction', 'trend is up: only buys'],
              h1='H1', h1d=['Level', 'pullback into support'], m15='M15', m15d=['Entry', 'strong candle from the level'], note='Do not trade against the higher timeframe.'),
   'km': dict(t='Top-down៖ Timeframe 3', s='មើលរូបធំមុន បន្ទាប់មកកម្រិត ហើយចុងក្រោយចំណុចចូល', d1='D1 / H4', d1d=['ទិសដៅ', 'trend ឡើង៖ រកតែ Buy'],
              h1='H1', h1d=['កម្រិត', 'ត្រលប់មក support'], m15='M15', m15d=['ចំណុចចូល', 'ទៀនខ្លាំងពីកម្រិត'], note='កុំ trade ផ្ទុយ Timeframe ធំ។')}),
 'news': (news, {
   'en': dict(t='Economic news and gold', s='Big US releases can move gold several dollars in seconds', rel='News release', calm='Quiet before', spike='Fast move, long wicks', spread='Spread widens',
              head='High-impact US news', nfp='Jobs report, 1st Friday', nfpt='20:30', cpi='Inflation, monthly', cpit='20:30', fomc='Fed rate decision', fomct='02:00', tz='Cambodia time, Nov to Mar (1h earlier Mar to Nov)',
              note='Check the News page before you trade. Stand aside a few minutes before and after.'),
   'km': dict(t='ព័ត៌មានសេដ្ឋកិច្ច និងមាស', s='ព័ត៌មានអាមេរិកធំៗ អាចធ្វើឲ្យមាសដើរច្រើនដុល្លារក្នុងប៉ុន្មានវិនាទី', rel='ព័ត៌មានចេញ', calm='ស្ងាត់មុនព័ត៌មាន', spike='ដើរលឿន wick វែង', spread='Spread រីកធំ',
              head='ព័ត៌មានអាមេរិកសំខាន់', nfp='ការងារ ថ្ងៃសុក្រទី 1', nfpt='20:30', cpi='អតិផរណា ប្រចាំខែ', cpit='20:30', fomc='Fed សម្រេចការប្រាក់', fomct='02:00', tz='ម៉ោងកម្ពុជា វិច្ឆិកា-មីនា (មុន 1 ម៉ោង មីនា-វិច្ឆិកា)',
              note='ពិនិត្យទំព័រ News មុន trade។ ឈរមើលប៉ុន្មាននាទី មុន និងក្រោយព័ត៌មាន។')}),
 'broker-check': (broker, {
   'en': dict(t='Choosing a broker', s='Check these before you deposit any money', okh='Good signs', badh='Red flags',
              ok=['Licence checked with the regulator', 'Small test withdrawal works fast', 'Clear spreads, fees and swap', 'Demo account and MT5', 'Negative balance protection'],
              bad=['Promises fixed or guaranteed profit', '"Account manager" trades for you', 'Pay to a personal bank account', 'Withdrawals delayed, new fees', 'Pressure: "deposit today only"'],
              rule='Deposit only what you can lose. Test a withdrawal first.'),
   'km': dict(t='ការជ្រើសរើស Broker', s='ពិនិត្យចំណុចទាំងនេះ មុនដាក់ប្រាក់', okh='សញ្ញាល្អ', badh='សញ្ញាគ្រោះថ្នាក់',
              ok=['អាជ្ញាប័ណ្ណ ផ្ទៀងផ្ទាត់បាននៅនិយ័តករ', 'សាកដកប្រាក់តិចៗ បានលឿន', 'Spread, កម្រៃ និង swap ច្បាស់', 'មានគណនី Demo និង MT5', 'ការពារសមតុល្យអវិជ្ជមាន'],
              bad=['សន្យាចំណេញថេរ ឬធានាចំណេញ', '"អ្នកគ្រប់គ្រងគណនី" trade ជំនួស', 'ឲ្យផ្ទេរទៅគណនីធនាគារផ្ទាល់ខ្លួន', 'ដកប្រាក់យឺត មានកម្រៃថ្មីៗ', 'បង្ខំ៖ "ដាក់ថ្ងៃនេះ bonus ផុត"'],
              rule='ដាក់តែប្រាក់ដែលអ្នកអាចខាតបាន។ សាកដកប្រាក់មុនសិន។')}),
 'mt5-order': (mt5, {
   'en': dict(t='Placing an order in MT5', s='The New Order window, step by step (simplified drawing)', win='New Order', sym='Symbol', type='Type', market='Market Execution', vol='Volume (lot)',
              sell='Sell by Market', buy='Buy by Market', steps=['1 · Pick the symbol', '2 · Market now, or a pending', '    order (limit / stop)', '3 · Lot from Position Calc', '4 · Stop loss: always', '5 · Take profit', '6 · Buy or Sell',
                                                                  '', 'Then check it in the', 'Trade tab: SL and TP set?'], note='PC: press F9 · phone: Trade tab → +'),
   'km': dict(t='ដាក់ Order ក្នុង MT5', s='ផ្ទាំង New Order មួយជំហានម្តងៗ (រូបសាមញ្ញ)', win='New Order', sym='Symbol', type='ប្រភេទ', market='Market Execution', vol='Volume (lot)',
              sell='Sell by Market', buy='Buy by Market', steps=['1 · ជ្រើស symbol', '2 · Market ឥឡូវ ឬ pending', '    order (limit / stop)', '3 · Lot ពី Position Calc', '4 · Stop loss៖ ដាក់ជានិច្ច', '5 · Take profit', '6 · Buy ឬ Sell',
                                                                  '', 'រួចពិនិត្យក្នុងផ្ទាំង', 'Trade៖ មាន SL និង TP?'], note='កុំព្យូទ័រ៖ ចុច F9 · ទូរស័ព្ទ៖ ផ្ទាំង Trade → +')}),
 'rsi-atr': (indicators, {
   'en': dict(t='Two helpful indicators: RSI and ATR', s='RSI shows momentum, ATR shows how far price usually moves', range='a normal candle range',
              ob='70 overbought', os='30 oversold', rsi=['RSI above 70:', 'strong, stretched', 'not an automatic', 'sell signal'], atr=['ATR (14) = $6', 'average range', 'stop ≈ 1.5 × ATR', '= about $9'],
              note='Indicators follow price. Use them to confirm a plan, not to replace one.'),
   'km': dict(t='Indicator មានប្រយោជន៍ 2៖ RSI និង ATR', s='RSI បង្ហាញកម្លាំង ATR បង្ហាញថាតម្លៃជាធម្មតាដើរប៉ុន្មាន', range='ទំហំទៀនធម្មតា',
              ob='70 Overbought', os='30 Oversold', rsi=['RSI លើ 70៖', 'ខ្លាំង ឡើងលឿន', 'មិនមែនសញ្ញា', 'Sell ស្វ័យប្រវត្តិ'], atr=['ATR (14) = $6', 'ទំហំជាមធ្យម', 'Stop ≈ 1.5 × ATR', '= ប្រហែល $9'],
              note='Indicator ដើរតាមតម្លៃ។ ប្រើវាបញ្ជាក់ផែនការ មិនមែនជំនួសផែនការទេ។')}),
}
