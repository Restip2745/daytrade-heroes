import { COLORS } from "./config.js";
import { drawEffect } from "./effects.js";

function priceRange(bars, levels) {
  let min = Math.min(...bars.map((bar) => bar.l));
  let max = Math.max(...bars.map((bar) => bar.h));
  for (const level of levels) {
    min = Math.min(min, level.price);
    max = Math.max(max, level.price);
  }
  const pad = Math.max((max - min) * 0.12, 0.2);
  return { min: min - pad, max: max + pad };
}

export function layoutChart(width, height, bars, analysis) {
  const pad = { top: 18, right: 52, bottom: 28, left: 12 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const range = priceRange(bars, analysis?.levels.all ?? []);
  const slot = plotW / Math.max(bars.length, 1);
  const bodyWidth = Math.max(4, Math.min(14, slot * 0.62));

  const yOf = (price) => pad.top + ((range.max - price) / (range.max - range.min)) * plotH;
  const xOf = (index) => pad.left + slot * index + slot / 2;

  return { pad, plotW, plotH, range, slot, bodyWidth, yOf, xOf, width, height };
}

function drawGrid(ctx, layout) {
  const { pad, plotW, plotH, range, height } = layout;
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i += 1) {
    const y = pad.top + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(pad.left + plotW, y);
    ctx.stroke();
    const price = range.max - ((range.max - range.min) * i) / 4;
    ctx.fillStyle = COLORS.axis;
    ctx.font = "12px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(price.toFixed(2), pad.left + plotW + 6, y + 4);
  }
    ctx.fillStyle = COLORS.muted;
    ctx.font = "12px sans-serif";
    ctx.fillText("練習盤", pad.left, height - 8);
}

function drawEmptyHint(ctx, width, height) {
  ctx.fillStyle = COLORS.muted;
  ctx.font = "15px sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("按下播放或下一根，開始讀這一段", width / 2, height / 2);
  ctx.textAlign = "left";
}

function drawLevels(ctx, layout, levels) {
  for (const level of levels) {
    const y = layout.yOf(level.price);
    ctx.strokeStyle = level.role === "resistance" ? COLORS.resistance : COLORS.support;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.moveTo(layout.pad.left, y);
    ctx.lineTo(layout.pad.left + layout.plotW, y);
    ctx.stroke();
    ctx.setLineDash([]);
    const text = `${level.label} ${level.price.toFixed(2)}`;
    ctx.font = "12px sans-serif";
    ctx.textAlign = "left";
    const textWidth = ctx.measureText(text).width;
    const labelY = Math.max(layout.pad.top + 12, y - 6);
    ctx.fillStyle = "rgba(18, 14, 26, 0.94)";
    ctx.fillRect(layout.pad.left + 2, labelY - 12, textWidth + 8, 16);
    ctx.fillStyle = level.role === "resistance" ? COLORS.resistance : COLORS.support;
    ctx.fillText(text, layout.pad.left + 6, labelY);
  }
}

function candleColor(bar) {
  if (bar.c > bar.o) return COLORS.up;
  if (bar.c < bar.o) return COLORS.down;
  return COLORS.doji;
}

export function candleLayout(layout, bar, index) {
  const x = layout.xOf(index);
  const yHigh = layout.yOf(bar.h);
  const yLow = layout.yOf(bar.l);
  const yOpen = layout.yOf(bar.o);
  const yClose = layout.yOf(bar.c);
  const bodyTop = Math.min(yOpen, yClose);
  const bodyBottom = Math.max(yOpen, yClose);
  return {
    x,
    wickTop: yHigh,
    wickBottom: yLow,
    bodyTop,
    bodyBottom: Math.max(bodyBottom, bodyTop + 2),
    bodyWidth: layout.bodyWidth,
  };
}

function drawCandle(ctx, layout, bar, index, highlight) {
  const geom = candleLayout(layout, bar, index);
  const color = candleColor(bar);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(geom.x, geom.wickTop);
  ctx.lineTo(geom.x, geom.wickBottom);
  ctx.stroke();
  ctx.fillRect(
    geom.x - geom.bodyWidth / 2,
    geom.bodyTop,
    geom.bodyWidth,
    Math.max(geom.bodyBottom - geom.bodyTop, 2),
  );
  if (highlight) {
    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(
      geom.x - geom.bodyWidth / 2 - 2,
      geom.bodyTop - 2,
      geom.bodyWidth + 4,
      Math.max(geom.bodyBottom - geom.bodyTop, 2) + 4,
    );
  }
  return geom;
}

function drawMomentMark(ctx, layout, moment) {
  if (!moment) return;
  const x = layout.xOf(moment.index);
  const y = layout.yOf(moment.price) - 16;
  ctx.fillStyle = COLORS.gold;
  ctx.beginPath();
  ctx.moveTo(x, y - 5);
  ctx.lineTo(x + 5, y);
  ctx.lineTo(x, y + 5);
  ctx.lineTo(x - 5, y);
  ctx.closePath();
  ctx.fill();
}

export function projectCameraPoint(x, y, camera, focusX, focusY) {
  const zoom = camera?.zoom ?? 1;
  return {
    x: focusX + (camera?.panX || 0) + (camera?.shakeX || 0) + (x - focusX) * zoom,
    y: focusY + (camera?.panY || 0) + (camera?.shakeY || 0) + (y - focusY) * zoom,
  };
}

export function candleScreenRect(layout, bar, index, camera, focusX, focusY, padPx = 4) {
  const geom = candleLayout(layout, bar, index);
  const left = geom.x - geom.bodyWidth / 2 - padPx;
  const right = geom.x + geom.bodyWidth / 2 + padPx;
  const top = geom.wickTop - padPx;
  const bottom = geom.wickBottom + padPx;
  const corners = [
    projectCameraPoint(left, top, camera, focusX, focusY),
    projectCameraPoint(right, top, camera, focusX, focusY),
    projectCameraPoint(left, bottom, camera, focusX, focusY),
    projectCameraPoint(right, bottom, camera, focusX, focusY),
  ];
  const xs = corners.map((point) => point.x);
  const ys = corners.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function drawChart(ctx, canvas, state) {
  const { bars, analysis, camera, effects, now, highlightIndex } = state;
  const dpr = canvas._dpr || 1;
  const width = canvas.width / dpr;
  const height = canvas.height / dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, width, height);

  if (!bars.length) {
    drawEmptyHint(ctx, width, height);
    return null;
  }

  const layout = layoutChart(width, height, bars, analysis);

  drawGrid(ctx, layout);

  const plotCx = layout.pad.left + layout.plotW / 2;
  const plotCy = layout.pad.top + layout.plotH / 2;
  const latestIndex = highlightIndex >= 0 ? highlightIndex : bars.length - 1;
  const latestBar = bars[latestIndex];
  const candleFocusY = latestBar
    ? (layout.yOf(latestBar.h) + layout.yOf(latestBar.l)) / 2
    : plotCy;
  const liveFocus = camera.locked || camera.zoom > 1.01;
  const focusX = liveFocus ? layout.xOf(latestIndex) : plotCx;
  const focusY = liveFocus ? candleFocusY : plotCy;

  ctx.save();
  ctx.beginPath();
  ctx.rect(layout.pad.left, layout.pad.top, layout.plotW, layout.plotH);
  ctx.clip();
  ctx.translate(focusX + camera.panX + camera.shakeX, focusY + camera.shakeY);
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-focusX, -focusY);

  const geoms = [];
  bars.forEach((bar, index) => {
    geoms[index] = drawCandle(ctx, layout, bar, index, index === highlightIndex);
  });

  if (analysis) {
    for (const moment of analysis.moments) {
      if (moment.kind !== "trend") drawMomentMark(ctx, layout, moment);
    }
  }

  for (const item of effects) {
    const geom = geoms[item.index];
    if (geom) drawEffect(ctx, item.kind, geom, now, item.startedAt);
  }

  ctx.restore();
  if (analysis) drawLevels(ctx, layout, analysis.levels.all);

  const latestCandle = latestBar
    ? candleScreenRect(layout, latestBar, latestIndex, camera, focusX, focusY)
    : null;
  return { layout, latestCandle, focusX, focusY };
}

export function resizeCanvas(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas.getBoundingClientRect();
  canvas._dpr = dpr;
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
}
