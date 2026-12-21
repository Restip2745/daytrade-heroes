import type { Action, GroupMember, InvestStyle, MemberCall } from "./types";
import { START_CASH } from "./types";

export const PLAYER_ID = "player";

/** First playable ships only this group id. The display name is chosen by the player. */
export const DEFAULT_GROUP = {
  id: "practice_room",
} as const;

type CastSeed = {
  id: string;
  name: string;
  role: string;
  style: InvestStyle;
  styleLabel: string;
};

/** Named cast from the dialogue workstream. Investing styles belong to the loop. */
export const CAST: CastSeed[] = [
  { id: "kai", name: "阿凱", role: "衝鋒派", style: "momentum", styleLabel: "追價" },
  { id: "lin", name: "林姐", role: "風控派", style: "risk", styleLabel: "風控" },
  { id: "yu", name: "小雨", role: "見習派", style: "apprentice", styleLabel: "見習" },
  { id: "zhou", name: "老周", role: "等待派", style: "wait", styleLabel: "等待" },
  { id: "mei", name: "美琪", role: "數據派", style: "data", styleLabel: "數據" },
  { id: "zhe", name: "阿哲", role: "反向派", style: "contrarian", styleLabel: "反向" },
  { id: "nana", name: "娜娜", role: "運氣派", style: "luck", styleLabel: "運氣" },
  { id: "guan", name: "老師", role: "投資顧問老師", style: "host", styleLabel: "顧問" },
];

/** Overlay visible names from art labels. Speaker ids stay unchanged. */
export function applyDisplayNames(names: Record<string, string> | undefined): void {
  if (!names) return;
  for (const member of CAST) {
    const label = names[member.id]?.trim();
    if (label) member.name = label;
  }
}

export function createMembers(): GroupMember[] {
  return CAST.map((member) => ({
    ...member,
    cash: START_CASH,
    position: 0,
    avgPrice: 0,
    realized: 0,
    lastCall: null,
  }));
}

export function callFor(
  member: GroupMember,
  changePct: number,
  rng: () => number,
): Action {
  switch (member.style) {
    case "momentum":
      if (changePct > 0.003) return "buy";
      if (changePct < -0.003) return "sell";
      return "wait";
    case "risk":
      if (Math.abs(changePct) > 0.01) return changePct > 0 ? "sell" : "buy";
      return "wait";
    case "apprentice":
      if (Math.abs(changePct) < 0.002) return "wait";
      return changePct > 0 ? "buy" : "sell";
    case "wait":
      return Math.abs(changePct) > 0.012 ? (changePct > 0 ? "buy" : "sell") : "wait";
    case "data":
      if (changePct > 0.005) return "buy";
      if (changePct < -0.005) return "sell";
      return "wait";
    case "contrarian":
      if (changePct > 0.004) return "sell";
      if (changePct < -0.004) return "buy";
      return "wait";
    case "luck": {
      const roll = rng();
      if (roll < 0.34) return "buy";
      if (roll < 0.67) return "sell";
      return "wait";
    }
    case "host":
      return "wait";
    default:
      return "wait";
  }
}

export function announceCalls(
  members: GroupMember[],
  changePct: number,
  rng: () => number = Math.random,
): { members: GroupMember[]; calls: MemberCall[] } {
  const next = members.map((member) => ({
    ...member,
    lastCall: callFor(member, changePct, rng),
  }));
  return {
    members: next,
    calls: next.map((member) => ({
      memberId: member.id,
      name: member.name,
      style: member.style,
      styleLabel: member.styleLabel,
      call: member.lastCall ?? "wait",
    })),
  };
}

export function callLabel(call: Action): string {
  if (call === "buy") return "喊買";
  if (call === "sell") return "喊賣";
  return "喊等";
}
