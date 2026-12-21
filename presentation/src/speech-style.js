/** Cut-in speech styles. Each emotion uses a distinct OFL font and size. */
export const SPEECH_EMOTIONS = ["shout", "tease", "panic", "hesitation", "calm"];

export const CUTIN_FONTS = [
  {
    family: "Cutin Shout",
    url: "./fonts/noto-sans-tc.woff2",
    weight: "900",
  },
  {
    family: "Cutin Tease",
    url: "./fonts/huninn-cutin.woff2",
    weight: "400",
  },
  {
    family: "Cutin Panic",
    url: "./fonts/chocolate-classical-sans-cutin.woff2",
    weight: "400",
  },
  {
    family: "Cutin Hesitation",
    url: "./fonts/lxgw-wenkai-tc-cutin.woff2",
    weight: "400",
  },
  {
    family: "Cutin Calm",
    url: "./fonts/noto-serif-tc-cutin.woff2",
    weight: "500",
  },
  {
    family: "Cutin Fallback",
    url: "./fonts/noto-sans-tc.woff2",
    weight: "400",
  },
];

export const SPEECH_STYLES = {
  shout: {
    family: "Cutin Shout",
    fallback: "Cutin Fallback",
    weight: 900,
    size: 28,
    lineHeight: 34,
    fill: "#fff4d2",
    stroke: 6,
  },
  tease: {
    family: "Cutin Tease",
    fallback: "Cutin Fallback",
    weight: 400,
    size: 23,
    lineHeight: 29,
    fill: "#ffe3f0",
    stroke: 5,
  },
  panic: {
    family: "Cutin Panic",
    fallback: "Cutin Fallback",
    weight: 400,
    size: 22,
    lineHeight: 28,
    fill: "#ffd8d2",
    stroke: 5,
    jitter: 1.4,
  },
  hesitation: {
    family: "Cutin Hesitation",
    fallback: "Cutin Fallback",
    weight: 400,
    size: 18,
    lineHeight: 24,
    fill: "#e7f1ff",
    stroke: 4,
  },
  calm: {
    family: "Cutin Calm",
    fallback: "Cutin Fallback",
    weight: 500,
    size: 19,
    lineHeight: 25,
    fill: "#f4ead8",
    stroke: 4,
  },
};

const SPEAKER_DEFAULT_EMOTION = {
  kai: "shout",
  lin: "calm",
  yu: "hesitation",
  zhou: "calm",
  mei: "calm",
  zhe: "tease",
  nana: "tease",
  guan: "calm",
};

export function emotionForLine(line) {
  if (line?.emotion && SPEECH_EMOTIONS.includes(line.emotion)) return line.emotion;
  const situation = line?.situation || line?.moment?.kind || null;
  const speaker = line?.speakerId || line?.speaker || "guan";
  const text = String(line?.text ?? "");

  if (situation === "reversal") {
    if (speaker === "guan" || speaker === "zhou") return "calm";
    return "panic";
  }
  if (situation === "breakout") {
    if (speaker === "zhe" || speaker === "nana") return "tease";
    if (speaker === "yu") return "hesitation";
    if (speaker === "kai" || /[！!]/.test(text)) return "shout";
    return SPEAKER_DEFAULT_EMOTION[speaker] ?? "calm";
  }
  if (situation === "stall") {
    if (speaker === "zhe" || speaker === "nana") return "tease";
    if (speaker === "yu" || speaker === "kai") return "hesitation";
    return "calm";
  }
  return SPEAKER_DEFAULT_EMOTION[speaker] ?? "calm";
}

export function speechStyleForLine(line) {
  const emotion = emotionForLine(line);
  return { emotion, ...SPEECH_STYLES[emotion] };
}

export function cutinFontStack(style) {
  return `${style.weight} ${style.size}px "${style.family}", "${style.fallback}", sans-serif`;
}

export async function loadCutinFonts() {
  if (typeof FontFace === "undefined" || !document?.fonts) return false;
  await Promise.all(
    CUTIN_FONTS.map(async (font) => {
      const face = new FontFace(font.family, `url(${font.url})`, {
        weight: font.weight,
        display: "swap",
      });
      await face.load();
      document.fonts.add(face);
    }),
  );
  return true;
}
