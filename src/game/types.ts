export type Candle = {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  tradeCount?: number;
  bid?: number;
  ask?: number;
  bidSize?: number;
  askSize?: number;
  /** Finer bars that form this candle, in time order. Used to grow the live candle. */
  parts?: Candle[];
};

export type Segment = {
  id: string;
  candles: Candle[];
};

export type TradingDay = {
  id: string;
  symbol: string;
  companyName?: string;
  sessionDate?: string;
  label: string;
  source: "historical" | "placeholder";
  segments: Segment[];
  /** Previous trading day's bars for the same instrument. Used as indicator history, not played. */
  priorCandles?: Candle[];
  priorSessionDate?: string;
};

export type Phase =
  | "lobby"
  | "playback"
  | "reveal"
  | "decision"
  | "day_end"
  | "settlement"
  | "ranking"
  | "thought"
  | "result";

export type Guess = "up" | "flat" | "down";

export type ForecastLine = {
  guess: Guess;
  startPrice: number;
  bars: number;
  startIndex: number;
};

export type Action = "wait" | "buy" | "sell";

export type CameraCue =
  | "follow"
  | "zoom_in"
  | "zoom_out"
  | "shake"
  | "day_close";

export type KeyMomentKind = "breakout" | "fakeout" | "reversal" | "stall";

export type DialogueEvent =
  | "name_group"
  | "join"
  | "day_start"
  | "segment_play"
  | "key_candle"
  | "breakout"
  | "fakeout"
  | "reversal"
  | "stall"
  | "reveal"
  | "player_guess"
  | "player_wait"
  | "player_buy"
  | "player_sell"
  | "player_profit"
  | "player_loss"
  | "hesitation"
  | "npc_trade"
  | "day_end"
  | "result"
  | "order"
  | "settlement_report"
  | "settlement_banter"
  | "inner_thought";

export type DialogueSituation =
  | "name_group"
  | "join"
  | "session_start"
  | "trend"
  | "breakout"
  | "fakeout"
  | "reversal"
  | "stall"
  | "hesitation"
  | "buy"
  | "sell"
  | "profit"
  | "loss"
  | "end_of_day"
  | "reply"
  | "player"
  | "orders"
  | "settlement_report"
  | "settlement_banter"
  | "inner_thought";

export type DialogueContext = {
  event: DialogueEvent;
  phase: Phase;
  segmentIndex: number;
  lastPrice: number;
  changePct: number;
  position: number;
  equity: number;
  playerName: string;
  groupName: string;
  realizedDelta?: number;
};

export type DialogueLine = {
  speakerId: string;
  speakerName: string;
  text: string;
  lineId?: string;
  tags?: string[];
};

export type Fill = {
  segmentIndex: number;
  side: "buy" | "sell";
  shares: number;
  price: number;
  fee: number;
  tax: number;
  reason: "player" | "forced_close" | "npc";
};

export type DecisionRecord = {
  segmentIndex: number;
  guess: Guess;
  action: Action;
  applied: Action;
  price: number;
  note?: string;
};

export type GuessResult = {
  guess: Guess;
  actual: Guess;
  hit: boolean;
  segmentIndex: number;
};

export type InvestStyle =
  | "momentum"
  | "risk"
  | "apprentice"
  | "wait"
  | "data"
  | "contrarian"
  | "luck"
  | "host";

export type MemberCall = {
  memberId: string;
  name: string;
  style: InvestStyle;
  styleLabel: string;
  call: Action;
};

export type GroupMember = {
  id: string;
  name: string;
  role: string;
  style: InvestStyle;
  styleLabel: string;
  cash: number;
  position: number;
  avgPrice: number;
  realized: number;
  lastCall: Action | null;
};

export type SessionSnapshot = {
  phase: Phase;
  named: boolean;
  joined: boolean;
  groupId: string;
  groupName: string;
  day: TradingDay | null;
  segmentIndex: number;
  revealed: Candle[];
  priorCandles: Candle[];
  indicatorCandles: Candle[];
  playingCandle: Candle | null;
  sessionClock: string | null;
  remainingToSettle: string | null;
  cash: number;
  position: number;
  avgPrice: number;
  realized: number;
  feesPaid: number;
  lastPrice: number;
  equity: number;
  unrealized: number;
  pendingGuess: Guess | null;
  forecast: ForecastLine | null;
  guessResult: GuessResult | null;
  playbackSpeed: number;
  decisions: DecisionRecord[];
  fills: Fill[];
  members: GroupMember[];
  calls: MemberCall[];
  comments: DialogueLine[];
  cameraCue: CameraCue;
  shakeIntensity: number;
  reaction: KeyMomentBeat | null;
  moments: KeyMomentKind[];
  result: DayResult | null;
  settlementLines: DialogueLine[];
  innerThought: string | null;
  notice: string | null;
};

export type SettlementReport = {
  id: string;
  name: string;
  pnl: number;
};

export type KeyMomentBeat = {
  kind: KeyMomentKind;
  label: string;
  reaction: string;
  groupName: string;
  lines: DialogueLine[];
};

export type DayResult = {
  startCash: number;
  endEquity: number;
  pnl: number;
  returnPct: number;
  guessHits: number;
  guessTotal: number;
  hitRate: number;
  discipline: number;
  score: number;
  grade: "S" | "A" | "B" | "C" | "D";
  rank: number;
  board: { id: string; name: string; returnPct: number; pnl: number }[];
  source: TradingDay["source"];
  forcedClose: boolean;
};

export const START_CASH = 100_000;
export const LOT_SIZE = 10;
export const SHARE_STEP = 1;
/** Full position uses most of $100,000 at typical prices of the played symbols. */
export const MAX_SHARES = 800;
export const MAX_LOTS = MAX_SHARES / LOT_SIZE;
/** Close a full position and reverse into the opposite full position. */
export const MAX_ORDER_SHARES = MAX_SHARES * 2;
export const FEE_PER_SHARE = 0.005;
export const FEE_MIN = 1;
export const TAX_RATE = 0;
/** Quoted spread wider than this fraction of last uses last ± fallback slippage. */
export const MAX_SPREAD_RATIO = 0.001;
export const FALLBACK_SLIPPAGE = 0.01;
export const PLAYBACK_SPEEDS = [1, 4] as const;
export const FLAT_BAND = 0.0025;
export const KEY_CANDLE_PCT = 0.008;
export const SHORT_MARGIN = 0.9;
