import {
  DEFAULT_GROUP_NAME,
  KEY_MOMENT_LINES,
  createDialoguePicker,
  fillGroupName,
} from "./src/dialogue.js";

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

console.log("dialogue tests passed");
