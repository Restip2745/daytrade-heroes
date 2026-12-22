import { describe, expect, it } from "vitest";
import {
  CHART_SERIES,
  TOGGLE_ORDER,
  seriesForToggle,
  visibleSeries,
} from "../src/ui/chartSeries";

describe("chart series legend", () => {
  it("gives every line a unique name and color", () => {
    const names = CHART_SERIES.map((series) => series.name);
    const colors = CHART_SERIES.map((series) => series.color.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(colors).size).toBe(colors.length);
  });

  it("lists every toggle series and hides them when the toggle is off", () => {
    const overlays = { ma: true, levels: true, vwap: true, volume: true };
    const indicators = { kd: true, rsi: true, macd: true };
    expect(visibleSeries(overlays, indicators).map((series) => series.name)).toEqual(
      CHART_SERIES.map((series) => series.name),
    );
    expect(
      visibleSeries(
        { ma: false, levels: false, vwap: false, volume: false },
        { kd: false, rsi: false, macd: false },
      ),
    ).toEqual([]);
    expect(seriesForToggle({ kind: "overlay", key: "ma" }).map((series) => series.name)).toEqual([
      "MA5",
      "MA10",
      "MA20",
    ]);
    expect(seriesForToggle({ kind: "indicator", key: "kd" }).map((series) => series.name)).toEqual([
      "KD K",
      "KD D",
    ]);
    expect(TOGGLE_ORDER).toHaveLength(7);
  });
});
