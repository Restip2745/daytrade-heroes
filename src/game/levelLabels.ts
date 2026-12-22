export type LevelLabelInput = {
  id: string;
  y: number;
};

export type PlacedLevelLabel = LevelLabelInput & {
  labelY: number;
};

export function placeLevelLabels(
  items: LevelLabelInput[],
  top: number,
  bottom: number,
  gap: number,
): PlacedLevelLabel[] {
  const placed = items
    .filter((item) => item.y >= top && item.y <= bottom)
    .sort((a, b) => a.y - b.y)
    .map((item) => ({ ...item, labelY: item.y }));

  for (let i = 1; i < placed.length; i += 1) {
    const prev = placed[i - 1]!;
    const current = placed[i]!;
    if (current.labelY < prev.labelY + gap) current.labelY = prev.labelY + gap;
  }

  if (placed.length && placed[placed.length - 1]!.labelY > bottom) {
    placed[placed.length - 1]!.labelY = bottom;
    for (let i = placed.length - 2; i >= 0; i -= 1) {
      const next = placed[i + 1]!;
      const current = placed[i]!;
      if (current.labelY > next.labelY - gap) current.labelY = next.labelY - gap;
    }
  }

  if (placed.length && placed[0]!.labelY < top) {
    placed[0]!.labelY = top;
    for (let i = 1; i < placed.length; i += 1) {
      const prev = placed[i - 1]!;
      const current = placed[i]!;
      if (current.labelY < prev.labelY + gap) current.labelY = prev.labelY + gap;
    }
  }

  return placed;
}
