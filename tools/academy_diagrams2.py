"""Academy diagrams, part 2: the foundation, basics, risk, structure and psychology lessons.
Imported by tools/academy_diagrams.py (run that file, not this one)."""
from academy_diagrams import Svg, G, R, GOLD, BLUE, PURP, TXT, MUT, W, H, html


def box(s, x, y, w, h, col, op=.10, rx=12, stroke=.55):
    s.add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{col}" fill-opacity="{op}" stroke="{col}" stroke-opacity="{stroke}"/>')


def lines(s, x, y, rows, col=TXT, size=13, weight=500, gap=20, anchor='start'):
    for k, t in enumerate(rows): s.text(x, y + k * gap, t, col, anchor, size, weight)


def arrow(s, x1, y1, x2, y2, col=MUT, w=2):
    import math
    a = math.atan2(y2 - y1, x2 - x1); L = 9
    p1 = (x2 - L * math.cos(a - .45), y2 - L * math.sin(a - .45)); p2 = (x2 - L * math.cos(a + .45), y2 - L * math.sin(a + .45))
    s.add(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke="{col}" stroke-width="{w}" stroke-linecap="round"/>'
          f'<path d="M{x2:.1f},{y2:.1f} L{p1[0]:.1f},{p1[1]:.1f} L{p2[0]:.1f},{p2[1]:.1f} Z" fill="{col}"/>')


def num(s, x, y, n, col=GOLD):
    s.add(f'<circle cx="{x}" cy="{y}" r="13" fill="{col}"/><text x="{x}" y="{y + 5}" fill="#0b1118" font-size="14" font-weight="800" text-anchor="middle">{n}</text>')


# ---------- chapter 1 ----------
def trade(L):
    cs = [(50, 52, 49, 51.5), (51.5, 54, 51, 53.5), (53.5, 56, 53, 55), (55, 57, 53.5, 56.5), (56.5, 58, 55.5, 57.5), (57.5, 58.5, 56, 56.5),
          (56.5, 60, 56, 59.5), (59.5, 62, 59, 61.5), (61.5, 63, 60, 60.5), (60.5, 64, 60, 63.5), (63.5, 66, 63, 65.5)]
    s = Svg(44, 70, 14)
    s.zone(5, 13, 55, 65, G, op=.08); s.zone(5, 13, 50, 55, R, op=.10)
    for p, c, t in [(65, G, L['tp']), (55, GOLD, L['entry']), (50, R, L['sl'])]:
        s.hline(0, 13, p, c, dash=p != 55); s.text(s.x(0) - 10, s.y(p) - 8, t, c, 'start', 14, 800)
    s.text(s.x(13), s.y(57) + 5, L['profit'], G, 'end', 12, 700)
    s.text(s.x(13), s.y(52.5) + 5, L['loss'], R, 'end', 12, 700)
    s.candles(cs, start=3)
    s.badge(5, 55, 'B', col=G, dx=-26)
    return s.svg(L['t'], L['s'])


def candle(L):
    s = Svg(0, 1, 1)
    def one(cx, bull):
        col = G if bull else R
        hi, top, bot, lo = 100, 160, 290, 350
        s.add(f'<line x1="{cx}" y1="{hi}" x2="{cx}" y2="{lo}" stroke="{col}" stroke-width="4"/>'
              f'<rect x="{cx - 40}" y="{top}" width="80" height="{bot - top}" rx="6" fill="{col}"/>')
        o, c = (bot, top) if bull else (top, bot)
        for y, t, cc in [(hi, L['high'], TXT), (c, L['close'], col), (o, L['open'], col), (lo, L['low'], TXT)]:
            s.add(f'<line x1="{cx + 46}" y1="{y}" x2="{cx + 76}" y2="{y}" stroke="{cc}" stroke-opacity=".6" stroke-dasharray="3 3"/>')
            s.text(cx + 82, y + 5, t, cc, 'start', 13, 700)
        s.text(cx - 52, (hi + top) / 2 + 5, L['wick'], MUT, 'end', 12, 600)
        s.text(cx - 52, (top + bot) / 2 + 5, L['body'], TXT, 'end', 13, 700)
        s.text(cx - 52, (bot + lo) / 2 + 5, L['wick'], MUT, 'end', 12, 600)
        s.text(cx, 388, L['bull'] if bull else L['bear'], col, 'middle', 14, 800)
    one(200, True); one(520, False)
    return s.svg(L['t'], L['s'])


def sessions(L):
    s = Svg(0, 1, 1)
    x = lambda h: 40 + h / 24 * 640
    rows = [(L['asia'], 6, 14, '#6b7f95'), (L['london'], 14, 22, BLUE), (L['ny'], 19, 28, G)]
    for k, (name, a, b, col) in enumerate(rows):
        y = 96 + k * 38
        for a2, b2 in [(a, min(b, 24))] + ([(0, b - 24)] if b > 24 else []):
            s.add(f'<rect x="{x(a2):.1f}" y="{y}" width="{x(b2) - x(a2):.1f}" height="24" rx="7" fill="{col}" fill-opacity=".22" stroke="{col}" stroke-opacity=".8"/>')
        s.text(x(a) + 8, y + 17, name, '#ffffff', 'start', 13, 700)
        if b > 24: s.text(x(0) + 8, y + 17, 'NY', '#ffffff', 'start', 13, 700)
    # illustrative activity curve
    act = [2, 2, 1.5, 1.2, 1, 1, 1.6, 2, 2.2, 2.2, 2, 2, 2.2, 2.6, 4, 4.6, 4.4, 4.2, 4.6, 6, 7.6, 7, 6.2, 4.2, 2]
    base, top = 352, 250
    pts = ' '.join(f'{x(h):.1f},{base - v / 8 * (base - top):.1f}' for h, v in enumerate(act))
    s.add(f'<polygon points="{x(0)},{base} {pts} {x(24)},{base}" fill="{GOLD}" fill-opacity=".14"/><polyline points="{pts}" fill="none" stroke="{GOLD}" stroke-width="2.5"/>')
    s.text(x(0) + 4, top - 4, L['act'], GOLD, 'start', 12, 700)
    s.add(f'<line x1="{x(20.5):.1f}" y1="{top - 6}" x2="{x(20.5):.1f}" y2="{base}" stroke="{R}" stroke-width="2" stroke-dasharray="4 3"/>')
    s.text(x(20.5) - 6, top - 10, L['news'], R, 'end', 12, 700)
    for h in range(0, 25, 3):
        s.add(f'<line x1="{x(h):.1f}" y1="{base}" x2="{x(h):.1f}" y2="{base + 6}" stroke="{MUT}"/>')
        s.text(x(h), base + 22, f'{h:02d}:00', MUT, 'middle', 11)
    return s.svg(L['t'], L['s'])


# ---------- chapter 2: basics ----------
def spread(L):
    s = Svg(0, 1, 1)
    box(s, 60, 86, 280, 92, R, .14); box(s, 380, 86, 280, 92, G, .14)
    s.text(200, 116, L['sell'], R, 'middle', 13, 800); s.text(200, 156, '3,700.00', '#ffffff', 'middle', 26, 800)
    s.text(520, 116, L['buy'], G, 'middle', 13, 800); s.text(520, 156, '3,700.30', '#ffffff', 'middle', 26, 800)
    s.add(f'<rect x="326" y="118" width="68" height="28" rx="14" fill="{GOLD}"/>'); s.text(360, 137, '0.30', '#0b1118', 'middle', 13, 800)
    ya, yb = 236, 300
    s.add(f'<rect x="150" y="{ya}" width="420" height="{yb - ya}" fill="{GOLD}" fill-opacity=".10"/>')
    s.add(f'<line x1="150" y1="{ya}" x2="570" y2="{ya}" stroke="{G}" stroke-width="2.5"/><line x1="150" y1="{yb}" x2="570" y2="{yb}" stroke="{R}" stroke-width="2.5"/>')
    s.text(140, ya + 5, 'Ask 3,700.30', G, 'end', 13, 800); s.text(140, yb + 5, 'Bid 3,700.00', R, 'end', 13, 800)
    s.text(580, ya + 5, L['youbuy'], G, 'start', 12, 700); s.text(580, yb + 5, L['yousell'], R, 'start', 12, 700)
    s.text(360, (ya + yb) / 2 + 6, L['gap'], GOLD, 'middle', 14, 800)
    s.text(360, 350, L['eg'], TXT, 'middle', 13, 600)
    return s.svg(L['t'], L['s'])


def orders(L):
    s = Svg(0, 1, 1)
    yc = 240
    s.add(f'<line x1="60" y1="{yc}" x2="660" y2="{yc}" stroke="#ffffff" stroke-width="2.5"/>')
    s.add(f'<rect x="270" y="{yc - 15}" width="180" height="30" rx="15" fill="#ffffff"/>'); s.text(360, yc + 5, L['now'], '#0b1118', 'middle', 13, 800)
    rows = [(95, G, 'Buy Stop', L['bstop']), (150, R, 'Sell Limit', L['slimit']), (330, G, 'Buy Limit', L['blimit']), (385, R, 'Sell Stop', L['sstop'])]
    for y, c, name, d in rows:
        s.add(f'<line x1="60" y1="{y}" x2="660" y2="{y}" stroke="{c}" stroke-width="2" stroke-dasharray="7 5"/>')
        s.text(66, y - 8, name, c, 'start', 15, 800); s.text(654, y - 8, d, TXT, 'end', 12, 600)
    s.text(66, 202, L['above'], MUT, 'start', 12, 700); s.text(66, 290, L['below'], MUT, 'start', 12, 700)
    return s.svg(L['t'], L['s'])


def margin(L):
    s = Svg(0, 1, 1)
    cards = [(L['ok'], 1000, G, '270%'), (L['call'], 370, GOLD, '100%'), (L['out'], 185, R, '50%')]
    for k, (name, eq, col, lvl) in enumerate(cards):
        x0 = 40 + k * 222
        box(s, x0, 80, 206, 290, col, .07)
        s.text(x0 + 103, 108, name, col, 'middle', 15, 800)
        bx, bw, bt, bb = x0 + 63, 80, 130, 330
        sc = lambda v: bb - v / 1000 * (bb - bt)
        s.add(f'<rect x="{bx}" y="{bt}" width="{bw}" height="{bb - bt}" rx="6" fill="#ffffff" fill-opacity=".04" stroke="#ffffff" stroke-opacity=".12"/>')
        s.add(f'<rect x="{bx}" y="{sc(eq):.1f}" width="{bw}" height="{bb - sc(eq):.1f}" rx="6" fill="{col}" fill-opacity=".55"/>')
        s.add(f'<line x1="{bx - 8}" y1="{sc(370):.1f}" x2="{bx + bw + 8}" y2="{sc(370):.1f}" stroke="#ffffff" stroke-width="2" stroke-dasharray="5 4"/>')
        s.text(bx + bw / 2, sc(eq) - 8 if eq < 990 else sc(eq) + 20, f'{L["eq"]} ${eq:,}', '#ffffff', 'middle', 12, 800)
        s.text(x0 + 103, 356, f'{L["lvl"]} {lvl}', col, 'middle', 13, 800)
    s.text(40, 396, L['note'], MUT, 'start', 11, 600)
    return s.svg(L['t'], L['s'])


def demo(L):
    s = Svg(0, 1, 1)
    for k, (t, d) in enumerate(L['steps']):
        x0, y0 = 32 + (k % 3) * 222, 84 + (k // 3) * 150
        box(s, x0, y0, 210, 134, G if k < 5 else GOLD, .06)
        num(s, x0 + 28, y0 + 30, k + 1)
        s.text(x0 + 50, y0 + 35, t, '#ffffff', 'start', 14, 800)
        lines(s, x0 + 18, y0 + 72, d, TXT, 12, 500, 20)
        if k % 3 < 2: arrow(s, x0 + 212, y0 + 67, x0 + 220, y0 + 67, MUT)
    return s.svg(L['t'], L['s'])


# ---------- chapter 3: risk ----------
def possize(L):
    s = Svg(0, 1, 1)
    bx = [(40, G, L['b1t'], L['b1']), (270, R, L['b2t'], L['b2']), (500, GOLD, L['b3t'], L['b3'])]
    for x0, col, t, rows in bx:
        box(s, x0, 100, 180, 200, col, .08)
        s.text(x0 + 90, 132, t, col, 'middle', 14, 800)
        lines(s, x0 + 90, 172, rows[:-1], TXT, 13, 600, 24, 'middle')
        s.text(x0 + 90, 272, rows[-1], '#ffffff', 'middle', 20, 800)
    arrow(s, 226, 200, 262, 200); arrow(s, 456, 200, 492, 200)
    s.text(360, 345, L['f'], GOLD, 'middle', 14, 800)
    s.text(360, 372, L['note'], MUT, 'middle', 12, 600)
    return s.svg(L['t'], L['s'])


def rmult(L):
    s = Svg(0, 1, 1)
    yE, u = 230, 52
    for r, c, t in [(2, G, '+2R'), (1, G, '+1R'), (0, GOLD, L['entry']), (-1, R, '−1R  ' + L['sl'])]:
        y = yE - r * u
        s.add(f'<line x1="50" y1="{y}" x2="250" y2="{y}" stroke="{c}" stroke-width="2"{"" if r == 0 else " stroke-dasharray=\"6 4\""}/>')
        s.text(56, y - 7, t, c, 'start', 13, 800)
    s.add(f'<rect x="160" y="{yE - 2 * u}" width="50" height="{2 * u}" rx="4" fill="{G}" fill-opacity=".18"/>'
          f'<rect x="160" y="{yE}" width="50" height="{u}" rx="4" fill="{R}" fill-opacity=".22"/>')
    s.text(50, 312, L['rr'], TXT, 'start', 13, 700)
    seq = [2, -1, -1, 2, -1, -1, 2, -1, 2, -1]
    x0, zero, sc = 300, 250, 22
    s.text(x0, 96, L['ten'], TXT, 'start', 13, 800)
    s.add(f'<line x1="{x0}" y1="{zero}" x2="680" y2="{zero}" stroke="#ffffff" stroke-opacity=".25"/>')
    cum, pts = 0, [f'{x0},{zero}']
    for k, v in enumerate(seq):
        cx = x0 + 18 + k * 36
        col = G if v > 0 else R
        y1, y2 = (zero - v * sc, zero) if v > 0 else (zero, zero - v * sc)
        s.add(f'<rect x="{cx - 11}" y="{y1}" width="22" height="{y2 - y1}" rx="3" fill="{col}" fill-opacity=".8"/>')
        cum += v; pts.append(f'{cx},{zero - cum * sc}')
    s.add(f'<polyline points="{" ".join(pts)}" fill="none" stroke="{GOLD}" stroke-width="2.5"/>')
    s.text(678, zero - cum * sc - 10, f'= +{cum}R', GOLD, 'end', 15, 800)
    s.text(x0, 330, L['res'], TXT, 'start', 13, 600)
    s.text(x0, 354, L['res2'], GOLD, 'start', 13, 800)
    return s.svg(L['t'], L['s'])


def drawdown(L):
    s = Svg(0, 1, 1)
    mid, sc = 330, 2.6
    s.text(mid - 12, 96, L['lost'], R, 'end', 13, 800); s.text(mid + 12, 96, L['need'], G, 'start', 13, 800)
    for k, (lo, ga) in enumerate([(10, 11), (25, 33), (50, 100)]):
        y = 122 + k * 78
        s.add(f'<rect x="{mid - lo * sc - 4:.1f}" y="{y}" width="{lo * sc:.1f}" height="44" rx="6" fill="{R}" fill-opacity=".75"/>')
        s.add(f'<rect x="{mid + 4}" y="{y}" width="{ga * sc:.1f}" height="44" rx="6" fill="{G}" fill-opacity=".75"/>')
        s.text(mid - lo * sc - 14, y + 29, f'−{lo}%', R, 'end', 18, 800)
        s.text(mid + ga * sc + 14, y + 29, f'+{ga}%', G, 'start', 18, 800)
    s.add(f'<line x1="{mid}" y1="110" x2="{mid}" y2="360" stroke="#ffffff" stroke-opacity=".3"/>')
    s.text(360, 388, L['note'], GOLD, 'middle', 13, 700)
    return s.svg(L['t'], L['s'])


# ---------- chapter 4: structure ----------
def trend(L):
    s = Svg(0, 1, 1)
    P = [(50, 330), (120, 250), (170, 290), (250, 190), (300, 235), (380, 140), (430, 190), (500, 110), (550, 175), (610, 215)]
    s.add('<path d="M50,345 C180,320 260,270 360,215 S520,150 620,160" fill="none" stroke="' + BLUE + '" stroke-width="2.5" stroke-opacity=".8"/>')
    s.text(626, 156, 'EMA 50', BLUE, 'start', 12, 700)
    s.add(f'<polyline points="{" ".join(f"{x},{y}" for x, y in P)}" fill="none" stroke="{G}" stroke-width="3" stroke-linejoin="round"/>')
    s.add(f'<line x1="{P[-3][0]}" y1="190" x2="{P[-1][0] + 20}" y2="190" stroke="{R}" stroke-width="2" stroke-dasharray="6 4"/>')
    labs = [(1, 'HH'), (2, 'HL'), (3, 'HH'), (4, 'HL'), (5, 'HH'), (6, 'HL'), (7, 'HH')]
    for i, t in labs:
        x, y = P[i]; up = t == 'HH'
        s.add(f'<circle cx="{x}" cy="{y}" r="4.5" fill="{G if up else GOLD}"/>')
        s.text(x, y - 12 if up else y + 24, t, G if up else GOLD, 'middle', 14, 800)
    x, y = P[-1]
    s.add(f'<circle cx="{x}" cy="{y}" r="6" fill="{R}"/>')
    s.text(x - 4, y + 30, L['ll'], R, 'middle', 13, 800)
    s.text(60, 100, L['up'], G, 'start', 14, 800)
    lines(s, 60, 124, L['rules'], TXT, 12, 600, 20)
    return s.svg(L['t'], L['s'])


def breakout(L):
    cs = [(56, 59, 55, 58), (58, 61.5, 57, 59), (59, 60, 56.5, 57), (57, 61.8, 56.8, 61), (61, 61.6, 58, 58.5), (58.5, 60.5, 57.5, 60),
          (60, 67, 59.8, 66.5), (66.5, 68.5, 65, 67.5), (67.5, 68, 64, 64.5), (64.5, 65, 61.6, 64.6), (64.6, 69, 64.2, 68.6), (68.6, 72, 68, 71.5)]
    s = Svg(46, 76, len(cs))
    s.zone(0, 11, 61, 62.5, R, op=.10); s.zone(7, 11, 61, 62.5, G, op=.16)
    s.text(s.x(0) - 10, s.y(62.5) - 8, L['res'], R, 'start', 13, 800)
    s.hline(9, 11, 60.3, R); s.text(s.x(11) + 14, s.y(60.3) + 18, L['stop'], R, 'end', 12, 700)
    s.hline(3, 11, 68.5, GOLD); s.text(s.x(3) - 8, s.y(68.5) + 5, L['tgt'], GOLD, 'end', 12, 700)
    s.candles(cs)
    s.badge(6, 64, '1', dx=-24); s.badge(9, 61.6, '2', dx=-24); s.badge(10, 69, '3', dx=-22, dy=-6)
    lines(s, s.x(0) - 10, 322, [L['s1'], L['s2'], L['s3']], TXT, 12, 600, 21)
    return s.svg(L['t'], L['s'])


def checklist(L):
    s = Svg(0, 1, 1)
    for k, (t, d) in enumerate(L['items']):
        x0, y0 = 36 + (k % 2) * 330, 84 + (k // 2) * 88
        box(s, x0, y0, 318, 76, G, .06)
        s.add(f'<rect x="{x0 + 16}" y="{y0 + 22}" width="30" height="30" rx="8" fill="{G}"/>'
              f'<path d="M{x0 + 23},{y0 + 37} l6,6 l11,-12" fill="none" stroke="#0b1118" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>')
        s.text(x0 + 60, y0 + 32, t, '#ffffff', 'start', 14, 800)
        s.text(x0 + 60, y0 + 56, d, TXT, 'start', 12, 500)
    s.text(360, 362, L['rule'], GOLD, 'middle', 14, 800)
    return s.svg(L['t'], L['s'])


# ---------- chapter 7: psychology ----------
def plan(L):
    s = Svg(0, 1, 1)
    box(s, 150, 78, 420, 312, '#ffffff', .04, 14, .18)
    s.text(360, 108, L['head'], '#ffffff', 'middle', 15, 800)
    for k, (t, d, c) in enumerate(L['rows']):
        y = 136 + k * 50
        s.add(f'<rect x="172" y="{y}" width="6" height="36" rx="3" fill="{c}"/>')
        s.text(190, y + 14, t, c, 'start', 13, 800)
        s.text(190, y + 33, d, TXT, 'start', 12, 500)
    return s.svg(L['t'], L['s'])


def review(L):
    s = Svg(0, 1, 1)
    C = [(150, 210, G, L['c1'], L['d1']), (360, 210, BLUE, L['c2'], L['d2']), (570, 210, GOLD, L['c3'], L['d3'])]
    for x, y, c, t, d in C:
        s.add(f'<circle cx="{x}" cy="{y}" r="70" fill="{c}" fill-opacity=".10" stroke="{c}" stroke-opacity=".7" stroke-width="2"/>')
        s.text(x, y - 4, t, c, 'middle', 16, 800)
        lines(s, x, y + 20, d, TXT, 11, 500, 17, 'middle')
    arrow(s, 224, 210, 282, 210, MUT); arrow(s, 434, 210, 492, 210, MUT)
    s.add(f'<path d="M570,284 C560,350 160,350 150,290" fill="none" stroke="{MUT}" stroke-width="2" stroke-dasharray="6 5"/>')
    arrow(s, 152, 300, 150, 284, MUT)
    s.text(360, 358, L['loop'], MUT, 'middle', 12, 700)
    s.text(360, 384, L['nums'], TXT, 'middle', 12, 600)
    return s.svg(L['t'], L['s'])


def mistakes(L):
    s = Svg(0, 1, 1)
    s.text(48, 92, L['mh'], R, 'start', 13, 800); s.text(360, 92, L['fh'], G, 'start', 13, 800)
    for k, (m, f) in enumerate(L['rows']):
        y = 104 + k * 56
        box(s, 40, y, 286, 46, R, .08, 10); box(s, 352, y, 330, 46, G, .08, 10)
        s.text(56, y + 29, m, '#ffffff', 'start', 13, 700)
        s.text(368, y + 29, f, TXT, 'start', 12, 600)
        arrow(s, 328, y + 23, 348, y + 23, MUT)
    return s.svg(L['t'], L['s'])


D2 = {
 'trade-basics': (trade, {
   'en': dict(t='Every trade has three prices', s='A buy example: entry, stop loss and take profit', tp='Take profit (TP)', entry='Entry', sl='Stop loss (SL)', profit='profit area', loss='loss area', buy='Buy here'),
   'km': dict(t='Trade នីមួយៗមានតម្លៃ 3', s='ឧទាហរណ៍ Buy៖ Entry, Stop loss និង Take profit', tp='Take profit (TP)', entry='Entry', sl='Stop loss (SL)', profit='តំបន់ចំណេញ', loss='តំបន់ខាត', buy='ទិញនៅទីនេះ')}),
 'candle-anatomy': (candle, {
   'en': dict(t='The parts of a candle', s='Every candle shows open, high, low and close for one period', high='High', low='Low', open='Open', close='Close', body='Body', wick='Wick', bull='Bullish: closed higher', bear='Bearish: closed lower'),
   'km': dict(t='ផ្នែកនៃទៀន', s='ទៀននីមួយៗបង្ហាញ Open, High, Low និង Close សម្រាប់រយៈពេលមួយ', high='High', low='Low', open='Open', close='Close', body='តួ (Body)', wick='Wick', bull='ទៀនឡើង៖ បិទខ្ពស់ជាងបើក', bear='ទៀនចុះ៖ បិទទាបជាងបើក')}),
 'sessions': (sessions, {
   'en': dict(t='When gold moves', s='Cambodia time, November to March (illustration)', asia='Asia', london='London', ny='New York', act='How active gold usually is', news='US news, often 20:30'),
   'km': dict(t='ពេលណាមាសដើរ', s='ម៉ោងកម្ពុជា ពីខែវិច្ឆិកា ដល់មីនា (ឧទាហរណ៍)', asia='អាស៊ី', london='ឡុងដ៍', ny='ញូវយ៉ក', act='កម្រិតសកម្មភាពមាសជាធម្មតា', news='ព័ត៌មានអាមេរិក ច្រើនតែ 20:30')}),
 'spread': (spread, {
   'en': dict(t='Bid, ask and the spread', s='Two prices: you buy at the ask and sell at the bid', sell='SELL (bid)', buy='BUY (ask)', youbuy='you buy here', yousell='you sell here', gap='Spread = 0.30', eg='0.10 lot gold: a 0.30 spread costs $3 as soon as you open'),
   'km': dict(t='Bid, Ask និង Spread', s='តម្លៃពីរ៖ អ្នកទិញនៅ Ask ហើយលក់នៅ Bid', sell='SELL (Bid)', buy='BUY (Ask)', youbuy='អ្នកទិញនៅទីនេះ', yousell='អ្នកលក់នៅទីនេះ', gap='Spread = 0.30', eg='មាស 0.10 lot៖ spread 0.30 ស្មើ $3 ភ្លាមៗពេលបើក')}),
 'order-types': (orders, {
   'en': dict(t='Order types', s='Where each pending order sits compared with the current price', now='Current price', bstop='buy only if price breaks up', slimit='sell higher, at resistance', blimit='buy cheaper, at support', sstop='sell only if price breaks down', above='Above the price', below='Below the price'),
   'km': dict(t='ប្រភេទ Order', s='Pending order នីមួយៗនៅទីណា ធៀបនឹងតម្លៃបច្ចុប្បន្ន', now='តម្លៃបច្ចុប្បន្ន', bstop='ទិញ តែពេលតម្លៃបំបែកឡើង', slimit='លក់ថ្លៃជាង នៅ resistance', blimit='ទិញថោកជាង នៅ support', sstop='លក់ តែពេលតម្លៃបំបែកចុះ', above='ខាងលើតម្លៃ', below='ខាងក្រោមតម្លៃ')}),
 'margin': (margin, {
   'en': dict(t='Margin level, margin call and stop out', s='0.10 lot gold uses about $370 margin at 1:100 (white line)', ok='Normal', call='Margin call', out='Stop out', eq='Equity', lvl='Margin level', note='Margin level = equity ÷ margin · the levels differ by broker'),
   'km': dict(t='Margin level, Margin call និង Stop out', s='មាស 0.10 lot ប្រើ margin ប្រហែល $370 នៅ 1:100 (បន្ទាត់ស)', ok='ធម្មតា', call='Margin call', out='Stop out', eq='Equity', lvl='Margin level', note='Margin level = Equity ÷ Margin · កម្រិតខុសគ្នាតាម broker')}),
 'demo-steps': (demo, {
   'en': dict(t='Your first demo trade', s='Six steps, in this order', steps=[('Open a demo', ['Demo account on', 'MetaTrader 5']), ('Check prices', ['Find XAUUSD, look at', 'bid, ask and spread']), ('Stop first', ['Decide the direction', 'and where the SL goes']),
          ('Lot size', ['0.5%–1% risk with', 'the Position Calc']), ('SL + TP', ['Set both as soon', 'as the order opens']), ('Journal', ['Why, entry, SL, TP', 'and how you felt'])]),
   'km': dict(t='Trade ដំបូងលើ Demo', s='6 ជំហាន តាមលំដាប់នេះ', steps=[('បើក Demo', ['គណនី Demo លើ', 'MetaTrader 5']), ('មើលតម្លៃ', ['រក XAUUSD មើល', 'Bid, Ask និង spread']), ('SL មុនគេ', ['សម្រេចទិសដៅ', 'និងកន្លែងដាក់ SL']),
          ('ទំហំ Lot', ['ហានិភ័យ 0.5%–1%', 'ប្រើ Position Calc']), ('SL + TP', ['ដាក់ទាំងពីរ ភ្លាមៗ', 'ពេល order បើក']), ('Journal', ['ហេតុផល, entry, SL, TP', 'និងអារម្មណ៍'])])}),
 'position-size': (possize, {
   'en': dict(t='From risk to lot size', s='Gold: 1.00 lot moves about $100 for every $1 of price', b1t='Money at risk', b1=['Account $1,000', '× 1%', '$10'], b2t='Loss per 1.00 lot', b2=['Stop $5 away', '× $100', '$500'], b3t='Lot size', b3=['$10 ÷ $500', '', '0.02 lot'],
              f='Lot = money at risk ÷ (stop distance × value per point)', note='Use the Position Calc in Tools to do this for you.'),
   'km': dict(t='ពីហានិភ័យ ទៅទំហំ Lot', s='មាស៖ 1.00 lot ដើរប្រហែល $100 ក្នុងតម្លៃ $1', b1t='ប្រាក់ដែលហ៊ានខាត', b1=['គណនី $1,000', '× 1%', '$10'], b2t='ខាតក្នុង 1.00 lot', b2=['SL ឆ្ងាយ $5', '× $100', '$500'], b3t='ទំហំ Lot', b3=['$10 ÷ $500', '', '0.02 lot'],
              f='Lot = ប្រាក់ហ៊ានខាត ÷ (ចម្ងាយ SL × តម្លៃក្នុងមួយ point)', note='ប្រើ Position Calc ក្នុង Tools ដើម្បីគណនាឲ្យអ្នក។')}),
 'r-multiple': (rmult, {
   'en': dict(t='Measuring results in R', s='1R = the amount you risked on the trade', entry='Entry', sl='stop loss', rr='1:2 = target twice the stop', ten='10 trades at 1:2, only 4 winners', res='4 wins × 2R = +8R · 6 losses × 1R = −6R', res2='Result: +2R with a 40% win rate'),
   'km': dict(t='វាស់លទ្ធផលជា R', s='1R = ប្រាក់ដែលអ្នកហ៊ានខាតក្នុង trade នោះ', entry='Entry', sl='Stop loss', rr='1:2 = TP ឆ្ងាយទ្វេដង SL', ten='10 trade នៅ 1:2 ឈ្នះតែ 4', res='ឈ្នះ 4 × 2R = +8R · ចាញ់ 6 × 1R = −6R', res2='លទ្ធផល៖ +2R ទោះឈ្នះតែ 40%')}),
 'drawdown': (drawdown, {
   'en': dict(t='Losses need bigger gains to recover', s='Why protecting the account comes first', lost='Account falls', need='Gain needed to recover', note='A daily stop (−3R or −3%) keeps one bad day small.'),
   'km': dict(t='ខាតហើយ ត្រូវចំណេញច្រើនជាងដើម្បីត្រលប់វិញ', s='ហេតុអ្វីការពារគណនី សំខាន់ជាងគេ', lost='គណនីធ្លាក់', need='ត្រូវចំណេញវិញ', note='Daily stop (−3R ឬ −3%) ធ្វើឲ្យថ្ងៃអាក្រក់មួយ នៅតូច។')}),
 'trend': (trend, {
   'en': dict(t='Reading the trend', s='Uptrend = higher highs (HH) and higher lows (HL)', up='Uptrend: look for buys', rules=['Price above EMA 50', 'HH and HL keep forming'], ll='Lower low = warning'),
   'km': dict(t='អាន Trend', s='Trend ឡើង = High ខ្ពស់ជាង (HH) និង Low ខ្ពស់ជាង (HL)', up='Trend ឡើង៖ រកតែ Buy', rules=['តម្លៃនៅលើ EMA 50', 'HH និង HL បន្តកើត'], ll='Low ទាបជាង = សញ្ញាព្រមាន')}),
 'breakout-retest': (breakout, {
   'en': dict(t='The breakout-retest', s='Old resistance becomes new support', res='Resistance', stop='Stop below the level', tgt='Target', s1='1 · Strong close above resistance', s2='2 · Retest: old resistance holds', s3='3 · Rejection candle = entry'),
   'km': dict(t='Breakout-Retest', s='Resistance ចាស់ ក្លាយជា support ថ្មី', res='Resistance', stop='Stop ក្រោមកម្រិត', tgt='គោលដៅ', s1='1 · បិទខ្លាំងលើ resistance', s2='2 · Retest៖ resistance ចាស់ទប់បាន', s3='3 · ទៀនច្រានចោល = ចូល')}),
 'checklist': (checklist, {
   'en': dict(t='The A+ checklist', s='Several independent reasons must line up', items=[('Trend', 'Higher timeframe agrees'), ('Location', 'At a clear level or retest'), ('Trigger', 'Engulfing or strong candle'), ('Room', 'At least 1.5R to the next level'), ('Timing', 'Active session, no big news soon'), ('Risk', 'Size set to 1% or less')],
              rule='One box empty = B or C setup. Skip it.'),
   'km': dict(t='A+ Checklist', s='ហេតុផលឯករាជ្យច្រើន ត្រូវតម្រង់គ្នា', items=[('Trend', 'Timeframe ធំ យល់ស្របនឹងទិស'), ('ទីតាំង', 'នៅកម្រិតច្បាស់ ឬ retest'), ('Trigger', 'ទៀន engulfing ឬទៀនខ្លាំង'), ('ចន្លោះ', 'យ៉ាងតិច 1.5R ដល់កម្រិតបន្ទាប់'), ('ពេលវេលា', 'Session សកម្ម គ្មានព័ត៌មានធំ'), ('ហានិភ័យ', 'ទំហំ 1% ឬតិចជាងនេះ')],
              rule='ខ្វះមួយប្រអប់ = B ឬ C។ រំលងវាចោល។')}),
 'trading-plan': (plan, {
   'en': dict(t='A one-page trading plan', s='Rules you follow when you are under pressure', head='MY TRADING PLAN', rows=[('Markets and sessions', 'XAUUSD · London and New York only', BLUE), ('Setups', 'Only A+ from the checklist', G), ('Risk', '1% per trade · −3R daily stop · max 3 trades', R), ('Management', 'Partial at TP1, then stop to entry', GOLD), ('No-trade rules', 'News · tired or angry · after the daily stop', PURP)]),
   'km': dict(t='ផែនការ Trade មួយទំព័រ', s='ច្បាប់ដែលអ្នកអនុវត្ត ពេលមានសម្ពាធ', head='ផែនការ TRADE របស់ខ្ញុំ', rows=[('ទីផ្សារ និង Session', 'XAUUSD · តែឡុងដ៍ និងញូវយ៉ក', BLUE), ('Setup', 'តែ A+ តាម checklist', G), ('ហានិភ័យ', '1% ក្នុងមួយ trade · daily stop −3R · អតិបរមា 3 trade', R), ('ការគ្រប់គ្រង', 'បិទខ្លះនៅ TP1 រួចរំកិល SL ទៅ entry', GOLD), ('ពេលមិន Trade', 'ព័ត៌មាន · ហត់ ឬខឹង · ក្រោយ daily stop', PURP)])}),
 'journal-review': (review, {
   'en': dict(t='The weekly review loop', s='You cannot improve what you do not measure', c1='Log', d1=['every trade', 'with a screenshot'], c2='Review', d2=['weekly: best days', 'A+ vs the rest'], c3='Improve', d3=['one thing', 'next week'], loop='repeat every week', nums='Track: win rate · average R · biggest loss in R · rule breaks'),
   'km': dict(t='វដ្តពិនិត្យប្រចាំសប្តាហ៍', s='អ្វីដែលមិនបានវាស់ មិនអាចកែលម្អបានទេ', c1='កត់ត្រា', d1=['គ្រប់ trade', 'ជាមួយ screenshot'], c2='ពិនិត្យ', d2=['ប្រចាំសប្តាហ៍', 'A+ ធៀប trade ផ្សេង'], c3='កែលម្អ', d3=['រឿងតែមួយ', 'សប្តាហ៍ក្រោយ'], loop='ធ្វើម្តងទៀតរៀងរាល់សប្តាហ៍', nums='តាមដាន៖ win rate · R ជាមធ្យម · ខាតធំបំផុតជា R · ការបំពានច្បាប់')}),
 'mistakes': (mistakes, {
   'en': dict(t='Common mistakes and the fix', s='Most painful losses come from a few habits', mh='Mistake', fh='Fix', rows=[('Revenge trading', 'Break after 2 losses + daily stop'), ('Overtrading', 'Maximum trades per day'), ('FOMO, chasing', 'Missed it? Wait for the next setup'), ('Moving the stop', 'Set before entry, only reduce risk'), ('Risking too much', 'Same 1% every time')]),
   'km': dict(t='កំហុសទូទៅ និងដំណោះស្រាយ', s='ការខាតដែលឈឺចាប់ ភាគច្រើនមកពីទម្លាប់មួយចំនួន', mh='កំហុស', fh='ដំណោះស្រាយ', rows=[('Trade សងសឹក', 'សម្រាកក្រោយចាញ់ 2 ដង + daily stop'), ('Trade ច្រើនពេក', 'កំណត់ចំនួន trade អតិបរមាក្នុងមួយថ្ងៃ'), ('FOMO ដេញតាម', 'ខកខាន? រង់ចាំ setup បន្ទាប់'), ('រំកិល Stop', 'កំណត់មុនចូល ហើយគ្រាន់តែកាត់បន្ថយហានិភ័យ'), ('ហ៊ានខាតច្រើនពេក', '1% ដដែលរាល់ពេល')])}),
}
