export function money(n: number): string {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });
}

export function px(n: number): string {
  return n.toFixed(2);
}

export function moneyExact(n: number): string {
  return n.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function pct(n: number): string {
  const sign = n > 0 ? "+" : "";
  return `${sign}${(n * 100).toFixed(2)}%`;
}

/** Result percent keeps enough digits that a small dollar P&L cannot round to 0.00%. */
export function pctFromPnl(pnl: number, startCash: number): string {
  const ratio = startCash === 0 ? 0 : pnl / startCash;
  const value = ratio * 100;
  const sign = value > 0 ? "+" : "";
  const digits = Math.abs(value) > 0 && Math.abs(value) < 0.01 ? 3 : 2;
  return `${sign}${value.toFixed(digits)}%`;
}

export function signed(n: number): string {
  const sign = n > 0 ? "+" : "";
  return `${sign}${money(n)}`;
}

export function signedExact(n: number): string {
  const sign = n > 0 ? "+" : "";
  return `${sign}${moneyExact(n)}`;
}

/** Hide the real historical session date while keeping a date-shaped label. */
export function maskSessionDate(date: string | undefined): string | null {
  if (!date?.trim()) return null;
  return "20xx/xx/xx";
}

export function shares(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

export function quotePx(n: number | undefined): string {
  return n == null || !Number.isFinite(n) ? "—" : n.toFixed(2);
}

export function quoteSize(n: number | undefined): string {
  return n == null || !Number.isFinite(n) ? "—" : shares(n);
}

export function instrumentLabel(symbol: string, companyName?: string): string {
  const ticker = symbol.trim();
  const company = companyName?.trim();
  if (!ticker) return company ?? "";
  if (!company || company === ticker) return ticker;
  return `${ticker} · ${company}`;
}
