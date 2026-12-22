import { describe, expect, it, vi } from "vitest";
import { CANDLE_FORM_MS, candleParts, formCandle, partStepMs } from "../src/game/candleForm";
import { SessionEngine } from "../src/game/session";
import { aggregateFiveMinute } from "../src/integrations/iexCatalog";
import { createPlaceholderDialogue } from "../src/integrations/placeholderDialogue";
import type { Candle, TradingDay } from "../src/game/types";

const MINUTES: Array<Candle & { stamp: string }> = [
  {
    t: "09:30",
    stamp: "2026-12-16T09:30:00-05:00",
    o: 10,
    h: 10.5,
    l: 9.8,
    c: 10.2,
    v: 100,
    tradeCount: 4,
    bid: 10.1,
    ask: 10.3,
    bidSize: 20,
    askSize: 18,
  },
  {
    t: "09:31",
    stamp: "2026-12-16T09:31:00-05:00",
    o: 10.2,
    h: 12,
    l: 10.1,
    c: 11.4,
    v: 80,
    tradeCount: 3,
    bid: 11.3,
    ask: 11.5,
    bidSize: 12,
    askSize: 14,
  },
  {
    t: "09:32",
    stamp: "2026-12-16T09:32:00-05:00",
    o: 11.4,
    h: 11.6,
    l: 9,
    c: 9.4,
    v: 60,
    tradeCount: 2,
    bid: 9.3,
    ask: 9.5,
    bidSize: 10,
    askSize: 11,
  },
  {
    t: "09:33",
    stamp: "2026-12-16T09:33:00-05:00",
    o: 9.4,
    h: 9.7,
    l: 9.2,
    c: 9.6,
    v: 40,
    tradeCount: 1,
    bid: 9.5,
    ask: 9.7,
    bidSize: 8,
    askSize: 9,
  },
  {
    t: "09:34",
    stamp: "2026-12-16T09:34:00-05:00",
    o: 9.6,
    h: 10.1,
    l: 9.5,
    c: 10,
    v: 20,
    tradeCount: 1,
    bid: 9.9,
    ask: 10.1,
    bidSize: 7,
    askSize: 6,
  },
];

function dayFromFiveMinute(candle: Candle): TradingDay {
  return {
    id: "form-day",
    symbol: "TEST",
    label: "TEST",
    source: "historical",
    segments: [
      { id: "s0", candles: [candle, candle, candle, candle] },
      { id: "s1", candles: [candle, candle, candle, candle] },
    ],
  };
}

describe("candle formation", () => {
  it("keeps the minute bars that form each five-minute candle", () => {
    const five = aggregateFiveMinute(MINUTES);
    expect(five).toHaveLength(1);
    expect(five[0]?.parts?.map((part) => part.t)).toEqual([
      "09:30",
      "09:31",
      "09:32",
      "09:33",
      "09:34",
    ]);
    expect(five[0]).toMatchObject({
      t: "09:30",
      o: 10,
      h: 12,
      l: 9,
      c: 10,
      v: 300,
    });
  });

  it("grows open, high, low, close, and volume from the real prefix of component bars", () => {
    const five = aggregateFiveMinute(MINUTES)[0]!;
    const parts = candleParts(five);
    const afterFirst = formCandle(parts.slice(0, 1), five.t);
    const afterSecond = formCandle(parts.slice(0, 2), five.t);
    const afterThird = formCandle(parts.slice(0, 3), five.t);
    const afterFifth = formCandle(parts.slice(0, 5), five.t);

    expect(afterFirst).toMatchObject({ o: 10, h: 10.5, l: 9.8, c: 10.2, v: 100 });
    expect(afterSecond).toMatchObject({ o: 10, h: 12, l: 9.8, c: 11.4, v: 180 });
    expect(afterThird).toMatchObject({ o: 10, h: 12, l: 9, c: 9.4, v: 240 });
    expect(afterFifth).toMatchObject({
      o: five.o,
      h: five.h,
      l: five.l,
      c: five.c,
      v: five.v,
    });
  });

  it("uses about 5 seconds per displayed candle", () => {
    expect(CANDLE_FORM_MS).toBe(5000);
    expect(partStepMs(CANDLE_FORM_MS, 5)).toBe(1000);
  });

  it("plays component bars in order while a candle forms", () => {
    vi.useFakeTimers();
    const five = aggregateFiveMinute(MINUTES)[0]!;
    const session = new SessionEngine({
      dialogue: createPlaceholderDialogue(),
      candleMs: CANDLE_FORM_MS,
      groupName: "當沖同學會",
      rng: () => 0.1,
    });
    session.joinGroup();
    session.startDay(dayFromFiveMinute(five));

    const first = session.snapshot().playingCandle;
    expect(first).toMatchObject({ o: 10, h: 10.5, l: 9.8, c: 10.2, v: 100 });
    expect(session.snapshot().revealed).toHaveLength(1);

    vi.advanceTimersByTime(1000);
    expect(session.snapshot().playingCandle).toMatchObject({
      o: 10,
      h: 12,
      l: 9.8,
      c: 11.4,
      v: 180,
    });

    vi.advanceTimersByTime(1000);
    expect(session.snapshot().playingCandle).toMatchObject({
      o: 10,
      h: 12,
      l: 9,
      c: 9.4,
      v: 240,
    });

    vi.advanceTimersByTime(2000);
    expect(session.snapshot().revealed).toHaveLength(1);
    expect(session.snapshot().playingCandle).toMatchObject({
      o: five.o,
      h: five.h,
      l: five.l,
      c: five.c,
      v: five.v,
    });

    vi.advanceTimersByTime(1000);
    expect(session.snapshot().revealed.length).toBeGreaterThan(1);
    session.resetToLobby();
    vi.useRealTimers();
  });
});
