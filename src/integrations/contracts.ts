import type {
  Candle,
  DialogueContext,
  DialogueLine,
  TradingDay,
} from "../game/types";

export type DayCatalog = {
  listDays(): Promise<TradingDay[]> | TradingDay[];
};

export type DialogueHook = {
  linesFor(context: DialogueContext): DialogueLine[];
};

export type CandleEffectPayload = {
  candle: Candle;
  direction: "up" | "down" | "flat";
  intensity: number;
  isKey: boolean;
};

export type CandleEffectHook = {
  onCandle(payload: CandleEffectPayload): void;
  clear?(): void;
};

export type ArtHook = {
  portraitFor(memberId: string): { label: string; hue: number };
};

export type GameHooks = {
  catalog: DayCatalog;
  dialogue: DialogueHook;
  effects: CandleEffectHook;
  art: ArtHook;
};
