"""Download and parse IEX HIST TOPS captures into 1-minute OHLCV bars.

IEX publishes free historical TOPS captures. The public website currently says
direct HIST downloads are closed, but the GCS objects have remained readable.
Each daily file is about 10–20 GB compressed, so this module streams and never
keeps the pcap.
"""

from __future__ import annotations

import gzip
import struct
import urllib.error
import urllib.request
from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime, time, timezone
from typing import BinaryIO, Iterable
from zoneinfo import ZoneInfo

ET = ZoneInfo("America/New_York")
UTC = timezone.utc

TOPS_MAGIC = bytes([0x01, 0x00, 0x03, 0x80, 0x01, 0x00, 0x00, 0x00])
TRADE_REPORT = 0x54
TRADE_BREAK = 0x42
EXTENDED_HOURS = 0x40
RTH_START = time(9, 30)
RTH_END = time(16, 0)

HIST_URL = (
    "https://storage.googleapis.com/iex/data/feeds/{ymd}/{ymd}_IEXTP1_TOPS1.6.pcap.gz"
)
USER_AGENT = "DaytradeHeroes/0.1 (historical practice game; IEX HIST)"

IEX_ATTRIBUTION = (
    "Data provided for free by IEX. By accessing or using IEX Historical Data, "
    "you agree to the IEX Historical Data Terms of Use."
)
IEX_TERMS_URL = "https://www.iex.io/legal/hist-data-terms"


@dataclass(frozen=True)
class Trade:
    ts_ns: int
    symbol: str
    size: int
    price: float
    trade_id: int
    flags: int


@dataclass
class Bar:
    time: datetime
    open: float
    high: float
    low: float
    close: float
    volume: int

    def as_row(self) -> dict[str, str | float | int]:
        return {
            "time": self.time.isoformat(),
            "open": self.open,
            "high": self.high,
            "low": self.low,
            "close": self.close,
            "volume": self.volume,
        }


def hist_url(session_date: date) -> str:
    return HIST_URL.format(ymd=session_date.strftime("%Y%m%d"))


def head_hist(session_date: date, timeout: int = 30) -> tuple[bool, int | None]:
    req = urllib.request.Request(
        hist_url(session_date), method="HEAD", headers={"User-Agent": USER_AGENT}
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            length = resp.headers.get("Content-Length")
            return True, int(length) if length else None
    except urllib.error.HTTPError as exc:
        return False, exc.code
    except urllib.error.URLError:
        return False, None


def _parse_trade(body: bytes) -> Trade | None:
    if len(body) < 38 or body[0] not in (TRADE_REPORT, TRADE_BREAK):
        return None
    flags = body[1]
    ts_ns = struct.unpack_from("<q", body, 2)[0]
    symbol = body[10:18].decode("ascii", "replace").strip()
    size = struct.unpack_from("<I", body, 18)[0]
    price_int = struct.unpack_from("<q", body, 22)[0]
    trade_id = struct.unpack_from("<q", body, 30)[0]
    if not symbol or size <= 0 or price_int <= 0:
        return None
    return Trade(
        ts_ns=ts_ns,
        symbol=symbol,
        size=size,
        price=price_int / 10000.0,
        trade_id=trade_id,
        flags=flags,
    )


def parse_tops_stream(
    stream: BinaryIO, symbols: set[str] | None = None
) -> tuple[list[Trade], set[int]]:
    """Parse a decompressed TOPS capture. Returns trades and broken trade ids."""
    buf = bytearray()
    wanted = {s.upper() for s in symbols} if symbols else None
    trades: list[Trade] = []
    broken: set[int] = set()

    def drain(final: bool) -> None:
        nonlocal buf
        pos = 0
        while True:
            idx = buf.find(TOPS_MAGIC, pos)
            if idx < 0:
                keep = 0 if final else min(len(buf), len(TOPS_MAGIC) - 1)
                buf[:] = buf[-keep:] if keep else b""
                return
            if idx + 40 > len(buf):
                buf[:] = buf[idx:]
                return
            payload_len = struct.unpack_from("<h", buf, idx + 12)[0]
            if payload_len < 0:
                pos = idx + 1
                continue
            end = idx + 40 + payload_len
            if end > len(buf):
                buf[:] = buf[idx:]
                return
            segment = bytes(buf[idx + 40 : end])
            p = 0
            while p + 2 <= len(segment):
                msg_len = struct.unpack_from("<H", segment, p)[0]
                if msg_len < 1 or p + 2 + msg_len > len(segment):
                    break
                body = segment[p + 2 : p + 2 + msg_len]
                if body and body[0] in (TRADE_REPORT, TRADE_BREAK):
                    trade = _parse_trade(body)
                    if trade is not None and (wanted is None or trade.symbol in wanted):
                        if body[0] == TRADE_BREAK:
                            broken.add(trade.trade_id)
                        else:
                            trades.append(trade)
                p += 2 + msg_len
            pos = end
            if pos >= len(buf):
                buf.clear()
                return

    while True:
        chunk = stream.read(8 * 1024 * 1024)
        if not chunk:
            drain(final=True)
            break
        buf.extend(chunk)
        drain(final=False)

    kept = [trade for trade in trades if trade.trade_id not in broken]
    return kept, broken


def _in_rth(ts_ns: int, session_date: date) -> datetime | None:
    dt = datetime.fromtimestamp(ts_ns / 1e9, tz=UTC).astimezone(ET)
    if dt.date() != session_date:
        return None
    clock = dt.timetz().replace(tzinfo=None)
    if clock < RTH_START or clock >= RTH_END:
        return None
    return dt


def trades_to_minute_bars(
    trades: Iterable[Trade], session_date: date, symbols: set[str] | None = None
) -> dict[str, list[Bar]]:
    wanted = {s.upper() for s in symbols} if symbols else None
    buckets: dict[str, dict[datetime, list[Trade]]] = defaultdict(lambda: defaultdict(list))
    for trade in trades:
        if wanted is not None and trade.symbol not in wanted:
            continue
        if trade.flags & EXTENDED_HOURS:
            continue
        dt = _in_rth(trade.ts_ns, session_date)
        if dt is None:
            continue
        minute = dt.replace(second=0, microsecond=0)
        buckets[trade.symbol][minute].append(trade)

    out: dict[str, list[Bar]] = {}
    for symbol, minutes in buckets.items():
        bars: list[Bar] = []
        for minute in sorted(minutes):
            seq = minutes[minute]
            prices = [trade.price for trade in seq]
            bars.append(
                Bar(
                    time=minute,
                    open=prices[0],
                    high=max(prices),
                    low=min(prices),
                    close=prices[-1],
                    volume=sum(trade.size for trade in seq),
                )
            )
        out[symbol] = bars
    return out


def fetch_session_bars(
    session_date: date,
    symbols: set[str],
    timeout: int = 600,
) -> dict[str, list[Bar]]:
    """Stream one HIST day and return 1-minute RTH bars for the requested symbols."""
    url = hist_url(session_date)
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        with gzip.GzipFile(fileobj=resp) as gz_stream:
            trades, _broken = parse_tops_stream(gz_stream, symbols=symbols)
    return trades_to_minute_bars(trades, session_date, symbols=symbols)
