import { describe, expect, it } from "vitest";
import { placeLevelLabels } from "../src/game/levelLabels";

describe("placeLevelLabels", () => {
  it("keeps labels on their lines when they are far apart", () => {
    expect(
      placeLevelLabels(
        [
          { id: "high", y: 20 },
          { id: "low", y: 80 },
        ],
        10,
        100,
        12,
      ),
    ).toEqual([
      { id: "high", y: 20, labelY: 20 },
      { id: "low", y: 80, labelY: 80 },
    ]);
  });

  it("separates close labels so both prices stay readable", () => {
    const placed = placeLevelLabels(
      [
        { id: "priorHigh", y: 24 },
        { id: "sessionHigh", y: 27 },
      ],
      10,
      100,
      12,
    );
    expect(placed).toHaveLength(2);
    expect(placed[1]!.labelY - placed[0]!.labelY).toBeGreaterThanOrEqual(12);
    const spaced = placeLevelLabels(
      [
        { id: "priorHigh", y: 24 },
        { id: "sessionLow", y: 27 },
      ],
      10,
      100,
      16,
    );
    expect(spaced[1]!.labelY - spaced[0]!.labelY).toBeGreaterThanOrEqual(16);
  });

  it("drops lines that zoom or scroll moved out of view", () => {
    expect(
      placeLevelLabels(
        [
          { id: "priorHigh", y: 4 },
          { id: "sessionLow", y: 60 },
        ],
        10,
        100,
        12,
      ).map((item) => item.id),
    ).toEqual(["sessionLow"]);
  });
});
