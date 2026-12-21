"""Load the vendored sample catalog and session bar files."""

from __future__ import annotations

import json
from pathlib import Path

from data.pipeline.bars import read_bars_csv

DATA_ROOT = Path(__file__).resolve().parents[1]
SAMPLE_ROOT = DATA_ROOT / "sample"
MANIFEST_PATH = SAMPLE_ROOT / "manifest.json"


def load_catalog(manifest_path: Path | None = None) -> dict:
    path = manifest_path or MANIFEST_PATH
    with path.open(encoding="utf-8") as fh:
        catalog = json.load(fh)
    if "sessions" not in catalog:
        raise ValueError(f"{path} has no sessions")
    return catalog


def session_path(session: dict, sample_root: Path | None = None) -> Path:
    root = sample_root or SAMPLE_ROOT
    rel = session.get("bars_path")
    if not rel:
        raise ValueError(f"session missing bars_path: {session}")
    return root / rel


def load_session_bars(session: dict, sample_root: Path | None = None) -> list[dict]:
    return read_bars_csv(session_path(session, sample_root))
