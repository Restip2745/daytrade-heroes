import {
  FEE_MIN,
  FEE_PER_SHARE,
  FLAT_BAND,
  KEY_CANDLE_PCT,
  LOT_SIZE,
  MAX_SHARES,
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

export function quotePrice(candle: Candle | undefined, side: "buy" | "sell"): number {
  if (!candle) return 0;
  if (side === "buy" && candle.ask != null && candle.ask > 0) return candle.ask;
  if (side === "sell" && candle.bid != null && candle.bid > 0) return candle.bid;
  return candle.c;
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
    const closeNotional = close * price;
    const closeFee = feeOn(close);
    const closeTax = taxOnSell(closeNotional);
    next.cash = roundMoney(next.cash + closeNotional - closeFee - closeTax);
    next.feesPaid = roundMoney(next.feesPaid + closeFee + closeTax);
    next.realized = roundMoney(
      next.realized + (price - next.avgPrice) * close - closeFee - closeTax,
    );
    next.position -= close;
    if (next.position === 0) next.avgPrice = 0;
    return {
      book: next,
      applied: "sell",
      fill: {
        segmentIndex,
        side: "sell",
        shares: close,
        price,
        fee: closeFee,
        tax: closeTax,
        reason,
      },
    };
  }

  const marginNeed = notional * 0.9 + fee + tax;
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
  return Math.max(1, Math.min(MAX_SHARES, Math.round(shares)));
}

export function maxAffordableShares(
  cash: number,
  position: number,
  buyPrice: number,
  sellPrice: number,
  maxShares = MAX_SHARES,
): number {
  const cap = Math.max(1, Math.round(maxShares));
  const side = position < 0 ? "sell" : "buy";
  const price = side === "buy" ? buyPrice : sellPrice;
  let best = 1;
  for (let qty = 1; qty <= cap; qty += 1) {
    if (canFill(cash, position, side, qty, price, cap)) best = qty;
  }
  return best;
}

function canFill(
  cash: number,
  position: number,
  action: "buy" | "sell",
  qty: number,
  price: number,
  cap: number,
): boolean {
  if (price <= 0 || wouldExceedPositionLimit(position, action, qty, cap)) return false;
  const fee = feeOn(qty);
  if (action === "buy") {
    if (position < 0) return true;
    return cash >= qty * price + fee;
  }
  if (position > 0) return true;
  return cash >= qty * price * 0.9 + fee;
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
  const cap = Math.max(LOT_SIZE, Math.round(maxShares));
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

  if (action === "buy") {
    if (book.position > 0 && book.position + qty > maxShares) {
      return {
        book: { ...book },
        applied: "wait",
        fill: null,
        note: "已達持倉上限，這次改為等待。",
      };
    }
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

  if (book.position < 0 && -book.position + qty > maxShares) {
    return {
      book: { ...book },
      applied: "wait",
      fill: null,
      note: "已達持倉上限，這次改為等待。",
    };
  }
  const sellQty = book.position > 0 ? Math.min(qty, book.position) : qty;
  const result = sellShares(
    book,
    sellQty,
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
