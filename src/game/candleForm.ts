import type { Candle } from "./types";

export const CANDLE_FORM_MS = 5000;

export function candleParts(candle: Candle): Candle[] {
  if (candle.parts?.length) {
    return candle.parts.map((part) => {
      const { parts: _nested, ...rest } = part;
      return rest;
    });
  }
  const { parts: _parts, ...rest } = candle;
  return [rest];
}

export function formCandle(parts: Candle[], label?: string): Candle {
  if (!parts.length) {
    throw new Error("Cannot form a candle without component bars.");
  }
  const first = parts[0]!;
  const last = parts[parts.length - 1]!;
  return {
    t: label ?? first.t,
    o: first.o,
    h: Math.max(...parts.map((part) => part.h)),
    l: Math.min(...parts.map((part) => part.l)),
    c: last.c,
    v: parts.reduce((sum, part) => sum + part.v, 0),
    tradeCount: parts.some((part) => part.tradeCount != null)
      ? parts.reduce((sum, part) => sum + (part.tradeCount ?? 0), 0)
      : undefined,
    bid: last.bid,
    ask: last.ask,
    bidSize: last.bidSize,
    askSize: last.askSize,
    parts: parts.map((part) => {
      const { parts: _nested, ...rest } = part;
      return rest;
    }),
  };
}

export function partStepMs(candleMs: number, partCount: number): number {
  return candleMs / Math.max(1, partCount);
}
