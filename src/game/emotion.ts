import type { DialogueLine, KeyMomentKind } from "./types";

export type CutInEmotion =
  | "eager"
  | "panic"
  | "angry"
  | "playful"
  | "teasing"
  | "unsure"
  | "calm"
  | "precise"
  | "patient"
  | "host";

const TAG_EMOTION: Record<string, CutInEmotion> = {
  angry: "angry",
  nervous: "panic",
  emotion: "panic",
  eager: "eager",
  impatient: "eager",
  happy: "playful",
  luck: "playful",
  smug: "teasing",
  banter: "teasing",
  skeptic: "teasing",
  sad: "unsure",
  regret: "unsure",
  confused: "unsure",
  question: "unsure",
  learn: "unsure",
  hesitate: "unsure",
  data: "precise",
  risk: "calm",
  calm: "calm",
  warm: "calm",
  relief: "calm",
  agree: "calm",
  patient: "patient",
  wait: "patient",
  tired: "patient",
  host: "host",
  review: "host",
  done: "host",
};

const TAG_PRIORITY = [
  "angry",
  "nervous",
  "emotion",
  "eager",
  "impatient",
  "happy",
  "sad",
  "regret",
  "confused",
  "question",
  "hesitate",
  "smug",
  "banter",
  "skeptic",
  "luck",
  "learn",
  "data",
  "risk",
  "patient",
  "wait",
  "tired",
  "calm",
  "warm",
  "relief",
  "agree",
  "host",
  "review",
  "done",
];

const SPEAKER_EMOTION: Record<string, CutInEmotion> = {
  kai: "eager",
  lin: "calm",
  yu: "unsure",
  zhou: "patient",
  mei: "precise",
  zhe: "teasing",
  nana: "playful",
  guan: "host",
};

export function cutInEmotion(
  line: Pick<DialogueLine, "speakerId" | "tags"> | null | undefined,
  kind?: KeyMomentKind | null,
): CutInEmotion {
  const tags = line?.tags ?? [];
  for (const tag of TAG_PRIORITY) {
    if (tags.includes(tag) && TAG_EMOTION[tag]) return TAG_EMOTION[tag];
  }
  if (
    (kind === "reversal" || kind === "fakeout") &&
    line?.speakerId !== "lin" &&
    line?.speakerId !== "mei"
  ) {
    return "panic";
  }
  if (kind === "stall" && (line?.speakerId === "zhou" || line?.speakerId === "guan")) {
    return "patient";
  }
  return SPEAKER_EMOTION[line?.speakerId ?? ""] ?? "host";
}
