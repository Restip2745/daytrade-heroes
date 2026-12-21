import Phaser from "phaser";
import type { CandleEffectHook } from "../integrations/contracts";
import type { CandleEffectLayout, PresentationEffects } from "../integrations/candleEffects";
import { candleChangePct, forecastPath, isKeyCandle } from "../game/market";
import type { CameraCue, Candle, ForecastLine, SessionSnapshot } from "../game/types";

const UP = 0x2fbf71;
const DOWN = 0xe24b4b;
const FLAT = 0xd7c7a3;

export class PlayScene extends Phaser.Scene {
  private gfx!: Phaser.GameObjects.Graphics;
  private candles: Candle[] = [];
  private cue: CameraCue = "follow";
  private shakeIntensity = 0;
  private effects: CandleEffectHook | null = null;
  private fxCanvas: HTMLCanvasElement | null = null;
  private lastDrawn = 0;
  private pending: SessionSnapshot | null = null;
  private highlightLatest = false;
  private highlightStarted = 0;
  private forecast: ForecastLine | null = null;

  constructor() {
    super("play");
  }

  setHooks(effects: CandleEffectHook): void {
    this.effects = effects;
  }

  setFxCanvas(canvas: HTMLCanvasElement): void {
    this.fxCanvas = canvas;
  }

  create(): void {
    this.gfx = this.add.graphics();
    this.cameras.main.setBackgroundColor("#140c22");
    this.scale.on("resize", () => this.redraw());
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
    const index = this.candles.length - 1;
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
    const width = parent.clientWidth || 360;
    const height = parent.clientHeight || 220;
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
    const x = layout.left + layout.slot * index + layout.slot / 2;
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
    yOf: (price: number) => number;
  } | null {
    if (!this.candles.length) return null;
    const { width, height } = this.scale;
    const highs = this.candles.map((c) => c.h);
    const lows = this.candles.map((c) => c.l);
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
      ? this.forecast.startIndex + this.forecast.bars
      : this.candles.length;
    const slots = Math.max(this.candles.length, reserved);
    const slot = plotW / Math.max(slots, 6);
    const bodyW = Math.min(22, Math.max(5, slot * 0.55));
    const yOf = (price: number) => 12 + ((top - price) / span) * (height - 24);
    return { left, slot, bodyW, yOf };
  }

  applySnapshot(snapshot: SessionSnapshot): void {
    if (!this.gfx) {
      this.pending = snapshot;
      return;
    }
    this.pending = null;
    const grew = snapshot.revealed.length > this.lastDrawn;
    const highlight = Boolean(snapshot.reaction);
    const highlightEnded = this.highlightLatest && !highlight;
    this.candles = snapshot.revealed;
    this.forecast = snapshot.forecast;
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
    }
    this.lastDrawn = snapshot.revealed.length;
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
    yOf: (price: number) => number,
  ): void {
    if (!this.forecast || !this.candles.length) return;
    const path = forecastPath(this.forecast.guess, this.forecast.startPrice, this.forecast.bars);
    const color =
      this.forecast.guess === "up" ? 0x7dcea0 : this.forecast.guess === "down" ? 0xf1948a : 0xe8c36a;
    const origin = Math.max(0, this.forecast.startIndex - 1);
    const startX = left + slot * origin + slot / 2;
    let prevX = startX;
    let prevY = yOf(this.forecast.startPrice);
    this.gfx.lineStyle(3, color, 0.95);
    path.forEach((price, index) => {
      const x = left + slot * (this.forecast!.startIndex + index) + slot / 2;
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

  private redraw(): void {
    if (!this.gfx) return;
    const { width, height } = this.scale;
    this.gfx.clear();
    this.gfx.fillStyle(0x140c22, 1);
    this.gfx.fillRect(0, 0, width, height);

    this.gfx.lineStyle(1, 0x3a2a55, 1);
    for (let i = 1; i <= 4; i += 1) {
      const y = (height / 5) * i;
      this.gfx.lineBetween(8, y, width - 8, y);
    }

    if (!this.candles.length) {
      return;
    }

    const layout = this.plotLayout();
    if (!layout) return;
    const { left, slot, bodyW, yOf } = layout;

    this.candles.forEach((candle, index) => {
      const x = left + slot * index + slot / 2;
      const up = candle.c >= candle.o;
      const color = candle.c === candle.o ? FLAT : up ? UP : DOWN;
      const yHigh = yOf(candle.h);
      const yLow = yOf(candle.l);
      this.gfx.lineStyle(2, color, 1);
      this.gfx.lineBetween(x, yHigh, x, yLow);
      const yO = yOf(candle.o);
      const yC = yOf(candle.c);
      const bodyMid = (yO + yC) / 2;
      const bodyH = Math.max(2, Math.abs(yC - yO));
      this.gfx.fillStyle(color, 1);
      this.gfx.fillRect(x - bodyW / 2, bodyMid - bodyH / 2, bodyW, bodyH);
    });

    this.drawForecast(left, slot, yOf);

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
      const x = left + slot * (this.candles.length - 1) + slot / 2;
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
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: parent.clientWidth || 360,
      height: parent.clientHeight || 240,
    },
    scene,
  });
  return { game, scene };
}
