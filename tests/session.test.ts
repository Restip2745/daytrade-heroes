import { describe, expect, it } from "vitest";
import { SessionEngine } from "../src/game/session";
import { PLACEHOLDER_DAYS } from "../src/integrations/placeholderData";
import { createPlaceholderDialogue } from "../src/integrations/placeholderDialogue";
import {
  applyAction,
  feeOn,
  forceClose,
  forecastPath,
  maxAffordableShares,
  maxBuyShares,
  maxSellShares,
  quoteIsUsable,
  quotePrice,
  reverseOrderNote,
  wouldExceedPositionLimit,
} from "../src/game/market";
import { lineFitsMove } from "../src/integrations/dialogueBank";
import { detectKeyMoment } from "../src/game/moments";
import type { Candle, TradingDay } from "../src/game/types";
import { LOT_SIZE, MAX_SHARES, START_CASH } from "../src/game/types";
import {
  aggregateFiveMinute,
  cutSegments,
} from "../src/integrations/iexCatalog";
import { CAST } from "../src/game/group";
import {
  DEFAULT_GROUP_NAME,
  normalizeGroupName,
  substituteGroupName,
} from "../src/game/groupName";
import { cutInEmotion } from "../src/game/emotion";
import { wrapCutInLine } from "../src/game/cutInWrap";
import { pctFromPnl, signedExact } from "../src/ui/format";

function engine(groupName?: string) {
  return new SessionEngine({
    dialogue: createPlaceholderDialogue(),
    candleMs: 0,
    groupName,
    rng: () => 0.1,
  });
}

function readyEngine(groupName = DEFAULT_GROUP_NAME) {
  const session = engine(groupName);
  session.joinGroup();
  return session;
}

function playUntilDecision(session: SessionEngine): void {
  const snap = session.snapshot();
  if (snap.phase === "playback") session.enterDecision();
  else if (snap.phase === "reveal") session.continueFromReveal();
}

describe("group naming and join", () => {
  it("requires a name and a join before play", () => {
    const session = engine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    expect(session.snapshot().phase).toBe("lobby");
    expect(session.snapshot().notice).toMatch(/取名/);
    expect(session.snapshot().groupName).toBe(DEFAULT_GROUP_NAME);
    expect(session.snapshot().named).toBe(false);

    expect(session.nameGroup("紅K研究所")).toBe(true);
    session.startDay(PLACEHOLDER_DAYS[0]);
    expect(session.snapshot().phase).toBe("lobby");
    expect(session.snapshot().notice).toMatch(/加入/);

    expect(session.joinGroup()).toBe(true);
    session.startDay(PLACEHOLDER_DAYS[0]);
    expect(session.snapshot().phase).toBe("playback");
    expect(session.snapshot().groupName).toBe("紅K研究所");
  });

  it("rejects an empty group name", () => {
    expect(normalizeGroupName("   ")).toBeNull();
    const session = engine();
    expect(session.nameGroup("")).toBe(false);
  });

  it("substitutes the chosen group name into dialogue", () => {
    expect(substituteGroupName("歡迎來到 {groupName}", "紅K研究所")).toBe(
      "歡迎來到 紅K研究所",
    );
    const session = engine();
    session.nameGroup("紅K研究所");
    session.joinGroup();
    session.startDay(PLACEHOLDER_DAYS[0]);
    expect(
      session.snapshot().comments.some((line) => line.text.includes("{groupName}")),
    ).toBe(false);
    expect(
      session.snapshot().comments.some((line) => line.text.includes("紅K研究所")),
    ).toBe(true);
  });
});

describe("session loop", () => {
  it("plays a full placeholder day and ends flat", () => {
    const session = readyEngine();
    const day = PLACEHOLDER_DAYS[0];
    session.startDay(day);

    expect(session.snapshot().groupId).toBe("practice_room");
    expect(session.snapshot().phase).toBe("playback");
    expect(session.snapshot().revealed.length).toBe(day.segments[0].candles.length);
    expect(session.snapshot().members.map((member) => member.name)).toEqual(
      CAST.map((member) => member.name),
    );
    expect(session.snapshot().members.some((member) => member.style === "luck")).toBe(
      true,
    );

    for (let i = 0; i < day.segments.length - 1; i += 1) {
      session.enterDecision();
      expect(session.snapshot().phase).toBe("decision");
      expect(session.snapshot().calls.length).toBe(CAST.length);
      session.setGuess(i % 2 === 0 ? "up" : "down");
      session.choose(i === 0 ? "buy" : i === 2 ? "sell" : "wait");
      expect(["playback", "day_end"]).toContain(session.snapshot().phase);
    }

    expect(session.snapshot().calls.length).toBe(CAST.length);
    expect(session.snapshot().phase).toBe("day_end");
    session.continueFromDayEnd();
    const end = session.snapshot();
    expect(end.phase).toBe("settlement");
    expect(end.position).toBe(0);
    expect(end.result).not.toBeNull();
    expect(end.result?.guessTotal).toBe(day.segments.length - 1);
    expect(end.result?.board.length).toBe(CAST.length + 1);
    expect(end.settlementLines.some((line) => line.speakerId === "player")).toBe(true);
    expect(
      CAST.every((member) =>
        end.settlementLines.some((line) => line.speakerId === member.id),
      ),
    ).toBe(true);
    session.continueFromSettlement();
    expect(session.snapshot().phase).toBe("ranking");
    session.continueFromRanking();
    expect(session.snapshot().phase).toBe("thought");
    expect(session.snapshot().innerThought).toBeTruthy();
    session.startDay(PLACEHOLDER_DAYS[1]);
    expect(session.snapshot().phase).toBe("playback");
    expect(session.snapshot().joined).toBe(true);
  });

  it("refuses an action before a guess", () => {
    const session = readyEngine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    session.enterDecision();
    session.choose("buy");
    const snap = session.snapshot();
    expect(snap.phase).toBe("decision");
    expect(snap.position).toBe(0);
    expect(snap.notice).toMatch(/先猜/);
  });

  it("draws a forecast after a guess and clears it at the next decision", () => {
    const session = readyEngine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    session.enterDecision();
    session.setGuess("up");
    expect(session.snapshot().forecast?.guess).toBe("up");
    expect(session.snapshot().forecast?.startIndex).toBe(session.snapshot().revealed.length);
    expect(forecastPath("up", 100, 6).at(-1)).toBeGreaterThan(100);
    const startPrice = session.snapshot().lastPrice;
    session.choose("wait");
    expect(session.snapshot().phase).toBe("playback");
    expect(session.snapshot().forecast?.guess).toBe("up");
    expect(session.snapshot().forecast?.startPrice).toBe(startPrice);
    playUntilDecision(session);
    expect(session.snapshot().phase).toBe("decision");
    expect(session.snapshot().forecast).toBeNull();
  });

  it("does not open a decision window after the last segment", () => {
    const session = readyEngine();
    const day = PLACEHOLDER_DAYS[1];
    session.startDay(day);
    for (let i = 0; i < day.segments.length - 1; i += 1) {
      playUntilDecision(session);
      session.setGuess("flat");
      session.choose("wait");
    }
    expect(session.snapshot().phase).toBe("day_end");
    session.continueFromDayEnd();
    expect(session.snapshot().phase).toBe("settlement");
  });

  it("keeps the player quiet except for orders and the daily report", () => {
    const session = readyEngine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    session.enterDecision();
    session.setGuess("up");
    session.choose("wait");
    expect(
      session.snapshot().comments.some((line) => line.speakerId === "player"),
    ).toBe(false);

    playUntilDecision(session);
    session.setGuess("flat");
    session.choose("buy");
    const afterBuy = session.snapshot().comments.filter((line) => line.speakerId === "player");
    expect(afterBuy.length).toBeGreaterThan(0);
    expect(afterBuy[afterBuy.length - 1]?.text).toMatch(/買進 10 股/);

    playUntilDecision(session);
    session.setGuess("flat");
    session.choose("sell");
    const afterSell = session.snapshot().comments.filter((line) => line.speakerId === "player");
    expect(afterSell[afterSell.length - 1]?.text).toMatch(/賣出 10 股/);
  });
});

describe("key chart moments", () => {
  const candle = (
    t: string,
    o: number,
    h: number,
    l: number,
    c: number,
  ): Candle => ({ t, o, h, l, c, v: 1000 });

  it("classifies breakout, fakeout, reversal, and stall", () => {
    expect(
      detectKeyMoment([
        candle("1", 100, 100.4, 99.8, 100.2),
        candle("2", 100.2, 100.9, 100.1, 100.8),
      ]),
    ).toBe("breakout");
    expect(
      detectKeyMoment([
        candle("1", 100.2, 100.9, 100.1, 100.8),
        candle("2", 100.8, 100.9, 100.1, 100.3),
      ]),
    ).toBe("reversal");
    expect(
      detectKeyMoment([
        candle("1", 100, 101.2, 99.9, 101.0),
        candle("2", 101.0, 101.2, 100.9, 101.05),
        candle("3", 101.05, 101.15, 100.95, 101.02),
      ]),
    ).toBe("stall");
  });

  it("waits until four candles are revealed before a cut-in", () => {
    const session = readyEngine();
    const day = PLACEHOLDER_DAYS[0];
    const revealedAtCutIn: number[] = [];
    session.subscribe((snap) => {
      if (snap.reaction) revealedAtCutIn.push(snap.revealed.length);
    });
    session.startDay(day);
    session.flushPlayback();
    expect(revealedAtCutIn.every((count) => count >= 4)).toBe(true);
  });

  it("inserts on-chart group reactions and substitutes the group name", () => {
    const session = readyEngine("紅K研究所");
    const day = PLACEHOLDER_DAYS[0];
    const seen = new Set<string>();
    session.subscribe((snap) => {
      if (snap.reaction) {
        seen.add(snap.reaction.kind);
        expect(snap.reaction.groupName).toBe("紅K研究所");
        expect(snap.reaction.lines.length).toBeGreaterThan(0);
        expect(
          snap.reaction.lines.every((line) => !line.text.includes("{groupName}")),
        ).toBe(true);
        expect(snap.reaction.groupName).toBe("紅K研究所");
      }
    });
    session.startDay(day);
    session.flushDay();
    expect(session.snapshot().phase).toBe("day_end");
    session.startDay(day);
    for (let i = 0; i < day.segments.length - 1; i += 1) {
      session.enterDecision();
      session.setGuess("flat");
      session.choose("wait");
    }
    expect(seen.has("breakout") || seen.has("fakeout")).toBe(true);
    expect(seen.has("reversal")).toBe(true);
    expect(seen.has("stall")).toBe(true);
    expect(session.snapshot().moments.length).toBeGreaterThan(0);
    expect(session.snapshot().reaction).toBeNull();
    expect(
      session.snapshot().comments.some((line) => line.text.includes("紅K研究所")),
    ).toBe(true);
  });
});

describe("IEX replay shaping", () => {
  it("aggregates one-minute bars into five-minute candles and segments", () => {
    const bars = [
      {
        t: "09:30",
        stamp: "2026-12-16T09:30:00-05:00",
        o: 10,
        h: 11,
        l: 9,
        c: 10.5,
        v: 100,
        tradeCount: 4,
        bid: 10.4,
        ask: 10.6,
        bidSize: 20,
        askSize: 30,
      },
      {
        t: "09:31",
        stamp: "2026-12-16T09:31:00-05:00",
        o: 10.5,
        h: 12,
        l: 10,
        c: 11,
        v: 80,
        tradeCount: 3,
        bid: 10.9,
        ask: 11.1,
        bidSize: 40,
        askSize: 50,
      },
      {
        t: "09:35",
        stamp: "2026-12-16T09:35:00-05:00",
        o: 11,
        h: 11.2,
        l: 10.8,
        c: 11.1,
        v: 40,
        tradeCount: 2,
        bid: 11,
        ask: 11.2,
        bidSize: 10,
        askSize: 12,
      },
    ];
    const five = aggregateFiveMinute(bars);
    expect(five).toHaveLength(2);
    expect(five[0]).toMatchObject({
      t: "09:30",
      o: 10,
      h: 12,
      l: 9,
      c: 11,
      v: 180,
      tradeCount: 7,
      bid: 10.9,
      ask: 11.1,
      bidSize: 40,
      askSize: 50,
    });
    const candles = Array.from({ length: 14 }, (_, index) => ({
      t: `10:${String(index).padStart(2, "0")}`,
      o: 10,
      h: 10,
      l: 10,
      c: 10,
      v: 1,
    }));
    expect(cutSegments(candles).map((segment) => segment.candles.length)).toEqual([
      6, 6,
    ]);
  });
});

describe("cut-in emotion type", () => {
  it("changes emotion from line tags and speaker", () => {
    expect(cutInEmotion({ speakerId: "kai", tags: ["eager"] }, "breakout")).toBe("eager");
    expect(cutInEmotion({ speakerId: "yu", tags: ["nervous"] }, "reversal")).toBe("panic");
    expect(cutInEmotion({ speakerId: "mei", tags: ["data"] }, "stall")).toBe("precise");
    expect(cutInEmotion({ speakerId: "nana", tags: ["luck"] }, "breakout")).toBe("playful");
    expect(cutInEmotion({ speakerId: "lin" }, "breakout")).toBe("calm");
    expect(cutInEmotion({ speakerId: "kai" }, "reversal")).toBe("panic");
  });
});

describe("cut-in line wrap", () => {
  it("wraps on phrase boundaries and keeps the last line from becoming one character", () => {
    expect(wrapCutInLine("請用練習的方式處理：條件、風險、出場。", 12)).toEqual([
      "請用練習的方式處理：",
      "條件、風險、出場。",
    ]);
    expect(wrapCutInLine("請用練習的方式處理：條件、風險、出場。", 12).at(-1)).not.toBe("出");
    expect(wrapCutInLine("請用練習的方式處理：條件、風險、出場。", 12).join("")).toBe(
      "請用練習的方式處理：條件、風險、出場。",
    );
    const long = wrapCutInLine("這種磨盤最容易做出多餘的單。", 8);
    expect(long.join("")).toBe("這種磨盤最容易做出多餘的單。");
    expect(long.at(-1)?.replace(/[。]/g, "").length ?? 0).toBeGreaterThan(1);
    expect(long.every((part) => part.length <= 8)).toBe(true);
  });
});

describe("result formatting", () => {
  it("keeps a small dollar loss from rounding to 0.00%", () => {
    expect(signedExact(-5)).toBe("-$5.00");
    expect(pctFromPnl(-5, 100_000)).toBe("-0.005%");
    expect(pctFromPnl(-5, 100_000)).not.toBe("-0.00%");
    expect(pctFromPnl(0, 100_000)).toBe("0.00%");
  });
});

describe("trading math", () => {
  it("force-closes a long at the last price", () => {
    const opened = applyAction(
      {
        cash: START_CASH,
        position: 0,
        avgPrice: 0,
        realized: 0,
        feesPaid: 0,
      },
      "buy",
      100,
      0,
      1,
    );
    expect(opened.book.position).toBe(LOT_SIZE);
    const closed = forceClose(opened.book, 101, 5);
    expect(closed.book.position).toBe(0);
    expect(closed.fills[0]?.reason).toBe("forced_close");
  });

  it("buys the requested share quantity", () => {
    const opened = applyAction(
      {
        cash: START_CASH,
        position: 0,
        avgPrice: 0,
        realized: 0,
        feesPaid: 0,
      },
      "buy",
      100,
      0,
      10,
      25,
    );
    expect(opened.book.position).toBe(25);
    expect(opened.fill?.shares).toBe(25);
  });

  it("refuses a sell that would exceed the short position cap and stays on the decision", () => {
    expect(wouldExceedPositionLimit(-MAX_SHARES, "sell", MAX_SHARES)).toBe(true);
    expect(wouldExceedPositionLimit(-MAX_SHARES, "buy", 10)).toBe(false);
    const session = readyEngine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    session.enterDecision();
    session.setGuess("down");
    session.choose("sell", MAX_SHARES);
    expect(session.snapshot().position).toBe(-MAX_SHARES);
    playUntilDecision(session);
    session.setGuess("down");
    session.choose("sell", MAX_SHARES);
    const blocked = session.snapshot();
    expect(blocked.phase).toBe("decision");
    expect(blocked.position).toBe(-MAX_SHARES);
    expect(blocked.notice).toMatch(/持倉上限/);
    expect(blocked.pendingGuess).toBe("down");
  });

  it("buys at the ask, sells at the bid, and charges a visible commission", () => {
    const candle = { t: "10:00", o: 10.5, h: 10.51, l: 10.49, c: 10.5, v: 100, bid: 10.495, ask: 10.505 };
    expect(quoteIsUsable(candle)).toBe(true);
    expect(quotePrice(candle, "buy")).toBe(10.505);
    expect(quotePrice(candle, "sell")).toBe(10.495);
    expect(feeOn(10)).toBe(1);
    expect(feeOn(800)).toBe(4);
    const opened = applyAction(
      { cash: START_CASH, position: 0, avgPrice: 0, realized: 0, feesPaid: 0 },
      "buy",
      10.505,
      0,
      MAX_SHARES / LOT_SIZE,
      10,
    );
    expect(opened.fill?.price).toBe(10.505);
    expect(opened.fill?.fee).toBe(1);
    expect(opened.book.feesPaid).toBe(1);
    expect(opened.book.cash).toBe(START_CASH - 105.05 - 1);
  });

  it("raises the share cap so a full position can use most of the starting cash", () => {
    expect(MAX_SHARES).toBe(800);
    expect(800 * 125).toBeGreaterThan(START_CASH * 0.9);
    const spyMax = maxBuyShares(START_CASH, 0, 710.85);
    expect(spyMax).toBeLessThan(MAX_SHARES);
    expect(spyMax * 710.85).toBeGreaterThan(START_CASH * 0.9);
    expect(spyMax * 710.85 + 1).toBeLessThanOrEqual(START_CASH);
  });
});

describe("adjustable quantity and forced close", () => {
  it("lets the player buy a chosen share count and force-closes it on the last bar", () => {
    const session = readyEngine();
    const day = PLACEHOLDER_DAYS[0];
    session.startDay(day);
    session.enterDecision();
    session.setGuess("up");
    session.choose("buy", 25);
    expect(session.snapshot().position).toBe(25);
    expect(
      session.snapshot().comments.some((line) => line.speakerId === "player" && /買進 25 股/.test(line.text)),
    ).toBe(true);

    for (let i = 1; i < day.segments.length - 1; i += 1) {
      playUntilDecision(session);
      session.setGuess("flat");
      session.choose("wait");
    }
    const close = session.snapshot();
    expect(close.phase).toBe("day_end");
    expect(close.position).toBe(0);
    expect(close.revealed.at(-1)?.t).toBe(day.segments.at(-1)?.candles.at(-1)?.t);
    expect(
      close.comments.some(
        (line) => line.speakerId === "player" && /收盤強制平倉/.test(line.text) && /賣出平倉 25 股/.test(line.text),
      ),
    ).toBe(true);
  });

  it("scores the direction call after the next segment and keeps the day total", () => {
    const session = readyEngine();
    const day = PLACEHOLDER_DAYS[0];
    session.startDay(day);
    session.enterDecision();
    session.setGuess("up");
    session.choose("wait");
    const scored = session.snapshot();
    expect(scored.phase).toBe("playback");
    expect(scored.guessResult?.guess).toBe("up");
    expect(scored.notice).toMatch(/猜對了|猜錯了/);
    expect(scored.guessResult).not.toBeNull();
  });

  it("does not pause for a decision until the player asks", () => {
    const session = readyEngine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    expect(session.snapshot().phase).toBe("playback");
    session.choose("buy");
    expect(session.snapshot().phase).toBe("playback");
    expect(session.snapshot().position).toBe(0);
    session.enterDecision();
    expect(session.snapshot().phase).toBe("decision");
    session.setGuess("up");
    session.choose("wait");
    expect(session.snapshot().phase).toBe("playback");
    session.flushDay();
    expect(session.snapshot().phase).toBe("day_end");
    expect(session.snapshot().decisions).toHaveLength(1);
  });

  it("can flatten during playback and switch to a faster speed", () => {
    const session = new SessionEngine({
      dialogue: createPlaceholderDialogue(),
      candleMs: 60_000,
      groupName: DEFAULT_GROUP_NAME,
      rng: () => 0.1,
    });
    session.joinGroup();
    session.startDay(PLACEHOLDER_DAYS[0]);
    session.enterDecision();
    session.setGuess("up");
    session.choose("buy", 25);
    expect(session.snapshot().phase).toBe("playback");
    session.setPlaybackSpeed(4);
    expect(session.snapshot().playbackSpeed).toBe(4);
    session.flattenNow();
    const flat = session.snapshot();
    expect(flat.position).toBe(0);
    expect(flat.phase).toBe("playback");
    expect(flat.notice).toMatch(/緊急平倉/);
    session.flushPlayback();
  });
});

function quotedBar(
  t: string,
  c: number,
  bid?: number,
  ask?: number,
): Candle {
  return { t, o: c, h: c, l: c, c, v: 1000, bid, ask };
}

function twoSegmentDay(first: Candle, last: Candle): TradingDay {
  return {
    id: "quote-day",
    symbol: "MSFT",
    label: "MSFT",
    source: "historical",
    segments: [
      { id: "s0", candles: [first, first, first] },
      { id: "s1", candles: [last, last, last] },
    ],
  };
}

describe("reverse, max quantity, and spread fallback", () => {
  it("reverses a long into a short when selling through the long", () => {
    const long387 = applyAction(
      { cash: START_CASH, position: 0, avgPrice: 0, realized: 0, feesPaid: 0 },
      "buy",
      100,
      0,
      MAX_SHARES / LOT_SIZE,
      387,
    );
    expect(long387.book.position).toBe(387);
    const reversed737 = applyAction(
      long387.book,
      "sell",
      100,
      1,
      MAX_SHARES / LOT_SIZE,
      737,
    );
    expect(reversed737.applied).toBe("sell");
    expect(reversed737.fill?.shares).toBe(737);
    expect(reversed737.book.position).toBe(-350);
    expect(reverseOrderNote(387, "sell", 737)).toMatch(/反手做空 350/);

    const long100 = applyAction(
      { cash: START_CASH, position: 0, avgPrice: 0, realized: 0, feesPaid: 0 },
      "buy",
      100,
      0,
      MAX_SHARES / LOT_SIZE,
      100,
    );
    const reversed150 = applyAction(
      long100.book,
      "sell",
      100,
      1,
      MAX_SHARES / LOT_SIZE,
      150,
    );
    expect(reversed150.book.position).toBe(-50);
    expect(reversed150.fill?.shares).toBe(150);
  });

  it("still reverses a short into a long when buying through the short", () => {
    const short236 = applyAction(
      { cash: START_CASH, position: 0, avgPrice: 0, realized: 0, feesPaid: 0 },
      "sell",
      100,
      0,
      MAX_SHARES / LOT_SIZE,
      236,
    );
    expect(short236.book.position).toBe(-236);
    const reversed = applyAction(
      short236.book,
      "buy",
      100,
      1,
      MAX_SHARES / LOT_SIZE,
      336,
    );
    expect(reversed.book.position).toBe(100);
    expect(reversed.fill?.shares).toBe(336);
    expect(reverseOrderNote(-236, "buy", 336)).toMatch(/反手做多 100/);
  });

  it("refuses a reverse that would exceed the position limit before leaving the decision", () => {
    expect(wouldExceedPositionLimit(100, "sell", 901)).toBe(true);
    expect(wouldExceedPositionLimit(100, "sell", 900)).toBe(false);
    const session = readyEngine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    session.enterDecision();
    session.setGuess("up");
    session.choose("buy", 100);
    playUntilDecision(session);
    session.setGuess("down");
    session.choose("sell", 901);
    const blocked = session.snapshot();
    expect(blocked.phase).toBe("decision");
    expect(blocked.position).toBe(100);
    expect(blocked.notice).toMatch(/持倉上限/);
  });

  it("plays the two reverse sells and the short-to-long reverse in a session", () => {
    const session = readyEngine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    session.enterDecision();
    session.setGuess("up");
    session.choose("buy", 387);
    expect(session.snapshot().position).toBe(387);
    playUntilDecision(session);
    session.setGuess("down");
    session.choose("sell", 737);
    expect(session.snapshot().position).toBe(-350);
    expect(
      session.snapshot().comments.some((line) => /反手做空 350/.test(line.text)),
    ).toBe(true);

    const second = readyEngine();
    second.startDay(PLACEHOLDER_DAYS[0]);
    second.enterDecision();
    second.setGuess("up");
    second.choose("buy", 100);
    playUntilDecision(second);
    second.setGuess("down");
    second.choose("sell", 150);
    expect(second.snapshot().position).toBe(-50);

    const third = readyEngine();
    third.startDay(PLACEHOLDER_DAYS[0]);
    third.enterDecision();
    third.setGuess("down");
    third.choose("sell", 236);
    playUntilDecision(third);
    third.setGuess("up");
    third.choose("buy", 336);
    expect(third.snapshot().position).toBe(100);
  });

  it("computes buy max and sell max separately while fully long", () => {
    const opened = applyAction(
      { cash: START_CASH, position: 0, avgPrice: 0, realized: 0, feesPaid: 0 },
      "buy",
      100,
      0,
      MAX_SHARES / LOT_SIZE,
      MAX_SHARES,
    );
    expect(opened.book.position).toBe(MAX_SHARES);
    const buyMax = maxBuyShares(opened.book.cash, opened.book.position, 100);
    const sellMax = maxSellShares(opened.book.cash, opened.book.position, 100);
    expect(buyMax).toBe(0);
    expect(sellMax).toBe(MAX_SHARES * 2);
    expect(sellMax).not.toBe(buyMax);
    expect(maxAffordableShares(opened.book.cash, opened.book.position, 100, 100)).toBe(
      MAX_SHARES * 2,
    );
  });

  it("falls back to last plus or minus one cent when the spread is wider than 0.10%", () => {
    const wide = {
      t: "10:29",
      o: 420.11,
      h: 420.11,
      l: 420.11,
      c: 420.11,
      v: 100,
      bid: 419.82,
      ask: 425.03,
    };
    expect((425.03 - 419.82) / 420.11).toBeGreaterThan(0.001);
    expect(quoteIsUsable(wide)).toBe(false);
    expect(quotePrice(wide, "buy")).toBeCloseTo(420.12);
    expect(quotePrice(wide, "sell")).toBeCloseTo(420.1);

    const missingAsk = { ...wide, ask: undefined };
    expect(quotePrice(missingAsk, "buy")).toBeCloseTo(420.12);
    const crossed = { ...wide, bid: 425.03, ask: 419.82 };
    expect(quotePrice(crossed, "sell")).toBeCloseTo(420.1);

    const tight = { ...wide, bid: 420.09, ask: 420.13 };
    expect((420.13 - 420.09) / 420.11).toBeLessThanOrEqual(0.001);
    expect(quoteIsUsable(tight)).toBe(true);
    expect(quotePrice(tight, "buy")).toBe(420.13);
    expect(quotePrice(tight, "sell")).toBe(420.09);
  });

  it("force-closes with the spread fallback and still charges commission", () => {
    const first = quotedBar("09:30", 259.49, 259.48, 259.5);
    const last = quotedBar("15:59", 259.49, 256.4, 259.64);
    expect(quoteIsUsable(last)).toBe(false);
    const session = readyEngine();
    session.startDay(twoSegmentDay(first, last));
    session.enterDecision();
    session.setGuess("up");
    session.choose("buy", 100);
    expect(session.snapshot().fills[0]?.price).toBe(259.5);
    session.flushPlayback();
    const closed = session.snapshot();
    expect(closed.phase).toBe("day_end");
    expect(closed.position).toBe(0);
    const forced = closed.fills.find((fill) => fill.reason === "forced_close");
    expect(forced?.price).toBeCloseTo(259.48);
    expect(forced?.price).not.toBe(256.4);
    expect(forced?.fee).toBe(feeOn(100));
    expect(
      closed.comments.some(
        (line) => line.speakerId === "player" && /成交 259.48/.test(line.text),
      ),
    ).toBe(true);
  });
});

describe("dialogue direction", () => {
  it("rejects a down line while the revealed move is up", () => {
    expect(lineFitsMove(["down"], 0.01)).toBe(false);
    expect(lineFitsMove(["up"], 0.01)).toBe(true);
    expect(lineFitsMove(["banter"], 0.01)).toBe(true);
  });
});
