import { cutinCandidates, cutinReactionForLine } from "./dialogue.js";
import {
  cutinFontStack,
  emotionForLine,
  loadCutinFonts,
  speechStyleForLine,
} from "./speech-style.js";

/** Matches art/manifest.json cutin layout on PR #4. */
export const CUTIN_LAYOUT = {
  canvas: { width: 540, height: 960 },
  safeRegion: { x: 400, y: 0, width: 140, height: 520 },
};

const imageCache = new Map();

function loadImage(src) {
  if (imageCache.has(src)) return imageCache.get(src);
  const pending = new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
  imageCache.set(src, pending);
  return pending;
}

async function loadCastArt(line) {
  const reaction = cutinReactionForLine({ ...line, emotion: emotionForLine(line) });
  for (const src of cutinCandidates(line.speakerId, reaction)) {
    const image = await loadImage(src);
    if (image) return image;
  }
  return null;
}

function drawJitteredRow(ctx, row, x, y, amount, now) {
  let cursor = x;
  [...row].forEach((char, index) => {
    const dx = Math.sin(now / 70 + index * 1.7) * amount;
    const dy = Math.cos(now / 90 + index * 1.3) * amount * 0.7;
    ctx.strokeText(char, cursor + dx, y + dy);
    ctx.fillText(char, cursor + dx, y + dy);
    cursor += ctx.measureText(char).width;
  });
}

const NO_LINE_START = new Set([..."，。！？、；：,.!?;:）)」』"]);

function wrapText(ctx, text, maxWidth) {
  const chars = [...String(text ?? "")];
  const lines = [];
  let current = "";
  for (const char of chars) {
    const next = current + char;
    if (current && ctx.measureText(next).width > maxWidth && !NO_LINE_START.has(char)) {
      lines.push(current);
      current = char;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawSpeechPlate(ctx, x, y, width, height) {
  ctx.save();
  ctx.fillStyle = "rgba(8, 6, 14, 0.72)";
  ctx.beginPath();
  const radius = 10;
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawFallbackCast(ctx, line, width, height) {
  const x = width * 0.28;
  const y = height * 0.62;
  ctx.save();
  ctx.fillStyle = line.accent || "#e8b86d";
  ctx.beginPath();
  ctx.ellipse(x, y + 70, 78, 54, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f3d2b8";
  ctx.beginPath();
  ctx.arc(x, y, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = line.hair || "#1b1b22";
  ctx.beginPath();
  ctx.ellipse(x, y - 28, 48, 30, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function placeCutin(width, height) {
  const scale = (width / CUTIN_LAYOUT.canvas.width) * 1.04;
  const artW = CUTIN_LAYOUT.canvas.width * scale;
  const artH = CUTIN_LAYOUT.canvas.height * scale;
  const drop = height * 0.18;
  return {
    scale,
    artX: Math.min(0, width - artW),
    artY: height - artH + drop,
    artW,
    artH,
    safeX: CUTIN_LAYOUT.safeRegion.x * scale,
  };
}

function uncoverLiveCandle(ctx, hole, width, height) {
  if (!hole) return;
  const x = Math.max(0, hole.x);
  const y = Math.max(0, hole.y);
  const w = Math.min(width - x, hole.w);
  const h = Math.min(height - y, hole.h);
  if (w <= 0 || h <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = "destination-out";
  ctx.fillStyle = "#000";
  ctx.fillRect(x, y, w, h);
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = "rgba(232, 184, 109, 0.95)";
  ctx.lineWidth = 1.6;
  ctx.strokeRect(x + 0.5, y + 0.5, Math.max(0, w - 1), Math.max(0, h - 1));
  ctx.restore();
}

export function createDialogueOverlay(root) {
  const canvas = root.querySelector("[data-cutin]");
  const liveEl = root.querySelector("[data-live]");
  const ctx = canvas.getContext("2d");
  const state = {
    line: null,
    hole: null,
    art: null,
    artKey: "",
    shownAt: 0,
    fontsReady: false,
  };

  loadCutinFonts()
    .then(() => {
      state.fontsReady = true;
      if (state.line) paint(state.line, state.hole);
    })
    .catch(() => {
      state.fontsReady = false;
    });

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, Math.floor(rect.width * dpr));
    const height = Math.max(1, Math.floor(rect.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    canvas._dpr = dpr;
  }

  function hide() {
    state.line = null;
    state.hole = null;
    state.art = null;
    state.artKey = "";
    root.hidden = true;
    root.classList.remove("is-visible");
    if (liveEl) liveEl.textContent = "";
  }

  async function ensureArt(line) {
    const reaction = cutinReactionForLine({ ...line, emotion: emotionForLine(line) });
    const key = `${line.speakerId}:${reaction}`;
    if (state.artKey === key) return;
    state.artKey = key;
    state.art = null;
    state.art = await loadCastArt(line);
    if (state.line) paint(state.line, state.hole);
  }

  function paint(line, hole, now = performance.now()) {
    if (!line) {
      hide();
      return;
    }
    state.line = line;
    state.hole = hole;
    if (!state.shownAt) state.shownAt = now;
    root.hidden = false;
    root.classList.add("is-visible");
    if (liveEl) liveEl.textContent = `${line.speakerName}：${line.text}`;

    resize();
    const dpr = canvas._dpr || 1;
    const width = canvas.width / dpr;
    const height = canvas.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const elapsed = Math.min(1, (now - state.shownAt) / 180);
    const slide = (1 - elapsed) * 28;
    const placed = placeCutin(width, height);

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.45)";
    ctx.shadowBlur = 18;
    if (state.art) {
      ctx.drawImage(state.art, placed.artX - slide, placed.artY, placed.artW, placed.artH);
    } else {
      drawFallbackCast(ctx, line, width, height);
    }
    ctx.restore();

    const style = speechStyleForLine(line);
    const textMax = Math.max(140, Math.min(placed.safeX - 20, width * 0.62));
    const textX = 14;
    ctx.font = cutinFontStack(style);
    const rows = wrapText(ctx, line.text, textMax);
    const captionSize = Math.max(13, style.size - 8);
    const captionGap = Math.max(26, style.lineHeight);
    const blockH = captionGap + rows.length * style.lineHeight + 10;
    let textY = Math.round(height * 0.38);
    if (hole && textY + blockH > hole.y - 8 && hole.x < textX + textMax) {
      textY = Math.max(28, Math.round(hole.y - blockH - 8));
    }
    drawSpeechPlate(ctx, 8, textY - captionSize - 6, textMax + 18, blockH + 8);

    ctx.textAlign = "left";
    ctx.font = cutinFontStack({ ...style, size: captionSize });
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(8, 6, 14, 0.94)";
    ctx.fillStyle = "#ffe7b0";
    const caption = `${line.speakerName} · ${line.reaction}`;
    ctx.strokeText(caption, textX, textY);
    ctx.fillText(caption, textX, textY);

    textY += captionGap;
    ctx.font = cutinFontStack(style);
    ctx.fillStyle = style.fill;
    ctx.lineWidth = style.stroke;
    for (const row of rows) {
      if (style.jitter) {
        drawJitteredRow(ctx, row, textX, textY, style.jitter, now);
      } else {
        ctx.strokeText(row, textX, textY);
        ctx.fillText(row, textX, textY);
      }
      textY += style.lineHeight;
    }

    uncoverLiveCandle(ctx, hole, width, height);
  }

  function show(line, hole = null) {
    if (!line) {
      hide();
      return;
    }
    if (state.line !== line) state.shownAt = performance.now();
    paint(line, hole);
    ensureArt(line);
  }

  hide();
  return { show, hide, paint };
}
