"""Offline tests for parsing, bar validation, segmentation, and random pick."""

from __future__ import annotations

import gzip
import io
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


def _quote_message(
    symbol: str,
    ts_ns: int,
    bid: float,
    ask: float,
    bid_size: int,
    ask_size: int,
    flags: int = 0,
) -> bytes:
    body = bytearray(42)
    body[0] = 0x51
    body[1] = flags
    struct.pack_into("<q", body, 2, ts_ns)
    body[10:18] = symbol.upper().ljust(8).encode("ascii")
    struct.pack_into("<I", body, 18, bid_size)
    struct.pack_into("<q", body, 22, int(round(bid * 10000)))
    struct.pack_into("<q", body, 30, int(round(ask * 10000)))
    struct.pack_into("<I", body, 38, ask_size)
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
        quote_pre = datetime(2026, 12, 18, 9, 29, 50, tzinfo=ET)
        quote_mid = datetime(2026, 12, 18, 9, 30, 20, tzinfo=ET)
        messages = [
            _quote_message("AAPL", int(quote_pre.timestamp() * 1e9), 189.90, 190.00, 200, 300),
            _trade_message("AAPL", int(pre.timestamp() * 1e9), 10, 100.0, 1, flags=0x40),
            _trade_message("AAPL", int(t0.timestamp() * 1e9), 100, 190.10, 2),
            _quote_message("AAPL", int(quote_mid.timestamp() * 1e9), 190.05, 190.15, 150, 175),
            _trade_message("AAPL", int(t1.timestamp() * 1e9), 50, 190.40, 3),
            _trade_message("MSFT", int(t1.timestamp() * 1e9), 20, 400.00, 4),
            _trade_message("AAPL", int(t2.timestamp() * 1e9), 25, 190.20, 5),
        ]
        capture = b"pcapng-prefix" + _segment(messages) + b"trailer"
        trades, quotes, broken = parse_tops_stream(io.BytesIO(capture), symbols={"AAPL"})
        self.assertEqual(broken, set())
        self.assertEqual([t.trade_id for t in trades], [1, 2, 3, 5])
        self.assertEqual(len(quotes), 2)
        bars = trades_to_minute_bars(trades, session, symbols={"AAPL"}, quotes=quotes)["AAPL"]
        self.assertEqual(len(bars), 2)
        self.assertEqual(bars[0].open, 190.10)
        self.assertEqual(bars[0].high, 190.40)
        self.assertEqual(bars[0].low, 190.10)
        self.assertEqual(bars[0].close, 190.40)
        self.assertEqual(bars[0].volume, 150)
        self.assertEqual(bars[0].trade_count, 2)
        self.assertEqual(bars[0].bid, 190.05)
        self.assertEqual(bars[0].ask, 190.15)
        self.assertEqual(bars[0].bid_size, 150)
        self.assertEqual(bars[0].ask_size, 175)
        self.assertEqual(bars[1].close, 190.20)
        self.assertEqual(bars[1].trade_count, 1)
        self.assertEqual(bars[1].bid, 190.05)
        self.assertEqual(bars[1].ask, 190.15)

    def test_gzip_roundtrip_parser(self) -> None:
        ts = datetime(2026, 12, 18, 10, 0, 1, tzinfo=ET)
        capture = _segment([_trade_message("SPY", int(ts.timestamp() * 1e9), 10, 500.25, 9)])
        raw = gzip.compress(capture)
        with gzip.GzipFile(fileobj=io.BytesIO(raw)) as gz:
            trades, quotes, _ = parse_tops_stream(gz, symbols={"SPY"})
        self.assertEqual(len(trades), 1)
        self.assertEqual(trades[0].price, 500.25)
        self.assertEqual(quotes, [])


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
        self.assertEqual(
            set(bars[0]),
            {
                "time",
                "open",
                "high",
                "low",
                "close",
                "volume",
                "trade_count",
                "bid",
                "ask",
                "bid_size",
                "ask_size",
            },
        )
        rng = random.Random(7)
        segment = pick_random_segment(rng=rng, catalog=catalog)
        self.assertIn("volume", segment["bars"][0])
        self.assertIn("bid", segment["bars"][0])
        self.assertIn("ask", segment["bars"][0])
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
                trade_count=4,
                bid=10.0,
                ask=10.2,
                bid_size=300,
                ask_size=200,
            )
        ]
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "bars.csv"
            write_bars_csv(path, bars)
            rows = read_bars_csv(path)
        self.assertEqual(rows[0]["close"], 10.1)
        self.assertEqual(rows[0]["volume"], 100)
        self.assertEqual(rows[0]["trade_count"], 4)
        self.assertEqual(rows[0]["bid"], 10.0)
        self.assertEqual(rows[0]["ask_size"], 200)


if __name__ == "__main__":
    unittest.main()
