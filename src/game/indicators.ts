import type { Candle } from "./types";

export type IndicatorPoint = number | null;

export type KdSeries = {
  k: IndicatorPoint[];
  d: IndicatorPoint[];
};

export type MacdSeries = {
  macd: IndicatorPoint[];
  signal: IndicatorPoint[];
  hist: IndicatorPoint[];
};

export const KD_PERIOD = 9;
export const RSI_PERIOD = 14;
export const MACD_FAST = 12;
export const MACD_SLOW = 26;
export const MACD_SIGNAL = 9;

function smaAt(values: number[], end: number, period: number): number | null {
  if (end + 1 < period) return null;
  let sum = 0;
  for (let i = end - period + 1; i <= end; i += 1) sum += values[i]!;
  return sum / period;
}

export function sma(values: number[], period: number): IndicatorPoint[] {
  return values.map((_, index) => smaAt(values, index, period));
}

export function ema(values: number[], period: number): IndicatorPoint[] {
  const out: IndicatorPoint[] = Array.from({ length: values.length }, () => null);
  if (values.length < period) return out;
  const seed = smaAt(values, period - 1, period);
  if (seed == null) return out;
  out[period - 1] = seed;
  const alpha = 2 / (period + 1);
  for (let i = period; i < values.length; i += 1) {
    const prev = out[i - 1];
    if (prev == null) break;
    out[i] = prev + alpha * (values[i]! - prev);
  }
  return out;
}

export function rsi(closes: number[], period = RSI_PERIOD): IndicatorPoint[] {
  const out: IndicatorPoint[] = Array.from({ length: closes.length }, () => null);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i += 1) {
    const change = closes[i]! - closes[i - 1]!;
    if (change >= 0) gain += change;
    else loss -= change;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i += 1) {
    const change = closes[i]! - closes[i - 1]!;
    const up = change > 0 ? change : 0;
    const down = change < 0 ? -change : 0;
    avgGain = (avgGain * (period - 1) + up) / period;
    avgLoss = (avgLoss * (period - 1) + down) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

export function kd(candles: Candle[], period = KD_PERIOD): KdSeries {
  const k: IndicatorPoint[] = Array.from({ length: candles.length }, () => null);
  const d: IndicatorPoint[] = Array.from({ length: candles.length }, () => null);
  let prevK = 50;
  let prevD = 50;
  for (let i = period - 1; i < candles.length; i += 1) {
    let high = -Infinity;
    let low = Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
      high = Math.max(high, candles[j]!.h);
      low = Math.min(low, candles[j]!.l);
    }
    const span = high - low;
    const rsv = span === 0 ? 50 : ((candles[i]!.c - low) / span) * 100;
    prevK = (prevK * 2) / 3 + rsv / 3;
    prevD = (prevD * 2) / 3 + prevK / 3;
    k[i] = prevK;
    d[i] = prevD;
  }
  return { k, d };
}

export function macd(
  closes: number[],
  fast = MACD_FAST,
  slow = MACD_SLOW,
  signalPeriod = MACD_SIGNAL,
): MacdSeries {
  const macdLine: IndicatorPoint[] = Array.from({ length: closes.length }, () => null);
  const signal: IndicatorPoint[] = Array.from({ length: closes.length }, () => null);
  const hist: IndicatorPoint[] = Array.from({ length: closes.length }, () => null);
  const emaFast = ema(closes, fast);
  const emaSlow = ema(closes, slow);
  const macdValues: number[] = [];
  const macdIndex: number[] = [];
  for (let i = 0; i < closes.length; i += 1) {
    if (emaFast[i] == null || emaSlow[i] == null) continue;
    const value = emaFast[i]! - emaSlow[i]!;
    macdLine[i] = value;
    macdValues.push(value);
    macdIndex.push(i);
  }
  const signalLine = ema(macdValues, signalPeriod);
  for (let i = 0; i < signalLine.length; i += 1) {
    const value = signalLine[i];
    if (value == null) continue;
    const at = macdIndex[i]!;
    signal[at] = value;
    hist[at] = macdLine[at]! - value;
  }
  return { macd: macdLine, signal, hist };
}

export function lastValue(series: IndicatorPoint[]): number | null {
  for (let i = series.length - 1; i >= 0; i -= 1) {
    if (series[i] != null) return series[i]!;
  }
  return null;
}
