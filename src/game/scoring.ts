import { START_CASH, type DayResult, type DecisionRecord, type Guess, type TradingDay } from "./types";
import { classifyMove } from "./market";

export function gradeFor(score: number): DayResult["grade"] {
  if (score >= 85) return "S";
  if (score >= 70) return "A";
  if (score >= 55) return "B";
  if (score >= 40) return "C";
  return "D";
}

export function scoreGuesses(
  decisions: DecisionRecord[],
  day: TradingDay,
): { hits: number; total: number; hitRate: number } {
  let hits = 0;
  for (const decision of decisions) {
    const current = day.segments[decision.segmentIndex];
    const next = day.segments[decision.segmentIndex + 1];
    if (!current || !next) continue;
    const from = current.candles[current.candles.length - 1]?.c ?? 0;
    const to = next.candles[next.candles.length - 1]?.c ?? from;
    const actual: Guess = classifyMove(from, to);
    if (actual === decision.guess) hits += 1;
  }
  const total = decisions.length;
  return { hits, total, hitRate: total === 0 ? 0 : hits / total };
}

export function disciplineScore(
  decisions: DecisionRecord[],
  forcedClose: boolean,
): number {
  let score = 100;
  for (const decision of decisions) {
    if (decision.note?.includes("現金不足") || decision.note?.includes("保證金不足")) {
      score -= 8;
    } else if (decision.note?.includes("持倉上限")) {
      score -= 5;
    }
  }
  if (forcedClose) score -= 6;
  return Math.max(0, score);
}

export function pnlScore(returnPct: number): number {
  const mapped = 35 + (returnPct / 0.03) * 35;
  return Math.max(0, Math.min(70, mapped));
}

export function buildResult(args: {
  day: TradingDay;
  startCash?: number;
  endEquity: number;
  decisions: DecisionRecord[];
  forcedClose: boolean;
  board: DayResult["board"];
  playerId: string;
}): DayResult {
  const startCash = args.startCash ?? START_CASH;
  const pnl = Math.round((args.endEquity - startCash) * 100) / 100;
  const returnPct = startCash === 0 ? 0 : pnl / startCash;
  const guesses = scoreGuesses(args.decisions, args.day);
  const discipline = disciplineScore(args.decisions, args.forcedClose);
  const score = Math.round(
    pnlScore(returnPct) + guesses.hitRate * 20 + discipline * 0.1,
  );
  const rank =
    args.board.findIndex((row) => row.id === args.playerId) + 1 || args.board.length;
  return {
    startCash,
    endEquity: args.endEquity,
    pnl,
    returnPct,
    guessHits: guesses.hits,
    guessTotal: guesses.total,
    hitRate: guesses.hitRate,
    discipline,
    score: Math.max(0, Math.min(100, score)),
    grade: gradeFor(Math.max(0, Math.min(100, score))),
    rank,
    board: args.board,
    source: args.day.source,
    forcedClose: args.forcedClose,
  };
}
