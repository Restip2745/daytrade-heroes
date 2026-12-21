import Phaser from "phaser";
import type { CandleEffectHook } from "../integrations/contracts";
import { candleChangePct, isKeyCandle } from "../game/market";
import type { CameraCue, Candle, SessionSnapshot } from "../game/types";

const UP = 0x2fbf71;
const DOWN = 0xe24b4b;
const FLAT = 0xd7c7a3;

export class PlayScene extends Phaser.Scene {
  private gfx!: Phaser.GameObjects.Graphics;
  private candles: Candle[] = [];
  private cue: CameraCue = "follow";
  private shakeIntensity = 0;
  private effects: CandleEffectHook | null = null;
  private lastDrawn = 0;
  private pending: SessionSnapshot | null = null;
  private highlightLatest = false;
  private highlightStarted = 0;

  constructor() {
    super("play");
  }

  setHooks(effects: CandleEffectHook): void {
    this.effects = effects;
  }

  create(): void {
    this.gfx = this.add.graphics();
    this.cameras.main.setBackgroundColor("#140c22");
    this.scale.on("resize", () => this.redraw());
    if (this.pending) this.applySnapshot(this.pending);
    this.relayout();
  }

  update(): void {
    if (this.highlightLatest) this.redraw();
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
    const layout = this.plotLayout();
    if (!layout) return null;
    const index = this.candles.length - 1;
    const candle = this.candles[index];
    if (!candle) return null;
    const x = layout.left + layout.slot * index + layout.slot / 2;
    const scale = this.liveScale();
    const yHigh = layout.yOf(candle.h);
    const yLow = layout.yOf(candle.l);
    const mid = (yHigh + yLow) / 2;
    const half = (Math.abs(yLow - yHigh) / 2) * scale;
    const pad = 12;
    const world = {
      x: x - (layout.bodyW * scale) / 2 - pad,
      y: mid - half - pad,
      width: layout.bodyW * scale + pad * 2,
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
    const max = Math.max(...highs);
    const min = Math.min(...lows);
    const pad = Math.max(0.4, (max - min) * 0.12);
    const top = max + pad;
    const bottom = min - pad;
    const span = Math.max(0.01, top - bottom);
    const left = 28;
    const right = width - 20;
    const plotW = right - left;
    const slot = plotW / Math.max(this.candles.length, 6);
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
    this.cue = snapshot.cameraCue;
    this.shakeIntensity = snapshot.shakeIntensity;
    if (highlight && !this.highlightLatest) this.highlightStarted = this.time?.now ?? 0;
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
    const elapsed = Math.max(0, (this.time?.now ?? 0) - this.highlightStarted);
    const t = Math.min(1, elapsed / 280);
    const eased = 1 - (1 - t) * (1 - t);
    const zoom = 1 + 0.55 * eased;
    const pulse = 1 + Math.sin((this.time?.now ?? 0) / 140) * 0.08;
    return zoom * pulse;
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
      const latest = this.highlightLatest && index === this.candles.length - 1;
      const scale = latest ? this.liveScale() : 1;
      const yHigh = yOf(candle.h);
      const yLow = yOf(candle.l);
      const mid = (yHigh + yLow) / 2;
      const half = (Math.abs(yLow - yHigh) / 2) * scale;
      this.gfx.lineStyle(latest ? 3 : 2, latest ? 0xe8c36a : color, 1);
      this.gfx.lineBetween(x, mid - half, x, mid + half);
      const yO = yOf(candle.o);
      const yC = yOf(candle.c);
      const bodyMid = (yO + yC) / 2;
      const bodyH = Math.max(2, Math.abs(yC - yO)) * scale;
      const drawW = bodyW * scale;
      this.gfx.fillStyle(color, 1);
      this.gfx.fillRect(x - drawW / 2, bodyMid - bodyH / 2, drawW, bodyH);
      if (latest) {
        this.gfx.lineStyle(2, 0xe8c36a, 1);
        this.gfx.strokeRect(x - drawW / 2 - 4, bodyMid - bodyH / 2 - 4, drawW + 8, bodyH + 8);
      }
    });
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
