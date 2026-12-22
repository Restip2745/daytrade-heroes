import type { IndicatorFlags } from "./indicatorPane";

export type OverlayFlags = {
  ma: boolean;
  levels: boolean;
  vwap: boolean;
  volume: boolean;
};

export type SeriesToggle =
  | { kind: "overlay"; key: keyof OverlayFlags }
  | { kind: "indicator"; key: keyof IndicatorFlags };

export type ChartSeries = {
  id: string;
  name: string;
  color: string;
  hex: number;
  toggle: SeriesToggle;
};

export const CHART_SERIES: ChartSeries[] = [
  { id: "ma5", name: "MA5", color: "#ff9f1c", hex: 0xff9f1c, toggle: { kind: "overlay", key: "ma" } },
  { id: "ma10", name: "MA10", color: "#4cc9f0", hex: 0x4cc9f0, toggle: { kind: "overlay", key: "ma" } },
  { id: "ma20", name: "MA20", color: "#ff4d9a", hex: 0xff4d9a, toggle: { kind: "overlay", key: "ma" } },
  { id: "priorHigh", name: "昨高", color: "#e9c46a", hex: 0xe9c46a, toggle: { kind: "overlay", key: "levels" } },
  { id: "priorLow", name: "昨低", color: "#8ac926", hex: 0x8ac926, toggle: { kind: "overlay", key: "levels" } },
  { id: "priorClose", name: "昨收", color: "#c77dff", hex: 0xc77dff, toggle: { kind: "overlay", key: "levels" } },
  { id: "sessionHigh", name: "今高", color: "#80ed99", hex: 0x80ed99, toggle: { kind: "overlay", key: "levels" } },
  { id: "sessionLow", name: "今低", color: "#ff6b6b", hex: 0xff6b6b, toggle: { kind: "overlay", key: "levels" } },
  { id: "vwap", name: "VWAP", color: "#fff3b0", hex: 0xfff3b0, toggle: { kind: "overlay", key: "vwap" } },
  { id: "volume", name: "量", color: "#7bdff2", hex: 0x7bdff2, toggle: { kind: "overlay", key: "volume" } },
  { id: "kdK", name: "KD K", color: "#ff6b35", hex: 0xff6b35, toggle: { kind: "indicator", key: "kd" } },
  { id: "kdD", name: "KD D", color: "#2ec4b6", hex: 0x2ec4b6, toggle: { kind: "indicator", key: "kd" } },
  { id: "rsi", name: "RSI", color: "#9b5de5", hex: 0x9b5de5, toggle: { kind: "indicator", key: "rsi" } },
  { id: "macd", name: "MACD", color: "#00bbf9", hex: 0x00bbf9, toggle: { kind: "indicator", key: "macd" } },
  { id: "macdSignal", name: "MACD訊號", color: "#f4d35e", hex: 0xf4d35e, toggle: { kind: "indicator", key: "macd" } },
  { id: "macdHistUp", name: "MACD柱漲", color: "#06d6a0", hex: 0x06d6a0, toggle: { kind: "indicator", key: "macd" } },
  { id: "macdHistDown", name: "MACD柱跌", color: "#ef476f", hex: 0xef476f, toggle: { kind: "indicator", key: "macd" } },
];

export const SERIES = Object.fromEntries(CHART_SERIES.map((series) => [series.id, series])) as Record<
  (typeof CHART_SERIES)[number]["id"],
  ChartSeries
>;

export const TOGGLE_ORDER: SeriesToggle[] = [
  { kind: "overlay", key: "ma" },
  { kind: "overlay", key: "levels" },
  { kind: "overlay", key: "vwap" },
  { kind: "overlay", key: "volume" },
  { kind: "indicator", key: "kd" },
  { kind: "indicator", key: "rsi" },
  { kind: "indicator", key: "macd" },
];

export function seriesForToggle(toggle: SeriesToggle): ChartSeries[] {
  return CHART_SERIES.filter(
    (series) => series.toggle.kind === toggle.kind && series.toggle.key === toggle.key,
  );
}

export function toggleIsOn(
  toggle: SeriesToggle,
  overlays: OverlayFlags,
  indicators: IndicatorFlags,
): boolean {
  return toggle.kind === "overlay" ? overlays[toggle.key] : indicators[toggle.key];
}

export function visibleSeries(overlays: OverlayFlags, indicators: IndicatorFlags): ChartSeries[] {
  return CHART_SERIES.filter((series) => toggleIsOn(series.toggle, overlays, indicators));
}

export function toggleAttr(toggle: SeriesToggle): string {
  return toggle.kind === "overlay" ? `data-overlay="${toggle.key}"` : `data-indicator="${toggle.key}"`;
}
