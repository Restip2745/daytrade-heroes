import type { KeyMomentKind } from "../game/types";
import type { ArtHook } from "./contracts";
import { createPlaceholderArt } from "./placeholderArt";

type CharacterArt = {
  portrait?: string;
  tease?: string;
  panic?: string;
  full?: string;
};

type ArtManifest = {
  characters?: Record<string, CharacterArt>;
};

function assetUrl(path: string): string {
  return path.startsWith("./") ? path : `./${path}`;
}

async function readManifest(): Promise<ArtManifest | null> {
  try {
    const response = await fetch("./art/manifest.json", { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as ArtManifest;
  } catch {
    return null;
  }
}

function actionPath(character: CharacterArt | undefined, kind: KeyMomentKind): string | null {
  if (!character) return null;
  if (kind === "reversal") return character.panic ?? character.full ?? character.portrait ?? null;
  if (kind === "breakout") return character.tease ?? character.full ?? character.portrait ?? null;
  return character.full ?? character.portrait ?? null;
}

/** Loads PR art when present. Falls back to color-block portraits. */
export async function loadArtHook(): Promise<ArtHook> {
  const fallback = createPlaceholderArt();
  const manifest = await readManifest();
  if (!manifest?.characters) return fallback;

  return {
    portraitFor(memberId: string) {
      return fallback.portraitFor(memberId);
    },
    imageFor(memberId: string) {
      const character = manifest.characters?.[memberId];
      return character?.portrait ? assetUrl(character.portrait) : null;
    },
    actionImageFor(memberId: string, kind: KeyMomentKind) {
      const path = actionPath(manifest.characters?.[memberId], kind);
      return path ? assetUrl(path) : null;
    },
  };
}
