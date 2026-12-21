import { describe, expect, it } from "vitest";
import { kd, macd, rsi } from "../src/game/indicators";
import type { Candle } from "../src/game/types";

function candle(index: number, close: number): Candle {
  return {
    t: `09:${String(30 + index).padStart(2, "0")}`,
    o: close - 0.2,
    h: close + 0.4,
    l: close - 0.5,
    c: close,
    v: 1000 + index,
  };
}

const revealed = Array.from({ length: 40 }, (_, index) =>
  candle(index, 100 + Math.sin(index / 3) * 2 + index * 0.05),
);
const future = [
  ...revealed,
  candle(40, 130),
  candle(41, 90),
  candle(42, 140),
];

describe("indicators use revealed candles only", () => {
  it("does not change earlier KD, RSI, or MACD when later bars arrive", () => {
    const closes = revealed.map((item) => item.c);
    const laterCloses = future.map((item) => item.c);
    expect(kd(revealed)).toEqual({
      k: kd(future).k.slice(0, revealed.length),
      d: kd(future).d.slice(0, revealed.length),
    });
    expect(rsi(closes)).toEqual(rsi(laterCloses).slice(0, closes.length));
    expect(macd(closes)).toEqual({
      macd: macd(laterCloses).macd.slice(0, closes.length),
      signal: macd(laterCloses).signal.slice(0, closes.length),
      hist: macd(laterCloses).hist.slice(0, closes.length),
    });
  });

  it("leaves early points empty until enough revealed bars exist", () => {
    const short = revealed.slice(0, 8);
    expect(kd(short).k.every((value) => value == null)).toBe(true);
    expect(rsi(short.map((item) => item.c)).every((value) => value == null)).toBe(true);
    expect(macd(revealed.slice(0, 20).map((item) => item.c)).macd.every((value) => value == null)).toBe(
      true,
    );
  });
});
