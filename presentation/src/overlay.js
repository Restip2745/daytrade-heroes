import { portraitCandidates, poseForSituation } from "./dialogue.js";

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

async function loadCastArt(speakerId, pose) {
  for (const src of portraitCandidates(speakerId, pose)) {
    const image = await loadImage(src);
    if (image) return image;
  }
  return null;
}

function wrapText(ctx, text, maxWidth) {
  const chars = [...String(text ?? "")];
  const lines = [];
  let current = "";
  for (const char of chars) {
    const next = current + char;
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current);
      current = char;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawFallbackCast(ctx, line, x, y, w, h) {
  ctx.save();
  ctx.translate(x + w * 0.5, y + h * 0.42);
  ctx.fillStyle = line.accent || "#e8b86d";
  ctx.beginPath();
  ctx.ellipse(0, h * 0.28, w * 0.28, h * 0.22, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f3d2b8";
  ctx.beginPath();
  ctx.arc(0, -h * 0.08, Math.min(w, h) * 0.16, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = line.hair || "#1b1b22";
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.16, Math.min(w, h) * 0.17, Math.min(w, h) * 0.12, 0, Math.PI, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function punchHole(ctx, hole, width, height) {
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
  };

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
    const pose = poseForSituation(line.situation || line.moment?.kind);
    const key = `${line.speakerId}:${pose}`;
    if (state.artKey === key) return;
    state.artKey = key;
    state.art = null;
    state.art = await loadCastArt(line.speakerId, pose);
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
    const slide = (1 - elapsed) * 36;

    ctx.fillStyle = "#08060e";
    ctx.fillRect(0, 0, width, height);

    ctx.save();
    ctx.globalAlpha = 0.18;
    ctx.strokeStyle = line.accent || "#e8b86d";
    ctx.lineWidth = 2;
    for (let i = -2; i < 10; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * 46 - slide, 0);
      ctx.lineTo(i * 46 + 90 - slide, height);
      ctx.stroke();
    }
    ctx.restore();

    const holeOnLeft = hole && hole.x + hole.w / 2 < width * 0.42;
    const artH = height * 1.04;
    const artW = state.art ? artH * (state.art.width / state.art.height) : width * 0.78;
    const artX = (holeOnLeft ? width - artW + 18 : -artW * 0.12) + (holeOnLeft ? slide : -slide);
    const artY = height - artH + 6;

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.55)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetX = holeOnLeft ? -8 : 8;
    if (state.art) {
      ctx.drawImage(state.art, artX, artY, artW, artH);
    } else {
      drawFallbackCast(ctx, line, artX, artY, artW, artH);
    }
    ctx.restore();

    const textMax = Math.min(width * 0.62, 250);
    const textX = holeOnLeft ? width - textMax - 16 : 14;
    let textY = 28;
    ctx.textAlign = "left";
    ctx.font = "700 14px 'Noto Sans TC', 'PingFang TC', sans-serif";
    ctx.lineWidth = 5;
    ctx.strokeStyle = "rgba(8, 6, 14, 0.94)";
    ctx.fillStyle = "#ffe7b0";
    const caption = `${line.speakerName} · ${line.reaction}`;
    ctx.strokeText(caption, textX, textY);
    ctx.fillText(caption, textX, textY);

    textY += 28;
    ctx.font = "800 20px 'Noto Sans TC', 'PingFang TC', sans-serif";
    ctx.fillStyle = "#fff7ea";
    ctx.lineWidth = 5;
    for (const row of wrapText(ctx, line.text, textMax)) {
      ctx.strokeText(row, textX, textY);
      ctx.fillText(row, textX, textY);
      textY += 26;
    }

    punchHole(ctx, hole, width, height);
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
