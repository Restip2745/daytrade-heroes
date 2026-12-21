import type { KeyMomentKind } from "../game/types";
import type { ArtHook } from "./contracts";
import { createPlaceholderArt } from "./placeholderArt";

type CharacterArt = {
  portrait?: string;
  tease?: string;
  panic?: string;
  full?: string;
  cutins?: Partial<Record<"shout" | "tease" | "panic" | "luck", string>>;
};

type ArtManifest = {
  characters?: Record<string, CharacterArt>;
  displayNames?: Record<string, string>;
};

type CharacterBible = {
  characters?: { id: string; name?: string }[];
};

function assetUrl(path: string): string {
  return path.startsWith("./") ? path : `./${path}`;
}

async function readJson<T>(path: string): Promise<T | null> {
  try {
    const response = await fetch(path, { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function collectDisplayNames(
  manifest: ArtManifest,
  bible: CharacterBible | null,
): Record<string, string> {
  const names: Record<string, string> = {};
  for (const character of bible?.characters ?? []) {
    const label = character.name?.trim();
    if (character.id && label) names[character.id] = label;
  }
  for (const [id, raw] of Object.entries(manifest.displayNames ?? {})) {
    const label = raw.trim();
    if (label) names[id] = label;
  }
  return names;
}

function cutinReaction(memberId: string, kind: KeyMomentKind): "shout" | "tease" | "panic" | "luck" {
  if (memberId === "nana") return "luck";
  if (kind === "breakout") return "shout";
  if (kind === "reversal" || kind === "fakeout") return "panic";
  return "tease";
}

function actionPath(
  memberId: string,
  character: CharacterArt | undefined,
  kind: KeyMomentKind,
): string | null {
  const reaction = cutinReaction(memberId, kind);
  const cutin = character?.cutins?.[reaction] ?? `art/cutins/${memberId}-${reaction}.png`;
  if (cutin) return cutin;
  if (!character) return null;
  if (kind === "reversal") return character.panic ?? character.full ?? character.portrait ?? null;
  if (kind === "breakout") return character.tease ?? character.full ?? character.portrait ?? null;
  return character.full ?? character.portrait ?? null;
}

/** Loads PR art when present. Falls back to color-block portraits. */
export async function loadArtHook(): Promise<ArtHook> {
  const fallback = createPlaceholderArt();
  const manifest = await readJson<ArtManifest>("./art/manifest.json");
  if (!manifest?.characters) {
    throw new Error("Character art is missing. Expected art/manifest.json.");
  }
  const bible = await readJson<CharacterBible>("./art/characters.json");
  const displayNames = collectDisplayNames(manifest, bible);

  return {
    portraitFor(memberId: string) {
      return fallback.portraitFor(memberId);
    },
    imageFor(memberId: string) {
      const character = manifest.characters?.[memberId];
      return character?.portrait ? assetUrl(character.portrait) : null;
    },
    actionImageFor(memberId: string, kind: KeyMomentKind) {
      const path = actionPath(memberId, manifest.characters?.[memberId], kind);
      return path ? assetUrl(path) : null;
    },
    displayNames() {
      return displayNames;
    },
  };
}
