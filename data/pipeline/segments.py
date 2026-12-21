"""Cut a trading session into replay segments and pick at random."""

from __future__ import annotations

import random
from typing import Any

from data.pipeline.catalog import load_catalog, load_session_bars

DEFAULT_SEGMENT_BARS = 15
MIN_SEGMENT_BARS = 5


def cut_session(
    bars: list[dict[str, Any]],
    segment_bars: int = DEFAULT_SEGMENT_BARS,
    min_segment_bars: int = MIN_SEGMENT_BARS,
) -> list[list[dict[str, Any]]]:
    """Split one session's bars into consecutive windows.

    A session is one symbol on one trading day. Windows do not overlap and do
    not cross into another day. The last window is kept only when it still has
    enough bars for a playable beat.
    """
    if segment_bars < 1:
        raise ValueError("segment_bars must be >= 1")
    segments: list[list[dict[str, Any]]] = []
    for start in range(0, len(bars), segment_bars):
        window = bars[start : start + segment_bars]
        if len(window) >= min_segment_bars:
            segments.append(window)
    return segments


def _session_segments(
    session: dict[str, Any],
    segment_bars: int,
    min_segment_bars: int,
) -> list[dict[str, Any]]:
    bars = load_session_bars(session)
    windows = cut_session(bars, segment_bars, min_segment_bars)
    packed = []
    for index, window in enumerate(windows):
        packed.append(
            {
                "session_id": session["session_id"],
                "symbol": session["symbol"],
                "session_date": session["session_date"],
                "segment_index": index,
                "segment_count": len(windows),
                "interval": session.get("interval", "1m"),
                "timezone": session.get("timezone", "America/New_York"),
                "source": session.get("source", "IEX HIST TOPS"),
                "bars": window,
            }
        )
    return packed


def pick_random_session(
    rng: random.Random | None = None,
    catalog: dict | None = None,
    segment_bars: int = DEFAULT_SEGMENT_BARS,
    min_segment_bars: int = MIN_SEGMENT_BARS,
) -> dict[str, Any]:
    """Pick one historical session and return it already cut into segments."""
    rng = rng or random.Random()
    catalog = catalog or load_catalog()
    sessions = [s for s in catalog["sessions"] if s.get("bar_count", 0) >= min_segment_bars]
    if not sessions:
        raise RuntimeError("catalog has no playable sessions")
    session = rng.choice(sessions)
    segments = _session_segments(session, segment_bars, min_segment_bars)
    if not segments:
        raise RuntimeError(f"session {session['session_id']} produced no segments")
    return {
        "session_id": session["session_id"],
        "symbol": session["symbol"],
        "session_date": session["session_date"],
        "interval": session.get("interval", "1m"),
        "timezone": session.get("timezone", "America/New_York"),
        "source": session.get("source", "IEX HIST TOPS"),
        "segment_bars": segment_bars,
        "segments": segments,
    }


def pick_random_segment(
    rng: random.Random | None = None,
    catalog: dict | None = None,
    segment_bars: int = DEFAULT_SEGMENT_BARS,
    min_segment_bars: int = MIN_SEGMENT_BARS,
) -> dict[str, Any]:
    """Pick one random replay segment from the catalog."""
    rng = rng or random.Random()
    catalog = catalog or load_catalog()
    sessions = [s for s in catalog["sessions"] if s.get("bar_count", 0) >= min_segment_bars]
    if not sessions:
        raise RuntimeError("catalog has no playable sessions")
    # Weight by session so a long day is not more likely only because it has
    # more bars; then pick a segment inside the chosen session.
    session = rng.choice(sessions)
    segments = _session_segments(session, segment_bars, min_segment_bars)
    if not segments:
        raise RuntimeError(f"session {session['session_id']} produced no segments")
    return rng.choice(segments)
