"""CLI for the historical intraday pipeline.

Examples:
  python -m data.pipeline pick --seed 7
  python -m data.pipeline session --seed 7
  python -m data.pipeline fetch --dates 2026-12-16,2026-12-17,2026-12-18
"""

from __future__ import annotations

import argparse
import json
import random
import sys
from datetime import date, datetime
from pathlib import Path

from data.pipeline.bars import write_bars_csv
from data.pipeline.catalog import SAMPLE_ROOT, load_catalog
from data.pipeline.iex_hist import (
    IEX_ATTRIBUTION,
    IEX_TERMS_URL,
    fetch_session_bars,
    head_hist,
)
from data.pipeline.segments import (
    DEFAULT_SEGMENT_BARS,
    pick_random_segment,
    pick_random_session,
)

DEFAULT_SYMBOLS = ("AAPL", "MSFT", "NVDA", "TSLA", "AMZN", "META", "SPY", "QQQ")
COMPANY_NAMES = {
    "AAPL": "Apple",
    "AMZN": "Amazon",
    "META": "Meta",
    "MSFT": "Microsoft",
    "NVDA": "NVIDIA",
    "QQQ": "Invesco QQQ",
    "SPY": "SPDR S&P 500",
    "TSLA": "Tesla",
}


def _parse_dates(raw: str) -> list[date]:
    out = []
    for part in raw.split(","):
        part = part.strip()
        if part:
            out.append(date.fromisoformat(part))
    if not out:
        raise argparse.ArgumentTypeError("need at least one YYYY-MM-DD date")
    return out


def cmd_pick(args: argparse.Namespace) -> int:
    rng = random.Random(args.seed)
    segment = pick_random_segment(rng=rng, segment_bars=args.segment_bars)
    json.dump(segment, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    return 0


def cmd_session(args: argparse.Namespace) -> int:
    rng = random.Random(args.seed)
    session = pick_random_session(rng=rng, segment_bars=args.segment_bars)
    json.dump(session, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    return 0


def cmd_catalog(_: argparse.Namespace) -> int:
    catalog = load_catalog()
    summary = {
        "source": catalog.get("source"),
        "license": catalog.get("license"),
        "session_count": len(catalog["sessions"]),
        "symbols": sorted({s["symbol"] for s in catalog["sessions"]}),
        "dates": sorted({s["session_date"] for s in catalog["sessions"]}),
        "bar_count": sum(s.get("bar_count", 0) for s in catalog["sessions"]),
    }
    json.dump(summary, sys.stdout, ensure_ascii=False, indent=2)
    sys.stdout.write("\n")
    return 0


def cmd_fetch(args: argparse.Namespace) -> int:
    symbols = {s.strip().upper() for s in args.symbols.split(",") if s.strip()}
    sample_root = Path(args.out)
    sessions = []
    for session_date in args.dates:
        available, info = head_hist(session_date)
        if not available:
            print(f"skip {session_date}: HIST object not available ({info})", file=sys.stderr)
            continue
        print(
            f"streaming {session_date} ({info} bytes compressed) for {sorted(symbols)}",
            file=sys.stderr,
        )
        bars_by_symbol = fetch_session_bars(session_date, symbols)
        for symbol in sorted(symbols):
            bars = bars_by_symbol.get(symbol, [])
            if len(bars) < args.min_bars:
                print(
                    f"  skip {symbol} {session_date}: only {len(bars)} RTH bars",
                    file=sys.stderr,
                )
                continue
            rel = f"bars/{symbol}/{session_date.isoformat()}.csv"
            write_bars_csv(sample_root / rel, bars)
            sessions.append(
                {
                    "session_id": f"{symbol}-{session_date.isoformat()}",
                    "symbol": symbol,
                    "company": COMPANY_NAMES.get(symbol, symbol),
                    "session_date": session_date.isoformat(),
                    "interval": "1m",
                    "timezone": "America/New_York",
                    "source": "IEX HIST TOPS",
                    "bar_count": len(bars),
                    "first_bar": bars[0].time.isoformat(),
                    "last_bar": bars[-1].time.isoformat(),
                    "bars_path": rel,
                }
            )
            print(f"  wrote {rel} ({len(bars)} bars)", file=sys.stderr)

    manifest = {
        "generated_at": datetime.now().astimezone().isoformat(),
        "source": "IEX HIST TOPS 1.6",
        "source_url": "https://storage.googleapis.com/iex/data/feeds/",
        "license": "IEX Historical Data Terms of Use",
        "license_url": IEX_TERMS_URL,
        "attribution": IEX_ATTRIBUTION,
        "interval": "1m",
        "timezone": "America/New_York",
        "regular_hours": "09:30-16:00 America/New_York",
        "fields": [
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
        ],
        "notes": [
            "Bars use IEX-only trades, about 2-3% of consolidated US volume.",
            "Minutes with no IEX trade are omitted; prices are not filled forward.",
            "volume is the sum of IEX trade sizes in that minute; trade_count is the number of IEX trade reports.",
            "bid, ask, bid_size, and ask_size are the last IEX TOPS top-of-book quote at or before the end of that minute.",
            "TOPS does not include a full order book or depth beyond the best bid and ask.",
            "Extended-hours prints are excluded. Odd lots are included.",
            "This sample is for offline replay. It is not investment advice.",
        ],
        "sessions": sessions,
    }
    sample_root.mkdir(parents=True, exist_ok=True)
    manifest_path = sample_root / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"wrote {manifest_path} with {len(sessions)} sessions", file=sys.stderr)
    return 0 if sessions else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Daytrade Heroes historical data pipeline")
    sub = parser.add_subparsers(dest="command", required=True)

    pick = sub.add_parser("pick", help="pick one random replay segment")
    pick.add_argument("--seed", type=int, default=None)
    pick.add_argument("--segment-bars", type=int, default=DEFAULT_SEGMENT_BARS)
    pick.set_defaults(func=cmd_pick)

    session = sub.add_parser("session", help="pick one random session cut into segments")
    session.add_argument("--seed", type=int, default=None)
    session.add_argument("--segment-bars", type=int, default=DEFAULT_SEGMENT_BARS)
    session.set_defaults(func=cmd_session)

    catalog = sub.add_parser("catalog", help="summarize the vendored sample")
    catalog.set_defaults(func=cmd_catalog)

    fetch = sub.add_parser("fetch", help="stream IEX HIST days into the sample catalog")
    fetch.add_argument("--dates", type=_parse_dates, required=True)
    fetch.add_argument("--symbols", default=",".join(DEFAULT_SYMBOLS))
    fetch.add_argument("--out", default=str(SAMPLE_ROOT))
    fetch.add_argument("--min-bars", type=int, default=30)
    fetch.set_defaults(func=cmd_fetch)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
