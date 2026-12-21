/** Phone-readable timing and analysis thresholds. Times are milliseconds. */
export const TIMING = {
  candleMs: 240,
  effectMs: 560,
  beatInMs: 300,
  beatHoldMs: 520,
  beatOutMs: 280,
  minBeatGapMs: 1000,
  settleMs: 180,
  dialogueMs: 3200,
};

export const ANALYSIS = {
  atrPeriod: 8,
  swingRadius: 1,
  clusterAtr: 0.38,
  breakBufferAtr: 0.18,
  stallBars: 4,
  stallLookback: 8,
  stallRangeRatio: 0.55,
  stallBodyAtr: 0.42,
  strongBodyAtr: 0.85,
  flameBodyAtr: 0.55,
};

export const CAMERA = {
  restZoom: 1,
  zoomIn: 1.38,
  zoomOut: 0.84,
  shakePx: 6,
  shakeMs: 240,
  livePulse: 0.03,
};

export const COLORS = {
  bg: "#120e1a",
  panel: "#1c1628",
  grid: "rgba(232, 214, 184, 0.08)",
  axis: "rgba(232, 214, 184, 0.45)",
  text: "#f4ead8",
  muted: "#b7a894",
  gold: "#e8b86d",
  up: "#e23b3b",
  down: "#1faa59",
  doji: "#c9bba6",
  support: "rgba(80, 196, 168, 0.85)",
  resistance: "rgba(232, 120, 96, 0.9)",
  flameCore: "#ffe08a",
  flameMid: "#ff8a2a",
  flameEdge: "#ff3b1f",
  ink: "#3ec6d8",
  inkDeep: "#1a6f86",
  frost: "#d7f4ff",
};
