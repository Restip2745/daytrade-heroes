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

export function pct(n: number): string {
  const sign = n > 0 ? "+" : "";
  return `${sign}${(n * 100).toFixed(2)}%`;
}

export function signed(n: number): string {
  const sign = n > 0 ? "+" : "";
  return `${sign}${money(n)}`;
}
