import type { DialogueHook } from "../integrations/contracts";
import {
  announceCalls,
  createMembers,
  DEFAULT_GROUP,
  PLAYER_ID,
} from "./group";
import {
  DEFAULT_GROUP_NAME,
  normalizeGroupName,
  substituteGroupName,
} from "./groupName";
import {
  detectKeyMoment,
  MOMENT_LABEL,
  MOMENT_REACTION,
} from "./moments";
import {
  applyAction,
  candleChangePct,
  clampShares,
  classifyMove,
  forceClose,
  isKeyCandle,
  lastCandleOf,
  lastPriceOf,
  markEquity,
  POSITION_LIMIT_NOTE,
  quotePrice,
  segmentStats,
  unrealizedPnl,
  wouldExceedPositionLimit,
  type Book,
} from "./market";
import { buildResult } from "./scoring";
import {
  LOT_SIZE,
  MAX_LOTS,
  MAX_SHARES,
  START_CASH,
  type Action,
  type CameraCue,
  type Candle,
  type DecisionRecord,
  type DialogueEvent,
  type DialogueLine,
  type Fill,
  type ForecastLine,
  type GroupMember,
  type Guess,
  type GuessResult,
  type KeyMomentBeat,
  type KeyMomentKind,
  type MemberCall,
  type Phase,
  type SessionSnapshot,
  type SettlementReport,
  type TradingDay,
} from "./types";
import { candleParts, formCandle, partStepMs } from "./candleForm";
import { px, remainingUntilSettlement, sessionClockLabel } from "../ui/format";

const MOMENT_HOLD_MS = 2800;

export type SessionListener = (snapshot: SessionSnapshot) => void;

export type SessionOptions = {
  dialogue: DialogueHook;
  candleMs?: number;
  groupName?: string | null;
  rng?: () => number;
};

export class SessionEngine {
  private phase: Phase = "lobby";
  private named = false;
  private joined = false;
  private groupName = DEFAULT_GROUP_NAME;
  private day: TradingDay | null = null;
  private segmentIndex = 0;
  private revealed: Candle[] = [];
  private playingCandle: Candle | null = null;
  private book: Book = {
    cash: START_CASH,
    position: 0,
    avgPrice: 0,
    realized: 0,
    feesPaid: 0,
  };
  private pendingGuess: Guess | null = null;
  private forecast: ForecastLine | null = null;
  private guessResult: GuessResult | null = null;
  private playbackSpeed = 1;
  private baseCandleMs: number;
  private decisions: DecisionRecord[] = [];
  private fills: Fill[] = [];
  private members: GroupMember[] = createMembers();
  private calls: MemberCall[] = [];
  private comments: DialogueLine[] = [];
  private cameraCue: CameraCue = "follow";
  private shakeIntensity = 0;
  private reaction: KeyMomentBeat | null = null;
  private moments: KeyMomentKind[] = [];
  private shownMoments = new Set<KeyMomentKind>();
  private holdMs = 0;
  private result: SessionSnapshot["result"] = null;
  private settlementLines: DialogueLine[] = [];
  private innerThought: string | null = null;
  private notice: string | null = null;
  private playTimer: ReturnType<typeof setTimeout> | null = null;
  private playQueue: Candle[] = [];
  private formingCandle: Candle | null = null;
  private formingParts: Candle[] = [];
  private formingIndex = 0;
  private forcedClose = false;
  private keyCommentSent = false;
  private listeners = new Set<SessionListener>();
  private candleMs: number;
  private dialogue: DialogueHook;
  private rng: () => number;

  constructor(options: SessionOptions) {
    this.dialogue = options.dialogue;
    this.baseCandleMs = options.candleMs ?? 280;
    this.candleMs = this.baseCandleMs;
    this.rng = options.rng ?? Math.random;
    const stored = normalizeGroupName(options.groupName ?? "");
    if (stored) {
      this.groupName = stored;
      this.named = true;
    } else {
      this.pushDialogue("name_group");
    }
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  snapshot(): SessionSnapshot {
    const lastPrice = lastPriceOf(this.revealed);
    const priorCandles = [...(this.day?.priorCandles ?? [])];
    const clockSource = this.playingCandle?.t ?? this.revealed[this.revealed.length - 1]?.t;
    return {
      phase: this.phase,
      named: this.named,
      joined: this.joined,
      groupId: DEFAULT_GROUP.id,
      groupName: this.groupName,
      day: this.day,
      segmentIndex: this.segmentIndex,
      revealed: [...this.revealed],
      priorCandles,
      indicatorCandles: [...priorCandles, ...this.revealed],
      playingCandle: this.playingCandle,
      sessionClock: sessionClockLabel(clockSource),
      remainingToSettle: remainingUntilSettlement(clockSource),
      cash: this.book.cash,
      position: this.book.position,
      avgPrice: this.book.avgPrice,
      realized: this.book.realized,
      feesPaid: this.book.feesPaid,
      lastPrice,
      equity: markEquity(this.book.cash, this.book.position, lastPrice),
      unrealized: unrealizedPnl(
        this.book.position,
        this.book.avgPrice,
        lastPrice,
      ),
      pendingGuess: this.pendingGuess,
      forecast: this.forecast ? { ...this.forecast } : null,
      guessResult: this.guessResult ? { ...this.guessResult } : null,
      playbackSpeed: this.playbackSpeed,
      decisions: [...this.decisions],
      fills: [...this.fills],
      members: this.members.map((member) => ({ ...member })),
      calls: this.calls.map((call) => ({ ...call })),
      comments: [...this.comments],
      cameraCue: this.cameraCue,
      shakeIntensity: this.shakeIntensity,
      reaction: this.reaction
        ? {
            ...this.reaction,
            lines: this.reaction.lines.map((line) => ({ ...line })),
          }
        : null,
      moments: [...this.moments],
      result: this.result,
      settlementLines: this.settlementLines.map((line) => ({ ...line })),
      innerThought: this.innerThought,
      notice: this.notice,
    };
  }

  nameGroup(raw: string): boolean {
    if (this.phase !== "lobby") return false;
    const name = normalizeGroupName(raw);
    if (!name) {
      this.notice = "請幫這個群取一個名字，最多 16 個字。";
      this.emit();
      return false;
    }
    this.groupName = name;
    this.named = true;
    this.notice = null;
    this.pushDialogue("name_group");
    this.emit();
    return true;
  }

  joinGroup(): boolean {
    if (this.phase !== "lobby") return false;
    if (!this.named) {
      this.notice = "先幫群組取名，再加入。";
      this.emit();
      return false;
    }
    this.joined = true;
    this.notice = null;
    this.pushDialogue("join");
    this.emit();
    return true;
  }

  startDay(day: TradingDay): void {
    if (!this.named) {
      this.notice = "先幫群組取名，再加入。";
      this.emit();
      return;
    }
    if (!this.joined) {
      this.notice = "要先加入群組，才能開盤。";
      this.emit();
      return;
    }
    this.stopPlayback();
    this.day = day;
    this.segmentIndex = 0;
    this.revealed = [];
    this.playingCandle = null;
    this.clearForming();
    this.book = {
      cash: START_CASH,
      position: 0,
      avgPrice: 0,
      realized: 0,
      feesPaid: 0,
    };
    this.pendingGuess = null;
    this.forecast = null;
    this.guessResult = null;
    this.playbackSpeed = 1;
    this.candleMs = this.baseCandleMs;
    this.decisions = [];
    this.fills = [];
    this.members = createMembers();
    this.calls = [];
    this.comments = [];
    this.result = null;
    this.settlementLines = [];
    this.innerThought = null;
    this.notice = null;
    this.forcedClose = false;
    this.cameraCue = "follow";
    this.shakeIntensity = 0;
    this.reaction = null;
    this.moments = [];
    this.shownMoments = new Set();
    this.holdMs = 0;
    this.pushDialogue("day_start");
    this.beginSegment(0);
  }

  setGuess(guess: Guess): void {
    if (this.phase !== "decision" || !this.day) return;
    this.pendingGuess = guess;
    const remainingHere = Math.max(
      0,
      this.candlesThrough(this.segmentIndex) - this.revealed.length,
    );
    const next = this.day.segments[this.segmentIndex + 1];
    this.forecast = {
      guess,
      startPrice: lastPriceOf(this.revealed),
      bars: remainingHere || next?.candles.length || 6,
      startIndex: this.revealed.length,
    };
    this.emit();
  }

  noteHesitation(): void {
    if (this.phase !== "decision") return;
    this.pushDialogue("hesitation");
    this.emit();
  }

  choose(action: Action, shares = LOT_SIZE): void {
    if (this.phase !== "decision" || !this.day) return;
    if (!this.pendingGuess) {
      this.notice = "先猜下一段方向，再選等待、買進或賣出。";
      this.emit();
      return;
    }
    const qty = clampShares(shares);
    if (wouldExceedPositionLimit(this.book.position, action, qty, MAX_SHARES)) {
      this.notice = POSITION_LIMIT_NOTE;
      this.emit();
      return;
    }
    const quote = lastCandleOf(this.revealed);
    const price =
      action === "buy"
        ? quotePrice(quote, "buy")
        : action === "sell"
          ? quotePrice(quote, "sell")
          : lastPriceOf(this.revealed);
    const realizedBefore = this.book.realized;
    const positionBefore = this.book.position;
    const applied = applyAction(
      this.book,
      action,
      price,
      this.segmentIndex,
      MAX_LOTS,
      clampShares(shares),
    );
    this.book = applied.book;
    if (applied.fill) this.fills.push(applied.fill);
    this.decisions.push({
      segmentIndex: this.segmentIndex,
      guess: this.pendingGuess,
      action,
      applied: applied.applied,
      price,
      note: applied.note,
    });
    this.notice = applied.note ?? null;
    if (applied.fill) {
      const order = this.playerOrderLine(applied.fill.side, applied.fill.price, applied.fill.shares);
      if (applied.fill.fee > 0) order.text += ` 手續費 ${px(applied.fill.fee)}。`;
      if (action === "sell" && positionBefore > 0 && this.book.position < 0) {
        order.text += ` 平多後反手做空 ${-this.book.position} 股。`;
      } else if (action === "buy" && positionBefore < 0 && this.book.position > 0) {
        order.text += ` 回補後反手做多 ${this.book.position} 股。`;
      }
      this.pushLine(order);
    }
    const event: DialogueEvent =
      applied.applied === "buy"
        ? "player_buy"
        : applied.applied === "sell"
          ? "player_sell"
          : "player_wait";
    this.pushDialogue(event);

    const realizedDelta = this.book.realized - realizedBefore;
    if (applied.fill && realizedDelta > 0) this.pushDialogue("player_profit", realizedDelta);
    if (applied.fill && realizedDelta < 0) this.pushDialogue("player_loss", realizedDelta);

    const stats = segmentStats(this.day.segments[this.segmentIndex].candles);
    const announced = announceCalls(this.members, stats.changePct, this.rng);
    this.members = announced.members;
    this.calls = announced.calls;
    this.pushDialogue("npc_trade");

    this.pendingGuess = null;
    this.resumeAfterDecision();
  }

  /** Player taps to pause the tape and open a decision. The session never pauses for this on its own. */
  enterDecision(): void {
    if (this.phase !== "playback" || !this.day) return;
    if (!this.revealed.length) return;
    this.stopPlayback();
    this.phase = "decision";
    this.cameraCue = "zoom_in";
    this.reaction = null;
    this.forecast = null;
    this.pendingGuess = null;
    this.notice = null;
    this.emit();
  }

  setPlaybackSpeed(speed: number): void {
    const next = speed >= 4 ? 4 : 1;
    this.playbackSpeed = next;
    this.candleMs = this.baseCandleMs <= 0 ? this.baseCandleMs : this.baseCandleMs / next;
    if (this.phase === "playback" && this.formingCandle) {
      this.stopPlayback();
      this.scheduleFormation();
    }
    this.emit();
  }

  flattenNow(): void {
    if (this.phase !== "playback" || this.book.position === 0) return;
    const quote = this.playingCandle ?? lastCandleOf(this.revealed);
    const side = this.book.position > 0 ? "sell" : "buy";
    const price = quotePrice(quote, side);
    if (price <= 0) return;
    const closed = forceClose(this.book, price, this.segmentIndex);
    this.book = closed.book;
    this.fills.push(...closed.fills);
    for (const fill of closed.fills) {
      this.pushLine({
        speakerId: "player",
        speakerName: "你",
        text:
          fill.side === "buy"
            ? `緊急平倉，買進回補 ${fill.shares} 股，成交 ${px(fill.price)}，手續費 ${px(fill.fee)}。`
            : `緊急平倉，賣出平倉 ${fill.shares} 股，成交 ${px(fill.price)}，手續費 ${px(fill.fee)}。`,
      });
    }
    this.notice = "已緊急平倉。";
    this.emit();
  }

  continueFromReveal(): void {
    if (this.phase === "playback") {
      this.enterDecision();
      return;
    }
    if (this.phase !== "reveal" || !this.day) return;
    const isLast = this.segmentIndex >= this.day.segments.length - 1;
    if (isLast) {
      this.finishDay();
      return;
    }
    this.phase = "decision";
    this.cameraCue = "zoom_in";
    this.reaction = null;
    this.forecast = null;
    this.emit();
  }

  resetToLobby(): void {
    this.stopPlayback();
    this.phase = "lobby";
    this.day = null;
    this.segmentIndex = 0;
    this.revealed = [];
    this.playingCandle = null;
    this.clearForming();
    this.pendingGuess = null;
    this.forecast = null;
    this.guessResult = null;
    this.result = null;
    this.settlementLines = [];
    this.innerThought = null;
    this.notice = null;
    this.comments = [];
    this.calls = [];
    this.joined = false;
    this.cameraCue = "follow";
    this.reaction = null;
    this.moments = [];
    this.shownMoments = new Set();
    this.holdMs = 0;
    this.emit();
  }

  /** Test helper: finish the current playback immediately. */
  flushPlayback(): void {
    if (this.phase !== "playback" || !this.day) return;
    this.stopPlayback();
    if (this.currentSegmentDone()) {
      if (this.segmentIndex + 1 < this.day.segments.length) {
        this.beginSegment(this.segmentIndex + 1);
        return;
      }
      this.completeSegment();
      return;
    }
    if (this.formingCandle) this.completeForming(true);
    while (this.playQueue.length) {
      const candle = this.playQueue.shift();
      if (candle) this.revealCandle(candle, true);
    }
    this.completeSegment();
  }

  /** Test helper: play the rest of the day unless the player opens a decision. */
  flushDay(): void {
    let guard = 0;
    while (this.phase === "playback" && guard < 10_000) {
      this.flushPlayback();
      guard += 1;
    }
  }

  private candlesThrough(index: number): number {
    if (!this.day) return 0;
    return this.day.segments
      .slice(0, index + 1)
      .reduce((sum, segment) => sum + segment.candles.length, 0);
  }

  private currentSegmentDone(): boolean {
    return (
      !this.formingCandle &&
      this.playQueue.length === 0 &&
      this.revealed.length >= this.candlesThrough(this.segmentIndex)
    );
  }

  private resumeAfterDecision(): void {
    if (!this.day) return;
    this.phase = "playback";
    this.cameraCue = "follow";
    this.reaction = null;
    if (this.formingCandle) {
      this.scheduleFormation();
      this.emit();
      return;
    }
    if (this.playQueue.length) {
      this.scheduleNextCandle();
      this.emit();
      return;
    }
    if (!this.currentSegmentDone()) {
      this.emit();
      return;
    }
    if (this.segmentIndex + 1 < this.day.segments.length) {
      this.beginSegment(this.segmentIndex + 1);
      return;
    }
    this.finishDay();
  }

  private beginSegment(index: number): void {
    if (!this.day) return;
    this.segmentIndex = index;
    this.phase = "playback";
    this.cameraCue = "follow";
    this.shakeIntensity = 0;
    this.playQueue = [...this.day.segments[index].candles];
    this.keyCommentSent = false;
    this.shownMoments = new Set();
    this.reaction = null;
    this.holdMs = 0;
    this.clearForming();
    this.pushDialogue("segment_play");
    const first = this.playQueue.shift();
    if (first) this.startForming(first, false);
    this.scheduleFormation();
    this.emit();
  }

  private scheduleFormation(): void {
    if (this.phase !== "playback") return;
    if (this.candleMs <= 0) {
      this.flushPlayback();
      return;
    }
    if (!this.formingCandle) {
      this.finishPlayback();
      return;
    }
    const delay = partStepMs(this.candleMs, this.formingParts.length);
    this.playTimer = setTimeout(() => {
      if (this.formingIndex + 1 < this.formingParts.length) {
        this.formingIndex += 1;
        this.applyForming(true);
        this.scheduleFormation();
        return;
      }
      this.completeForming(true);
      if (this.playQueue.length) this.scheduleNextCandle();
      else this.finishPlayback();
    }, delay);
  }

  private scheduleNextCandle(): void {
    if (this.phase !== "playback") return;
    const startNext = () => {
      const candle = this.playQueue.shift();
      if (!candle) {
        this.completeSegment();
        return;
      }
      this.startForming(candle, true);
      this.scheduleFormation();
    };
    const delay = this.holdMs;
    this.holdMs = 0;
    if (delay <= 0) {
      startNext();
      return;
    }
    this.playTimer = setTimeout(startNext, delay);
  }

  private startForming(candle: Candle, emit: boolean): void {
    this.formingCandle = candle;
    this.formingParts = candleParts(candle);
    this.formingIndex = 0;
    this.reaction = null;
    this.applyForming(emit);
  }

  private applyForming(emit: boolean): void {
    if (!this.formingCandle) return;
    const formed = formCandle(
      this.formingParts.slice(0, this.formingIndex + 1),
      this.formingCandle.t,
    );
    this.playingCandle = formed;
    if (this.formingIndex === 0) this.revealed.push(formed);
    else this.revealed[this.revealed.length - 1] = formed;
    if (emit) this.emit();
  }

  private completeForming(emit: boolean): void {
    if (!this.formingCandle) return;
    const candle = this.formingCandle;
    this.revealed[this.revealed.length - 1] = candle;
    this.playingCandle = candle;
    this.clearForming();
    this.reaction = null;
    const moment = detectKeyMoment(this.revealed);
    if (moment && this.revealed.length >= 4 && !this.shownMoments.has(moment)) {
      this.insertMoment(moment);
    } else if (isKeyCandle(candle)) {
      this.cameraCue = "shake";
      this.shakeIntensity = Math.min(
        0.02,
        0.006 + Math.abs(candleChangePct(candle)),
      );
      if (!this.keyCommentSent) {
        this.pushDialogue("key_candle");
        this.keyCommentSent = true;
      }
    } else if (this.revealed.length % 2 === 0) {
      this.cameraCue = "follow";
      this.shakeIntensity = 0;
      this.pushDialogue("segment_play");
    } else {
      this.cameraCue = "follow";
      this.shakeIntensity = 0;
    }
    if (emit) this.emit();
  }

  private revealCandle(candle: Candle, emit: boolean): void {
    this.revealed.push(candle);
    this.playingCandle = candle;
    this.reaction = null;
    const moment = detectKeyMoment(this.revealed);
    if (moment && this.revealed.length >= 4 && !this.shownMoments.has(moment)) {
      this.insertMoment(moment);
    } else if (isKeyCandle(candle)) {
      this.cameraCue = "shake";
      this.shakeIntensity = Math.min(
        0.02,
        0.006 + Math.abs(candleChangePct(candle)),
      );
      if (!this.keyCommentSent) {
        this.pushDialogue("key_candle");
        this.keyCommentSent = true;
      }
    } else if (this.revealed.length % 2 === 0) {
      this.cameraCue = "follow";
      this.shakeIntensity = 0;
      this.pushDialogue("segment_play");
    } else {
      this.cameraCue = "follow";
      this.shakeIntensity = 0;
    }
    if (emit) this.emit();
  }

  private insertMoment(kind: KeyMomentKind): void {
    this.shownMoments.add(kind);
    this.moments.push(kind);
    if (kind === "stall") {
      this.cameraCue = "zoom_out";
      this.shakeIntensity = 0;
    } else {
      this.cameraCue = kind === "breakout" ? "zoom_in" : "shake";
      this.shakeIntensity =
        kind === "reversal" || kind === "fakeout"
          ? Math.min(0.02, 0.008 + Math.abs(candleChangePct(this.revealed[this.revealed.length - 1]!)))
          : 0.006;
    }
    const changePct = kind === "stall" ? 0 : undefined;
    const lines = this.pushDialogue(kind, undefined, changePct);
    this.reaction = {
      kind,
      label: MOMENT_LABEL[kind],
      reaction: MOMENT_REACTION[kind],
      groupName: this.groupName,
      lines,
    };
    if (this.candleMs > 0) this.holdMs = MOMENT_HOLD_MS;
  }

  private finishPlayback(): void {
    if (this.holdMs > 0 && this.candleMs > 0) {
      const hold = this.holdMs;
      this.holdMs = 0;
      this.playTimer = setTimeout(() => this.completeSegment(), hold);
      return;
    }
    this.completeSegment();
  }

  private completeSegment(): void {
    this.playingCandle = null;
    this.clearForming();
    this.cameraCue = "follow";
    this.reaction = null;
    let revealChangePct: number | undefined;
    if (this.day) {
      const stats = segmentStats(this.day.segments[this.segmentIndex].candles);
      revealChangePct = stats.changePct;
      const announced = announceCalls(this.members, stats.changePct, this.rng);
      this.members = announced.members;
      this.calls = announced.calls;
      this.applyMemberOrders(lastPriceOf(this.revealed));
    }
    this.scoreGuess();
    this.pushDialogue("reveal", undefined, revealChangePct);
    const last = !this.day || this.segmentIndex >= this.day.segments.length - 1;
    if (last) {
      this.finishDay();
      return;
    }
    if (this.candleMs <= 0) {
      this.phase = "playback";
      this.emit();
      return;
    }
    this.beginSegment(this.segmentIndex + 1);
  }

  private scoreGuess(): void {
    if (!this.day || this.segmentIndex < 1) {
      this.guessResult = null;
      return;
    }
    const decision = [...this.decisions]
      .reverse()
      .find((item) => item.segmentIndex === this.segmentIndex - 1);
    if (!decision) {
      this.guessResult = null;
      return;
    }
    const previous = this.day.segments[decision.segmentIndex];
    const current = this.day.segments[this.segmentIndex];
    const from = previous?.candles[previous.candles.length - 1]?.c ?? 0;
    const to = current?.candles[current.candles.length - 1]?.c ?? from;
    const actual = classifyMove(from, to);
    const hit = actual === decision.guess;
    this.guessResult = {
      guess: decision.guess,
      actual,
      hit,
      segmentIndex: this.segmentIndex,
    };
    this.notice = hit ? "這段方向猜對了。" : "這段方向猜錯了。";
  }

  continueFromSettlement(): void {
    if (this.phase !== "settlement") return;
    this.phase = "ranking";
    this.emit();
  }

  continueFromRanking(): void {
    if (this.phase !== "ranking" || !this.result) return;
    this.phase = "thought";
    this.innerThought =
      this.dialogue.innerThought?.(this.result.pnl, this.rng) ??
      (this.result.pnl > 0
        ? "今天有守住。明天還是先看完，再動手。"
        : this.result.pnl < 0
          ? "今天虧了。明天先把停損講清楚。"
          : "今天幾乎沒動。先把流程走完，也算數。");
    this.emit();
  }

  private finishDay(): void {
    if (!this.day) return;
    this.stopPlayback();
    this.phase = "day_end";
    this.cameraCue = "day_close";
    this.reaction = null;
    this.pendingGuess = null;
    this.forecast = null;
    const quote = lastCandleOf(this.revealed);
    const closeSide = this.book.position > 0 ? "sell" : "buy";
    const price = this.book.position === 0 ? lastPriceOf(this.revealed) : quotePrice(quote, closeSide);
    const hadPosition = this.book.position !== 0;
    const closed = forceClose(this.book, price, this.segmentIndex);
    this.book = closed.book;
    this.fills.push(...closed.fills);
    this.forcedClose = hadPosition;
    for (const fill of closed.fills) {
      this.pushLine(this.forcedCloseLine("你", fill.side, fill.shares, fill.price, true));
    }
    this.closeMemberBooks(price);
    this.notice = hadPosition
      ? "最後一根已揭示。未平倉部位已強制平倉，群組裡會出示這筆單。"
      : "最後一根已揭示。今天沒有未平倉部位。";
    this.pushDialogue("day_end");
    this.emit();
  }

  continueFromDayEnd(): void {
    if (this.phase !== "day_end" || !this.day) return;
    this.phase = "settlement";
    this.notice = null;

    const playerEquity = this.book.cash;
    const reports: SettlementReport[] = [
      {
        id: PLAYER_ID,
        name: "你",
        pnl: Math.round((playerEquity - START_CASH) * 100) / 100,
      },
      ...this.members.map((member) => ({
        id: member.id,
        name: member.name,
        pnl: Math.round((member.cash - START_CASH) * 100) / 100,
      })),
    ];
    const board = reports
      .map((report) => ({
        id: report.id,
        name: report.name,
        pnl: report.pnl,
        returnPct: report.pnl / START_CASH,
      }))
      .sort((a, b) => b.pnl - a.pnl);

    this.result = buildResult({
      day: this.day,
      endEquity: playerEquity,
      decisions: this.decisions,
      forcedClose: this.forcedClose,
      board,
      playerId: PLAYER_ID,
    });
    const script =
      this.dialogue.settlementScript?.({
        groupName: this.groupName,
        reports,
        rng: this.rng,
      }) ?? [];
    this.settlementLines = script.map((line) => ({
      ...line,
      text: substituteGroupName(line.text, this.groupName),
    }));
    for (const line of this.settlementLines) this.pushLine(line);
    this.phase = "settlement";
    this.emit();
  }

  private playerOrderLine(
    side: "buy" | "sell",
    price: number,
    shares: number,
  ): DialogueLine {
    return (
      this.dialogue.playerOrder?.(side, price, shares) ?? {
        speakerId: PLAYER_ID,
        speakerName: "你",
        text:
          side === "buy"
            ? `買進 ${shares} 股，成交 ${px(price)}。`
            : `賣出 ${shares} 股，成交 ${px(price)}。`,
      }
    );
  }

  private forcedCloseLine(
    speakerName: string,
    side: "buy" | "sell",
    shares: number,
    price: number,
    player: boolean,
    speakerId = PLAYER_ID,
  ): DialogueLine {
    const verb = side === "buy" ? "買進回補" : "賣出平倉";
    return {
      speakerId,
      speakerName,
      text: player
        ? `收盤強制平倉，${verb} ${shares} 股，成交 ${px(price)}。`
        : `收盤強制平倉，我${verb} ${shares} 股，成交 ${px(price)}。`,
    };
  }

  private memberBook(member: GroupMember): Book {
    return {
      cash: member.cash,
      position: member.position,
      avgPrice: member.avgPrice,
      realized: member.realized,
      feesPaid: 0,
    };
  }

  private applyMemberOrders(price: number): void {
    const quote = lastCandleOf(this.revealed);
    this.members = this.members.map((member) => {
      const call = member.lastCall ?? "wait";
      const fillPx =
        call === "buy" ? quotePrice(quote, "buy") : call === "sell" ? quotePrice(quote, "sell") : price;
      const applied = applyAction(
        this.memberBook(member),
        call,
        fillPx,
        this.segmentIndex,
        MAX_LOTS,
      );
      if (applied.fill) {
        this.pushLine(
          this.dialogue.memberOrder?.(
            member.id,
            applied.fill.side,
            applied.fill.price,
            applied.fill.shares,
          ) ?? {
            speakerId: member.id,
            speakerName: member.name,
            text:
              applied.fill.side === "buy"
                ? `我買進 ${applied.fill.shares} 股，成交 ${px(applied.fill.price)}。`
                : `我賣出 ${applied.fill.shares} 股，成交 ${px(applied.fill.price)}。`,
          },
        );
      }
      return {
        ...member,
        cash: applied.book.cash,
        position: applied.book.position,
        avgPrice: applied.book.avgPrice,
        realized: applied.book.realized,
      };
    });
  }

  private closeMemberBooks(price: number): void {
    const quote = lastCandleOf(this.revealed);
    this.members = this.members.map((member) => {
      const side = member.position > 0 ? "sell" : "buy";
      const fillPx = member.position === 0 ? price : quotePrice(quote, side);
      const closed = forceClose(this.memberBook(member), fillPx, this.segmentIndex);
      for (const fill of closed.fills) {
        this.pushLine(
          this.forcedCloseLine(member.name, fill.side, fill.shares, fill.price, false, member.id),
        );
      }
      return {
        ...member,
        cash: closed.book.cash,
        position: 0,
        avgPrice: 0,
        realized: closed.book.realized,
      };
    });
  }

  private pushLine(line: DialogueLine): void {
    const text = substituteGroupName(line.text, this.groupName);
    const last = this.comments[this.comments.length - 1];
    if (last && last.speakerId === line.speakerId && last.text === text) return;
    this.comments = [...this.comments, { ...line, text }].slice(-80);
  }

  private pushDialogue(
    event: DialogueEvent,
    realizedDelta?: number,
    changePctOverride?: number,
  ): DialogueLine[] {
    const lastPrice = lastPriceOf(this.revealed);
    const prev =
      this.revealed.length > 1
        ? this.revealed[this.revealed.length - 2].c
        : lastPrice;
    const changePct =
      changePctOverride ?? this.revealedMovePct(prev, lastPrice);
    const lines = this.dialogue.linesFor({
      event,
      phase: this.phase,
      segmentIndex: this.segmentIndex,
      lastPrice,
      changePct,
      position: this.book.position,
      equity: markEquity(this.book.cash, this.book.position, lastPrice),
      playerName: "你",
      groupName: this.groupName,
      realizedDelta,
    });
    const merged = [...this.comments];
    const added: DialogueLine[] = [];
    for (const line of lines) {
      const text = substituteGroupName(line.text, this.groupName);
      const last = merged[merged.length - 1];
      if (last && last.speakerId === line.speakerId && last.text === text) {
        continue;
      }
      const next = { ...line, text };
      merged.push(next);
      added.push(next);
    }
    this.comments = merged.slice(-80);
    return added;
  }

  private revealedMovePct(prev: number, lastPrice: number): number {
    if (!this.day) return prev === 0 ? 0 : (lastPrice - prev) / prev;
    const previous = this.day.segments[this.segmentIndex - 1];
    const from =
      previous?.candles[previous.candles.length - 1]?.c ??
      this.day.segments[this.segmentIndex]?.candles[0]?.o ??
      prev;
    if (!from) return 0;
    return (lastPrice - from) / from;
  }

  private clearForming(): void {
    this.formingCandle = null;
    this.formingParts = [];
    this.formingIndex = 0;
  }

  private stopPlayback(): void {
    if (this.playTimer) {
      clearTimeout(this.playTimer);
      this.playTimer = null;
    }
  }

  private emit(): void {
    const snap = this.snapshot();
    for (const listener of this.listeners) listener(snap);
  }
}
