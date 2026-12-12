#!/usr/bin/env python3
"""Academy lesson diagrams -> SVG sources (academy/src/<name>[-km].svg).
Run: python3 tools/academy_diagrams.py && node tools/academy_render.js   (renders academy/<name>[-km].png at 2x with Inter + Kantumruy Pro,
so Khmer text is shaped correctly on every device; the lessons use the PNGs)
Each diagram is drawn from hand-written example candles (an illustration, not market data)."""
import os, sys, html

OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'academy', 'src')
W, H = 720, 420
G, R, GOLD, BLUE, PURP, TXT, MUT = '#2bf08a', '#ff5d6c', '#ffd76a', '#5aa9ff', '#a78bfa', '#e6edf5', '#8fa3b8'
SZ = 1.15   # label size factor (readable when the image is shown phone-width)
FONT = "Inter,'Kantumruy Pro',system-ui,sans-serif"


class Svg:
    def __init__(s, lo, hi, n, top=70, bot=375, left=40, right=690):
        s.lo, s.hi, s.n, s.top, s.bot, s.left, s.right = lo, hi, n, top, bot, left, right
        s.parts = []

    def y(s, p): return s.bot - (p - s.lo) / (s.hi - s.lo) * (s.bot - s.top)
    def x(s, i): return s.left + (i + .5) * (s.right - s.left) / s.n
    @property
    def cw(s): return (s.right - s.left) / s.n * .56

    def add(s, t): s.parts.append(t)

    def candles(s, cs, start=0):
        for k, (o, h, l, c) in enumerate(cs):
            i, col = start + k, (G if c >= o else R)
            x = s.x(i)
            s.add(f'<line x1="{x:.1f}" y1="{s.y(h):.1f}" x2="{x:.1f}" y2="{s.y(l):.1f}" stroke="{col}" stroke-width="2"/>')
            y0, y1 = s.y(max(o, c)), s.y(min(o, c))
            s.add(f'<rect x="{x - s.cw / 2:.1f}" y="{y0:.1f}" width="{s.cw:.1f}" height="{max(2, y1 - y0):.1f}" rx="2" fill="{col}"/>')

    def zone(s, i0, i1, p0, p1, col, op=.16, label=None, lpos='in', dash=False):
        x0, x1 = s.x(i0) - s.cw / 2 - 4, s.x(i1) + s.cw / 2 + 4
        y0, y1 = s.y(max(p0, p1)), s.y(min(p0, p1))
        d = ' stroke-dasharray="5 4"' if dash else ''
        s.add(f'<rect x="{x0:.1f}" y="{y0:.1f}" width="{x1 - x0:.1f}" height="{y1 - y0:.1f}" rx="4" fill="{col}" fill-opacity="{op}" stroke="{col}" stroke-opacity=".7"{d}/>')
        if label: s.text(x1 - 8, (y0 + y1) / 2 + 5, label, col, anchor='end', weight=700)

    def hline(s, i0, i1, p, col, label=None, dash=True, lab_left=False, size=13):
        x0, x1 = s.x(i0), s.x(i1)
        d = ' stroke-dasharray="6 5"' if dash else ''
        s.add(f'<line x1="{x0:.1f}" y1="{s.y(p):.1f}" x2="{x1:.1f}" y2="{s.y(p):.1f}" stroke="{col}" stroke-width="1.6"{d}/>')
        if label: s.text((x0 + 4) if lab_left else (x1 - 4), s.y(p) - 7, label, col, anchor='start' if lab_left else 'end', size=size, weight=700)

    def text(s, x, y, t, col=TXT, anchor='start', size=13, weight=500):
        size = round(size * SZ, 1)
        s.add(f'<text x="{x:.1f}" y="{y:.1f}" fill="{col}" font-size="{size}" font-weight="{weight}" text-anchor="{anchor}">{html.escape(t)}</text>')

    def note(s, i, p, t, col=TXT, dy=-34, anchor='middle', size=13):
        """label with a short pointer line to (candle i, price p)"""
        x, y = s.x(i), s.y(p)
        s.add(f'<line x1="{x:.1f}" y1="{y + (dy and (-4 if dy < 0 else 4)):.1f}" x2="{x:.1f}" y2="{y + dy + (8 if dy < 0 else -14):.1f}" stroke="{col}" stroke-opacity=".7" stroke-width="1.2"/>')
        s.add(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3.5" fill="{col}"/>')
        s.text(x, y + dy + (2 if dy < 0 else 4), t, col, anchor, size, 600)

    def call(s, i, p, tx, ty, t, col=TXT, anchor='start', size=13):
        """label at pixel (tx, ty) with a thin leader line to (candle i, price p)"""
        x, y = s.x(i), s.y(p)
        ly = ty - 4 if ty > y else ty + 4
        lx = tx - 4 if anchor == 'end' else (tx + 4 if anchor == 'start' else tx)
        s.add(f'<line x1="{x:.1f}" y1="{y:.1f}" x2="{lx:.1f}" y2="{ly - (0 if ty > y else 0):.1f}" stroke="{col}" stroke-opacity=".6" stroke-width="1.2"/>')
        s.add(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="3.5" fill="{col}"/>')
        s.text(tx, ty + (10 if ty > y else 0), t, col, anchor, size, 600)

    def badge(s, i, p, num, col=GOLD, dx=0, dy=0):
        x, y = s.x(i) + dx, s.y(p) + dy
        s.add(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="11" fill="{col}"/><text x="{x:.1f}" y="{y + 4.5:.1f}" fill="#0b1118" font-size="13" font-weight="800" text-anchor="middle">{num}</text>')

    def svg(s, title, sub=''):
        head = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" font-family="{FONT}" role="img" aria-label="{html.escape(title)}">'
                f'<rect width="{W}" height="{H}" rx="18" fill="#0b1118"/>'
                f'<rect x=".5" y=".5" width="{W - 1}" height="{H - 1}" rx="17.5" fill="none" stroke="#ffffff" stroke-opacity=".08"/>')
        grid = ''.join(f'<line x1="{s.left}" y1="{s.top + k * (s.bot - s.top) / 5:.1f}" x2="{s.right}" y2="{s.top + k * (s.bot - s.top) / 5:.1f}" stroke="#ffffff" stroke-opacity=".045"/>' for k in range(6))
        t = (f'<text x="24" y="38" fill="#ffffff" font-size="22" font-weight="800">{html.escape(title)}</text>'
             + (f'<text x="24" y="60" fill="{MUT}" font-size="15">{html.escape(sub)}</text>' if sub else ''))
        foot = f'<text x="{W - 22}" y="{H - 14}" fill="{MUT}" fill-opacity=".7" font-size="11" text-anchor="end">AROM Academy · example</text>'
        return head + grid + t + ''.join(s.parts) + foot + '</svg>'


def fvg(L):
    cs = [(40, 42, 37, 38), (38, 41, 36, 40), (40, 44, 39, 43), (43, 60, 42, 59), (59, 64, 52, 62), (62, 66, 60, 65),
          (65, 67, 58, 59), (59, 60, 50, 51), (51, 58, 49, 57), (57, 66, 56, 65), (65, 72, 64, 71)]
    s = Svg(32, 76, len(cs))
    s.zone(2, 9, 44, 52, G)
    s.text(378, 270, L['zone'], G, 'start', 14, 800)
    s.candles(cs)
    s.badge(2, 39, '1', dy=18); s.badge(3, 60, '2', dy=-18); s.badge(4, 64, '3', dy=-18)
    s.call(2, 44, 150, 268, L['c1'], G, 'end')
    s.call(4, 52, 322, 222, L['c3'], G, 'start')
    s.call(8, 49, 542, 330, L['back'], GOLD, 'middle')
    s.text(650, 88, L['go'], TXT, 'end', 13, 600)
    return s.svg(L['t'], L['s'])


def ob(L):
    cs = [(70, 71, 64, 65), (65, 67, 60, 61), (61, 64, 58, 63), (63, 64, 55, 56), (56, 57, 50, 51), (51, 62, 50, 61),
          (61, 72, 60, 71), (71, 74, 68, 69), (69, 70, 60, 61), (61, 62, 55, 56), (56, 64, 54, 63), (63, 76, 62, 75)]
    s = Svg(45, 80, len(cs))
    s.zone(4, 11, 50, 57, G)
    s.text(430, 298, L['zone'], G, 'start', 14, 800)
    s.hline(1, 7, 67, BLUE)
    s.text(150, 200, L['bos'], BLUE, 'start', 12, 700)
    s.hline(9, 11, 48.5, R)
    s.text(s.x(11) + 10, s.y(48.5) + 17, L['stop'], R, 'end', 12, 700)
    s.candles(cs)
    s.call(4, 50, 284, 384, L['last'], R, 'middle')
    s.call(6, 71, 330, 118, L['strong'], G, 'end')
    s.call(10, 54, 520, 384, L['react'], GOLD, 'end')
    return s.svg(L['t'], L['s'])


def ifvg(L):
    cs = [(70, 72, 66, 67), (67, 68, 52, 53), (53, 58, 48, 50), (50, 52, 45, 47), (47, 55, 46, 54), (54, 62, 53, 61),
          (61, 72, 60, 70), (70, 74, 68, 69), (69, 70, 61, 63), (63, 71, 60, 70), (70, 80, 69, 79)]
    s = Svg(40, 84, len(cs))
    s.zone(0, 5, 58, 66, R)
    s.zone(6, 10, 58, 66, G)
    s.text(195, 228, L['bear'], R, 'start', 14, 800)
    s.text(430, 276, L['bull'], G, 'start', 14, 800)
    s.candles(cs)
    s.call(6, 70, 400, 120, L['close'], GOLD, 'end')
    s.call(8, 61, 560, 300, L['retest'], G, 'start')
    s.call(2, 48, 124, 332, L['drop'], R, 'middle')
    return s.svg(L['t'], L['s'])


def liquidity(L):
    cs = [(50, 58, 48, 57), (57, 70, 56, 68), (68, 69, 60, 61), (61, 63, 52, 54), (54, 62, 53, 60), (60, 70.2, 59, 67), (67, 68, 58, 59),
          (59, 61, 48.2, 52), (52, 66, 51, 65), (65, 76, 63, 64), (64, 65, 55, 56), (56, 57, 46, 47), (47, 48, 41, 42)]
    s = Svg(36, 82, len(cs))
    s.zone(1, 9, 70, 74, GOLD, op=.10, dash=True)
    s.zone(0, 12, 44, 48, BLUE, op=.10, dash=True)
    s.hline(1, 9, 70, GOLD); s.hline(0, 7, 48, BLUE)
    s.text(115, 113, L['bsl'], GOLD, 'start', 13, 700)
    s.text(115, 342, L['ssl'], BLUE, 'start', 13, 700)
    s.candles(cs)
    s.text(s.x(3), 142, L['eqh'], TXT, 'middle', 12, 600)
    s.text(s.x(4), 314, L['eql'], TXT, 'middle', 12, 600)
    s.call(9, 76, 515, 88, L['sweep'], GOLD, 'middle')
    s.call(12, 41, 650, 372, L['target'], BLUE, 'end')
    return s.svg(L['t'], L['s'])


def killzones(L):
    s = Svg(0, 1, 1)
    x = lambda h: 40 + h / 24 * 640
    rows = [(L['asia'], 6, 14, '#6b7f95'), (L['london'], 14, 22, BLUE), (L['ny'], 19, 28, G)]
    for k, (name, a, b, col) in enumerate(rows):
        y = 100 + k * 44
        segs = [(a, min(b, 24))] + ([(0, b - 24)] if b > 24 else [])
        for a2, b2 in segs:
            s.add(f'<rect x="{x(a2):.1f}" y="{y}" width="{x(b2) - x(a2):.1f}" height="26" rx="7" fill="{col}" fill-opacity=".22" stroke="{col}" stroke-opacity=".8"/>')
        s.text(x(a) + 8, y + 18, name, '#ffffff', 'start', 13, 700)
        if b > 24: s.text(x(0) + 8, y + 18, 'NY', '#ffffff', 'start', 13, 700)
    yb = 100 + 3 * 44 + 6
    s.text(40, yb + 2, L['sbt'], PURP, 'start', 13, 800)
    for a, b, lab in [(15, 16, L['sb1']), (22, 23, L['sb2']), (2, 3, L['sb3'])]:
        s.add(f'<rect x="{x(a):.1f}" y="{yb + 12}" width="{x(b) - x(a):.1f}" height="34" rx="6" fill="{PURP}" fill-opacity=".55"/>')
        s.text(x(a) + (x(b) - x(a)) / 2, yb + 66, lab, PURP, 'middle', 12, 700)
    s.add(f'<rect x="{x(19):.1f}" y="92" width="{x(22) - x(19):.1f}" height="{yb - 92 + 50}" rx="6" fill="#ffffff" fill-opacity=".05"/>')
    s.text(x(20.5), 86, L['overlap'], TXT, 'middle', 12, 600)
    for h in range(0, 25, 2):
        s.add(f'<line x1="{x(h):.1f}" y1="{yb + 76}" x2="{x(h):.1f}" y2="{yb + 82}" stroke="{MUT}"/>')
        s.text(x(h), yb + 98, f'{h:02d}:00' if h < 24 else '24:00', MUT, 'middle', 11)
    s.text(40, H - 40, L['note'], MUT, 'start', 12)
    return s.svg(L['t'], L['s'])


def silver(L):
    cs = [(66, 70, 65, 68), (68, 69, 61, 62), (62, 63, 57, 58), (58, 60, 54, 58), (58, 60, 56, 57),
          (57, 58, 52, 53), (53, 55, 51, 54), (54, 56, 53, 55.5), (55.5, 66, 55, 65), (65, 68, 60, 67),
          (67, 67.5, 58.5, 59.5), (59.5, 66, 59, 65.5), (65.5, 72, 65, 71)]
    s = Svg(46, 76, len(cs))
    s.add(f'<rect x="{s.x(5) - s.cw:.1f}" y="{s.top - 8}" width="{s.x(12) - s.x(5) + 2 * s.cw:.1f}" height="{s.bot - s.top + 16}" rx="8" fill="{PURP}" fill-opacity=".08" stroke="{PURP}" stroke-opacity=".35" stroke-dasharray="5 4"/>')
    s.text(s.x(5) - s.cw + 10, s.top + 10, L['win'], PURP, 'start', 12, 800)
    s.hline(0, 12, 70, GOLD)
    s.text(s.x(0) + 4, s.y(70) - 8, L['bsl'], GOLD, 'start', 12, 700)
    s.hline(2, 7, 54, BLUE)
    s.text(s.x(2) + 4, s.y(54) + 18, L['ssl'], BLUE, 'start', 12, 700)
    s.zone(7, 11, 56, 60, G)
    s.text(s.x(7) - 20, s.y(58) + 5, 'FVG', G, 'end', 13, 800)
    s.hline(6, 12, 49.5, R)
    s.text(s.x(12) + 20, s.y(49.5) - 8, L['stop'], R, 'end', 12, 700)
    s.candles(cs)
    s.badge(6, 51, '2', dy=22); s.badge(8, 60, '3', dx=-24)
    s.call(10, 58.5, 470, 296, L['entry'], GOLD, 'start')
    return s.svg(L['t'], L['s'])


D = {
 'fvg': (fvg, {
   'en': dict(t='Fair value gap (FVG)', s='3 candles: the gap between candle 1 high and candle 3 low', zone='Bullish FVG', c1='Candle 1 high', c3='Candle 3 low', back='Price returns to the gap', go='then continues up'),
   'km': dict(t='Fair value gap (FVG)', s='ទៀន 3៖ ចន្លោះរវាង High ទៀនទី 1 និង Low ទៀនទី 3', zone='Bullish FVG', c1='High ទៀនទី 1', c3='Low ទៀនទី 3', back='តម្លៃត្រលប់មកចន្លោះ', go='រួចបន្តឡើង')}),
 'ob': (ob, {
   'en': dict(t='Order block (OB)', s='The last red candle before a strong move that breaks structure', zone='Bullish OB', bos='Break of structure', last='Last red candle', strong='Strong move up', react='Return + reaction', stop='Stop below the OB'),
   'km': dict(t='Order block (OB)', s='ទៀនក្រហមចុងក្រោយ មុនចលនាខ្លាំងដែលបំបែក structure', zone='Bullish OB', bos='បំបែក structure', last='ទៀនក្រហមចុងក្រោយ', strong='ចលនាឡើងខ្លាំង', react='ត្រលប់មក + មានប្រតិកម្ម', stop='Stop ក្រោម OB')}),
 'ifvg': (ifvg, {
   'en': dict(t='Inverse FVG (IFVG)', s='A gap that price closes through flips its role', bear='Bearish FVG', bull='Bullish IFVG', close='Closes through the gap', retest='Retest = support', drop='Strong drop leaves a gap'),
   'km': dict(t='Inverse FVG (IFVG)', s='ចន្លោះដែលតម្លៃបិទកាត់ ប្តូរតួនាទីរបស់វា', bear='Bearish FVG', bull='Bullish IFVG', close='បិទកាត់ចន្លោះ', retest='Retest = support', drop='ធ្លាក់ខ្លាំង បន្សល់ចន្លោះ')}),
 'liquidity': (liquidity, {
   'en': dict(t='Liquidity and the sweep', s='Stops rest above equal highs and below equal lows', bsl='Buy-side liquidity (stops above)', ssl='Sell-side liquidity (stops below)', eqh='Equal highs', eql='Equal lows', sweep='Sweep: wick through, close back inside', target='Stops taken'),
   'km': dict(t='Liquidity និង Sweep', s='Stop នៅលើ equal highs និងនៅក្រោម equal lows', bsl='Buy-side liquidity (stop នៅខាងលើ)', ssl='Sell-side liquidity (stop នៅខាងក្រោម)', eqh='Equal highs', eql='Equal lows', sweep='Sweep: wick កាត់ រួចបិទត្រលប់ចូលវិញ', target='Stop ត្រូវបានយក')}),
 'killzones': (killzones, {
   'en': dict(t='Sessions and Silver Bullet hours', s='Cambodia time, November to March', asia='Asia', london='London', ny='New York', sbt='Silver Bullet windows', sb1='15:00 London', sb2='22:00 NY main', sb3='02:00 NY PM', overlap='London + NY overlap', note='March to November (US summer time): Silver Bullet hours are 1 hour earlier.'),
   'km': dict(t='វគ្គទីផ្សារ និងម៉ោង Silver Bullet', s='ម៉ោងកម្ពុជា ពីខែវិច្ឆិកា ដល់មីនា', asia='អាស៊ី', london='ឡុងដ៍', ny='ញូវយ៉ក', sbt='ម៉ោង Silver Bullet', sb1='15:00 ឡុងដ៍', sb2='22:00 NY ចម្បង', sb3='02:00 NY រសៀល', overlap='ឡុងដ៍ + NY ជាន់គ្នា', note='ខែមីនា ដល់វិច្ឆិកា (ម៉ោងរដូវក្តៅអាមេរិក)៖ ម៉ោង Silver Bullet មុន 1 ម៉ោង។')}),
 'silver-bullet': (silver, {
   'en': dict(t='Silver Bullet, step by step', s='1 time window · 2 sweep · 3 displacement + FVG · 4 entry · 5 stop · 6 target', win='1 · Silver Bullet hour', bsl='6 · Target: buy-side liquidity', ssl='Sell-side liquidity', stop='5 · Stop below the sweep', entry='4 · Entry: first return into the gap'),
   'km': dict(t='Silver Bullet មួយជំហានម្តងៗ', s='1 ម៉ោង · 2 sweep · 3 ចលនាខ្លាំង + FVG · 4 ចូល · 5 stop · 6 គោលដៅ', win='1 · ម៉ោង Silver Bullet', bsl='6 · គោលដៅ៖ buy-side liquidity', ssl='Sell-side liquidity', stop='5 · Stop ក្រោម sweep', entry='4 · ចូល៖ ពេលត្រលប់មកចន្លោះលើកដំបូង')}),
}

if __name__ == '__main__':
    from academy_diagrams2 import D2   # foundation, basics, risk, structure and psychology lessons
    from academy_diagrams3 import D3   # extra foundation lessons: markets, pips, patterns, timeframes, news, broker, MT5, RSI/ATR
    D.update(D2); D.update(D3)
    os.makedirs(OUT, exist_ok=True)
    for name, (fn, langs) in D.items():
        for lang, L in langs.items():
            p = os.path.join(OUT, f'{name}{"" if lang == "en" else "-km"}.svg')
            open(p, 'w', encoding='utf-8').write(fn(L))
            print(p)
