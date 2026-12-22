import { describe, expect, it } from "vitest";
import { kd, macd, rsi, lastValue } from "../src/game/indicators";
import { chartLevels, lastVwap, movingAverages, priorDayLevels } from "../src/game/levels";
import { attachPriorDays } from "../src/integrations/iexCatalog";
import { remainingUntilSettlement, sessionClockLabel } from "../src/ui/format";
import type { Candle, TradingDay } from "../src/game/types";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function candle(index: number, close: number, volume = 1000): Candle {
  return {
    t: `09:${String(30 + (index % 30)).padStart(2, "0")}`,
    o: close - 0.2,
    h: close + 0.4,
    l: close - 0.5,
    c: close,
    v: volume + index,
  };
}

const prior = Array.from({ length: 40 }, (_, index) => candle(index, 100 + index * 0.1));
const openBar = candle(40, 104.2);

describe("prior-day warmup", () => {
  it("fills KD, RSI, and MACD on the first revealed bar when prior-day history is present", () => {
    const history = [...prior, openBar];
    expect(lastValue(kd(history).k)).not.toBeNull();
    expect(lastValue(kd(history).d)).not.toBeNull();
    expect(lastValue(rsi(history.map((item) => item.c)))).not.toBeNull();
    const macdSeries = macd(history.map((item) => item.c));
    expect(lastValue(macdSeries.macd)).not.toBeNull();
    expect(lastValue(macdSeries.signal)).not.toBeNull();
  });

  it("does not use unrevealed future bars", () => {
    const revealed = [...prior, openBar];
    const future = [...revealed, candle(41, 130), candle(42, 90)];
    expect(kd(revealed).k).toEqual(kd(future).k.slice(0, revealed.length));
    expect(rsi(revealed.map((item) => item.c))).toEqual(
      rsi(future.map((item) => item.c)).slice(0, revealed.length),
    );
  });
});

describe("day-trade levels from IEX bars", () => {
  it("computes prior high, low, close, session VWAP, and moving averages", () => {
    const levels = priorDayLevels(prior);
    expect(levels?.high).toBe(Math.max(...prior.map((item) => item.h)));
    expect(levels?.low).toBe(Math.min(...prior.map((item) => item.l)));
    expect(levels?.close).toBe(prior.at(-1)?.c);
    const session = [openBar, candle(41, 105)];
    expect(lastVwap(session)).toBeGreaterThan(0);
    const mas = movingAverages([...prior, ...session].map((item) => item.c));
    expect(lastValue(mas.fast)).not.toBeNull();
    expect(lastValue(mas.slow)).not.toBeNull();
    expect(chartLevels(prior, session).session?.high).toBe(Math.max(...session.map((item) => item.h)));
  });
});

describe("session clock", () => {
  it("shows the bar clock and time left until the 16:00 settlement", () => {
    expect(sessionClockLabel("09:30")).toBe("09:30");
    expect(remainingUntilSettlement("09:30")).toBe("剩6:30");
    expect(remainingUntilSettlement("15:55")).toBe("剩5分");
    expect(remainingUntilSettlement("16:00")).toBe("剩0分");
  });
});

describe("playable IEX days keep a prior session", () => {
  it("drops a day that has no earlier session for the same symbol", () => {
    const day = (date: string, close: number): TradingDay & { sessionCandles: Candle[] } => ({
      id: `AAPL-${date}`,
      symbol: "AAPL",
      sessionDate: date,
      label: "AAPL",
      source: "historical",
      segments: [{ id: "s0", candles: [candle(0, close)] }, { id: "s1", candles: [candle(1, close)] }],
      sessionCandles: [candle(0, close), candle(1, close + 1)],
    });
    const playable = attachPriorDays([day("2026-12-15", 100), day("2026-12-16", 101)]);
    expect(playable.map((item) => item.sessionDate)).toEqual(["2026-12-16"]);
    expect(playable[0]?.priorCandles?.length).toBe(2);
    expect(playable[0]?.priorSessionDate).toBe("2026-12-15");
  });

  it("uses the previous session of the day being played, not an earlier game day", () => {
    const day = (
      date: string,
      close: number,
    ): TradingDay & { sessionCandles: Candle[] } => ({
      id: `NVDA-${date}`,
      symbol: "NVDA",
      sessionDate: date,
      label: "NVDA",
      source: "historical",
      segments: [{ id: "s0", candles: [candle(0, close)] }, { id: "s1", candles: [candle(1, close)] }],
      sessionCandles: [candle(0, close), candle(1, close)],
    });
    const playable = attachPriorDays([
      day("2026-12-16", 123.06),
      day("2026-12-17", 137.96),
      day("2026-12-18", 141.34),
    ]);
    const next = playable.find((item) => item.sessionDate === "2026-12-18");
    expect(next?.priorSessionDate).toBe("2026-12-17");
    expect(next?.priorCandles?.at(-1)?.c).toBe(137.96);
    expect(next?.priorCandles?.at(-1)?.c).not.toBe(123.06);
  });
});

describe("player-facing copy", () => {
  it("does not tell the player the session is practice or a simulation", () => {
    const root = resolve(__dirname, "..");
    const files = [
      "src/main.ts",
      "src/game/session.ts",
      "src/game/groupName.ts",
      "src/integrations/placeholderDialogue.ts",
      "dialogue/lines/buy.json",
      "dialogue/lines/sell.json",
      "dialogue/lines/join.json",
      "dialogue/lines/session_start.json",
      "dialogue/lines/end_of_day.json",
      "dialogue/lines/inner_thought.json",
      "dialogue/lines/hesitation.json",
      "dialogue/lines/profit.json",
      "dialogue/lines/loss.json",
      "dialogue/lines/trend.json",
      "dialogue/lines/fakeout.json",
    ];
    const banned = /練習|模擬|practice|simulation|drill|本段資料/i;
    for (const file of files) {
      const text = readFileSync(resolve(root, file), "utf8");
      expect(text, file).not.toMatch(banned);
    }
  });
});
