import type { DialogueHook } from "./contracts";
import { CAST, DEFAULT_GROUP } from "../game/group";
import type {
  DialogueContext,
  DialogueLine,
  DialogueSituation,
} from "../game/types";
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

  const names = new Map(cast.members.map((member) => [member.id, member.name]));
  for (const member of CAST) {
    if (!names.has(member.id)) names.set(member.id, member.name);
  }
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
    const tagged = base.filter((line) => line.tags?.includes(tagFor(changePct)));
    const source = tagged.length ? tagged : base.length ? base : pool;
    if (!source.length) return null;
    return source[Math.floor(rng() * source.length)] ?? null;
  };

  return {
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
            (line) => !used.has(line.id) && (!line.to || line.to === speaker.id),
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
