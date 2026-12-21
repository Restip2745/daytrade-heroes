import type {
  Candle,
  DialogueContext,
  DialogueLine,
  KeyMomentKind,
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
  isActive?(now?: number): boolean;
};

export type ArtHook = {
  portraitFor(memberId: string): { label: string; hue: number };
  imageFor?(memberId: string): string | null;
  actionImageFor?(memberId: string, kind: KeyMomentKind): string | null;
};

export type GameHooks = {
  catalog: DayCatalog;
  dialogue: DialogueHook;
  effects: CandleEffectHook;
  art: ArtHook;
};
