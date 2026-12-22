import { kd, lastValue, macd, rsi } from "../game/indicators";
import type { Candle } from "../game/types";

export type IndicatorFlags = {
  kd: boolean;
  rsi: boolean;
  macd: boolean;
};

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
