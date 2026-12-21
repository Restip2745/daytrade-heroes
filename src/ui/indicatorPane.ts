import { kd, lastValue, macd, rsi, type IndicatorPoint } from "../game/indicators";
import type { Candle } from "../game/types";

export type IndicatorFlags = {
  kd: boolean;
  rsi: boolean;
  macd: boolean;
};

function strokeSeries(
  ctx: CanvasRenderingContext2D,
  series: IndicatorPoint[],
  xOf: (index: number) => number,
  yOf: (value: number) => number,
  color: string,
): void {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  let started = false;
  series.forEach((value, index) => {
    if (value == null) {
      started = false;
      return;
    }
    const x = xOf(index);
    const y = yOf(value);
    if (!started) {
      ctx.moveTo(x, y);
      started = true;
    } else {
      ctx.lineTo(x, y);
    }
  });
  ctx.stroke();
}

function drawGuide(
  ctx: CanvasRenderingContext2D,
  y: number,
  width: number,
  color: string,
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(8, y);
  ctx.lineTo(width - 8, y);
  ctx.stroke();
}

export function indicatorReadout(candles: Candle[], flags: IndicatorFlags): string {
  const closes = candles.map((candle) => candle.c);
  const parts: string[] = [];
  if (flags.kd) {
    const series = kd(candles);
    const k = lastValue(series.k);
    const d = lastValue(series.d);
    parts.push(k == null || d == null ? "KD 尚待更多已揭示K線" : `KD  K ${k.toFixed(1)}  D ${d.toFixed(1)}`);
  }
  if (flags.rsi) {
    const value = lastValue(rsi(closes));
    parts.push(value == null ? "RSI 尚待更多已揭示K線" : `RSI  ${value.toFixed(1)}`);
  }
  if (flags.macd) {
    const series = macd(closes);
    const line = lastValue(series.macd);
    const signal = lastValue(series.signal);
    const hist = lastValue(series.hist);
    parts.push(
      line == null || signal == null || hist == null
        ? "MACD 尚待更多已揭示K線"
        : `MACD  ${line.toFixed(2)}  訊號 ${signal.toFixed(2)}  柱 ${hist.toFixed(2)}`,
    );
  }
  return parts.join("   ");
}

export function drawIndicatorPane(
  canvas: HTMLCanvasElement,
  candles: Candle[],
  flags: IndicatorFlags,
  compact = false,
  view?: { start: number; count: number },
): void {
  const parent = canvas.parentElement;
  const width = parent?.clientWidth || 360;
  const rows = Number(flags.kd) + Number(flags.rsi) + Number(flags.macd);
  const height = Math.max(compact ? 40 : 56, rows * (compact ? 36 : 52));
  const ratio = window.devicePixelRatio || 1;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#140c22";
  ctx.fillRect(0, 0, width, height);
  if (!rows || !candles.length) return;

  const closes = candles.map((candle) => candle.c);
  const start = Math.max(0, view?.start ?? 0);
  const count = Math.max(1, Math.min(view?.count ?? candles.length, candles.length - start));
  const left = 28;
  const right = width - 12;
  const plotW = Math.max(1, right - left);
  const xOf = (index: number) => left + ((index - start + 0.5) / count) * plotW;
  const visible = <T,>(series: T[]) => series.slice(start, start + count);
  let row = 0;

  const pane = (label: string, draw: (top: number, paneH: number) => void) => {
    const paneH = height / rows;
    const top = row * paneH;
    ctx.fillStyle = "#b7a6cc";
    ctx.font = "10px sans-serif";
    ctx.fillText(label, 8, top + 12);
    draw(top + 16, paneH - 20);
    row += 1;
  };

  if (flags.kd) {
    const series = kd(candles);
    pane("KD", (top, paneH) => {
      const yOf = (value: number) => top + ((100 - value) / 100) * paneH;
      drawGuide(ctx, yOf(80), width, "rgba(232,195,106,0.35)");
      drawGuide(ctx, yOf(20), width, "rgba(232,195,106,0.35)");
      strokeSeries(ctx, visible(series.k), (index) => xOf(start + index), yOf, "#e8c36a");
      strokeSeries(ctx, visible(series.d), (index) => xOf(start + index), yOf, "#7ea0d6");
    });
  }
  if (flags.rsi) {
    const series = rsi(closes);
    pane("RSI", (top, paneH) => {
      const yOf = (value: number) => top + ((100 - value) / 100) * paneH;
      drawGuide(ctx, yOf(70), width, "rgba(232,195,106,0.35)");
      drawGuide(ctx, yOf(30), width, "rgba(232,195,106,0.35)");
      strokeSeries(ctx, visible(series), (index) => xOf(start + index), yOf, "#c9a0ff");
    });
  }
  if (flags.macd) {
    const series = macd(closes);
    pane("MACD", (top, paneH) => {
      const values = [...series.macd, ...series.signal, ...series.hist].filter(
        (value): value is number => value != null,
      );
      const max = Math.max(0.01, ...values.map((value) => Math.abs(value)));
      const yOf = (value: number) => top + ((max - value) / (max * 2)) * paneH;
      drawGuide(ctx, yOf(0), width, "rgba(183,166,204,0.35)");
      visible(series.hist).forEach((value, index) => {
        if (value == null) return;
        const x = xOf(start + index);
        const y = yOf(value);
        const zero = yOf(0);
        ctx.fillStyle = value >= 0 ? "#2fbf71" : "#e24b4b";
        ctx.fillRect(x - 2, Math.min(y, zero), 4, Math.max(1, Math.abs(zero - y)));
      });
      strokeSeries(ctx, visible(series.macd), (index) => xOf(start + index), yOf, "#e8c36a");
      strokeSeries(ctx, visible(series.signal), (index) => xOf(start + index), yOf, "#7ea0d6");
    });
  }
}
