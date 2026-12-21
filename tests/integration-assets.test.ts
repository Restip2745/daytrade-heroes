import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CAST } from "../src/game/group";
import { DEFAULT_GROUP_NAME, DEFAULT_GROUP_NAMES } from "../src/game/groupName";
import { detectKeyMoment } from "../src/game/moments";
import { aggregateFiveMinute, cutSegments } from "../src/integrations/iexCatalog";
import type { Candle } from "../src/game/types";
import { instrumentLabel, maskSessionDate } from "../src/ui/format";

const root = resolve(__dirname, "..");

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(resolve(root, path), "utf8")) as T;
}

describe("integrated assets", () => {
  it("ships the locked cast, default group names, and luck-only 娜娜", () => {
    const cast = readJson<{
      defaultGroupName: string;
      defaultGroupNames: string[];
      members: { id: string; name: string; luckOnly?: boolean }[];
    }>("dialogue/cast.json");
    expect(cast.defaultGroupName).toBe(DEFAULT_GROUP_NAME);
    expect(cast.defaultGroupNames).toEqual([...DEFAULT_GROUP_NAMES]);
    expect(cast.members.map((member) => member.name)).toEqual(CAST.map((member) => member.name));
    expect(cast.members.find((member) => member.id === "nana")?.luckOnly).toBe(true);
    expect(CAST.find((member) => member.id === "nana")?.role).toBe("運氣派");
  });

  it("labels guan as 老師 from the art files and keeps the speaker id", () => {
    const manifest = readJson<{
      memberIds: string[];
      displayNames: Record<string, string>;
    }>("art/manifest.json");
    const characters = readJson<{
      characters: { id: string; name: string; role?: string }[];
    }>("art/characters.json");
    const guan = characters.characters.find((member) => member.id === "guan");
    expect(manifest.memberIds).toContain("guan");
    expect(manifest.displayNames.guan).toBe("老師");
    expect(guan?.name).toBe("老師");
    expect(guan?.role).toBe("投資顧問老師");
    expect(CAST.find((member) => member.id === "guan")?.name).toBe("老師");
    expect(CAST.map((member) => member.name)).toEqual(
      CAST.map((member) => manifest.displayNames[member.id]),
    );
  });

  it("keeps group mentions on the {groupName} token", () => {
    const join = readJson<{ lines: Record<string, { text: string }[]> }>("dialogue/lines/join.json");
    const texts = Object.values(join.lines).flat().map((line) => line.text);
    expect(texts.some((text) => text.includes("{groupName}"))).toBe(true);
    expect(texts.some((text) => text.includes("當沖同學會"))).toBe(false);
  });

  it("loads real cut-in art for every cast member", () => {
    const manifest = readJson<{
      characters: Record<string, { portrait?: string; cutins?: Record<string, string> }>;
    }>("art/manifest.json");
    for (const member of CAST) {
      const character = manifest.characters[member.id];
      expect(character?.portrait).toBeTruthy();
      expect(existsSync(resolve(root, character!.portrait!))).toBe(true);
      for (const reaction of ["shout", "tease", "panic", "luck"]) {
        const path = character?.cutins?.[reaction];
        expect(path).toBeTruthy();
        expect(existsSync(resolve(root, path!))).toBe(true);
      }
    }
  });

  it("replays the US IEX sample into five-minute segments", () => {
    const manifest = readJson<{
      attribution: string;
      sessions: { bars_path: string; symbol: string }[];
    }>("data/sample/manifest.json");
    expect(manifest.attribution).toMatch(/IEX/);
    expect(manifest.sessions.length).toBeGreaterThan(0);
    const session = manifest.sessions[0]!;
    const csv = readFileSync(resolve(root, "data/sample", session.bars_path), "utf8");
    const bars = csv
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((line: string) => {
        const [time, open, high, low, close, volume, tradeCount, bid, ask, bidSize, askSize] =
          line.split(",");
        return {
          t: (time ?? "").slice(11, 16),
          stamp: time ?? "",
          o: Number(open),
          h: Number(high),
          l: Number(low),
          c: Number(close),
          v: Number(volume),
          tradeCount: Number(tradeCount),
          bid: Number(bid),
          ask: Number(ask),
          bidSize: Number(bidSize),
          askSize: Number(askSize),
        };
      });
    expect(bars).toHaveLength(390);
    const five = aggregateFiveMinute(bars);
    expect(five.length).toBeGreaterThan(70);
    expect(cutSegments(five).length).toBeGreaterThan(8);
    expect(session.symbol).toMatch(/^[A-Z]+$/);
    const header = csv.trim().split(/\r?\n/)[0];
    expect(header).toBe("time,open,high,low,close,volume,trade_count,bid,ask,bid_size,ask_size");
    expect(bars[0]?.bid).toBeGreaterThan(0);
    expect(bars[0]?.ask).toBeGreaterThan(0);
    expect(bars[0]?.tradeCount).toBeGreaterThan(0);
  });

  it("ships a company name for every IEX sample symbol", () => {
    const manifest = readJson<{
      sessions: { symbol: string; company?: string; session_date: string }[];
    }>("data/sample/manifest.json");
    expect(manifest.sessions.length).toBeGreaterThan(0);
    for (const session of manifest.sessions) {
      expect(session.company?.trim()).toBeTruthy();
      expect(instrumentLabel(session.symbol, session.company)).toContain(session.symbol);
      expect(instrumentLabel(session.symbol, session.company)).toContain(session.company!);
      expect(maskSessionDate(session.session_date)).toBe("20xx/xx/xx");
    }
    const msft = manifest.sessions.find((session) => session.symbol === "MSFT");
    expect(msft?.company).toBe("Microsoft");
  });
});

describe("instrument labels", () => {
  it("shows ticker and company, and masks historical dates", () => {
    expect(instrumentLabel("MSFT", "Microsoft")).toBe("MSFT · Microsoft");
    expect(instrumentLabel("MSFT")).toBe("MSFT");
    expect(maskSessionDate("2026-12-16")).toBe("20xx/xx/xx");
    expect(maskSessionDate(undefined)).toBeNull();
  });
});

describe("fakeout key moment", () => {
  const candle = (t: string, o: number, h: number, l: number, c: number): Candle => ({
    t,
    o,
    h,
    l,
    c,
    v: 1000,
  });

  it("detects a breakout that closes back inside the prior range", () => {
    expect(
      detectKeyMoment([
        candle("1", 100, 100.4, 99.8, 100.2),
        candle("2", 100.2, 100.9, 100.1, 100.8),
        candle("3", 100.8, 100.85, 100.1, 100.3),
      ]),
    ).toBe("fakeout");
  });
});
