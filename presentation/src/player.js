import { analyzeSegment, beatForMoment, effectForBar, momentAt } from "./analyze.js";
import { createCamera } from "./camera.js";
import { drawChart, resizeCanvas } from "./chart.js";
import { TIMING } from "./config.js";

export function createStage(canvas, options = {}) {
  const ctx = canvas.getContext("2d");
  const reducedMotion =
    options.reducedMotion ??
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ??
    false;
  const camera = createCamera({ reducedMotion });
  const state = {
    source: [],
    visibleCount: 0,
    playing: false,
    lastStepAt: 0,
    analysis: null,
    effects: [],
    highlightIndex: -1,
    lastBeatAt: -Infinity,
    running: true,
  };

  const listeners = new Set();

  function visibleBars() {
    return state.source.slice(0, state.visibleCount);
  }

  function drawNow(now = performance.now()) {
    const cam = camera.update(now);
    drawChart(ctx, canvas, {
      bars: visibleBars(),
      analysis: state.analysis,
      camera: cam,
      effects: state.effects,
      now,
      highlightIndex: state.highlightIndex,
    });
  }

  function emit() {
    const payload = snapshot();
    for (const listener of listeners) listener(payload);
    drawNow();
  }

  function snapshot() {
    return {
      bars: visibleBars(),
      analysis: state.analysis,
      playing: state.playing,
      visibleCount: state.visibleCount,
      total: state.source.length,
      highlightIndex: state.highlightIndex,
      camera: camera.snapshot(),
    };
  }

  function refreshAnalysis() {
    const bars = visibleBars();
    state.analysis = bars.length ? analyzeSegment(bars) : null;
  }

  function spawnEffect(index, kind, now) {
    if (!kind) return;
    state.effects = state.effects.filter((item) => now - item.startedAt < TIMING.effectMs);
    state.effects.push({ index, kind, startedAt: now });
  }

  function applyBarPresentation(index, now) {
    const bars = visibleBars();
    const bar = bars[index];
    if (!bar || !state.analysis) return;
    const moment = momentAt(state.analysis, index);
    const beat = beatForMoment(moment);
    if (beat && now - state.lastBeatAt >= TIMING.minBeatGapMs) {
      const focusX = bars.length <= 1 ? 0.5 : index / (bars.length - 1);
      camera.play(beat, now, 0.35 + focusX * 0.5);
      state.lastBeatAt = now;
    }
    spawnEffect(index, effectForBar(bar, state.analysis.atr || 0.2, moment), now);
    state.highlightIndex = index;
  }

  function load(bars) {
    state.source = bars.map((bar) => ({ ...bar }));
    state.visibleCount = 0;
    state.playing = false;
    state.effects = [];
    state.highlightIndex = -1;
    camera.reset();
    refreshAnalysis();
    emit();
  }

  function revealNext(now = performance.now()) {
    if (state.visibleCount >= state.source.length) {
      state.playing = false;
      emit();
      return false;
    }
    state.visibleCount += 1;
    refreshAnalysis();
    applyBarPresentation(state.visibleCount - 1, now);
    emit();
    return true;
  }

  function play() {
    if (state.visibleCount >= state.source.length) {
      state.visibleCount = 0;
      state.effects = [];
      camera.reset();
    }
    state.playing = true;
    state.lastStepAt = 0;
    emit();
  }

  function pause() {
    state.playing = false;
    emit();
  }

  function reset() {
    state.visibleCount = 0;
    state.playing = false;
    state.effects = [];
    state.highlightIndex = -1;
    camera.reset();
    refreshAnalysis();
    emit();
  }

  function showAll() {
    state.visibleCount = state.source.length;
    state.playing = false;
    refreshAnalysis();
    state.highlightIndex = state.visibleCount - 1;
    emit();
  }

  function triggerBeat(beat) {
    camera.play(beat, performance.now(), 0.72);
    emit();
  }

  function triggerEffect(kind) {
    const index = Math.max(0, state.visibleCount - 1);
    if (state.visibleCount === 0) return;
    spawnEffect(index, kind, performance.now());
    emit();
  }

  function frame(now) {
    if (!state.running) return;
    if (state.playing) {
      if (!state.lastStepAt) state.lastStepAt = now;
      if (now - state.lastStepAt >= TIMING.candleMs + 80) {
        state.lastStepAt = now;
        revealNext(now);
      }
    }
    const cam = camera.update(now);
    state.effects = state.effects.filter((item) => now - item.startedAt < TIMING.effectMs);
    drawChart(ctx, canvas, {
      bars: visibleBars(),
      analysis: state.analysis,
      camera: cam,
      effects: state.effects,
      now,
      highlightIndex: state.highlightIndex,
    });
    requestAnimationFrame(frame);
  }

  function onResize() {
    resizeCanvas(canvas);
  }

  window.addEventListener("resize", onResize);
  onResize();
  requestAnimationFrame(frame);

  return {
    load,
    play,
    pause,
    reset,
    step: () => revealNext(),
    showAll,
    triggerBeat,
    triggerEffect,
    snapshot,
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
    destroy() {
      state.running = false;
      window.removeEventListener("resize", onResize);
    },
  };
}
