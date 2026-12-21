import { analyzeSegment } from "./src/analyze.js";
import { SAMPLE_SEGMENTS } from "./src/sample-data.js";

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function kinds(analysis) {
  return new Set(analysis.moments.map((moment) => moment.kind));
}

const trend = analyzeSegment(SAMPLE_SEGMENTS.find((item) => item.id === "trend-up").bars);
assert(trend.trend.kind === "up", `expected uptrend, got ${trend.trend.kind}`);
assert(trend.levels.support.length + trend.levels.resistance.length > 0, "trend should expose levels");

const breakout = analyzeSegment(SAMPLE_SEGMENTS.find((item) => item.id === "breakout").bars);
assert(kinds(breakout).has("breakout"), `expected breakout, got ${[...kinds(breakout)]}`);

const reversal = analyzeSegment(SAMPLE_SEGMENTS.find((item) => item.id === "reversal").bars);
assert(kinds(reversal).has("reversal"), `expected reversal, got ${[...kinds(reversal)]}`);

const stall = analyzeSegment(SAMPLE_SEGMENTS.find((item) => item.id === "stall").bars);
assert(kinds(stall).has("stall"), `expected stall, got ${[...kinds(stall)]}`);

const mixed = analyzeSegment(SAMPLE_SEGMENTS.find((item) => item.id === "mixed").bars);
assert(kinds(mixed).has("stall"), `mixed should stall, got ${[...kinds(mixed)]}`);
assert(kinds(mixed).has("breakout"), `mixed should break out, got ${[...kinds(mixed)]}`);
assert(kinds(mixed).has("reversal"), `mixed should reverse, got ${[...kinds(mixed)]}`);

for (const segment of SAMPLE_SEGMENTS) {
  const analysis = analyzeSegment(segment.bars);
  assert(analysis.explanation.length >= 3, `${segment.id} needs player explanation`);
  console.log(
    `${segment.id}: trend=${analysis.trend.kind} stage=${analysis.stage.kind} moments=${analysis.moments
      .filter((moment) => moment.kind !== "trend")
      .map((moment) => `${moment.kind}@${moment.index}`)
      .join(",")}`,
  );
}

console.log("analyze tests passed");
