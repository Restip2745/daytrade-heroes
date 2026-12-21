import type { CandleEffectHook, CandleEffectPayload } from "./contracts";

const EFFECT_MS = 560;

type EffectKind =
  | "ember"
  | "flame"
  | "flameBurst"
  | "drip"
  | "inkTide"
  | "frostShatter"
  | "pulse";

export type CandleEffectLayout = {
  x: number;
  wickTop: number;
  bodyTop: number;
  bodyBottom: number;
  bodyWidth: number;
};

export type PresentationEffects = CandleEffectHook & {
  draw(ctx: CanvasRenderingContext2D, layout: CandleEffectLayout, now: number): void;
  isActive(now?: number): boolean;
};

const COLORS = {
  gold: "#e8c36a",
  flameCore: "#ffe08a",
  flameMid: "#ff8a2a",
  flameEdge: "#ff3b1f",
  ink: "#3ec6d8",
  inkDeep: "#1a6f86",
  frost: "#d7f4ff",
};

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function pickEffect(payload: CandleEffectPayload): EffectKind | null {
  if (payload.isKey && payload.direction === "flat") return "pulse";
  if (payload.direction === "up") {
    if (payload.isKey || payload.intensity >= 0.85) return "flameBurst";
    if (payload.intensity >= 0.45) return "flame";
    if (payload.intensity >= 0.18) return "ember";
    return null;
  }
  if (payload.direction === "down") {
    if (payload.isKey || payload.intensity >= 0.85) return "frostShatter";
    if (payload.intensity >= 0.45) return "inkTide";
    if (payload.intensity >= 0.18) return "drip";
    return null;
  }
  return payload.isKey ? "pulse" : null;
}

function drawFlameTongues(
  ctx: CanvasRenderingContext2D,
  x: number,
  top: number,
  width: number,
  height: number,
  t: number,
  intensity: number,
): void {
  const tongues = 4;
  for (let i = 0; i < tongues; i += 1) {
    const ox = x + (i - 1.5) * (width * 0.18);
    const flicker = Math.sin(t * 0.018 + i * 1.7) * 0.18 + 0.82;
    const tongueH = height * (0.7 + intensity * 0.55) * flicker;
    const tongueW = width * (0.22 + (i % 2) * 0.06);
    const tipX = ox + Math.sin(t * 0.02 + i) * 3;
    ctx.beginPath();
    ctx.moveTo(ox - tongueW, top + 2);
    ctx.quadraticCurveTo(ox - tongueW * 0.2, top - tongueH * 0.45, tipX, top - tongueH);
    ctx.quadraticCurveTo(ox + tongueW * 0.35, top - tongueH * 0.4, ox + tongueW, top + 2);
    ctx.closePath();
    const gradient = ctx.createLinearGradient(ox, top, ox, top - tongueH);
    gradient.addColorStop(0, COLORS.flameEdge);
    gradient.addColorStop(0.45, COLORS.flameMid);
    gradient.addColorStop(1, COLORS.flameCore);
    ctx.fillStyle = gradient;
    ctx.globalAlpha = 0.55 + intensity * 0.3;
    ctx.fill();
  }
}

function drawEmbers(
  ctx: CanvasRenderingContext2D,
  x: number,
  top: number,
  t: number,
  intensity: number,
): void {
  for (let i = 0; i < 7; i += 1) {
    const life = ((t / 18 + i * 13) % 40) / 40;
    const px = x + Math.sin(i * 2.1 + t * 0.01) * (8 + i);
    const py = top - life * (18 + intensity * 16);
    ctx.globalAlpha = (1 - life) * 0.8;
    ctx.fillStyle = i % 2 ? COLORS.flameCore : COLORS.flameMid;
    ctx.beginPath();
    ctx.arc(px, py, 1.2 + (1 - life), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawInkTide(
  ctx: CanvasRenderingContext2D,
  x: number,
  bottom: number,
  width: number,
  height: number,
  t: number,
  intensity: number,
): void {
  ctx.globalAlpha = 0.55;
  for (let i = 0; i < 5; i += 1) {
    const ox = x + (i - 2) * (width * 0.16);
    const drip = ((t / 16 + i * 9) % 36) / 36;
    const len = height * (0.45 + intensity * 0.5) * (0.6 + drip);
    ctx.strokeStyle = i % 2 ? COLORS.ink : COLORS.inkDeep;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(ox, bottom);
    ctx.quadraticCurveTo(ox + Math.sin(t * 0.02 + i) * 3, bottom + len * 0.55, ox, bottom + len);
    ctx.stroke();
    ctx.fillStyle = COLORS.ink;
    ctx.beginPath();
    ctx.ellipse(ox, bottom + len, 1.8, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawFrost(
  ctx: CanvasRenderingContext2D,
  x: number,
  mid: number,
  width: number,
  height: number,
  t: number,
): void {
  ctx.strokeStyle = COLORS.frost;
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 6; i += 1) {
    const ang = -0.9 + i * 0.32 + Math.sin(t * 0.01 + i) * 0.05;
    const len = 8 + (i % 3) * 5 + ((t / 20) % 6);
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.moveTo(x, mid);
    ctx.lineTo(x + Math.cos(ang) * (width * 0.4 + len), mid + Math.sin(ang) * (height * 0.2 + len));
    ctx.stroke();
  }
}

function drawPulse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  t: number,
): void {
  const wave = (Math.sin(t * 0.008) + 1) / 2;
  ctx.globalAlpha = 0.18 + wave * 0.2;
  ctx.strokeStyle = COLORS.gold;
  ctx.lineWidth = 1.4;
  ctx.strokeRect(x - width / 2 - 3, y - height / 2 - 3, width + 6, height + 6);
}

/** Rise/fall candle effects from the presentation workstream. */
export function createPresentationEffects(): PresentationEffects {
  let effect: EffectKind | null = null;
  let startedAt = 0;

  return {
    onCandle(payload) {
      effect = pickEffect(payload);
      startedAt = performance.now();
    },
    clear() {
      effect = null;
      startedAt = 0;
    },
    isActive(now = performance.now()) {
      return Boolean(effect) && now - startedAt < EFFECT_MS;
    },
    draw(ctx, layout, now) {
      if (!effect) return;
      const elapsed = now - startedAt;
      const life = clamp01(1 - elapsed / EFFECT_MS);
      if (life <= 0) {
        effect = null;
        return;
      }
      const { x, bodyTop, bodyBottom, bodyWidth, wickTop } = layout;
      const bodyHeight = Math.max(bodyBottom - bodyTop, 4);
      ctx.save();
      ctx.globalAlpha = 0.35 + life * 0.65;

      if (effect === "ember" || effect === "flame" || effect === "flameBurst") {
        const intensity = effect === "ember" ? 0.45 : effect === "flame" ? 0.8 : 1;
        const glow = ctx.createRadialGradient(x, wickTop, 2, x, wickTop, 22 + intensity * 10);
        glow.addColorStop(0, "rgba(255, 176, 64, 0.45)");
        glow.addColorStop(1, "rgba(255, 80, 20, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(x, wickTop, 24 + intensity * 8, 0, Math.PI * 2);
        ctx.fill();
        drawFlameTongues(ctx, x, bodyTop, bodyWidth, bodyHeight, elapsed, intensity);
        drawEmbers(ctx, x, wickTop, elapsed, intensity);
      } else if (effect === "drip" || effect === "inkTide") {
        const intensity = effect === "drip" ? 0.5 : 0.95;
        drawInkTide(ctx, x, bodyBottom, bodyWidth, bodyHeight, elapsed, intensity);
      } else if (effect === "frostShatter") {
        drawInkTide(ctx, x, bodyBottom, bodyWidth, bodyHeight, elapsed, 1);
        drawFrost(ctx, x, (bodyTop + bodyBottom) / 2, bodyWidth, bodyHeight, elapsed);
      } else if (effect === "pulse") {
        drawPulse(ctx, x, (bodyTop + bodyBottom) / 2, bodyWidth, bodyHeight, elapsed);
      }

      ctx.restore();
    },
  };
}
