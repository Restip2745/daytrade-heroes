import type { Candle, Segment, TradingDay } from "../game/types";
import type { DayCatalog } from "./contracts";

function candle(
  t: string,
  o: number,
  h: number,
  l: number,
  c: number,
  v: number,
): Candle {
  return { t, o, h, l, c, v };
}

function segment(id: string, candles: Candle[]): Segment {
  return { id, candles };
}

/** Synthetic practice tape. Not historical market data. */
export const PLACEHOLDER_DAYS: TradingDay[] = [
  {
    id: "demo-open-drive",
    symbol: "DEMO",
    label: "示範盤 A · 開高走勢",
    source: "placeholder",
    segments: [
      segment("s0", [
        candle("09:05", 100.0, 100.4, 99.8, 100.2, 820),
        candle("09:10", 100.2, 100.8, 100.1, 100.6, 910),
        candle("09:15", 100.6, 101.1, 100.4, 100.9, 1040),
        candle("09:20", 100.9, 101.0, 100.5, 100.7, 760),
      ]),
      segment("s1", [
        candle("09:25", 100.7, 101.4, 100.6, 101.3, 1200),
        candle("09:30", 101.3, 101.9, 101.2, 101.8, 1330),
        candle("09:35", 101.8, 102.0, 101.5, 101.6, 980),
        candle("09:40", 101.6, 102.2, 101.5, 102.1, 1110),
      ]),
      segment("s2", [
        candle("09:45", 102.1, 102.3, 101.2, 101.4, 1500),
        candle("09:50", 101.4, 101.6, 100.8, 101.0, 1420),
        candle("09:55", 101.0, 101.3, 100.7, 101.2, 870),
        candle("10:00", 101.2, 101.5, 101.0, 101.1, 640),
      ]),
      segment("s3", [
        candle("10:05", 101.1, 101.8, 101.0, 101.7, 990),
        candle("10:10", 101.7, 102.6, 101.6, 102.5, 1680),
        candle("10:15", 102.5, 103.1, 102.4, 102.9, 1540),
        candle("10:20", 102.9, 103.0, 102.2, 102.4, 1210),
      ]),
      segment("s4", [
        candle("10:25", 102.4, 102.5, 101.6, 101.8, 1390),
        candle("10:30", 101.8, 102.0, 101.3, 101.5, 1180),
        candle("10:35", 101.5, 101.7, 101.1, 101.4, 760),
        candle("10:40", 101.4, 101.9, 101.3, 101.8, 840),
      ]),
      segment("s5", [
        candle("13:10", 101.8, 102.2, 101.6, 102.0, 930),
        candle("13:15", 102.0, 102.4, 101.9, 102.3, 1010),
        candle("13:20", 102.3, 102.5, 101.8, 101.9, 1280),
        candle("13:25", 101.9, 102.1, 101.5, 101.7, 1460),
      ]),
    ],
  },
  {
    id: "demo-flush-reclaim",
    symbol: "DEMO",
    label: "示範盤 B · 急殺後收回",
    source: "placeholder",
    segments: [
      segment("s0", [
        candle("09:05", 86.4, 86.6, 85.9, 86.1, 700),
        candle("09:10", 86.1, 86.3, 85.7, 85.8, 760),
        candle("09:15", 85.8, 86.0, 85.5, 85.9, 640),
        candle("09:20", 85.9, 86.2, 85.8, 86.0, 580),
      ]),
      segment("s1", [
        candle("09:25", 86.0, 86.1, 84.8, 85.0, 1720),
        candle("09:30", 85.0, 85.2, 84.1, 84.3, 1880),
        candle("09:35", 84.3, 84.6, 83.9, 84.5, 1210),
        candle("09:40", 84.5, 84.9, 84.4, 84.7, 990),
      ]),
      segment("s2", [
        candle("09:45", 84.7, 85.4, 84.6, 85.3, 1340),
        candle("09:50", 85.3, 85.8, 85.2, 85.6, 1100),
        candle("09:55", 85.6, 85.7, 85.1, 85.2, 870),
        candle("10:00", 85.2, 85.5, 85.0, 85.4, 760),
      ]),
      segment("s3", [
        candle("10:05", 85.4, 85.6, 85.0, 85.1, 690),
        candle("10:10", 85.1, 85.3, 84.7, 84.8, 940),
        candle("10:15", 84.8, 85.0, 84.4, 84.6, 1010),
        candle("10:20", 84.6, 84.8, 84.2, 84.4, 1120),
      ]),
      segment("s4", [
        candle("10:25", 84.4, 85.1, 84.3, 85.0, 1430),
        candle("10:30", 85.0, 85.7, 84.9, 85.6, 1510),
        candle("10:35", 85.6, 86.0, 85.5, 85.9, 1280),
        candle("10:40", 85.9, 86.2, 85.7, 86.0, 1090),
      ]),
      segment("s5", [
        candle("13:10", 86.0, 86.3, 85.8, 86.1, 880),
        candle("13:15", 86.1, 86.2, 85.6, 85.7, 970),
        candle("13:20", 85.7, 85.9, 85.4, 85.8, 1040),
        candle("13:25", 85.8, 86.1, 85.7, 86.0, 1310),
      ]),
    ],
  },
];

type CatalogFile = { days?: TradingDay[] };

async function tryLoadExternalCatalog(): Promise<TradingDay[] | null> {
  try {
    const response = await fetch("./data/catalog.json", { cache: "no-store" });
    if (!response.ok) return null;
    const payload = (await response.json()) as CatalogFile;
    if (!payload.days?.length) return null;
    return payload.days;
  } catch {
    return null;
  }
}

export function createPlaceholderCatalog(): DayCatalog {
  return {
    async listDays() {
      const external = await tryLoadExternalCatalog();
      return external ?? PLACEHOLDER_DAYS;
    },
  };
}

export function pickRandomDay(days: TradingDay[], rng = Math.random): TradingDay {
  if (!days.length) {
    throw new Error("Day catalog is empty");
  }
  return days[Math.floor(rng() * days.length)] ?? days[0];
}
