import { CAMERA, TIMING } from "./config.js";

function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function createCamera(options = {}) {
  const reducedMotion = Boolean(options.reducedMotion);
  const state = {
    zoom: CAMERA.restZoom,
    panX: 0,
    panY: 0,
    shakeX: 0,
    shakeY: 0,
    beat: null,
    startedAt: 0,
    lastBeatAt: -Infinity,
    focusX: 0.5,
    locked: false,
  };

  function snapshot() {
    return { ...state };
  }

  function canBeat(now) {
    return now - state.lastBeatAt >= TIMING.minBeatGapMs;
  }

  function play(beat, now, focusX = 0.72) {
    if (!beat) return false;
    if (state.locked) return false;
    if (!canBeat(now) && state.beat) return false;
    state.beat = beat;
    state.startedAt = now;
    state.lastBeatAt = now;
    state.focusX = focusX;
    return true;
  }

  function lockLiveCandle(now) {
    state.locked = true;
    state.beat = "zoomIn";
    state.startedAt = now;
    state.lastBeatAt = now;
    state.zoom = CAMERA.zoomIn;
    state.panX = 0;
    state.shakeX = 0;
    state.shakeY = 0;
  }

  function unlockLiveCandle() {
    state.locked = false;
    state.beat = null;
    state.zoom = CAMERA.restZoom;
    state.panX = 0;
    state.shakeX = 0;
    state.shakeY = 0;
  }

  function update(now) {
    if (state.locked) {
      if (reducedMotion) {
        state.zoom = CAMERA.zoomIn;
        state.panX = 0;
        state.shakeX = 0;
        state.shakeY = 0;
        return snapshot();
      }
      const pulse = Math.sin(now / 140) * CAMERA.livePulse;
      state.zoom = CAMERA.zoomIn + pulse;
      state.panX = 0;
      state.shakeX = Math.sin(now / 70) * 1.4;
      state.shakeY = Math.cos(now / 90) * 1.1;
      return snapshot();
    }

    if (!state.beat) {
      state.shakeX = 0;
      state.shakeY = 0;
      return snapshot();
    }

    const elapsed = now - state.startedAt;
    const inMs = reducedMotion ? 80 : TIMING.beatInMs;
    const holdMs = reducedMotion ? 120 : TIMING.beatHoldMs;
    const outMs = reducedMotion ? 80 : TIMING.beatOutMs;
    const total = inMs + holdMs + outMs;

    if (state.beat === "shake") {
      const shakeMs = reducedMotion ? 0 : CAMERA.shakeMs;
      if (elapsed < shakeMs) {
        const decay = 1 - elapsed / shakeMs;
        const wave = Math.sin(elapsed / 18);
        state.shakeX = wave * CAMERA.shakePx * decay;
        state.shakeY = Math.cos(elapsed / 15) * CAMERA.shakePx * 0.55 * decay;
      } else {
        state.shakeX = 0;
        state.shakeY = 0;
      }
      state.zoom = CAMERA.restZoom;
      state.panX = 0;
      if (elapsed >= Math.max(shakeMs, holdMs)) {
        state.beat = null;
      }
      return snapshot();
    }

    const targetZoom = state.beat === "zoomIn" ? CAMERA.zoomIn : CAMERA.zoomOut;
    const targetPan = 0;

    if (elapsed < inMs) {
      const t = easeInOut(elapsed / inMs);
      state.zoom = lerp(CAMERA.restZoom, targetZoom, t);
      state.panX = lerp(0, targetPan, t);
    } else if (elapsed < inMs + holdMs) {
      state.zoom = targetZoom;
      state.panX = targetPan;
    } else if (elapsed < total) {
      const t = easeInOut((elapsed - inMs - holdMs) / outMs);
      state.zoom = lerp(targetZoom, CAMERA.restZoom, t);
      state.panX = lerp(targetPan, 0, t);
    } else {
      state.zoom = CAMERA.restZoom;
      state.panX = 0;
      state.beat = null;
    }
    return snapshot();
  }

  function reset() {
    state.zoom = CAMERA.restZoom;
    state.panX = 0;
    state.panY = 0;
    state.shakeX = 0;
    state.shakeY = 0;
    state.beat = null;
    state.locked = false;
  }

  return { play, update, reset, snapshot, canBeat, lockLiveCandle, unlockLiveCandle };
}
