const PHRASE_BREAK = /([，、：。！？；,.!?;:])/;

export function cutInPhrases(text: string): string[] {
  const parts = text.split(PHRASE_BREAK).filter((part) => part.length > 0);
  const phrases: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] ?? "";
    const next = parts[i + 1] ?? "";
    if (PHRASE_BREAK.test(part)) continue;
    phrases.push(PHRASE_BREAK.test(next) ? `${part}${next}` : part);
    if (PHRASE_BREAK.test(next)) i += 1;
  }
  return phrases.length ? phrases : [text];
}

function visibleChars(text: string): string {
  return text.replace(/[，、：。！？；,.!?;:\s]/g, "");
}

function splitToFit(text: string, fits: (line: string) => boolean): string[] {
  if (!text) return [];
  if (fits(text) || text.length <= 1) return [text];

  for (let lineCount = 2; lineCount <= text.length; lineCount += 1) {
    const size = Math.ceil(text.length / lineCount);
    const lines: string[] = [];
    for (let i = 0; i < text.length; i += size) lines.push(text.slice(i, i + size));
    const last = lines.at(-1) ?? "";
    if (lines.every((line) => fits(line) || line.length <= 1) && visibleChars(last).length > 1) {
      return lines;
    }
  }

  const lines: string[] = [];
  let rest = text;
  while (rest.length > 0) {
    if (fits(rest) || rest.length <= 1) {
      lines.push(rest);
      break;
    }
    let take = 1;
    while (take < rest.length && fits(rest.slice(0, take + 1))) take += 1;
    const leftover = rest.slice(take);
    if (visibleChars(leftover).length <= 1 && take > 1) take -= 1;
    lines.push(rest.slice(0, take));
    rest = rest.slice(take);
  }
  return lines;
}

function avoidOrphanLastLine(lines: string[], fits: (line: string) => boolean): string[] {
  if (lines.length < 2) return lines;
  const last = lines[lines.length - 1] ?? "";
  if (visibleChars(last).length > 1) return lines;

  const prev = lines[lines.length - 2] ?? "";
  const prevPhrases = cutInPhrases(prev);
  const moved = prevPhrases.pop();
  if (moved && prevPhrases.length) {
    const nextLast = `${moved}${last}`;
    if (fits(nextLast) || visibleChars(nextLast).length > 1) {
      return [...lines.slice(0, -2), prevPhrases.join(""), nextLast];
    }
  }
  if (prev.length > 2) {
    const keep = prev.slice(0, -2);
    const carry = prev.slice(-2);
    return [...lines.slice(0, -2), keep, `${carry}${last}`];
  }
  return lines;
}

export function wrapCutInLineBy(text: string, fits: (line: string) => boolean): string[] {
  const phrases = cutInPhrases(text);
  const lines: string[] = [];
  let current = "";

  const flush = () => {
    if (!current) return;
    lines.push(current);
    current = "";
  };

  for (const phrase of phrases) {
    if (!current) {
      if (fits(phrase) || visibleChars(phrase).length <= 1) current = phrase;
      else lines.push(...splitToFit(phrase, fits));
      continue;
    }
    if (fits(current + phrase)) {
      current += phrase;
      continue;
    }
    flush();
    if (fits(phrase) || visibleChars(phrase).length <= 1) current = phrase;
    else lines.push(...splitToFit(phrase, fits));
  }
  flush();
  return avoidOrphanLastLine(lines, fits).filter((line) => line.length > 0);
}

export function wrapCutInLine(text: string, maxChars: number): string[] {
  const limit = Math.max(4, maxChars);
  return wrapCutInLineBy(text, (line) => line.length <= limit);
}

export function escapeCutInHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
