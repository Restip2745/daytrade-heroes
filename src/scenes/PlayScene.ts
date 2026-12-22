import Phaser from "phaser";
import type { CandleEffectHook } from "../integrations/contracts";
import type { CandleEffectLayout, PresentationEffects } from "../integrations/candleEffects";
import { candleChangePct, forecastPath, isKeyCandle } from "../game/market";
import { kd, macd, rsi } from "../game/indicators";
import { movingAverages, vwapSeries, chartLevels, levelPrices, type ChartLevels } from "../game/levels";
import type { CameraCue, Candle, ForecastLine, SessionSnapshot } from "../game/types";
import type { IndicatorFlags } from "../ui/indicatorPane";
import { SERIES, type OverlayFlags } from "../ui/chartSeries";
import { px } from "../ui/format";
import { placeLevelLabels } from "../game/levelLabels";

export type { OverlayFlags };

const UP = 0x2fbf71;
const DOWN = 0xe24b4b;
const FLAT = 0xd7c7a3;
const MIN_VISIBLE = 8;
const MAX_VISIBLE = 90;
const DEFAULT_VISIBLE = 28;

export type ChartView = {
  start: number;
  count: number;
  followLatest: boolean;
};

export class PlayScene extends Phaser.Scene {
  private gfx!: Phaser.GameObjects.Graphics;
  private candles: Candle[] = [];
  private priorCount = 0;
  private cue: CameraCue = "follow";
  private shakeIntensity = 0;
  private effects: CandleEffectHook | null = null;
  private fxCanvas: HTMLCanvasElement | null = null;
  private lastDrawn = 0;
  private pending: SessionSnapshot | null = null;
  private highlightLatest = false;
  private highlightStarted = 0;
  private forecast: ForecastLine | null = null;
  private overlays: OverlayFlags = { ma: true, levels: true, vwap: true, volume: true };
  private indicators: IndicatorFlags = { kd: false, rsi: false, macd: false };
  private levels: ChartLevels = { prior: null, session: null };
  private viewCount = DEFAULT_VISIBLE;
  private viewStart = 0;
  private followLatest = true;
  private dragX: number | null = null;
  private pinchDist: number | null = null;
  private pointerDown: { x: number; y: number } | null = null;
  private dragged = false;
  private selectedIndex: number | null = null;
  private onSelect: ((index: number | null) => void) | null = null;
  private levelLabelTexts: Phaser.GameObjects.Text[] = [];
  private visibleLevelLabels: Array<{ name: string; price: number; text: string; color: string }> = [];

  constructor() {
    super("play");
  }

  setHooks(effects: CandleEffectHook): void {
    this.effects = effects;
  }

  setFxCanvas(canvas: HTMLCanvasElement): void {
    this.fxCanvas = canvas;
  }

  setOverlays(flags: OverlayFlags): void {
    this.overlays = { ...flags };
    this.redraw();
  }

  setIndicators(flags: IndicatorFlags): void {
    this.indicators = { ...flags };
    this.redraw();
  }

  setOnSelect(handler: ((index: number | null) => void) | null): void {
    this.onSelect = handler;
  }

  selectedCandleIndex(): number | null {
    return this.selectedIndex;
  }

  chartLevelLabels(): Array<{ name: string; price: number; text: string; color: string }> {
    return this.visibleLevelLabels.map((label) => ({ ...label }));
  }

  chartView(): ChartView {
    return { start: this.viewStart, count: this.viewCount, followLatest: this.followLatest };
  }

  zoomBy(delta: number): void {
    this.setVisibleCount(this.viewCount + delta);
  }

  create(): void {
    this.gfx = this.add.graphics();
    this.levelLabelTexts = [];
    this.cameras.main.setBackgroundColor("#140c22");
    this.scale.on("resize", (gameSize: { width: number; height: number }) => {
      if (gameSize.width < 2 || gameSize.height < 2) return;
      this.redraw();
    });
    this.bindChartInput();
    if (this.pending) this.applySnapshot(this.pending);
    this.relayout();
  }

  update(): void {
    if (this.highlightLatest || this.effects?.isActive?.()) this.redraw();
    this.drawEffects();
  }

  candleEffectLayout(): CandleEffectLayout | null {
    const live = this.highlightLatest ? this.liveCandleDraw() : null;
    if (live) {
      return {
        x: live.x,
        wickTop: live.mid - live.half,
        bodyTop: live.bodyMid - live.bodyH / 2,
        bodyBottom: live.bodyMid + live.bodyH / 2,
        bodyWidth: live.bodyW,
      };
    }
    const layout = this.plotLayout();
    const candle = this.candles[this.candles.length - 1];
    if (!layout || !candle) return null;
    const index = this.candles.length - 1 - layout.start;
    if (index < 0 || index >= layout.count) return null;
    const x = layout.left + layout.slot * index + layout.slot / 2;
    const yO = layout.yOf(candle.o);
    const yC = layout.yOf(candle.c);
    return {
      x,
      wickTop: layout.yOf(candle.h),
      bodyTop: Math.min(yO, yC),
      bodyBottom: Math.max(yO, yC),
      bodyWidth: layout.bodyW,
    };
  }

  private drawEffects(): void {
    const canvas = this.fxCanvas;
    const effects = this.effects as PresentationEffects | null;
    if (!canvas || !effects?.draw) return;
    const width = this.scale?.width || canvas.clientWidth || 360;
    const height = this.scale?.height || canvas.clientHeight || 220;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    const layout = this.candleEffectLayout();
    if (!layout) return;
    effects.draw(ctx, layout, performance.now());
  }

  relayout(): void {
    const canvas = this.game?.canvas;
    const parent = canvas?.parentElement;
    if (!parent || !this.scale) return;
    const width = parent.clientWidth;
    const height = parent.clientHeight;
    if (width < 2 || height < 2) return;
    this.scale.resize(width, height);
    this.redraw();
  }

  latestCandleFrame(): { x: number; y: number; width: number; height: number } | null {
    if (!this.candles.length || !this.scale) return null;
    const live = this.highlightLatest ? this.liveCandleDraw() : null;
    if (live) {
      const pad = 10;
      return {
        x: Math.max(0, live.x - live.bodyW / 2 - pad),
        y: Math.max(0, live.mid - live.half - pad),
        width: live.bodyW + pad * 2,
        height: Math.max(28, live.half * 2 + pad * 2),
      };
    }
    const layout = this.plotLayout();
    if (!layout) return null;
    const index = this.candles.length - 1;
    const candle = this.candles[index];
    if (!candle) return null;
    const local = index - layout.start;
    const x =
      local >= 0 && local < layout.count
        ? layout.left + layout.slot * local + layout.slot / 2
        : this.scale.width - 42;
    const yHigh = layout.yOf(candle.h);
    const yLow = layout.yOf(candle.l);
    const mid = (yHigh + yLow) / 2;
    const half = Math.abs(yLow - yHigh) / 2;
    const pad = 12;
    const world = {
      x: x - layout.bodyW / 2 - pad,
      y: mid - half - pad,
      width: layout.bodyW + pad * 2,
      height: Math.max(28, half * 2 + pad * 2),
    };
    const topLeft = this.worldToScreen(world.x, world.y);
    const bottomRight = this.worldToScreen(world.x + world.width, world.y + world.height);
    const leftPx = Math.max(0, Math.min(topLeft.x, bottomRight.x));
    const topPx = Math.max(0, Math.min(topLeft.y, bottomRight.y));
    const rightPx = Math.min(this.scale.width, Math.max(topLeft.x, bottomRight.x));
    const bottomPx = Math.min(this.scale.height, Math.max(topLeft.y, bottomRight.y));
    return {
      x: leftPx,
      y: topPx,
      width: Math.max(24, rightPx - leftPx),
      height: Math.max(28, bottomPx - topPx),
    };
  }

  private bindChartInput(): void {
    this.input.on("pointerdown", (pointer: Phaser.Input.Pointer) => {
      this.dragX = pointer.x;
      this.pointerDown = { x: pointer.x, y: pointer.y };
      this.dragged = false;
    });
    this.input.on("pointerup", (pointer: Phaser.Input.Pointer) => {
      this.finishPointer(pointer);
    });
    this.input.on("pointerupoutside", (pointer: Phaser.Input.Pointer) => {
      this.finishPointer(pointer);
    });
    this.input.on("pointermove", (pointer: Phaser.Input.Pointer) => {
      const first = this.input.pointer1;
      const second = this.input.pointer2;
      if (first?.isDown && second?.isDown) {
        const dist = Phaser.Math.Distance.Between(first.x, first.y, second.x, second.y);
        if (this.pinchDist != null) {
          const delta = this.pinchDist - dist;
          if (Math.abs(delta) > 6) {
            this.setVisibleCount(this.viewCount + (delta > 0 ? 2 : -2));
            this.pinchDist = dist;
            this.dragged = true;
          }
        } else {
          this.pinchDist = dist;
        }
        return;
      }
      if (!pointer.isDown || this.dragX == null) return;
      const layout = this.plotLayout();
      if (!layout) return;
      const dx = pointer.x - this.dragX;
      if (this.pointerDown && Math.hypot(pointer.x - this.pointerDown.x, pointer.y - this.pointerDown.y) > 8) {
        this.dragged = true;
      }
      if (Math.abs(dx) < layout.slot * 0.45) return;
      const shift = dx > 0 ? -1 : 1;
      this.panBy(shift);
      this.dragX = pointer.x;
    });
    this.input.on(
      "wheel",
      (
        _pointer: Phaser.Input.Pointer,
        _over: unknown,
        _dx: number,
        dy: number,
      ) => {
        this.setVisibleCount(this.viewCount + (dy > 0 ? 2 : -2));
      },
    );
  }

  private finishPointer(pointer: Phaser.Input.Pointer): void {
    const start = this.pointerDown;
    this.dragX = null;
    this.pinchDist = null;
    this.pointerDown = null;
    if (!start || this.dragged) {
      this.dragged = false;
      return;
    }
    this.dragged = false;
    const index = this.candleIndexAt(pointer.x);
    if (index == null) return;
    this.selectedIndex = index;
    this.onSelect?.(index);
    this.redraw();
  }

  candleIndexAt(x: number): number | null {
    const layout = this.plotLayout();
    if (!layout) return null;
    const local = Math.floor((x - layout.left) / layout.slot);
    if (local < 0 || local >= layout.count) return null;
    return layout.start + local;
  }

  private panBy(bars: number): void {
    const maxStart = Math.max(0, this.candles.length - this.viewCount);
    this.viewStart = Math.max(0, Math.min(maxStart, this.viewStart + bars));
    this.followLatest = this.viewStart >= maxStart;
    this.redraw();
  }

  private setVisibleCount(next: number): void {
    const maxCount = Math.max(MIN_VISIBLE, Math.min(MAX_VISIBLE, this.candles.length || DEFAULT_VISIBLE));
    this.viewCount = Math.max(MIN_VISIBLE, Math.min(maxCount, next));
    this.syncView();
    this.redraw();
  }

  private syncView(): void {
    const total = this.candles.length;
    const maxCount = Math.max(MIN_VISIBLE, Math.min(MAX_VISIBLE, total || DEFAULT_VISIBLE));
    this.viewCount = Math.max(MIN_VISIBLE, Math.min(maxCount, this.viewCount));
    const maxStart = Math.max(0, total - this.viewCount);
    if (this.followLatest) this.viewStart = maxStart;
    else this.viewStart = Math.max(0, Math.min(maxStart, this.viewStart));
  }

  private worldToScreen(x: number, y: number): { x: number; y: number } {
    const cam = this.cameras?.main;
    if (!cam) return { x, y };
    const view = cam.worldView;
    return {
      x: ((x - view.x) / view.width) * cam.width,
      y: ((y - view.y) / view.height) * cam.height,
    };
  }

  private plotLayout(): {
    left: number;
    slot: number;
    bodyW: number;
    start: number;
    count: number;
    priceBottom: number;
    yOf: (price: number) => number;
  } | null {
    if (!this.candles.length) return null;
    this.syncView();
    const { width, height } = this.scale;
    const start = this.viewStart;
    const count = Math.min(this.viewCount, this.candles.length - start);
    const visible = this.candles.slice(start, start + count);
    const highs = visible.map((c) => c.h);
    const lows = visible.map((c) => c.l);
    if (this.overlays.levels || this.overlays.vwap) {
      highs.push(...levelPrices(this.levels));
      lows.push(...levelPrices(this.levels));
    }
    if (this.forecast) {
      const path = forecastPath(this.forecast.guess, this.forecast.startPrice, this.forecast.bars);
      highs.push(this.forecast.startPrice, ...path);
      lows.push(this.forecast.startPrice, ...path);
    }
    const max = Math.max(...highs);
    const min = Math.min(...lows);
    const pad = Math.max(0.4, (max - min) * 0.12);
    const top = max + pad;
    const bottom = min - pad;
    const span = Math.max(0.01, top - bottom);
    const left = 28;
    const right = width - (this.highlightLatest ? 78 : 20);
    const plotW = right - left;
    const reserved = this.forecast
      ? Math.max(count, this.forecast.startIndex + this.forecast.bars - start)
      : count;
    const slots = Math.max(count, reserved, 6);
    const slot = plotW / slots;
    const bodyW = Math.min(22, Math.max(5, slot * 0.55));
    const paneH = this.oscillatorPaneHeight(height);
    const oscH = paneH * this.oscillatorCount();
    const volumeH = this.overlays.volume ? Math.max(16, Math.min(28, height * 0.14)) : 0;
    const priceBottom = Math.max(36, height - 8 - volumeH - oscH);
    const yOf = (price: number) => 12 + ((top - price) / span) * Math.max(16, priceBottom - 12);
    return { left, slot, bodyW, start, count, priceBottom, yOf };
  }

  applySnapshot(snapshot: SessionSnapshot): void {
    if (!this.gfx) {
      this.pending = snapshot;
      return;
    }
    this.pending = null;
    const prior = snapshot.priorCandles ?? [];
    const next = [...prior, ...snapshot.revealed];
    const grew = snapshot.revealed.length > this.lastDrawn;
    const highlight = Boolean(snapshot.reaction);
    const highlightEnded = this.highlightLatest && !highlight;
    this.priorCount = prior.length;
    this.candles = next;
    if (this.selectedIndex != null && this.selectedIndex >= next.length) {
      this.selectedIndex = next.length ? next.length - 1 : null;
    }
    this.levels = chartLevels(prior, snapshot.revealed);
    this.forecast = snapshot.forecast
      ? { ...snapshot.forecast, startIndex: snapshot.forecast.startIndex + prior.length }
      : null;
    this.cue = snapshot.cameraCue;
    this.shakeIntensity = snapshot.shakeIntensity;
    if (highlight && !this.highlightLatest) this.highlightStarted = performance.now();
    if (!highlight) this.highlightStarted = 0;
    this.highlightLatest = highlight;
    if (grew) {
      const candle = snapshot.revealed[snapshot.revealed.length - 1];
      if (candle) {
        const change = candleChangePct(candle);
        this.effects?.onCandle({
          candle,
          direction: change > 0 ? "up" : change < 0 ? "down" : "flat",
          intensity: Math.min(1, Math.abs(change) / 0.02),
          isKey: isKeyCandle(candle),
        });
      }
    }
    if (snapshot.revealed.length === 0) {
      this.effects?.clear?.();
      this.followLatest = true;
    }
    this.lastDrawn = snapshot.revealed.length;
    this.syncView();
    this.redraw();
    this.applyCamera();
    if (highlightEnded) {
      this.time.delayedCall(240, () => {
        if (!this.highlightLatest) this.redraw();
      });
    }
  }

  private liveScale(): number {
    if (!this.highlightLatest) return 1;
    const elapsed = Math.max(0, performance.now() - this.highlightStarted);
    const t = Math.min(1, Math.max(0, elapsed - 220) / 1000);
    const eased = 1 - (1 - t) * (1 - t);
    const zoom = 1 + 2.2 * eased;
    const pulse = 1 + Math.sin(performance.now() / 120) * 0.08;
    return zoom * pulse;
  }

  private liveCandleDraw(): {
    x: number;
    mid: number;
    half: number;
    bodyW: number;
    bodyH: number;
    bodyMid: number;
    color: number;
  } | null {
    const candle = this.candles[this.candles.length - 1];
    const layout = this.plotLayout();
    if (!candle || !layout) return null;
    const scale = this.liveScale();
    const yHigh = layout.yOf(candle.h);
    const yLow = layout.yOf(candle.l);
    const baseHalf = Math.max(14, Math.min(26, Math.abs(yLow - yHigh) / 2));
    const half = Math.min(112, baseHalf * scale);
    const yO = layout.yOf(candle.o);
    const yC = layout.yOf(candle.c);
    const up = candle.c >= candle.o;
    return {
      x: this.scale.width - 42,
      mid: 18 + half,
      half,
      bodyW: Math.min(34, 9 * scale),
      bodyH: Math.max(8, Math.min(22, Math.abs(yC - yO) * 0.55) * scale),
      bodyMid: 18 + half,
      color: candle.c === candle.o ? FLAT : up ? UP : DOWN,
    };
  }

  private applyCamera(): void {
    const cam = this.cameras.main;
    cam.centerOn(this.scale.width / 2, this.scale.height / 2);
    if (this.highlightLatest && this.cue === "shake") {
      cam.shake(180, Math.max(0.004, this.shakeIntensity));
    } else if (this.cue === "shake") {
      cam.shake(180, Math.max(0.004, this.shakeIntensity));
    }
    if (this.cue === "day_close") {
      cam.shake(240, 0.004);
    }
    cam.zoomTo(1, 180);
  }

  private drawForecast(
    left: number,
    slot: number,
    start: number,
    yOf: (price: number) => number,
  ): void {
    if (!this.forecast || !this.candles.length) return;
    const path = forecastPath(this.forecast.guess, this.forecast.startPrice, this.forecast.bars);
    const color =
      this.forecast.guess === "up" ? 0x7dcea0 : this.forecast.guess === "down" ? 0xf1948a : 0xe8c36a;
    const origin = Math.max(0, this.forecast.startIndex - 1);
    const startX = left + slot * (origin - start) + slot / 2;
    let prevX = startX;
    let prevY = yOf(this.forecast.startPrice);
    this.gfx.lineStyle(3, color, 0.95);
    path.forEach((price, index) => {
      const x = left + slot * (this.forecast!.startIndex + index - start) + slot / 2;
      const y = yOf(price);
      this.strokeDashed(prevX, prevY, x, y);
      this.gfx.fillStyle(color, 1);
      this.gfx.fillCircle(x, y, 3.5);
      prevX = x;
      prevY = y;
    });
  }

  private strokeDashed(x1: number, y1: number, x2: number, y2: number): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    const ux = dx / len;
    const uy = dy / len;
    const dash = 7;
    const gap = 4;
    let drawn = 0;
    while (drawn < len) {
      const from = drawn;
      const to = Math.min(len, drawn + dash);
      this.gfx.lineBetween(x1 + ux * from, y1 + uy * from, x1 + ux * to, y1 + uy * to);
      drawn += dash + gap;
    }
  }

  private drawHLine(
    price: number,
    yOf: (price: number) => number,
    width: number,
    color: number,
    label: string,
  ): void {
    const y = yOf(price);
    if (y < 10 || y > this.scale.height - 8) return;
    this.gfx.lineStyle(1, color, 0.85);
    this.gfx.lineBetween(8, y, width - 8, y);
    void label;
  }

  private levelLineItems(
    yOf: (price: number) => number,
  ): Array<{ id: string; name: string; price: number; color: string; hex: number; y: number }> {
    if (!this.overlays.levels) return [];
    const items: Array<{ id: string; name: string; price: number; color: string; hex: number; y: number }> = [];
    if (this.levels.prior) {
      items.push(
        { id: "priorHigh", name: SERIES.priorHigh.name, price: this.levels.prior.high, color: SERIES.priorHigh.color, hex: SERIES.priorHigh.hex, y: yOf(this.levels.prior.high) },
        { id: "priorLow", name: SERIES.priorLow.name, price: this.levels.prior.low, color: SERIES.priorLow.color, hex: SERIES.priorLow.hex, y: yOf(this.levels.prior.low) },
        { id: "priorClose", name: SERIES.priorClose.name, price: this.levels.prior.close, color: SERIES.priorClose.color, hex: SERIES.priorClose.hex, y: yOf(this.levels.prior.close) },
      );
    }
    if (this.levels.session) {
      items.push(
        { id: "sessionHigh", name: SERIES.sessionHigh.name, price: this.levels.session.high, color: SERIES.sessionHigh.color, hex: SERIES.sessionHigh.hex, y: yOf(this.levels.session.high) },
        { id: "sessionLow", name: SERIES.sessionLow.name, price: this.levels.session.low, color: SERIES.sessionLow.color, hex: SERIES.sessionLow.hex, y: yOf(this.levels.session.low) },
      );
    }
    return items;
  }

  private syncLevelLabels(yOf: ((price: number) => number) | null, priceBottom: number): void {
    const items = yOf ? this.levelLineItems(yOf) : [];
    const placed = placeLevelLabels(
      items.map((item) => ({ id: item.id, y: item.y })),
      10,
      Math.max(10, priceBottom - 4),
      16,
    );
    this.visibleLevelLabels = placed.map((slot) => {
      const item = items.find((entry) => entry.id === slot.id)!;
      return {
        name: item.name,
        price: item.price,
        text: `${item.name} ${px(item.price)}`,
        color: item.color,
      };
    });
    while (this.levelLabelTexts.length < placed.length) {
      const text = this.add.text(4, 0, "", {
        fontFamily: "Noto Sans TC, PingFang TC, sans-serif",
        fontSize: "11px",
        fontStyle: "bold",
        color: "#ffffff",
        backgroundColor: "rgba(20,12,34,0.88)",
        padding: { x: 3, y: 1 },
      });
      text.setOrigin(0, 0.5);
      text.setDepth(5);
      this.levelLabelTexts.push(text);
    }
    this.levelLabelTexts.forEach((text, index) => {
      const slot = placed[index];
      const item = slot ? items.find((entry) => entry.id === slot.id) : null;
      if (!slot || !item) {
        text.setVisible(false);
        return;
      }
      text.setVisible(true);
      text.setColor(item.color);
      text.setText(`${item.name} ${px(item.price)}`);
      text.setPosition(4, slot.labelY);
    });
  }

  private drawSeries(
    series: Array<number | null>,
    start: number,
    count: number,
    left: number,
    slot: number,
    yOf: (price: number) => number,
    color: number,
  ): void {
    this.gfx.lineStyle(1.6, color, 0.95);
    let prevX: number | null = null;
    let prevY: number | null = null;
    for (let i = 0; i < count; i += 1) {
      const value = series[start + i];
      if (value == null) {
        prevX = null;
        prevY = null;
        continue;
      }
      const x = left + slot * i + slot / 2;
      const y = yOf(value);
      if (prevX != null && prevY != null) this.gfx.lineBetween(prevX, prevY, x, y);
      prevX = x;
      prevY = y;
    }
  }

  private oscillatorCount(): number {
    return Number(this.indicators.kd) + Number(this.indicators.rsi) + Number(this.indicators.macd);
  }

  private oscillatorPaneHeight(height: number): number {
    const count = this.oscillatorCount();
    if (!count) return 0;
    return Math.max(28, Math.min(52, Math.floor((height * 0.46) / count)));
  }

  private drawOscillators(
    start: number,
    count: number,
    left: number,
    slot: number,
    priceBottom: number,
  ): void {
    const paneH = this.oscillatorPaneHeight(this.scale.height);
    if (!paneH) return;
    const volumeH = this.overlays.volume ? Math.max(16, Math.min(28, this.scale.height * 0.14)) : 0;
    let top = priceBottom + volumeH + 2;
    const panes: Array<"kd" | "rsi" | "macd"> = [];
    if (this.indicators.kd) panes.push("kd");
    if (this.indicators.rsi) panes.push("rsi");
    if (this.indicators.macd) panes.push("macd");
    for (const pane of panes) {
      this.drawOscillatorPane(pane, start, count, left, slot, top, paneH - 2);
      top += paneH;
    }
  }

  private drawOscillatorPane(
    pane: "kd" | "rsi" | "macd",
    start: number,
    count: number,
    left: number,
    slot: number,
    top: number,
    height: number,
  ): void {
    const bottom = top + height;
    this.gfx.lineStyle(1, 0x3a2a55, 0.9);
    this.gfx.lineBetween(8, top, this.scale.width - 8, top);
    const yScale = (value: number, min: number, max: number) =>
      top + 2 + ((max - value) / Math.max(0.01, max - min)) * Math.max(8, height - 4);
    if (pane === "kd") {
      const series = kd(this.candles);
      this.gfx.lineStyle(1, SERIES.kdK.hex, 0.28);
      this.gfx.lineBetween(8, yScale(80, 0, 100), this.scale.width - 8, yScale(80, 0, 100));
      this.gfx.lineBetween(8, yScale(20, 0, 100), this.scale.width - 8, yScale(20, 0, 100));
      this.drawSeries(series.k, start, count, left, slot, (value) => yScale(value, 0, 100), SERIES.kdK.hex);
      this.drawSeries(series.d, start, count, left, slot, (value) => yScale(value, 0, 100), SERIES.kdD.hex);
    } else if (pane === "rsi") {
      const series = rsi(this.candles.map((candle) => candle.c));
      this.gfx.lineStyle(1, SERIES.rsi.hex, 0.28);
      this.gfx.lineBetween(8, yScale(70, 0, 100), this.scale.width - 8, yScale(70, 0, 100));
      this.gfx.lineBetween(8, yScale(30, 0, 100), this.scale.width - 8, yScale(30, 0, 100));
      this.drawSeries(series, start, count, left, slot, (value) => yScale(value, 0, 100), SERIES.rsi.hex);
    } else {
      const series = macd(this.candles.map((candle) => candle.c));
      const visible = [...series.macd, ...series.signal, ...series.hist]
        .slice(start, start + count)
        .filter((value): value is number => value != null);
      const max = Math.max(0.01, ...visible.map((value) => Math.abs(value)));
      const zero = yScale(0, -max, max);
      this.gfx.lineStyle(1, 0xb7a6cc, 0.35);
      this.gfx.lineBetween(8, zero, this.scale.width - 8, zero);
      series.hist.slice(start, start + count).forEach((value, index) => {
        if (value == null) return;
        const x = left + slot * index + slot / 2;
        const y = yScale(value, -max, max);
        this.gfx.fillStyle(value >= 0 ? SERIES.macdHistUp.hex : SERIES.macdHistDown.hex, 0.7);
        this.gfx.fillRect(x - 2, Math.min(y, zero), 4, Math.max(1, Math.abs(zero - y)));
      });
      this.drawSeries(series.macd, start, count, left, slot, (value) => yScale(value, -max, max), SERIES.macd.hex);
      this.drawSeries(series.signal, start, count, left, slot, (value) => yScale(value, -max, max), SERIES.macdSignal.hex);
    }
    void bottom;
  }

  private redraw(): void {
    if (!this.gfx) return;
    const { width, height } = this.scale;
    if (width < 2 || height < 2) return;
    this.gfx.clear();
    this.gfx.fillStyle(0x140c22, 1);
    this.gfx.fillRect(0, 0, width, height);

    this.gfx.lineStyle(1, 0x3a2a55, 1);
    for (let i = 1; i <= 4; i += 1) {
      const y = (height / 5) * i;
      this.gfx.lineBetween(8, y, width - 8, y);
    }

    if (!this.candles.length) {
      this.syncLevelLabels(null, height);
      return;
    }

    const layout = this.plotLayout();
    if (!layout) {
      this.syncLevelLabels(null, height);
      return;
    }
    const { left, slot, bodyW, start, count, priceBottom, yOf } = layout;

    if (this.overlays.levels && this.levels.prior) {
      this.drawHLine(this.levels.prior.high, yOf, width, SERIES.priorHigh.hex, SERIES.priorHigh.name);
      this.drawHLine(this.levels.prior.low, yOf, width, SERIES.priorLow.hex, SERIES.priorLow.name);
      this.drawHLine(this.levels.prior.close, yOf, width, SERIES.priorClose.hex, SERIES.priorClose.name);
    }
    if (this.overlays.levels && this.levels.session) {
      this.drawHLine(this.levels.session.high, yOf, width, SERIES.sessionHigh.hex, SERIES.sessionHigh.name);
      this.drawHLine(this.levels.session.low, yOf, width, SERIES.sessionLow.hex, SERIES.sessionLow.name);
    }

    if (this.overlays.volume) {
      const visible = this.candles.slice(start, start + count);
      const maxVol = Math.max(1, ...visible.map((candle) => candle.v));
      const volTop = priceBottom + 2;
      const volH = Math.max(8, Math.min(24, height * 0.14) - 4);
      visible.forEach((candle, index) => {
        const x = left + slot * index + slot / 2;
        const h = Math.max(1, (candle.v / maxVol) * volH);
        this.gfx.fillStyle(SERIES.volume.hex, index < this.priorCount - start ? 0.28 : 0.75);
        this.gfx.fillRect(x - bodyW / 2, volTop + volH - h, bodyW, h);
      });
    }

    this.candles.slice(start, start + count).forEach((candle, index) => {
      const x = left + slot * index + slot / 2;
      const up = candle.c >= candle.o;
      const color = candle.c === candle.o ? FLAT : up ? UP : DOWN;
      const prior = start + index < this.priorCount;
      const yHigh = yOf(candle.h);
      const yLow = yOf(candle.l);
      this.gfx.lineStyle(2, color, prior ? 0.4 : 1);
      this.gfx.lineBetween(x, yHigh, x, yLow);
      const yO = yOf(candle.o);
      const yC = yOf(candle.c);
      const bodyMid = (yO + yC) / 2;
      const bodyH = Math.max(2, Math.abs(yC - yO));
      this.gfx.fillStyle(color, prior ? 0.4 : 1);
      this.gfx.fillRect(x - bodyW / 2, bodyMid - bodyH / 2, bodyW, bodyH);
    });

    if (this.overlays.ma) {
      const closes = this.candles.map((candle) => candle.c);
      const mas = movingAverages(closes);
      this.drawSeries(mas.fast, start, count, left, slot, yOf, SERIES.ma5.hex);
      this.drawSeries(mas.mid, start, count, left, slot, yOf, SERIES.ma10.hex);
      this.drawSeries(mas.slow, start, count, left, slot, yOf, SERIES.ma20.hex);
    }
    if (this.overlays.vwap) {
      const session = this.candles.slice(this.priorCount);
      const vwap = vwapSeries(session);
      const padded: Array<number | null> = [
        ...Array.from({ length: this.priorCount }, () => null),
        ...vwap,
      ];
      this.drawSeries(padded, start, count, left, slot, yOf, SERIES.vwap.hex);
    }

    this.drawOscillators(start, count, left, slot, priceBottom);

    this.drawForecast(left, slot, start, yOf);

    if (this.selectedIndex != null) {
      const local = this.selectedIndex - start;
      if (local >= 0 && local < count) {
        const x = left + slot * local + slot / 2;
        this.gfx.lineStyle(1, 0xfff3c4, 0.9);
        this.gfx.lineBetween(x, 8, x, height - 8);
      }
    }

    const live = this.highlightLatest ? this.liveCandleDraw() : null;
    if (live) {
      this.gfx.lineStyle(3, 0xe8c36a, 1);
      this.gfx.lineBetween(live.x, live.mid - live.half, live.x, live.mid + live.half);
      this.gfx.fillStyle(live.color, 1);
      this.gfx.fillRect(live.x - live.bodyW / 2, live.bodyMid - live.bodyH / 2, live.bodyW, live.bodyH);
      this.gfx.lineStyle(2, 0xe8c36a, 1);
      this.gfx.strokeRect(
        live.x - live.bodyW / 2 - 4,
        live.bodyMid - live.bodyH / 2 - 4,
        live.bodyW + 8,
        live.bodyH + 8,
      );
    } else if (this.candles.length) {
      const candle = this.candles[this.candles.length - 1]!;
      const local = this.candles.length - 1 - start;
      const inView = local >= 0 && local < count;
      const x = inView ? left + slot * local + slot / 2 : this.scale.width - 42;
      const up = candle.c >= candle.o;
      const color = candle.c === candle.o ? FLAT : up ? UP : DOWN;
      this.gfx.lineStyle(2, color, 1);
      this.gfx.lineBetween(x, yOf(candle.h), x, yOf(candle.l));
      const yO = yOf(candle.o);
      const yC = yOf(candle.c);
      const bodyMid = (yO + yC) / 2;
      const bodyH = Math.max(2, Math.abs(yC - yO));
      this.gfx.fillStyle(color, 1);
      this.gfx.fillRect(x - bodyW / 2, bodyMid - bodyH / 2, bodyW, bodyH);
    }

    this.syncLevelLabels(yOf, priceBottom);
  }
}

export function createChartGame(
  parent: HTMLElement,
  effects: CandleEffectHook,
): { game: Phaser.Game; scene: PlayScene } {
  const scene = new PlayScene();
  scene.setHooks(effects);
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: "#140c22",
    banner: false,
    audio: { noAudio: true },
    scale: {
      mode: Phaser.Scale.NONE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: Math.max(2, parent.clientWidth || 360),
      height: Math.max(2, parent.clientHeight || 240),
    },
    scene,
  });
  return { game, scene };
}
