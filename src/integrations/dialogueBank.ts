import type { DialogueHook } from "./contracts";
import { CAST, DEFAULT_GROUP } from "../game/group";
import type {
  DialogueContext,
  DialogueLine,
  DialogueSituation,
  SettlementReport,
} from "../game/types";
import { signedExact, px } from "../ui/format";
type CastFile = {
  groupId: string;
  groupName: string;
  members: {
    id: string;
    name: string;
    pickBias?: Partial<Record<DialogueSituation, number>>;
  }[];
};

type LineItem = {
  id: string;
  text: string;
  tags?: string[];
  to?: string;
  overlay?: boolean;
};

type SituationFile = {
  situation: DialogueSituation;
  lines: Record<string, LineItem[]>;
};

const SITUATION_FILES: DialogueSituation[] = [
  "name_group",
  "join",
  "session_start",
  "trend",
  "breakout",
  "fakeout",
  "reversal",
  "stall",
  "hesitation",
  "buy",
  "sell",
  "profit",
  "loss",
  "end_of_day",
  "reply",
];

function situationFor(context: DialogueContext): DialogueSituation {
  switch (context.event) {
    case "name_group":
      return "name_group";
    case "join":
      return "join";
    case "day_start":
    case "segment_play":
      return context.event === "day_start" ? "session_start" : "trend";
    case "key_candle":
      return Math.abs(context.changePct) >= 0.012 ? "breakout" : "trend";
    case "breakout":
      return "breakout";
    case "fakeout":
      return "fakeout";
    case "reversal":
      return "reversal";
    case "stall":
      return "stall";
    case "reveal":
      return "trend";
    case "hesitation":
    case "player_wait":
    case "player_guess":
      return "hesitation";
    case "player_buy":
      return "buy";
    case "player_sell":
      return "sell";
    case "player_profit":
      return "profit";
    case "player_loss":
      return "loss";
    case "day_end":
    case "result":
      return "end_of_day";
    default:
      return "trend";
  }
}

function tagFor(changePct: number): "up" | "down" | "flat" {
  if (changePct > 0.0015) return "up";
  if (changePct < -0.0015) return "down";
  return "flat";
}

const DIRECTION_TAGS = ["up", "down", "flat"] as const;

export function lineFitsMove(tags: string[] | undefined, changePct: number): boolean {
  const direction = (tags ?? []).filter((tag): tag is (typeof DIRECTION_TAGS)[number] =>
    (DIRECTION_TAGS as readonly string[]).includes(tag),
  );
  if (!direction.length) return true;
  return direction.includes(tagFor(changePct));
}

function weightedPick<T extends { id: string }>(
  items: T[],
  weightOf: (item: T) => number,
  rng: () => number,
): T | null {
  if (!items.length) return null;
  const weights = items.map((item) => Math.max(0.05, weightOf(item)));
  const total = weights.reduce((sum, value) => sum + value, 0);
  let ticket = rng() * total;
  for (let i = 0; i < items.length; i += 1) {
    ticket -= weights[i] ?? 0;
    if (ticket <= 0) return items[i] ?? null;
  }
  return items[items.length - 1] ?? null;
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export async function loadDialogueHook(
  rng: () => number = Math.random,
  displayNames?: Record<string, string>,
): Promise<DialogueHook> {
  const cast = await readJson<CastFile>("./dialogue/cast.json");
  if (!cast?.members?.length) {
    throw new Error("Dialogue bank is missing. Expected dialogue/cast.json.");
  }

  const banks = new Map<DialogueSituation, SituationFile>();
  for (const key of SITUATION_FILES) {
    const file = await readJson<SituationFile>(`./dialogue/lines/${key}.json`);
    if (file?.lines) banks.set(key, file);
  }
  if (!banks.size) {
    throw new Error("Dialogue lines are missing. Expected dialogue/lines/*.json.");
  }

  const playerBank = await readJson<{
    lines: { buy: LineItem[]; sell: LineItem[]; settlement: LineItem[] };
  }>("./dialogue/lines/player.json");
  const orderBank = await readJson<{ lines: Record<string, LineItem[]> }>(
    "./dialogue/lines/orders.json",
  );
  const reportBank = await readJson<{ lines: Record<string, LineItem[]> }>(
    "./dialogue/lines/settlement_report.json",
  );
  const banterBank = await readJson<{
    lines: { open: LineItem[] } & Record<string, LineItem[]>;
  }>("./dialogue/lines/settlement_banter.json");
  const thoughtBank = await readJson<{ lines: Record<string, LineItem[]> }>(
    "./dialogue/lines/inner_thought.json",
  );
  if (
    !playerBank?.lines?.buy?.length ||
    !orderBank?.lines ||
    !reportBank?.lines ||
    !banterBank?.lines ||
    !thoughtBank?.lines
  ) {
    throw new Error("Settlement dialogue is missing. Expected player, orders, reports, banter, and thoughts.");
  }

  const names = new Map(cast.members.map((member) => [member.id, member.name]));
  for (const member of CAST) {
    if (!names.has(member.id)) names.set(member.id, member.name);
  }
  if (displayNames) {
    for (const [id, raw] of Object.entries(displayNames)) {
      const label = raw.trim();
      if (id !== "player" && label) names.set(id, label);
    }
  }
  names.set("player", "你");
  const used = new Set<string>();
  let lastSpeaker: string | null = null;
  let lastSpeakerCount = 0;

  const pickLine = (
    situation: DialogueSituation,
    speakerId: string,
    changePct: number,
  ): LineItem | null => {
    const pool = banks.get(situation)?.lines[speakerId] ?? [];
    const unused = pool.filter((line) => !used.has(line.id));
    const overlayPool =
      situation === "breakout" ||
      situation === "fakeout" ||
      situation === "reversal" ||
      situation === "stall"
        ? unused.filter(
            (line) => line.overlay || line.tags?.includes("overlay") || line.tags?.includes("key_moment"),
          )
        : unused;
    const base = overlayPool.length ? overlayPool : unused;
    const compatible = base.filter((line) => lineFitsMove(line.tags, changePct));
    const tagged = compatible.filter((line) => line.tags?.includes(tagFor(changePct)));
    const usedCompatible = pool.filter((line) => lineFitsMove(line.tags, changePct));
    const source = tagged.length
      ? tagged
      : compatible.length
        ? compatible
        : usedCompatible.length
          ? usedCompatible
          : [];
    if (!source.length) return null;
    return source[Math.floor(rng() * source.length)] ?? null;
  };

  const pnlTag = (pnl: number): "profit" | "loss" | "flat" => {
    if (pnl > 0.005) return "profit";
    if (pnl < -0.005) return "loss";
    return "flat";
  };

  const pickTagged = (pool: LineItem[], tag: string): LineItem | null => {
    const tagged = pool.filter((line) => line.tags?.includes(tag));
    const source = tagged.length ? tagged : pool;
    if (!source.length) return null;
    return source[Math.floor(rng() * source.length)] ?? null;
  };

  const asLine = (speakerId: string, item: LineItem): DialogueLine => ({
    speakerId,
    speakerName: names.get(speakerId) ?? speakerId,
    text: item.text,
    lineId: item.id,
    tags: item.tags,
  });

  return {
    playerOrder(side, price, shares = 10) {
      const pool = side === "buy" ? playerBank.lines.buy : playerBank.lines.sell;
      const chosen = pool[Math.floor(rng() * pool.length)] ?? pool[0]!;
      return {
        ...asLine("player", chosen),
        text: chosen.text
          .split("{price}")
          .join(px(price))
          .replace(/10 股/g, `${shares} 股`),
      };
    },
    memberOrder(memberId, side, price, shares = 10) {
      const pool = (orderBank.lines[memberId] ?? []).filter((line) =>
        line.tags?.includes(side),
      );
      const chosen = pool[0] ?? {
        id: `${memberId}.orders.${side}.fallback`,
        text: side === "buy" ? "我買進 10 股，成交 {price}。" : "我賣出 10 股，成交 {price}。",
      };
      return {
        ...asLine(memberId, chosen),
        text: chosen.text
          .split("{price}")
          .join(px(price))
          .replace(/10 股/g, `${shares} 股`),
      };
    },
    settlementScript(args: {
      groupName: string;
      reports: SettlementReport[];
      rng: () => number;
    }) {
      const lines: DialogueLine[] = [];
      const open = banterBank.lines.open?.[0];
      if (open) lines.push(asLine("guan", open));
      for (const report of args.reports) {
        if (report.id === "player") {
          const chosen =
            pickTagged(playerBank.lines.settlement, pnlTag(report.pnl)) ??
            playerBank.lines.settlement[0]!;
          lines.push({
            ...asLine("player", chosen),
            text: chosen.text.split("{pnl}").join(signedExact(report.pnl)),
          });
          continue;
        }
        const chosen =
          pickTagged(reportBank.lines[report.id] ?? [], pnlTag(report.pnl)) ??
          ({
            id: `${report.id}.settlement_report.fallback`,
            text: "我今天 {pnl}。",
          } satisfies LineItem);
        lines.push({
          ...asLine(report.id, chosen),
          text: chosen.text.split("{pnl}").join(signedExact(report.pnl)),
        });
      }
      const speakers = ["kai", "lin", "yu", "zhou", "mei", "zhe", "nana", "guan"];
      const usedBanter = new Set<string>();
      for (let i = 0; i < 4; i += 1) {
        const speakerId = speakers[Math.floor(args.rng() * speakers.length)] ?? "guan";
        const pool = (banterBank.lines[speakerId] ?? []).filter(
          (line) => !usedBanter.has(line.id),
        );
        const chosen = pool[Math.floor(args.rng() * pool.length)];
        if (!chosen) continue;
        usedBanter.add(chosen.id);
        lines.push(asLine(speakerId, chosen));
      }
      return lines;
    },
    innerThought(pnl: number) {
      const key =
        pnl >= 200
          ? "strong_profit"
          : pnl <= -200
            ? "heavy_loss"
            : pnlTag(pnl);
      const pool = thoughtBank.lines[key] ?? thoughtBank.lines.flat ?? [];
      const chosen = pool[Math.floor(rng() * pool.length)] ?? pool[0];
      return chosen?.text ?? "今天先到這。明天再看。";
    },
    linesFor(context: DialogueContext): DialogueLine[] {
      const situation = situationFor(context);
      const speakers = cast.members.filter((member) => {
        if (lastSpeaker === member.id && lastSpeakerCount >= 2) return false;
        return true;
      });
      const speaker = weightedPick(
        speakers,
        (member) => member.pickBias?.[situation] ?? 1,
        rng,
      );
      if (!speaker) return [];
      const chosen = pickLine(situation, speaker.id, context.changePct);
      if (!chosen) return [];

      used.add(chosen.id);
      if (lastSpeaker === speaker.id) lastSpeakerCount += 1;
      else {
        lastSpeaker = speaker.id;
        lastSpeakerCount = 1;
      }

      const lines: DialogueLine[] = [
        {
          speakerId: speaker.id,
          speakerName: names.get(speaker.id) ?? speaker.name,
          text: chosen.text,
          lineId: chosen.id,
          tags: chosen.tags,
        },
      ];

      if (rng() < 0.28) {
        const replyPool = banks.get("reply")?.lines ?? {};
        const replySpeakers = cast.members.filter((member) => member.id !== speaker.id);
        const replySpeaker = weightedPick(
          replySpeakers,
          (member) => member.pickBias?.reply ?? 1,
          rng,
        );
        if (replySpeaker) {
          const options = (replyPool[replySpeaker.id] ?? []).filter(
            (line) =>
              !used.has(line.id) &&
              (!line.to || line.to === speaker.id) &&
              lineFitsMove(line.tags, context.changePct),
          );
          const reply = options[Math.floor(rng() * options.length)];
          if (reply) {
            used.add(reply.id);
            lastSpeaker = replySpeaker.id;
            lastSpeakerCount = 1;
            lines.push({
              speakerId: replySpeaker.id,
              speakerName: names.get(replySpeaker.id) ?? replySpeaker.name,
              text: reply.text,
              lineId: reply.id,
              tags: reply.tags,
            });
          }
        }
      }

      return lines;
    },
  };
}

export function dialogueGroupId(): string {
  return DEFAULT_GROUP.id;
}
