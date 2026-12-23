import {
  FALLBACK_SLIPPAGE,
  FEE_MIN,
  FEE_PER_SHARE,
  FLAT_BAND,
  KEY_CANDLE_PCT,
  LOT_SIZE,
  MAX_ORDER_SHARES,
  MAX_SHARES,
  MAX_SPREAD_RATIO,
  SHORT_MARGIN,
  TAX_RATE,
  type Action,
  type Candle,
  type Fill,
  type Guess,
} from "./types";

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function feeOn(shares: number): number {
  const qty = Math.abs(shares);
  if (qty <= 0) return 0;
  return Math.max(FEE_MIN, roundMoney(qty * FEE_PER_SHARE));
}

export function quoteIsUsable(candle: Candle | undefined): boolean {
  if (!candle) return false;
  const bid = candle.bid;
  const ask = candle.ask;
  if (bid == null || ask == null || !(bid > 0) || !(ask > 0)) return false;
  if (bid > ask) return false;
  const last = candle.c;
  if (!(last > 0)) return false;
  return (ask - bid) / last <= MAX_SPREAD_RATIO;
}

export function quotePrice(candle: Candle | undefined, side: "buy" | "sell"): number {
  if (!candle) return 0;
  if (quoteIsUsable(candle)) {
    return side === "buy" ? candle.ask! : candle.bid!;
  }
  const last = candle.c;
  if (!(last > 0)) return 0;
  return side === "buy" ? last + FALLBACK_SLIPPAGE : last - FALLBACK_SLIPPAGE;
}

export function lastCandleOf(candles: Candle[]): Candle | undefined {
  return candles.length ? candles[candles.length - 1] : undefined;
}

export function taxOnSell(notional: number): number {
  return roundMoney(Math.abs(notional) * TAX_RATE);
}

export function lastPriceOf(candles: Candle[]): number {
  return candles.length ? candles[candles.length - 1].c : 0;
}

export function segmentStats(candles: Candle[]) {
  if (!candles.length) {
    return { o: 0, h: 0, l: 0, c: 0, v: 0, change: 0, changePct: 0 };
  }
  const o = candles[0].o;
  const c = candles[candles.length - 1].c;
  const h = Math.max(...candles.map((k) => k.h));
  const l = Math.min(...candles.map((k) => k.l));
  const v = candles.reduce((sum, k) => sum + k.v, 0);
  const change = c - o;
  const changePct = o === 0 ? 0 : change / o;
  return { o, h, l, c, v, change, changePct };
}

export function candleChangePct(candle: Candle): number {
  return candle.o === 0 ? 0 : (candle.c - candle.o) / candle.o;
}

export function isKeyCandle(candle: Candle): boolean {
  const body = Math.abs(candleChangePct(candle));
  const range = candle.o === 0 ? 0 : (candle.h - candle.l) / candle.o;
  return body >= KEY_CANDLE_PCT || range >= KEY_CANDLE_PCT * 1.5;
}

export function forecastPath(guess: Guess, startPrice: number, bars: number): number[] {
  const count = Math.max(1, bars);
  const drift = guess === "up" ? 0.012 : guess === "down" ? -0.012 : 0;
  return Array.from({ length: count }, (_, index) => {
    const t = (index + 1) / count;
    const wave =
      guess === "flat"
        ? Math.sin(t * Math.PI * 2) * startPrice * 0.0018
        : Math.sin(t * Math.PI) * startPrice * 0.0022;
    return startPrice * (1 + drift * t) + wave;
  });
}

export function classifyMove(from: number, to: number, band = FLAT_BAND): Guess {
  if (from === 0) return "flat";
  const pct = (to - from) / from;
  if (Math.abs(pct) <= band) return "flat";
  return pct > 0 ? "up" : "down";
}

export function markEquity(
  cash: number,
  position: number,
  lastPrice: number,
): number {
  return roundMoney(cash + position * lastPrice);
}

export function unrealizedPnl(
  position: number,
  avgPrice: number,
  lastPrice: number,
): number {
  if (position === 0) return 0;
  return roundMoney((lastPrice - avgPrice) * position);
}

export type Book = {
  cash: number;
  position: number;
  avgPrice: number;
  realized: number;
  feesPaid: number;
};

export type ApplyResult = {
  book: Book;
  applied: Action;
  fill: Fill | null;
  note?: string;
};

function buyShares(
  book: Book,
  shares: number,
  price: number,
  segmentIndex: number,
  reason: Fill["reason"],
): ApplyResult | { error: string } {
  const notional = shares * price;
  const fee = feeOn(shares);
  if (book.cash < notional + fee) {
    return { error: "現金不足，這次改為等待。" };
  }
  const next: Book = { ...book };
  next.cash = roundMoney(next.cash - notional - fee);
  next.feesPaid = roundMoney(next.feesPaid + fee);
  if (next.position >= 0) {
    const totalShares = next.position + shares;
    next.avgPrice =
      totalShares === 0
        ? 0
        : (next.avgPrice * next.position + price * shares) / totalShares;
    next.position = totalShares;
  } else {
    const cover = Math.min(shares, -next.position);
    next.realized = roundMoney(
      next.realized + (next.avgPrice - price) * cover - fee,
    );
    next.position += cover;
    const leftover = shares - cover;
    if (next.position === 0) next.avgPrice = 0;
    if (leftover > 0) {
      next.avgPrice = price;
      next.position = leftover;
    }
  }
  return {
    book: next,
    applied: "buy",
    fill: {
      segmentIndex,
      side: "buy",
      shares,
      price,
      fee,
      tax: 0,
      reason,
    },
  };
}

function sellShares(
  book: Book,
  shares: number,
  price: number,
  segmentIndex: number,
  reason: Fill["reason"],
  cashForMargin: number,
): ApplyResult | { error: string } {
  const notional = shares * price;
  const fee = feeOn(shares);
  const tax = taxOnSell(notional);
  const next: Book = { ...book };

  if (next.position > 0) {
    const close = Math.min(shares, next.position);
    const leftover = shares - close;
    if (leftover > 0) {
      const cashAfterClose = next.cash + close * price - fee - tax;
      if (cashAfterClose < leftover * price * SHORT_MARGIN) {
        return { error: "保證金不足，這次改為等待。" };
      }
    }
    next.cash = roundMoney(next.cash + notional - fee - tax);
    next.feesPaid = roundMoney(next.feesPaid + fee + tax);
    next.realized = roundMoney(
      next.realized + (price - next.avgPrice) * close - fee - tax,
    );
    next.position -= close;
    if (next.position === 0) next.avgPrice = 0;
    if (leftover > 0) {
      next.avgPrice = price;
      next.position = -leftover;
    }
    return {
      book: next,
      applied: "sell",
      fill: {
        segmentIndex,
        side: "sell",
        shares,
        price,
        fee,
        tax,
        reason,
      },
    };
  }

  const marginNeed = notional * SHORT_MARGIN + fee + tax;
  if (cashForMargin < marginNeed) {
    return { error: "保證金不足，這次改為等待。" };
  }
  next.cash = roundMoney(next.cash + notional - fee - tax);
  next.feesPaid = roundMoney(next.feesPaid + fee + tax);
  if (next.position <= 0) {
    const shortShares = -next.position + shares;
    next.avgPrice =
      shortShares === 0
        ? 0
        : (next.avgPrice * -next.position + price * shares) / shortShares;
    next.position -= shares;
  }
  return {
    book: next,
    applied: "sell",
    fill: {
      segmentIndex,
      side: "sell",
      shares,
      price,
      fee,
      tax,
      reason,
    },
  };
}

export function clampShares(shares: number): number {
  if (!Number.isFinite(shares)) return LOT_SIZE;
  return Math.max(1, Math.min(MAX_ORDER_SHARES, Math.round(shares)));
}

export function maxOrderShares(position: number, maxShares = MAX_SHARES): number {
  const cap = Math.max(1, Math.round(maxShares));
  return cap + Math.abs(Math.round(position));
}

export function maxBuyShares(
  cash: number,
  position: number,
  buyPrice: number,
  maxShares = MAX_SHARES,
): number {
  return maxFillableShares(cash, position, "buy", buyPrice, maxShares);
}

export function maxSellShares(
  cash: number,
  position: number,
  sellPrice: number,
  maxShares = MAX_SHARES,
): number {
  return maxFillableShares(cash, position, "sell", sellPrice, maxShares);
}

/** Larger of buy max and sell max, so 最大 can reach a reverse. */
export function maxAffordableShares(
  cash: number,
  position: number,
  buyPrice: number,
  sellPrice: number,
  maxShares = MAX_SHARES,
): number {
  return Math.max(
    1,
    maxBuyShares(cash, position, buyPrice, maxShares),
    maxSellShares(cash, position, sellPrice, maxShares),
  );
}

function maxFillableShares(
  cash: number,
  position: number,
  action: "buy" | "sell",
  price: number,
  maxShares: number,
): number {
  const cap = Math.max(1, Math.round(maxShares));
  const orderCap = Math.min(MAX_ORDER_SHARES, maxOrderShares(position, cap));
  let best = 0;
  for (let qty = 1; qty <= orderCap; qty += 1) {
    if (canFill(cash, position, action, qty, price, cap)) best = qty;
  }
  return best;
}

export function canFill(
  cash: number,
  position: number,
  action: "buy" | "sell",
  qty: number,
  price: number,
  cap = MAX_SHARES,
): boolean {
  if (price <= 0 || wouldExceedPositionLimit(position, action, qty, cap)) return false;
  const fee = feeOn(qty);
  if (action === "buy") {
    return cash >= qty * price + fee;
  }
  if (position > 0) {
    const leftover = Math.max(0, qty - position);
    if (leftover === 0) return true;
    const tax = taxOnSell(qty * price);
    const cashAfterClose = cash + position * price - fee - tax;
    return cashAfterClose >= leftover * price * SHORT_MARGIN;
  }
  return cash >= qty * price * SHORT_MARGIN + fee;
}

export function reverseOrderNote(
  position: number,
  action: Action,
  shares: number,
): string | null {
  if (action === "wait") return null;
  const qty = clampShares(shares);
  if (action === "sell" && position > 0 && qty > position) {
    return `平多 ${position} 股，反手做空 ${qty - position} 股`;
  }
  if (action === "buy" && position < 0 && qty > -position) {
    return `回補 ${-position} 股，反手做多 ${qty + position} 股`;
  }
  return null;
}

export const POSITION_LIMIT_NOTE = "已達持倉上限。";

export function wouldExceedPositionLimit(
  position: number,
  action: Action,
  shares: number,
  maxShares = MAX_SHARES,
): boolean {
  if (action === "wait") return false;
  const qty = clampShares(shares);
  const cap = Math.max(1, Math.round(maxShares));
  if (action === "buy") {
    if (position < 0) {
      const leftover = Math.max(0, qty + position);
      return leftover > cap;
    }
    return position + qty > cap;
  }
  if (position > 0) {
    const leftover = Math.max(0, qty - position);
    return leftover > cap;
  }
  return -position + qty > cap;
}

export function applyAction(
  book: Book,
  action: Action,
  price: number,
  segmentIndex: number,
  maxLots: number,
  shares = LOT_SIZE,
): ApplyResult {
  if (action === "wait" || price <= 0) {
    return { book: { ...book }, applied: "wait", fill: null };
  }

  const qty = clampShares(shares);
  const maxShares = Math.max(LOT_SIZE, Math.round(maxLots * LOT_SIZE));

  if (wouldExceedPositionLimit(book.position, action, qty, maxShares)) {
    return {
      book: { ...book },
      applied: "wait",
      fill: null,
      note: "已達持倉上限，這次改為等待。",
    };
  }

  if (action === "buy") {
    const result = buyShares(book, qty, price, segmentIndex, "player");
    if ("error" in result) {
      return {
        book: { ...book },
        applied: "wait",
        fill: null,
        note: result.error,
      };
    }
    return result;
  }

  const result = sellShares(
    book,
    qty,
    price,
    segmentIndex,
    "player",
    book.cash,
  );
  if ("error" in result) {
    return {
      book: { ...book },
      applied: "wait",
      fill: null,
      note: result.error,
    };
  }
  return result;
}

export function forceClose(
  book: Book,
  price: number,
  segmentIndex: number,
): { book: Book; fills: Fill[] } {
  const fills: Fill[] = [];
  const next = { ...book };
  if (next.position > 0) {
    const shares = next.position;
    const notional = shares * price;
    const fee = feeOn(shares);
    const tax = taxOnSell(notional);
    next.cash = roundMoney(next.cash + notional - fee - tax);
    next.feesPaid = roundMoney(next.feesPaid + fee + tax);
    next.realized = roundMoney(
      next.realized + (price - next.avgPrice) * shares - fee - tax,
    );
    fills.push({
      segmentIndex,
      side: "sell",
      shares,
      price,
      fee,
      tax,
      reason: "forced_close",
    });
  } else if (next.position < 0) {
    const shares = -next.position;
    const notional = shares * price;
    const fee = feeOn(shares);
    if (next.cash < notional + fee) {
      next.cash = 0;
    } else {
      next.cash = roundMoney(next.cash - notional - fee);
    }
    next.feesPaid = roundMoney(next.feesPaid + fee);
    next.realized = roundMoney(
      next.realized + (next.avgPrice - price) * shares - fee,
    );
    fills.push({
      segmentIndex,
      side: "buy",
      shares,
      price,
      fee,
      tax: 0,
      reason: "forced_close",
    });
  }
  next.avgPrice = 0;
  next.position = 0;
  return { book: next, fills };
}
