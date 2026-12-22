import type { Candle } from "./types";
import { sma, type IndicatorPoint } from "./indicators";

export const MA_FAST = 5;
export const MA_MID = 10;
export const MA_SLOW = 20;

export type PriorDayLevels = {
  high: number;
  low: number;
  close: number;
};

export type SessionLevels = {
  high: number;
  low: number;
  open: number;
  vwap: number | null;
};

export type ChartLevels = {
  prior: PriorDayLevels | null;
  session: SessionLevels | null;
};

export function typicalPrice(candle: Candle): number {
  return (candle.h + candle.l + candle.c) / 3;
}

export function priorDayLevels(prior: Candle[]): PriorDayLevels | null {
  if (!prior.length) return null;
  return {
    high: Math.max(...prior.map((candle) => candle.h)),
    low: Math.min(...prior.map((candle) => candle.l)),
    close: prior[prior.length - 1]!.c,
  };
}

export function sessionLevels(revealed: Candle[]): SessionLevels | null {
  if (!revealed.length) return null;
  return {
    high: Math.max(...revealed.map((candle) => candle.h)),
    low: Math.min(...revealed.map((candle) => candle.l)),
    open: revealed[0]!.o,
    vwap: lastVwap(revealed),
  };
}

export function vwapSeries(candles: Candle[]): IndicatorPoint[] {
  const out: IndicatorPoint[] = [];
  let pv = 0;
  let volume = 0;
  for (const candle of candles) {
    pv += typicalPrice(candle) * candle.v;
    volume += candle.v;
    out.push(volume > 0 ? pv / volume : null);
  }
  return out;
}

export function lastVwap(candles: Candle[]): number | null {
  const series = vwapSeries(candles);
  for (let i = series.length - 1; i >= 0; i -= 1) {
    if (series[i] != null) return series[i]!;
  }
  return null;
}

export function movingAverages(closes: number[]): {
  fast: IndicatorPoint[];
  mid: IndicatorPoint[];
  slow: IndicatorPoint[];
} {
  return {
    fast: sma(closes, MA_FAST),
    mid: sma(closes, MA_MID),
    slow: sma(closes, MA_SLOW),
  };
}

export function chartLevels(prior: Candle[], revealed: Candle[]): ChartLevels {
  return {
    prior: priorDayLevels(prior),
    session: sessionLevels(revealed),
  };
}

export function levelPrices(levels: ChartLevels): number[] {
  const prices: number[] = [];
  if (levels.prior) prices.push(levels.prior.high, levels.prior.low, levels.prior.close);
  if (levels.session) {
    prices.push(levels.session.high, levels.session.low, levels.session.open);
    if (levels.session.vwap != null) prices.push(levels.session.vwap);
  }
  return prices;
}
