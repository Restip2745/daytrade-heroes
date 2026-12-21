export const DEFAULT_GROUP_NAME = "當沖同學會";
export const GROUP_NAME_PLACEHOLDER = "{groupName}";

export const CAST = [
  { id: "kai", name: "阿凱", reaction: "急著跟上", accent: "#e23b3b", hair: "#1b1b22" },
  { id: "lin", name: "林姐", reaction: "先看風險", accent: "#3aa0a8", hair: "#2a211c" },
  { id: "yu", name: "小雨", reaction: "想再確認", accent: "#7eb6e8", hair: "#3b2a24" },
  { id: "zhou", name: "老周", reaction: "先等一下", accent: "#c4a574", hair: "#6a6258" },
  { id: "mei", name: "美琪", reaction: "核對條件", accent: "#9b7ad6", hair: "#241c28" },
  { id: "zhe", name: "阿哲", reaction: "唱反調", accent: "#6fbf73", hair: "#2c241c" },
  { id: "nana", name: "娜娜", reaction: "看手氣", accent: "#f0a0c0", hair: "#4a2a38" },
  { id: "guan", name: "老師", reaction: "先收住", accent: "#e8b86d", hair: "#2a241c" },
];

const CAST_BY_ID = Object.fromEntries(CAST.map((member) => [member.id, member]));

/** Prototype lines for chart beats. Group mentions stay as {groupName}. */
export const KEY_MOMENT_LINES = {
  breakout: [
    { speaker: "kai", text: "站上去了！{groupName} 先看這根有沒有守住！" },
    { speaker: "lin", text: "先別追。收盤過壓力，還要看下一根。" },
    { speaker: "yu", text: "這算突破嗎？我想再對一次價位。" },
    { speaker: "mei", text: "收盤越過先前碰過的壓力，振幅也放大了。" },
    { speaker: "zhe", text: "衝那麼快？搞不好下一根就縮回去。" },
    { speaker: "nana", text: "我手氣來了！這根看起來很旺！" },
    { speaker: "guan", text: "先把這根看完。現在只練讀圖，不喊單。" },
  ],
  reversal: [
    { speaker: "kai", text: "怎麼突然轉了？我差點以為還會再攻！" },
    { speaker: "lin", text: "結構斷了。先承認這根，不要凹單。" },
    { speaker: "yu", text: "剛剛還在墊高，現在怎麼跌破低點了？" },
    { speaker: "zhou", text: "轉折出現了。先停，不要急著猜下一根。" },
    { speaker: "zhe", text: "我就說太順了。這根把前面的節奏打斷了。" },
    { speaker: "nana", text: "哇，運氣翻面了？我剛剛還覺得會繼續！" },
    { speaker: "guan", text: "{groupName} 先看懂為什麼算反轉，再決定要不要動作。" },
  ],
  stall: [
    { speaker: "zhou", text: "走不動了。這種重疊，先等它表態。" },
    { speaker: "lin", text: "振幅收了。沒方向的時候，少做比多做清楚。" },
    { speaker: "yu", text: "大家都不走了嗎？我有點看不懂現在偏哪邊。" },
    { speaker: "mei", text: "近幾根高低差收斂，實體也變小，先記成停滯。" },
    { speaker: "kai", text: "好悶。再這樣下去我都要睡著了。" },
    { speaker: "zhe", text: "你們不是很會衝？現在怎麼都不講話了。" },
    { speaker: "guan", text: "停住也是一種讀圖結果。先看區間，再往下播。" },
  ],
  trend: [
    { speaker: "kai", text: "還在墊高！我眼睛已經黏在這根上了。" },
    { speaker: "zhou", text: "方向還在，但別把延續當成保證。" },
    { speaker: "mei", text: "高點與低點仍同向，先記成趨勢延續。" },
    { speaker: "guan", text: "{groupName} 繼續看結構，不急著下結論。" },
  ],
};

export function getCastMember(id) {
  return CAST_BY_ID[id] ?? CAST[0];
}

export function fillGroupName(text, groupName = DEFAULT_GROUP_NAME) {
  return String(text ?? "").replaceAll(GROUP_NAME_PLACEHOLDER, groupName || DEFAULT_GROUP_NAME);
}

export function situationForMoment(moment) {
  if (!moment) return null;
  if (moment.kind === "breakout" || moment.kind === "reversal" || moment.kind === "stall") {
    return moment.kind;
  }
  if (moment.kind === "trend") return "trend";
  return null;
}

export const CUTIN_REACTIONS = ["shout", "tease", "panic", "luck"];

/** Cut-in art reaction. Luck is reserved for 娜娜's luck lines. */
export function cutinReactionForLine(line) {
  if (line?.cutin && CUTIN_REACTIONS.includes(line.cutin)) return line.cutin;
  const speaker = line?.speakerId || line?.speaker || "guan";
  const text = String(line?.text ?? "");
  const emotion = line?.emotion;
  if (speaker === "nana" && /手氣|運氣|旺/.test(text)) return "luck";
  if (emotion === "panic" || line?.situation === "reversal" || line?.moment?.kind === "reversal") {
    return "panic";
  }
  if (emotion === "shout") return "shout";
  if (emotion === "tease" || emotion === "hesitation" || emotion === "calm") return "tease";
  if (line?.situation === "breakout" || line?.moment?.kind === "breakout") return "shout";
  return "tease";
}

export function cutinCandidates(speakerId, reaction = "tease") {
  const id = speakerId || "guan";
  const pose = CUTIN_REACTIONS.includes(reaction) ? reaction : "tease";
  return [
    `../art/cutins/${id}-${pose}.png`,
    `../art/cutins/${id}-tease.png`,
    `../art/portraits/${id}.png`,
  ];
}

/** @deprecated Use cutinReactionForLine. Kept for older callers. */
export function poseForSituation(situation) {
  if (situation === "breakout") return "shout";
  if (situation === "reversal") return "panic";
  return "tease";
}

export function portraitCandidates(speakerId, pose = "portrait") {
  const id = speakerId || "guan";
  const files = [];
  if (pose === "tease" || pose === "panic") {
    files.push(`../art/portraits/${id}-${pose}.png`);
  }
  files.push(`../art/portraits/${id}.png`);
  return files;
}

export function normalizeDialogueLine(raw, groupName = DEFAULT_GROUP_NAME) {
  if (!raw) return null;
  const speakerId = raw.speaker || raw.speakerId || "guan";
  const member = getCastMember(speakerId);
  const sourceText = raw.text ?? raw.line ?? "";
  return {
    id: raw.id ?? null,
    speakerId: member.id,
    speakerName: raw.speakerName || member.name,
    reaction: raw.reaction || member.reaction,
    accent: member.accent,
    hair: member.hair,
    text: fillGroupName(sourceText, groupName),
    sourceText,
    situation: raw.situation ?? null,
    emotion: raw.emotion ?? null,
  };
}

export function pickPrototypeLine(situation, options = {}) {
  const pool = KEY_MOMENT_LINES[situation] ?? KEY_MOMENT_LINES.trend;
  const index = Math.abs(options.seed ?? Date.now()) % pool.length;
  return normalizeDialogueLine(
    { ...pool[index], situation },
    options.groupName ?? DEFAULT_GROUP_NAME,
  );
}

export function linesFromBank(bank, situation) {
  if (!bank || !situation) return [];
  const block = bank[situation] ?? bank.lines?.[situation];
  if (!block) return [];
  if (Array.isArray(block)) return block;
  return Object.entries(block).flatMap(([speaker, lines]) =>
    (lines ?? []).map((line) => ({ ...line, speaker })),
  );
}

export function createDialoguePicker(options = {}) {
  let groupName = options.groupName || DEFAULT_GROUP_NAME;
  let provider = options.provider ?? null;
  let bank = options.bank ?? null;
  let cursor = 0;

  function setGroupName(name) {
    groupName = name?.trim() || DEFAULT_GROUP_NAME;
  }

  function setProvider(next) {
    provider = typeof next === "function" ? next : null;
  }

  function setBank(next) {
    bank = next;
  }

  function pick(moment, context = {}) {
    const situation = situationForMoment(moment) ?? context.situation ?? null;
    if (!situation) return null;

    if (provider) {
      const custom = provider(moment, { ...context, situation, groupName });
      if (custom) return normalizeDialogueLine({ ...custom, situation }, groupName);
    }

    const bankLines = linesFromBank(bank, situation);
    if (bankLines.length) {
      const line = bankLines[cursor % bankLines.length];
      cursor += 1;
      return normalizeDialogueLine({ ...line, situation }, groupName);
    }

    const fallback = pickPrototypeLine(situation, { groupName, seed: cursor });
    cursor += 1;
    return fallback;
  }

  return {
    pick,
    setGroupName,
    setProvider,
    setBank,
    getGroupName: () => groupName,
  };
}
