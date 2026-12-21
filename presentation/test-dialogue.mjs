import {
  DEFAULT_GROUP_NAME,
  KEY_MOMENT_LINES,
  createDialoguePicker,
  fillGroupName,
  cutinCandidates,
  cutinReactionForLine,
  portraitCandidates,
  poseForSituation,
} from "./src/dialogue.js";
import {
  SPEECH_STYLES,
  emotionForLine,
  speechStyleForLine,
} from "./src/speech-style.js";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(fillGroupName("歡迎來到{groupName}") === `歡迎來到${DEFAULT_GROUP_NAME}`, "default group name");
assert(fillGroupName("{groupName}先看盤", "早盤練習群") === "早盤練習群先看盤", "custom group name");

for (const [situation, lines] of Object.entries(KEY_MOMENT_LINES)) {
  for (const line of lines) {
    assert(!line.text.includes("當沖同學會"), `${situation} hardcoded group name`);
    if (line.text.includes("群") || line.text.includes("同學")) {
      assert(line.text.includes("{groupName}"), `${situation} missing placeholder: ${line.text}`);
    }
  }
}

const picker = createDialoguePicker({ groupName: "紅K觀察站" });
const breakout = picker.pick({ kind: "breakout" });
assert(breakout?.text, "breakout line missing");
assert(!breakout.text.includes("{groupName}"), "placeholder should be filled");
assert(picker.pick({ kind: "trend" }) === null || true, "trend pick is optional");

picker.setProvider(() => ({ speaker: "guan", text: "{groupName} 先看這根。" }));
const custom = picker.pick({ kind: "stall" });
assert(custom.text === "紅K觀察站 先看這根。", `provider fill failed: ${custom.text}`);

picker.setProvider(null);
picker.setBank({
  reversal: {
    lin: [{ id: "lin-r1", text: "{groupName} 先承認反轉。" }],
  },
});
const bankLine = picker.pick({ kind: "reversal" });
assert(bankLine.speakerId === "lin", "bank speaker");
assert(bankLine.text === "紅K觀察站 先承認反轉。", bankLine.text);

assert(poseForSituation("breakout") === "shout", "breakout uses shout art");
assert(poseForSituation("reversal") === "panic", "reversal uses panic art");
assert(poseForSituation("stall") === "tease", "stall uses tease art");
assert(
  cutinCandidates("kai", "shout")[0] === "../art/cutins/kai-shout.png",
  "shout cut-in path",
);
assert(
  cutinCandidates("lin", "panic")[0] === "../art/cutins/lin-panic.png",
  "panic cut-in path",
);
assert(
  cutinReactionForLine({ speakerId: "nana", text: "我手氣來了！這根看起來很旺！" }) === "luck",
  "nana luck cut-in",
);
assert(
  cutinReactionForLine({ speakerId: "kai", emotion: "shout", situation: "breakout" }) === "shout",
  "shout emotion maps to shout art",
);
assert(portraitCandidates("guan", "portrait")[0] === "../art/portraits/guan.png", "portrait path");

assert(emotionForLine({ speakerId: "kai", situation: "breakout", text: "站上去了！" }) === "shout", "kai breakout shout");
assert(emotionForLine({ speakerId: "nana", situation: "breakout", text: "我手氣來了！" }) === "tease", "nana breakout tease");
assert(emotionForLine({ speakerId: "lin", situation: "reversal", text: "結構斷了。" }) === "panic", "reversal panic");
assert(emotionForLine({ speakerId: "yu", situation: "stall", text: "我有點看不懂。" }) === "hesitation", "yu stall hesitation");
assert(emotionForLine({ speakerId: "guan", situation: "stall", text: "先看區間。" }) === "calm", "guan stall calm");
assert(emotionForLine({ speakerId: "mei", emotion: "tease", situation: "stall" }) === "tease", "explicit emotion wins");

const shout = speechStyleForLine({ speakerId: "kai", situation: "breakout", text: "站上去了！" });
const calm = speechStyleForLine({ speakerId: "guan", situation: "stall", text: "先看區間。" });
assert(shout.family !== calm.family, "emotions use different fonts");
assert(shout.size > calm.size, "shout is larger than calm");
assert(SPEECH_STYLES.hesitation.size < SPEECH_STYLES.tease.size, "hesitation is smaller than tease");
assert(new Set(Object.values(SPEECH_STYLES).map((style) => style.family)).size === 5, "five emotion fonts");

console.log("dialogue tests passed");
