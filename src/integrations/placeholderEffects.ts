import type { CandleEffectHook } from "./contracts";

/** No-op hook. Candlestick FX can replace this without touching the loop. */
export function createPlaceholderEffects(): CandleEffectHook {
  return {
    onCandle() {
      // Intentionally empty: readable candles first, effects later.
    },
    clear() {},
  };
}
