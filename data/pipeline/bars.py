"""Read and write normalized 1-minute OHLCV session files."""

from __future__ import annotations

import csv
from datetime import datetime
from pathlib import Path

from data.pipeline.iex_hist import Bar

BAR_FIELDS = ("time", "open", "high", "low", "close", "volume")


def write_bars_csv(path: Path, bars: list[Bar]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(fh, fieldnames=BAR_FIELDS)
        writer.writeheader()
        for bar in bars:
            writer.writerow(bar.as_row())


def read_bars_csv(path: Path) -> list[dict[str, str | float | int]]:
    rows: list[dict[str, str | float | int]] = []
    with path.open(newline="", encoding="utf-8") as fh:
        reader = csv.DictReader(fh)
        missing = [name for name in BAR_FIELDS if name not in (reader.fieldnames or [])]
        if missing:
            raise ValueError(f"{path} missing columns: {missing}")
        for raw in reader:
            rows.append(
                {
                    "time": raw["time"],
                    "open": float(raw["open"]),
                    "high": float(raw["high"]),
                    "low": float(raw["low"]),
                    "close": float(raw["close"]),
                    "volume": int(float(raw["volume"])),
                }
            )
    _validate_bars(path, rows)
    return rows


def _validate_bars(path: Path, rows: list[dict[str, str | float | int]]) -> None:
    prev: datetime | None = None
    for i, row in enumerate(rows):
        ts = datetime.fromisoformat(str(row["time"]))
        if prev is not None and ts <= prev:
            raise ValueError(f"{path} timestamps not strictly increasing at row {i}")
        prev = ts
        o, h, l, c = (float(row[k]) for k in ("open", "high", "low", "close"))
        if min(o, h, l, c) <= 0:
            raise ValueError(f"{path} non-positive price at row {i}")
        if h < max(o, c) or l > min(o, c) or h < l:
            raise ValueError(f"{path} OHLC inconsistency at row {i}")
        if int(row["volume"]) < 0:
            raise ValueError(f"{path} negative volume at row {i}")
