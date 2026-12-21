import { candleChangePct } from "./market";
import type { Candle, KeyMomentKind } from "./types";

const BREAKOUT_BODY = 0.002;
const REVERSAL_BODY = 0.003;
const STALL_BODY = 0.003;
const STALL_RANGE = 0.008;
const STALL_PRIOR_MOVE = 0.004;
const LOOKBACK = 6;

export const MOMENT_LABEL: Record<KeyMomentKind, string> = {
  breakout: "突破",
  fakeout: "假突破",
  reversal: "反轉",
  stall: "停滯",
};

export const MOMENT_REACTION: Record<KeyMomentKind, string> = {
  breakout: "喊住",
  fakeout: "收回",
  reversal: "愣住",
  stall: "盯盤",
};

function priorWindow(candles: Candle[]): Candle[] {
  return candles.slice(0, -1).slice(-LOOKBACK);
}

function isBreakout(candles: Candle[]): boolean {
  const current = candles[candles.length - 1];
  const prior = priorWindow(candles);
  if (!current || !prior.length) return false;
  const priorHigh = Math.max(...prior.map((candle) => candle.h));
  const priorLow = Math.min(...prior.map((candle) => candle.l));
  const body = candleChangePct(current);
  return (
    (current.c > priorHigh && body >= BREAKOUT_BODY) ||
    (current.c < priorLow && body <= -BREAKOUT_BODY)
  );
}

function isFakeout(candles: Candle[]): boolean {
  if (candles.length < 3) return false;
  const current = candles[candles.length - 1];
  const previous = candles.slice(0, -1);
  if (!current || !isBreakout(previous)) return false;
  const prior = priorWindow(previous);
  if (!prior.length) return false;
  const priorHigh = Math.max(...prior.map((candle) => candle.h));
  const priorLow = Math.min(...prior.map((candle) => candle.l));
  const brokeUp = previous[previous.length - 1]!.c > priorHigh;
  if (brokeUp) return current.c <= priorHigh;
  return current.c >= priorLow;
}

function isReversal(candles: Candle[]): boolean {
  if (candles.length < 2) return false;
  const current = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  if (!current || !prev) return false;
  const prevDir = Math.sign(prev.c - prev.o);
  const curDir = Math.sign(current.c - current.o);
  return (
    prevDir !== 0 &&
    curDir !== 0 &&
    prevDir !== curDir &&
    Math.abs(candleChangePct(current)) >= REVERSAL_BODY
  );
}

function isStall(candles: Candle[]): boolean {
  if (candles.length < 3) return false;
  const lastTwo = candles.slice(-2);
  const small = lastTwo.every((candle) => {
    const range = candle.o === 0 ? 0 : (candle.h - candle.l) / candle.o;
    return Math.abs(candleChangePct(candle)) < STALL_BODY && range < STALL_RANGE;
  });
  if (!small) return false;
  const earlier = candles.slice(0, -2);
  const first = earlier[0];
  const last = earlier[earlier.length - 1];
  if (!first || !last || first.o === 0) return false;
  return Math.abs(last.c - first.o) / first.o >= STALL_PRIOR_MOVE;
}

/** Classify the latest revealed candle. Fakeout wins, then reversal, breakout, stall. */
export function detectKeyMoment(candles: Candle[]): KeyMomentKind | null {
  if (candles.length < 2) return null;
  if (isFakeout(candles)) return "fakeout";
  if (isReversal(candles)) return "reversal";
  if (isBreakout(candles)) return "breakout";
  if (isStall(candles)) return "stall";
  return null;
}
