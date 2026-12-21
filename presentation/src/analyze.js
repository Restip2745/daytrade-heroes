import { ANALYSIS } from "./config.js";

const KIND_LABEL = {
  trend: "趨勢",
  breakout: "突破",
  reversal: "反轉",
  stall: "停滯",
};

function trueRange(bar, prev) {
  if (!prev) return bar.h - bar.l;
  return Math.max(bar.h - bar.l, Math.abs(bar.h - prev.c), Math.abs(bar.l - prev.c));
}

export function averageTrueRange(bars, period = ANALYSIS.atrPeriod) {
  if (!bars.length) return 0;
  const ranges = bars.map((bar, i) => trueRange(bar, bars[i - 1]));
  const start = Math.max(0, ranges.length - period);
  const slice = ranges.slice(start);
  const sum = slice.reduce((acc, value) => acc + value, 0);
  return slice.length ? sum / slice.length : 0;
}

function bodySize(bar) {
  return Math.abs(bar.c - bar.o);
}

function isUp(bar) {
  return bar.c > bar.o;
}

function isDown(bar) {
  return bar.c < bar.o;
}

export function findSwings(bars, radius = ANALYSIS.swingRadius) {
  const highs = [];
  const lows = [];
  for (let i = radius; i < bars.length - radius; i += 1) {
    let isHigh = true;
    let isLow = true;
    for (let k = i - radius; k <= i + radius; k += 1) {
      if (k === i) continue;
      if (bars[k].h >= bars[i].h) isHigh = false;
      if (bars[k].l <= bars[i].l) isLow = false;
    }
    if (isHigh) highs.push({ index: i, price: bars[i].h, kind: "high" });
    if (isLow) lows.push({ index: i, price: bars[i].l, kind: "low" });
  }
  return { highs, lows };
}

function clusterTouches(points, tolerance) {
  const clusters = [];
  for (const point of points) {
    const hit = clusters.find((cluster) => Math.abs(cluster.price - point.price) <= tolerance);
    if (hit) {
      hit.touches.push(point);
      hit.price =
        hit.touches.reduce((acc, item) => acc + item.price, 0) / hit.touches.length;
    } else {
      clusters.push({ price: point.price, touches: [point] });
    }
  }
  return clusters
    .map((cluster) => ({
      price: Number(cluster.price.toFixed(2)),
      touches: cluster.touches.length,
      indices: cluster.touches.map((item) => item.index),
    }))
    .sort((a, b) => b.touches - a.touches || b.price - a.price);
}

export function buildLevels(bars, swings, atr) {
  const tolerance = Math.max(atr * ANALYSIS.clusterAtr, 0.08);
  const resistance = clusterTouches(swings.highs, tolerance)
    .filter((level) => level.touches >= 2)
    .slice(0, 3)
    .map((level, i) => ({
      ...level,
      role: "resistance",
      label: `壓力${i + 1}`,
    }));
  const support = clusterTouches(swings.lows, tolerance)
    .filter((level) => level.touches >= 2)
    .slice(0, 3)
    .map((level, i) => ({
      ...level,
      role: "support",
      label: `支撐${i + 1}`,
    }));

  if (!resistance.length && bars.length) {
    const hi = Math.max(...bars.map((bar) => bar.h));
    resistance.push({
      price: Number(hi.toFixed(2)),
      touches: 1,
      indices: [bars.findIndex((bar) => bar.h === hi)],
      role: "resistance",
      label: "區間高",
    });
  }
  if (!support.length && bars.length) {
    const lo = Math.min(...bars.map((bar) => bar.l));
    support.push({
      price: Number(lo.toFixed(2)),
      touches: 1,
      indices: [bars.findIndex((bar) => bar.l === lo)],
      role: "support",
      label: "區間低",
    });
  }

  return { resistance, support, all: [...resistance, ...support] };
}

function rising(values) {
  if (values.length < 2) return false;
  return values[values.length - 1] > values[0] && values.every((value, i) => i === 0 || value >= values[i - 1] - 1e-9);
}

function falling(values) {
  if (values.length < 2) return false;
  return values[values.length - 1] < values[0] && values.every((value, i) => i === 0 || value <= values[i - 1] + 1e-9);
}

export function classifyTrend(bars, swings) {
  const highPrices = swings.highs.slice(-3).map((item) => item.price);
  const lowPrices = swings.lows.slice(-3).map((item) => item.price);
  const first = bars[0]?.c ?? 0;
  const last = bars[bars.length - 1]?.c ?? 0;
  const net = last - first;

  const highsLifted = highPrices.length >= 2 && highPrices[highPrices.length - 1] > highPrices[0];
  const lowsLifted = lowPrices.length >= 2 && lowPrices[lowPrices.length - 1] > lowPrices[0];
  const highsDropped = highPrices.length >= 2 && highPrices[highPrices.length - 1] < highPrices[0];
  const lowsDropped = lowPrices.length >= 2 && lowPrices[lowPrices.length - 1] < lowPrices[0];

  if ((rising(highPrices) && rising(lowPrices) && net > 0) || (highsLifted && lowsLifted && net > 0)) {
    return {
      kind: "up",
      label: "上升趨勢",
      reason: "後面的擺動高點比前面高，後面的擺動低點也比前面高，收盤高於這段起點。",
    };
  }
  if ((falling(highPrices) && falling(lowPrices) && net < 0) || (highsDropped && lowsDropped && net < 0)) {
    return {
      kind: "down",
      label: "下降趨勢",
      reason: "後面的擺動高點比前面低，後面的擺動低點也比前面低，收盤低於這段起點。",
    };
  }
  if (Math.abs(net) < (bars[0] ? averageTrueRange(bars) * 0.8 : 0)) {
    return {
      kind: "range",
      label: "區間整理",
      reason: "高低點沒有一起朝同一方向移動，收盤也還在這段振幅附近。",
    };
  }
  return {
    kind: net >= 0 ? "up-bias" : "down-bias",
    label: net >= 0 ? "偏多震盪" : "偏空震盪",
    reason: "收盤有方向，但擺動高低點尚未形成完整的同向結構。",
  };
}

function nearestLevel(levels, price, role) {
  const pool = levels.filter((level) => level.role === role);
  if (!pool.length) return null;
  return pool.reduce((best, level) =>
    Math.abs(level.price - price) < Math.abs(best.price - price) ? level : best,
  );
}

function lastSwingBefore(points, index) {
  for (let i = points.length - 1; i >= 0; i -= 1) {
    if (points[i].index < index) return points[i];
  }
  return null;
}

function windowStats(bars, end, count) {
  const start = Math.max(0, end - count + 1);
  const slice = bars.slice(start, end + 1);
  const high = Math.max(...slice.map((bar) => bar.h));
  const low = Math.min(...slice.map((bar) => bar.l));
  const avgBody = slice.reduce((acc, bar) => acc + bodySize(bar), 0) / slice.length;
  return { high, low, range: high - low, avgBody, count: slice.length };
}

function isStall(bars, index, atr) {
  if (index < ANALYSIS.stallBars) return null;
  const recent = windowStats(bars, index, ANALYSIS.stallBars);
  const priorEnd = index - ANALYSIS.stallBars;
  const priorCount = Math.min(ANALYSIS.stallLookback, priorEnd + 1);
  if (priorCount < 3) return null;
  const prior = windowStats(bars, priorEnd, priorCount);
  const quiet =
    recent.range <= Math.max(prior.range * ANALYSIS.stallRangeRatio, atr * 0.35) &&
    recent.avgBody <= Math.max(atr * ANALYSIS.stallBodyAtr, prior.avgBody * 0.7);
  if (!quiet) return null;
  return { recent, prior };
}

function classifyBar(bars, index, ctx) {
  const bar = bars[index];
  const prev = bars[index - 1];
  const { atr, swings, levels, trend } = ctx;
  const buffer = Math.max(atr * ANALYSIS.breakBufferAtr, 0.05);
  const stall = isStall(bars, index, atr);

  const resistance = nearestLevel(levels.resistance, prev ? prev.c : bar.c, "resistance");
  const support = nearestLevel(levels.support, prev ? prev.c : bar.c, "support");

  if (
    resistance &&
    resistance.touches >= 2 &&
    prev &&
    prev.c <= resistance.price + buffer &&
    bar.c > resistance.price + buffer &&
    bar.h - bar.l >= atr * 0.9
  ) {
    return {
      index,
      kind: "breakout",
      direction: "up",
      price: bar.c,
      level: resistance,
      reason: `收盤 ${bar.c.toFixed(2)} 站上先前碰過 ${resistance.touches} 次的${resistance.label} ${resistance.price.toFixed(2)}，而且這根振幅放大。`,
    };
  }

  if (
    support &&
    support.touches >= 2 &&
    prev &&
    prev.c >= support.price - buffer &&
    bar.c < support.price - buffer &&
    bar.h - bar.l >= atr * 0.9
  ) {
    return {
      index,
      kind: "breakout",
      direction: "down",
      price: bar.c,
      level: support,
      reason: `收盤 ${bar.c.toFixed(2)} 跌破先前守過 ${support.touches} 次的${support.label} ${support.price.toFixed(2)}，而且這根振幅放大。`,
    };
  }

  const lastLow = lastSwingBefore(swings.lows, index);
  const lastHigh = lastSwingBefore(swings.highs, index);
  const upTrend = trend.kind === "up" || trend.kind === "up-bias";
  const downTrend = trend.kind === "down" || trend.kind === "down-bias";

  if (upTrend && lastLow && bar.c < lastLow.price && isDown(bar) && bodySize(bar) >= atr * 0.45) {
    return {
      index,
      kind: "reversal",
      direction: "down",
      price: bar.c,
      swing: lastLow,
      reason: `先前結構偏多，這根收盤 ${bar.c.toFixed(2)} 跌破最近擺動低點 ${lastLow.price.toFixed(2)}。`,
    };
  }

  if (downTrend && lastHigh && bar.c > lastHigh.price && isUp(bar) && bodySize(bar) >= atr * 0.45) {
    return {
      index,
      kind: "reversal",
      direction: "up",
      price: bar.c,
      swing: lastHigh,
      reason: `先前結構偏空，這根收盤 ${bar.c.toFixed(2)} 升破最近擺動高點 ${lastHigh.price.toFixed(2)}。`,
    };
  }

  if (stall) {
    return {
      index,
      kind: "stall",
      direction: "flat",
      price: bar.c,
      reason: `最近 ${stall.recent.count} 根高低差收到 ${stall.recent.range.toFixed(2)}，比前一段 ${stall.prior.range.toFixed(2)} 明顯收斂，方向暫時停住。`,
    };
  }

  if ((trend.kind === "up" && isUp(bar) && bar.c >= (prev?.c ?? bar.c)) || (trend.kind === "down" && isDown(bar) && bar.c <= (prev?.c ?? bar.c))) {
    return {
      index,
      kind: "trend",
      direction: trend.kind === "up" ? "up" : "down",
      price: bar.c,
      reason:
        trend.kind === "up"
          ? "收盤延續墊高，低點尚未破壞上升結構。"
          : "收盤延續下移，高點尚未破壞下降結構。",
    };
  }

  return null;
}

function summarizeStage(trend, moments) {
  const priority = ["reversal", "breakout", "stall", "trend"];
  for (const kind of priority) {
    const hit = [...moments].reverse().find((moment) => moment.kind === kind);
    if (hit) {
      return {
        kind,
        label: KIND_LABEL[kind],
        index: hit.index,
        reason: hit.reason,
      };
    }
  }
  if (trend.kind === "range") {
    return { kind: "stall", label: "停滯", index: null, reason: trend.reason };
  }
  return { kind: "trend", label: trend.label, index: null, reason: trend.reason };
}

export function explainForPlayer(analysis) {
  const lines = [
    `這段先看成「${analysis.trend.label}」。${analysis.trend.reason}`,
    `目前關卡重點是「${analysis.stage.label}」。${analysis.stage.reason}`,
  ];
  if (analysis.levels.resistance.length) {
    lines.push(
      `壓力看 ${analysis.levels.resistance
        .map((level) => `${level.label} ${level.price.toFixed(2)}（碰 ${level.touches} 次）`)
        .join("、")}。`,
    );
  }
  if (analysis.levels.support.length) {
    lines.push(
      `支撐看 ${analysis.levels.support
        .map((level) => `${level.label} ${level.price.toFixed(2)}（碰 ${level.touches} 次）`)
        .join("、")}。`,
    );
  }
  lines.push("這些標註只幫你練習讀圖，不是買賣建議。");
  return lines;
}

export function analyzeSegment(bars, options = {}) {
  const atr = averageTrueRange(bars, options.atrPeriod ?? ANALYSIS.atrPeriod);
  const swings = findSwings(bars, options.swingRadius ?? ANALYSIS.swingRadius);
  const levels = buildLevels(bars, swings, atr || 0.2);
  const trend = classifyTrend(bars, swings);
  const moments = [];
  const start = Math.max(ANALYSIS.swingRadius, 1);
  for (let i = start; i < bars.length; i += 1) {
    const moment = classifyBar(bars, i, { atr: atr || 0.2, swings, levels, trend });
    if (!moment) continue;
    const prevSame = [...moments].reverse().find((item) => item.kind === moment.kind);
    if (moment.kind === "stall" && prevSame && i - prevSame.index <= ANALYSIS.stallBars) {
      continue;
    }
    if (
      moment.kind === "reversal" &&
      prevSame &&
      prevSame.direction === moment.direction &&
      i - prevSame.index <= 2
    ) {
      continue;
    }
    moments.push(moment);
  }
  const stage = summarizeStage(trend, moments);
  const analysis = { atr, swings, levels, trend, moments, stage };
  analysis.explanation = explainForPlayer(analysis);
  return analysis;
}

export function momentAt(analysis, index) {
  const hits = analysis.moments.filter((moment) => moment.index === index);
  const priority = ["reversal", "breakout", "stall", "trend"];
  for (const kind of priority) {
    const hit = hits.find((moment) => moment.kind === kind);
    if (hit) return hit;
  }
  return null;
}

export function beatForMoment(moment) {
  if (!moment) return null;
  if (moment.kind === "breakout") return "zoomIn";
  if (moment.kind === "reversal") return "shake";
  if (moment.kind === "stall") return "zoomOut";
  return null;
}

export function effectForBar(bar, atr, moment) {
  const body = bodySize(bar);
  const range = Math.max(bar.h - bar.l, 0.0001);
  if (moment?.kind === "stall") return "pulse";
  if (moment?.kind === "breakout" && moment.direction === "up") return "flameBurst";
  if (moment?.kind === "breakout" && moment.direction === "down") return "frostShatter";
  if (moment?.kind === "reversal" && moment.direction === "down") return "inkTide";
  if (moment?.kind === "reversal" && moment.direction === "up") return "flameBurst";
  if (isUp(bar) && body >= atr * ANALYSIS.flameBodyAtr && body / range >= 0.45) {
    return body >= atr * ANALYSIS.strongBodyAtr ? "flame" : "ember";
  }
  if (isDown(bar) && body >= atr * ANALYSIS.flameBodyAtr && body / range >= 0.45) {
    return body >= atr * ANALYSIS.strongBodyAtr ? "inkTide" : "drip";
  }
  return null;
}

export { KIND_LABEL };
