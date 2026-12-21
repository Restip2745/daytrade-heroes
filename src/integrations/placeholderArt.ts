import type { ArtHook } from "./contracts";

const PORTRAITS: Record<string, { label: string; hue: number }> = {
  player: { label: "你", hue: 42 },
  kai: { label: "凱", hue: 8 },
  lin: { label: "林", hue: 200 },
  yu: { label: "雨", hue: 190 },
  zhou: { label: "周", hue: 32 },
  mei: { label: "琪", hue: 280 },
  zhe: { label: "哲", hue: 150 },
  nana: { label: "娜", hue: 330 },
  guan: { label: "師", hue: 48 },
};

/** Color-block stand-ins until the art workstream drops portraits. */
export function createPlaceholderArt(): ArtHook {
  return {
    portraitFor(memberId: string) {
      return PORTRAITS[memberId] ?? { label: "群", hue: 160 };
    },
    displayNames() {
      return {};
    },
  };
}
