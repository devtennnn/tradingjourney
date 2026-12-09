"use client";
// XAUUSD chart with the Phase 3 analysis drawn on it. Everything drawn comes from the API; nothing is computed here.
import { useEffect, useRef } from "react";
import {
  CandlestickSeries, ColorType, createChart, createSeriesMarkers, LineSeries, LineStyle,
  type IChartApi, type IPrimitivePaneRenderer, type IPrimitivePaneView, type ISeriesApi, type ISeriesPrimitive,
  type SeriesAttachedParameter, type SeriesMarker, type Time, type UTCTimestamp,
} from "lightweight-charts";
import type { TfDetail } from "@/lib/api";

export type Layers = { ema: boolean; fvg: boolean; ob: boolean; breakers: boolean; liquidity: boolean; structure: boolean };
type Box = { from: number; to: number | null; top: number; bottom: number; fill: string; stroke: string; label: string };

const C = { bull: "#22C55E", bear: "#F43F5E", text: "#A8B4C0", grid: "#1C2733", ema20: "#F5B942", ema50: "#38BDF8", ema200: "#C084FC" };

// Rectangles (FVG / OB / breaker) between two candle times. Times map to bar indexes, so gaps and closed markets do not shift them.
class Boxes implements ISeriesPrimitive<Time> {
  boxes: Box[] = [];
  times: number[] = [];
  labels = true;
  private p: SeriesAttachedParameter<Time> | null = null;
  attached(p: SeriesAttachedParameter<Time>) { this.p = p; }
  detached() { this.p = null; }
  set(boxes: Box[], times: number[]) { this.boxes = boxes; this.times = times; this.p?.requestUpdate(); }
  private index(t: number) {           // first bar whose open >= t
    let lo = 0, hi = this.times.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (this.times[m] < t) lo = m + 1; else hi = m; }
    return lo;
  }
  paneViews(): IPrimitivePaneView[] {
    const self = this;
    const renderer: IPrimitivePaneRenderer = {
      draw(target) {
        const p = self.p;
        if (!p || !self.times.length) return;
        const ts = p.chart.timeScale();
        target.useBitmapCoordinateSpace(({ context: ctx, horizontalPixelRatio: hr, verticalPixelRatio: vr }) => {
          for (const b of self.boxes) {
            const x1 = ts.logicalToCoordinate(self.index(b.from) as never);
            const x2 = ts.logicalToCoordinate((b.to == null ? self.times.length + 2 : self.index(b.to)) as never);
            const y1 = p.series.priceToCoordinate(b.top), y2 = p.series.priceToCoordinate(b.bottom);
            if (x1 == null || x2 == null || y1 == null || y2 == null || x2 <= x1) continue;
            const X = Math.round(x1 * hr), W = Math.round((x2 - x1) * hr), Y = Math.round(Math.min(y1, y2) * vr);
            const H = Math.max(1, Math.round(Math.abs(y2 - y1) * vr));
            ctx.fillStyle = b.fill; ctx.fillRect(X, Y, W, H);
            ctx.strokeStyle = b.stroke; ctx.lineWidth = Math.max(1, hr); ctx.strokeRect(X, Y, W, H);
            if (self.labels && W > 48 * hr && H > 12 * vr) {
              ctx.fillStyle = b.stroke; ctx.font = `${10 * vr}px Inter, system-ui, sans-serif`;
              ctx.fillText(b.label, X + 4 * hr, Y + 11 * vr);
            }
          }
        });
      },
    };
    return [{ renderer: () => renderer, zOrder: () => "bottom" }];
  }
}

// Only zones that started inside the visible history, newest first and capped, so the chart stays readable.
function boxesOf(d: TfDetail, l: Layers, first: number): Box[] {
  const out: Box[] = [];
  const tone = (dir: string, a: number) => (dir === "bullish" ? `rgba(34,197,94,${a})` : `rgba(244,63,94,${a})`);
  if (l.fvg) for (const f of d.fair_value_gaps.filter((f) => f.status !== "fully_mitigated" && f.candle1_time >= first).slice(0, 6))
    out.push({ from: f.candle1_time, to: f.invalidated_at, top: f.upper, bottom: f.lower, fill: tone(f.type, 0.1), stroke: tone(f.type, 0.55),
               label: "FVG" });
  if (l.ob) for (const o of d.order_blocks.filter((o) => (o.candle_time ?? 0) >= first).slice(0, 6))
    out.push({ from: o.candle_time!, to: o.invalidated_at, top: o.top, bottom: o.bottom, fill: tone(o.direction, 0.16), stroke: tone(o.direction, 0.8),
               label: "OB" });
  if (l.breakers) for (const b of d.breaker_blocks.filter((b) => b.created_at >= first).slice(0, 4))
    out.push({ from: b.created_at, to: b.invalidated_at, top: b.top, bottom: b.bottom, fill: "rgba(245,185,66,0.08)", stroke: tone(b.direction, 0.9),
               label: "Breaker" });
  return out;
}

export function AnalysisChart({ d, layers }: { d: TfDetail; layers: Layers }) {
  const el = useRef<HTMLDivElement>(null);
  const ref = useRef<{ chart: IChartApi; candles: ISeriesApi<"Candlestick">; emas: ISeriesApi<"Line">[]; boxes: Boxes;
    markers: ReturnType<typeof createSeriesMarkers<Time>>; lines: ReturnType<ISeriesApi<"Candlestick">["createPriceLine"]>[]; view: string } | null>(null);

  useEffect(() => {
    if (!el.current) return;
    const chart = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: C.text, fontFamily: "Inter, system-ui, sans-serif" },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      rightPriceScale: { borderColor: C.grid }, timeScale: { borderColor: C.grid, timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: { mode: 0 },
    });
    const candles = chart.addSeries(CandlestickSeries, { upColor: C.bull, downColor: C.bear, borderVisible: false, wickUpColor: C.bull,
      wickDownColor: C.bear, priceFormat: { type: "price", precision: 2, minMove: 0.01 } });
    const emas = [C.ema20, C.ema50, C.ema200].map((color) =>
      chart.addSeries(LineSeries, { color, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
        autoscaleInfoProvider: () => null }));
    const boxes = new Boxes();
    candles.attachPrimitive(boxes);
    const markers = createSeriesMarkers(candles, []);
    ref.current = { chart, candles, emas, boxes, markers, lines: [], view: "" };
    return () => { chart.remove(); ref.current = null; };
  }, []);

  useEffect(() => {
    const r = ref.current;
    const ch = d.chart;
    if (!r || !ch) return;
    const t = (s: number) => s as UTCTimestamp;
    r.candles.setData(ch.candles.map(([time, open, high, low, close]) => ({ time: t(time), open, high, low, close })));
    const ema = [ch.ema20, ch.ema50, ch.ema200];
    r.emas.forEach((s, i) => {
      s.setData(layers.ema ? ch.candles.flatMap(([time], k) => (ema[i][k] == null ? [] : [{ time: t(time), value: ema[i][k] as number }])) : []);
    });
    const first = ch.candles[0]?.[0] ?? 0;
    const narrow = (el.current?.clientWidth ?? 800) < 640;
    const view = `${d.timeframe}:${first}`;
    if (r.view !== view && ch.candles.length) {
      r.view = view;
      const n = ch.candles.length, bars = narrow ? 48 : 110;
      r.chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, n - bars), to: n - 1 + 4 });
    }
    r.boxes.labels = !narrow;
    r.boxes.set(boxesOf(d, layers, first), ch.candles.map((c) => c[0]));
    // External breaks, plus only the latest few internal ones (the rest are in the tables)
    const shown = [...d.breaks.filter((b) => b.scope === "external"), ...d.breaks.filter((b) => b.scope === "internal").slice(0, narrow ? 2 : 3)];
    const m: SeriesMarker<Time>[] = layers.structure
      ? shown.filter((b) => b.break_time >= first).map((b): SeriesMarker<Time> => ({
          time: t(b.break_time), position: (b.direction === "bullish" ? "aboveBar" : "belowBar") as "aboveBar" | "belowBar",
          color: b.direction === "bullish" ? C.bull : C.bear, shape: (b.direction === "bullish" ? "arrowUp" : "arrowDown") as "arrowUp" | "arrowDown",
          text: narrow && b.scope === "internal" ? "" : (b.kind === "CHOCH" ? "CHoCH" : b.kind) + (b.scope === "internal" ? "ᵢ" : ""),
        })).sort((a, b) => (a.time as number) - (b.time as number))
      : [];
    r.markers.setMarkers(m);
    r.lines.forEach((l) => r.candles.removePriceLine(l));
    r.lines = layers.liquidity
      ? d.liquidity.reference_levels.filter((l) => l.status === "untouched" || l.status === "forming").map((l) =>
          r.candles.createPriceLine({ price: l.price, color: l.side === "BSL" ? "rgba(34,197,94,0.7)" : "rgba(244,63,94,0.7)", lineWidth: 1,
            lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: narrow ? "" : l.name }))
      : [];
  }, [d, layers]);

  return <div ref={el} className="h-[420px] w-full sm:h-[460px]" />;
}
