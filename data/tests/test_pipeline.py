"""Offline tests for parsing, bar validation, segmentation, and random pick."""

from __future__ import annotations

import gzip
import io
import json
import random
import struct
import tempfile
import unittest
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from data.pipeline.bars import read_bars_csv, write_bars_csv
from data.pipeline.catalog import load_catalog, load_session_bars
from data.pipeline.iex_hist import (
    TOPS_MAGIC,
    Bar,
    parse_tops_stream,
    trades_to_minute_bars,
)
from data.pipeline.segments import cut_session, pick_random_segment, pick_random_session

ET = ZoneInfo("America/New_York")


def _trade_message(symbol: str, ts_ns: int, size: int, price: float, trade_id: int, flags: int = 0) -> bytes:
    body = bytearray(38)
    body[0] = 0x54
    body[1] = flags
    struct.pack_into("<q", body, 2, ts_ns)
    padded = symbol.upper().ljust(8).encode("ascii")
    body[10:18] = padded
    struct.pack_into("<I", body, 18, size)
    struct.pack_into("<q", body, 22, int(round(price * 10000)))
    struct.pack_into("<q", body, 30, trade_id)
    return struct.pack("<H", len(body)) + bytes(body)


def _segment(messages: list[bytes]) -> bytes:
    payload = b"".join(messages)
    header = bytearray(40)
    header[0:8] = TOPS_MAGIC
    struct.pack_into("<h", header, 12, len(payload))
    struct.pack_into("<h", header, 14, len(messages))
    return bytes(header) + payload


class ParserTests(unittest.TestCase):
    def test_parse_and_aggregate_rth_minute_bars(self) -> None:
        session = date(2026, 12, 18)
        t0 = datetime(2026, 12, 18, 9, 30, 5, tzinfo=ET)
        t1 = datetime(2026, 12, 18, 9, 30, 40, tzinfo=ET)
        t2 = datetime(2026, 12, 18, 9, 31, 1, tzinfo=ET)
        pre = datetime(2026, 12, 18, 9, 0, 0, tzinfo=ET)
        messages = [
            _trade_message("AAPL", int(pre.timestamp() * 1e9), 10, 100.0, 1, flags=0x40),
            _trade_message("AAPL", int(t0.timestamp() * 1e9), 100, 190.10, 2),
            _trade_message("AAPL", int(t1.timestamp() * 1e9), 50, 190.40, 3),
            _trade_message("MSFT", int(t1.timestamp() * 1e9), 20, 400.00, 4),
            _trade_message("AAPL", int(t2.timestamp() * 1e9), 25, 190.20, 5),
        ]
        capture = b"pcapng-prefix" + _segment(messages) + b"trailer"
        trades, broken = parse_tops_stream(io.BytesIO(capture), symbols={"AAPL"})
        self.assertEqual(broken, set())
        self.assertEqual([t.trade_id for t in trades], [1, 2, 3, 5])
        bars = trades_to_minute_bars(trades, session, symbols={"AAPL"})["AAPL"]
        self.assertEqual(len(bars), 2)
        self.assertEqual(bars[0].open, 190.10)
        self.assertEqual(bars[0].high, 190.40)
        self.assertEqual(bars[0].low, 190.10)
        self.assertEqual(bars[0].close, 190.40)
        self.assertEqual(bars[0].volume, 150)
        self.assertEqual(bars[1].close, 190.20)

    def test_gzip_roundtrip_parser(self) -> None:
        ts = datetime(2026, 12, 18, 10, 0, 1, tzinfo=ET)
        capture = _segment([_trade_message("SPY", int(ts.timestamp() * 1e9), 10, 500.25, 9)])
        raw = gzip.compress(capture)
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as gz:
            trades, _ = parse_tops_stream(gz, symbols={"SPY"})
        self.assertEqual(len(trades), 1)
        self.assertEqual(trades[0].price, 500.25)


class SegmentTests(unittest.TestCase):
    def test_cut_session_keeps_playable_tail(self) -> None:
        bars = [{"time": str(i), "open": 1, "high": 1, "low": 1, "close": 1, "volume": 1} for i in range(37)]
        windows = cut_session(bars, segment_bars=15, min_segment_bars=5)
        self.assertEqual([len(w) for w in windows], [15, 15, 7])

    def test_csv_validation_and_sample_pick(self) -> None:
        catalog = load_catalog()
        self.assertGreaterEqual(len(catalog["sessions"]), 1)
        session = catalog["sessions"][0]
        bars = load_session_bars(session)
        self.assertGreaterEqual(len(bars), 30)
        rng = random.Random(7)
        segment = pick_random_segment(rng=rng, catalog=catalog)
        self.assertEqual(len(segment["bars"][0]), 6)
        self.assertIn("time", segment["bars"][0])
        picked = pick_random_session(rng=random.Random(7), catalog=catalog)
        self.assertGreaterEqual(len(picked["segments"]), 1)
        replayed = [bar for window in picked["segments"] for bar in window["bars"]]
        self.assertEqual(replayed[0]["time"], load_session_bars(
            next(s for s in catalog["sessions"] if s["session_id"] == picked["session_id"])
        )[0]["time"])

    def test_write_read_bars(self) -> None:
        bars = [
            Bar(
                time=datetime(2026, 12, 18, 9, 30, tzinfo=ET),
                open=10.0,
                high=10.2,
                low=9.9,
                close=10.1,
                volume=100,
            )
        ]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bars.csv"
            write_bars_csv(path, bars)
            rows = read_bars_csv(path)
        self.assertEqual(rows[0]["close"], 10.1)
        self.assertEqual(rows[0]["volume"], 100)


if __name__ == "__main__":
    unittest.main()
