import { describe, expect, it } from "vitest";
import { SessionEngine } from "../src/game/session";
import { PLACEHOLDER_DAYS } from "../src/integrations/placeholderData";
import { createPlaceholderDialogue } from "../src/integrations/placeholderDialogue";
import { applyAction, feeOn, forceClose, forecastPath, maxAffordableShares, quotePrice, wouldExceedPositionLimit } from "../src/game/market";
import { lineFitsMove } from "../src/integrations/dialogueBank";
import { detectKeyMoment } from "../src/game/moments";
import type { Candle } from "../src/game/types";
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
  session.flushPlayback();
  const snap = session.snapshot();
  if (snap.phase === "reveal") session.continueFromReveal();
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
    expect(session.snapshot().phase).toBe("reveal");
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
    expect(session.snapshot().phase).toBe("reveal");
    expect(session.snapshot().revealed.length).toBe(day.segments[0].candles.length);
    expect(session.snapshot().members.map((member) => member.name)).toEqual(
      CAST.map((member) => member.name),
    );
    expect(session.snapshot().members.some((member) => member.style === "luck")).toBe(
      true,
    );

    for (let i = 0; i < day.segments.length - 1; i += 1) {
      session.continueFromReveal();
      expect(session.snapshot().phase).toBe("decision");
      expect(session.snapshot().calls.length).toBe(CAST.length);
      session.setGuess(i % 2 === 0 ? "up" : "down");
      session.choose(i === 0 ? "buy" : i === 2 ? "sell" : "wait");
      expect(["reveal", "day_end"]).toContain(session.snapshot().phase);
    }

    expect(session.snapshot().calls.length).toBe(CAST.length);
    session.continueFromReveal();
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
    expect(session.snapshot().phase).toBe("reveal");
    expect(session.snapshot().joined).toBe(true);
  });

  it("refuses an action before a guess", () => {
    const session = readyEngine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    session.continueFromReveal();
    session.choose("buy");
    const snap = session.snapshot();
    expect(snap.phase).toBe("decision");
    expect(snap.position).toBe(0);
    expect(snap.notice).toMatch(/先猜/);
  });

  it("draws a forecast after a guess and clears it at the next decision", () => {
    const session = readyEngine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    session.continueFromReveal();
    session.setGuess("up");
    expect(session.snapshot().forecast?.guess).toBe("up");
    expect(session.snapshot().forecast?.startIndex).toBe(session.snapshot().revealed.length);
    expect(forecastPath("up", 100, 6).at(-1)).toBeGreaterThan(100);
    const startPrice = session.snapshot().lastPrice;
    session.choose("wait");
    expect(["playback", "reveal"]).toContain(session.snapshot().phase);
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
    expect(session.snapshot().phase).toBe("reveal");
    session.continueFromReveal();
    expect(session.snapshot().phase).toBe("day_end");
    session.continueFromDayEnd();
    expect(session.snapshot().phase).toBe("settlement");
  });

  it("keeps the player quiet except for orders and the daily report", () => {
    const session = readyEngine();
    session.startDay(PLACEHOLDER_DAYS[0]);
    session.continueFromReveal();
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
    for (let i = 0; i < day.segments.length - 1; i += 1) {
      session.continueFromReveal();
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
    session.continueFromReveal();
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
    const candle = { t: "10:00", o: 10, h: 11, l: 9, c: 10.5, v: 100, bid: 10.4, ask: 10.6 };
    expect(quotePrice(candle, "buy")).toBe(10.6);
    expect(quotePrice(candle, "sell")).toBe(10.4);
    expect(feeOn(10)).toBe(1);
    expect(feeOn(800)).toBe(4);
    const opened = applyAction(
      { cash: START_CASH, position: 0, avgPrice: 0, realized: 0, feesPaid: 0 },
      "buy",
      10.6,
      0,
      MAX_SHARES / LOT_SIZE,
      10,
    );
    expect(opened.fill?.price).toBe(10.6);
    expect(opened.fill?.fee).toBe(1);
    expect(opened.book.feesPaid).toBe(1);
    expect(opened.book.cash).toBe(START_CASH - 106 - 1);
  });

  it("raises the share cap so a full position can use most of the starting cash", () => {
    expect(MAX_SHARES).toBe(800);
    expect(800 * 125).toBeGreaterThan(START_CASH * 0.9);
    const spyMax = maxAffordableShares(START_CASH, 0, 710.85, 710.55);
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
    session.continueFromReveal();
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
    session.continueFromReveal();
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
    session.continueFromReveal();
    session.setGuess("up");
    session.choose("wait");
    playUntilDecision(session);
    const scored = session.snapshot();
    expect(scored.guessResult?.guess).toBe("up");
    expect(scored.notice).toMatch(/猜對了|猜錯了/);
    expect(scored.guessResult).not.toBeNull();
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
    session.flushPlayback();
    session.continueFromReveal();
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

describe("dialogue direction", () => {
  it("rejects a down line while the revealed move is up", () => {
    expect(lineFitsMove(["down"], 0.01)).toBe(false);
    expect(lineFitsMove(["up"], 0.01)).toBe(true);
    expect(lineFitsMove(["banter"], 0.01)).toBe(true);
  });
});
