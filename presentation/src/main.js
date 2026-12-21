import { KIND_LABEL } from "./analyze.js";
import { DEFAULT_GROUP_NAME } from "./dialogue.js";
import { createDialogueOverlay } from "./overlay.js";
import { SAMPLE_SEGMENTS, getSegment } from "./sample-data.js";
import { createStage } from "./player.js";

const canvas = document.querySelector("#chart");
const overlay = createDialogueOverlay(document.querySelector("#dialogue-overlay"));
const stage = createStage(canvas, {
  groupName: DEFAULT_GROUP_NAME,
  onFrame(snapshot) {
    overlay.show(snapshot.dialogue, snapshot.latestCandle);
  },
});
const segmentsEl = document.querySelector("#segments");
const explainEl = document.querySelector("#explain");
const levelsEl = document.querySelector("#levels");
const momentsEl = document.querySelector("#moments");
const stageChip = document.querySelector("#stage-chip");
const progressEl = document.querySelector("#progress");
const blurbEl = document.querySelector("#blurb");
const groupNameInput = document.querySelector("#group-name");

let currentId = SAMPLE_SEGMENTS[0].id;

function renderSegments() {
  segmentsEl.innerHTML = "";
  for (const segment of SAMPLE_SEGMENTS) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = segment.title;
    button.className = segment.id === currentId ? "active" : "";
    button.addEventListener("click", () => loadSegment(segment.id));
    segmentsEl.append(button);
  }
}

function fillList(target, items, emptyText) {
  target.innerHTML = "";
  if (!items.length) {
    const li = document.createElement("li");
    li.textContent = emptyText;
    target.append(li);
    return;
  }
  for (const item of items) {
    const li = document.createElement("li");
    li.textContent = item;
    target.append(li);
  }
}

function renderSnapshot(snapshot) {
  const segment = getSegment(currentId);
  blurbEl.textContent = segment.blurb;
  progressEl.textContent = `${snapshot.visibleCount} / ${snapshot.total}`;
  overlay.show(snapshot.dialogue, snapshot.latestCandle);

  if (!snapshot.analysis) {
    stageChip.textContent = "尚未播放";
    fillList(explainEl, ["按下播放或下一根，開始讀這一段。"], "");
    fillList(levelsEl, [], "價位會在出現擺動後標出。");
    fillList(momentsEl, [], "關鍵時刻會在條件成立時出現。");
    return;
  }

  const analysis = snapshot.analysis;
  stageChip.textContent = analysis.stage.label;
  fillList(explainEl, analysis.explanation, "");
  fillList(
    levelsEl,
    analysis.levels.all.map(
      (level) => `${level.label} ${level.price.toFixed(2)} · 碰觸 ${level.touches} 次`,
    ),
    "這一段還沒形成可重複的支撐或壓力。",
  );
  fillList(
    momentsEl,
    analysis.moments
      .filter((moment) => moment.kind !== "trend")
      .map((moment) => `第 ${moment.index + 1} 根 · ${KIND_LABEL[moment.kind]} · ${moment.reason}`),
    "目前還沒有突破、反轉或停滯。",
  );
}

function loadSegment(id) {
  currentId = id;
  const segment = getSegment(id);
  renderSegments();
  stage.load(segment.bars);
}

document.querySelector("#play").addEventListener("click", () => stage.play());
document.querySelector("#pause").addEventListener("click", () => stage.pause());
document.querySelector("#step").addEventListener("click", () => stage.step());
document.querySelector("#show-all").addEventListener("click", () => stage.showAll());
document.querySelector("#reset").addEventListener("click", () => stage.reset());

groupNameInput.addEventListener("input", () => {
  stage.setGroupName(groupNameInput.value);
});

for (const button of document.querySelectorAll("[data-beat]")) {
  button.addEventListener("click", () => {
    if (stage.snapshot().visibleCount === 0) stage.showAll();
    stage.triggerBeat(button.dataset.beat);
  });
}

for (const button of document.querySelectorAll("[data-effect]")) {
  button.addEventListener("click", () => {
    if (stage.snapshot().visibleCount === 0) stage.showAll();
    stage.triggerEffect(button.dataset.effect);
  });
}

stage.subscribe(renderSnapshot);
loadSegment(currentId);

window.DaytradePresentation = {
  stage,
  showDialogue: (line) => stage.showDialogue(line),
};
