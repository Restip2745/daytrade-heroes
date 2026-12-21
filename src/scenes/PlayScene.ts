import Phaser from "phaser";
import type { CandleEffectHook } from "../integrations/contracts";
import { candleChangePct, isKeyCandle } from "../game/market";
import type { CameraCue, Candle, SessionSnapshot } from "../game/types";

const UP = 0xe24b4b;
const DOWN = 0x2fbf71;
const FLAT = 0xd7c7a3;

export class PlayScene extends Phaser.Scene {
  private gfx!: Phaser.GameObjects.Graphics;
  private candles: Candle[] = [];
  private cue: CameraCue = "follow";
  private shakeIntensity = 0;
  private effects: CandleEffectHook | null = null;
  private lastDrawn = 0;
  private pending: SessionSnapshot | null = null;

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
  }

  applySnapshot(snapshot: SessionSnapshot): void {
    if (!this.gfx) {
      this.pending = snapshot;
      return;
    }
    this.pending = null;
    const grew = snapshot.revealed.length > this.lastDrawn;
    this.candles = snapshot.revealed;
    this.cue = snapshot.reaction ? "zoom_in" : snapshot.cameraCue;
    this.shakeIntensity = snapshot.shakeIntensity;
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
  }

  private applyCamera(): void {
    const cam = this.cameras.main;
    if (this.cue === "shake") {
      cam.shake(180, Math.max(0.004, this.shakeIntensity));
      cam.zoomTo(1.12, 160);
      return;
    }
    if (this.cue === "zoom_in") {
      cam.zoomTo(1.16, 220);
      return;
    }
    if (this.cue === "zoom_out" || this.cue === "day_close") {
      cam.zoomTo(1, 260);
      if (this.cue === "day_close") cam.shake(240, 0.004);
      return;
    }
    cam.zoomTo(1.04, 120);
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
    const slot = plotW / Math.max(this.candles.length, 8);
    const bodyW = Math.max(4, slot * 0.55);

    const yOf = (price: number) =>
      12 + ((top - price) / span) * (height - 24);

    this.candles.forEach((candle, index) => {
      const x = left + slot * index + slot / 2;
      const up = candle.c >= candle.o;
      const color = candle.c === candle.o ? FLAT : up ? UP : DOWN;
      this.gfx.lineStyle(2, color, 1);
      this.gfx.lineBetween(x, yOf(candle.h), x, yOf(candle.l));
      const yO = yOf(candle.o);
      const yC = yOf(candle.c);
      const bodyTop = Math.min(yO, yC);
      const bodyH = Math.max(2, Math.abs(yC - yO));
      this.gfx.fillStyle(color, 1);
      this.gfx.fillRect(x - bodyW / 2, bodyTop, bodyW, bodyH);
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
