/** The built-in default. Players can rename it on first entry. */
export const DEFAULT_GROUP_NAME = "當沖同學會";

/** Offered names from the dialogue bank. 當沖同學會 stays first. */
export const DEFAULT_GROUP_NAMES = [
  "當沖同學會",
  "早盤當沖群",
  "今日當沖室",
  "紅K觀察站",
  "收盤檢討群",
] as const;

export const GROUP_NAME_STORAGE_KEY = "daytrade-heroes.groupName";
export const GROUP_NAME_MAX = 16;
export const GROUP_NAME_TOKEN = "{groupName}";

export function normalizeGroupName(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim();
  if (!name) return null;
  if ([...name].length > GROUP_NAME_MAX) return null;
  return name;
}

export function substituteGroupName(text: string, groupName: string): string {
  return text.split(GROUP_NAME_TOKEN).join(groupName);
}

export function loadStoredGroupName(
  storage: Pick<Storage, "getItem"> | null = defaultStorage(),
): string | null {
  if (!storage) return null;
  try {
    return normalizeGroupName(storage.getItem(GROUP_NAME_STORAGE_KEY) ?? "");
  } catch {
    return null;
  }
}

export function saveGroupName(
  raw: string,
  storage: Pick<Storage, "setItem"> | null = defaultStorage(),
): string | null {
  const name = normalizeGroupName(raw);
  if (!name || !storage) return name;
  try {
    storage.setItem(GROUP_NAME_STORAGE_KEY, name);
  } catch {
    // Private mode can block storage; the in-memory name still works.
  }
  return name;
}

function defaultStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
