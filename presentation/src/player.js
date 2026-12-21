import { analyzeSegment, beatForMoment, effectForBar, momentAt } from "./analyze.js";
import { createCamera } from "./camera.js";
import { drawChart, resizeCanvas } from "./chart.js";
import { TIMING } from "./config.js";
import {
  createDialoguePicker,
  fillGroupName,
  getCastMember,
  situationForMoment,
} from "./dialogue.js";

export function createStage(canvas, options = {}) {
  const ctx = canvas.getContext("2d");
  const reducedMotion =
    options.reducedMotion ??
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ??
    false;
  const camera = createCamera({ reducedMotion });
  const dialogue = createDialoguePicker({
    groupName: options.groupName,
    provider: options.dialogueProvider,
    bank: options.dialogueBank,
  });
  const state = {
    source: [],
    visibleCount: 0,
    playing: false,
    lastStepAt: 0,
    analysis: null,
    effects: [],
    highlightIndex: -1,
    lastBeatAt: -Infinity,
    holdUntil: 0,
    dialogue: null,
    latestCandle: null,
    running: true,
  };

  const listeners = new Set();

  function visibleBars() {
    return state.source.slice(0, state.visibleCount);
  }

  function drawNow(now = performance.now()) {
    const cam = camera.update(now);
    const drawn = drawChart(ctx, canvas, {
      bars: visibleBars(),
      analysis: state.analysis,
      camera: cam,
      effects: state.effects,
      now,
      highlightIndex: state.highlightIndex,
    });
    state.latestCandle = drawn?.latestCandle ?? null;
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
      dialogue: state.dialogue,
      latestCandle: state.latestCandle,
      groupName: dialogue.getGroupName(),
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
    maybeSpeak(moment, now);
  }

  function maybeSpeak(moment, now) {
    const situation = situationForMoment(moment);
    if (!situation || situation === "trend") return;
    const line = dialogue.pick(moment, { analysis: state.analysis, bars: visibleBars() });
    if (!line) return;
    state.dialogue = { ...line, startedAt: now, moment };
    state.holdUntil = now + TIMING.dialogueMs;
    camera.lockLiveCandle(now);
    options.onDialogue?.(state.dialogue);
  }

  function showDialogue(line) {
    const member = getCastMember(line?.speaker || line?.speakerId || "guan");
    const next = line?.text
      ? {
          speakerId: member.id,
          speakerName: line.speakerName || member.name,
          reaction: line.reaction || member.reaction,
          accent: member.accent,
          hair: member.hair,
          text: fillGroupName(line.text, dialogue.getGroupName()),
          sourceText: line.text,
          situation: line.situation ?? null,
          emotion: line.emotion ?? null,
        }
      : dialogue.pick({ kind: line?.situation || "breakout" }, { analysis: state.analysis });
    state.dialogue = next ? { ...next, startedAt: performance.now() } : null;
    state.holdUntil = performance.now() + TIMING.dialogueMs;
    if (state.dialogue) camera.lockLiveCandle(performance.now());
    emit();
    return state.dialogue;
  }

  function clearDialogue() {
    state.dialogue = null;
    state.holdUntil = 0;
    camera.unlockLiveCandle();
  }

  function load(bars) {
    state.source = bars.map((bar) => ({ ...bar }));
    state.visibleCount = 0;
    state.playing = false;
    state.effects = [];
    state.highlightIndex = -1;
    clearDialogue();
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
      clearDialogue();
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
    clearDialogue();
    camera.reset();
    refreshAnalysis();
    emit();
  }

  function showAll() {
    state.visibleCount = state.source.length;
    state.playing = false;
    refreshAnalysis();
    state.highlightIndex = state.visibleCount - 1;
    const stageKind = state.analysis?.stage?.kind;
    const stageMoment = ["breakout", "reversal", "stall"].includes(stageKind)
      ? { kind: stageKind, direction: "flat" }
      : [...(state.analysis?.moments ?? [])].reverse().find((moment) => moment.kind !== "trend");
    maybeSpeak(stageMoment, performance.now());
    emit();
  }

  function triggerBeat(beat) {
    camera.play(beat, performance.now(), 0.72);
    const stageKind = state.analysis?.stage?.kind;
    const situation = ["breakout", "reversal", "stall"].includes(stageKind)
      ? stageKind
      : beat === "zoomIn"
        ? "breakout"
        : beat === "shake"
          ? "reversal"
          : "stall";
    maybeSpeak({ kind: situation, direction: "flat" }, performance.now());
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
      if (now >= state.holdUntil && now - state.lastStepAt >= TIMING.candleMs + 80) {
        state.lastStepAt = now;
        revealNext(now);
      }
    }
    if (state.dialogue && now - state.dialogue.startedAt >= TIMING.dialogueMs) {
      clearDialogue();
      emit();
    }
    const cam = camera.update(now);
    state.effects = state.effects.filter((item) => now - item.startedAt < TIMING.effectMs);
    const drawn = drawChart(ctx, canvas, {
      bars: visibleBars(),
      analysis: state.analysis,
      camera: cam,
      effects: state.effects,
      now,
      highlightIndex: state.highlightIndex,
    });
    state.latestCandle = drawn?.latestCandle ?? null;
    options.onFrame?.(snapshot());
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
    showDialogue,
    setGroupName: (name) => {
      dialogue.setGroupName(name);
      if (state.dialogue?.sourceText) {
        state.dialogue = {
          ...state.dialogue,
          text: fillGroupName(state.dialogue.sourceText, dialogue.getGroupName()),
        };
      }
      emit();
    },
    setDialogueProvider: (provider) => dialogue.setProvider(provider),
    setDialogueBank: (bank) => dialogue.setBank(bank),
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
