import type { Candle, Segment, TradingDay } from "../game/types";
import type { DayCatalog } from "./contracts";
import { createPlaceholderCatalog } from "./placeholderData";

type ManifestSession = {
  session_id: string;
  symbol: string;
  company?: string;
  session_date: string;
  bars_path: string;
};

type SampleManifest = {
  attribution?: string;
  sessions?: ManifestSession[];
};

export const IEX_ATTRIBUTION =
  "Data provided for free by IEX. By accessing or using IEX Historical Data, you agree to the IEX Historical Data Terms of Use.";

const FIVE_MIN_MS = 5 * 60 * 1000;
const SEGMENT_BARS = 6;
const MIN_TAIL_BARS = 3;

function parseCsv(text: string): Candle[] {
  const lines = text.trim().split(/\r?\n/);
  const rows = lines.slice(1);
  return rows.map((line) => {
    const [time, open, high, low, close, volume, tradeCount, bid, ask, bidSize, askSize] =
      line.split(",");
    const stamp = time ?? "";
    const quote = (raw: string | undefined): number | undefined => {
      if (raw == null || raw.trim() === "") return undefined;
      const value = Number(raw);
      return Number.isFinite(value) ? value : undefined;
    };
    return {
      t: stamp.slice(11, 16),
      o: Number(open),
      h: Number(high),
      l: Number(low),
      c: Number(close),
      v: Number(volume),
      tradeCount: quote(tradeCount),
      bid: quote(bid),
      ask: quote(ask),
      bidSize: quote(bidSize),
      askSize: quote(askSize),
      stamp,
    } as Candle & { stamp: string };
  });
}

function bucketKey(stamp: string): number {
  return Math.floor(new Date(stamp).getTime() / FIVE_MIN_MS);
}

export function aggregateFiveMinute(bars: Array<Candle & { stamp?: string }>): Candle[] {
  const groups = new Map<number, Array<Candle & { stamp?: string }>>();
  for (const bar of bars) {
    const key = bucketKey(bar.stamp ?? bar.t);
    const list = groups.get(key) ?? [];
    list.push(bar);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, group]) => {
      const first = group[0]!;
      const last = group[group.length - 1]!;
      return {
        t: first.t,
        o: first.o,
        h: Math.max(...group.map((bar) => bar.h)),
        l: Math.min(...group.map((bar) => bar.l)),
        c: last.c,
        v: group.reduce((sum, bar) => sum + bar.v, 0),
        tradeCount: group.some((bar) => bar.tradeCount != null)
          ? group.reduce((sum, bar) => sum + (bar.tradeCount ?? 0), 0)
          : undefined,
        bid: last.bid,
        ask: last.ask,
        bidSize: last.bidSize,
        askSize: last.askSize,
      };
    });
}

export function cutSegments(candles: Candle[]): Segment[] {
  const segments: Segment[] = [];
  for (let i = 0; i < candles.length; i += SEGMENT_BARS) {
    const slice = candles.slice(i, i + SEGMENT_BARS);
    if (slice.length < MIN_TAIL_BARS && segments.length) break;
    if (!slice.length) break;
    segments.push({ id: `s${segments.length}`, candles: slice });
  }
  return segments;
}

async function readText(path: string): Promise<string | null> {
  try {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) return null;
    return await response.text();
  } catch {
    return null;
  }
}

export async function loadIexDays(): Promise<TradingDay[] | null> {
  const raw = await readText("./data/sample/manifest.json");
  if (!raw) return null;
  const manifest = JSON.parse(raw) as SampleManifest;
  if (!manifest.sessions?.length) return null;

  const days: LoadedDay[] = [];
  for (const session of manifest.sessions) {
    const csv = await readText(`./data/sample/${session.bars_path}`);
    if (!csv) continue;
    const minuteBars = parseCsv(csv);
    const candles = aggregateFiveMinute(minuteBars);
    const segments = cutSegments(candles);
    if (segments.length < 2) continue;
    days.push({
      id: session.session_id,
      symbol: session.symbol,
      companyName: session.company?.trim() || undefined,
      sessionDate: session.session_date,
      label: `${session.symbol}`,
      source: "historical",
      segments,
      sessionCandles: candles,
    });
  }
  const playable = attachPriorDays(days);
  return playable.length ? playable : null;
}

type LoadedDay = TradingDay & { sessionCandles?: Candle[] };

export function attachPriorDays(days: LoadedDay[]): TradingDay[] {
  const playable: TradingDay[] = [];
  for (const day of days) {
    if (!day.sessionDate) continue;
    const prior = days
      .filter(
        (other) =>
          other.symbol === day.symbol &&
          Boolean(other.sessionDate) &&
          other.sessionDate! < day.sessionDate!,
      )
      .sort((a, b) => a.sessionDate!.localeCompare(b.sessionDate!))
      .at(-1);
    if (!prior?.sessionCandles?.length) continue;
    playable.push({
      id: day.id,
      symbol: day.symbol,
      companyName: day.companyName,
      sessionDate: day.sessionDate,
      label: day.label,
      source: day.source,
      segments: day.segments,
      priorCandles: prior.sessionCandles,
      priorSessionDate: prior.sessionDate,
    });
  }
  return playable;
}

export function createIexCatalog(): DayCatalog {
  return {
    async listDays() {
      const days = await loadIexDays();
      if (!days?.length) {
        throw new Error("IEX sample is missing. Expected data/sample/manifest.json.");
      }
      return days;
    },
  };
}

export function createFallbackCatalog(): DayCatalog {
  return createPlaceholderCatalog();
}
