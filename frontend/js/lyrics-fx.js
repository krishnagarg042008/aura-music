/**
 * AURA Lyrics FX Engine — style registry, deterministic spatial geometry helpers,
 * and audio-reactive Canvas 2D renderer for Constellation, Aerial, Warp, and Wave lyrics.
 */

export const LYRICS_STYLES = {
  kinetic: {
    id: "kinetic",
    label: "Classic",
    shortLabel: "Classic",
    description: "Word-synced karaoke glow",
  },
  terminal: {
    id: "terminal",
    label: "Terminal",
    shortLabel: "Terminal",
    description: "Live phosphor CLI stream",
  },
  constellation: {
    id: "constellation",
    label: "Constellation",
    shortLabel: "Constellation",
    description: "Connected star map sky",
  },
  aerial: {
    id: "aerial",
    label: "Aerial Floating",
    shortLabel: "Aerial",
    description: "Weightless drifting verse",
  },
  warp: {
    id: "warp",
    label: "Warp",
    shortLabel: "Warp",
    description: "3D Z-depth word tunnel",
  },
  wave: {
    id: "wave",
    label: "Wave",
    shortLabel: "Wave",
    description: "Luminous audio ribbon flow",
  },
  collage: {
    id: "collage",
    label: "Collage",
    shortLabel: "Collage",
    description: "Kinetic editorial cutouts",
  },
};

const STYLE_ALIASES = {
  classic: "kinetic",
  karaoke: "kinetic",
  default: "kinetic",
  term: "terminal",
  cli: "terminal",
  star: "constellation",
  stars: "constellation",
  "star-constellation": "constellation",
  float: "aerial",
  floating: "aerial",
  "aerial-floating": "aerial",
  depth: "warp",
  tunnel: "warp",
  "3d": "warp",
  "3d-tunnel": "warp",
  "depth-tunnel": "warp",
  hyperspace: "warp",
  zoom: "warp",
  ribbon: "wave",
  "wave-ribbon": "wave",
  "audio-wave": "wave",
  sine: "wave",
  ransom: "collage",
  poster: "collage",
  cutout: "collage",
  editorial: "collage",
  zine: "collage",
  "kinetic-poster": "collage",
};

const INTENSITY_SCALE = {
  minimal: 0.48,
  balanced: 1.0,
  vivid: 1.42,
};

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export function normalizeLyricsStyle(style, fallback = "kinetic") {
  const raw = typeof style === "string" ? style.trim().toLowerCase() : "";
  const resolved = STYLE_ALIASES[raw] || raw;
  if (Object.prototype.hasOwnProperty.call(LYRICS_STYLES, resolved)) {
    return resolved;
  }
  return Object.prototype.hasOwnProperty.call(LYRICS_STYLES, fallback) ? fallback : "kinetic";
}

export function formatTerminalTimestamp(seconds) {
  const sec = Number(seconds);
  if (!Number.isFinite(sec) || sec < 0) return "--:--.--";
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const wholeSec = Math.floor(rem);
  const centis = Math.min(99, Math.floor((rem - wholeSec) * 100 + 0.0001));
  return `${String(mins).padStart(2, "0")}:${String(wholeSec).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

export function computeConstellationOffset(index, maxShift = 76) {
  const i = Math.max(0, Number(index) || 0);
  const shift = Math.max(0, Number(maxShift) || 0);
  const wave = 0.5 + 0.36 * Math.sin(i * 1.38 + 0.5) + 0.14 * Math.cos(i * 2.61);
  return Math.round(clamp(wave, 0, 1) * shift * 10) / 10;
}

export function computeWordStarOffsetY(lineIdx, wordIdx, amplitude = 6) {
  const l = Math.max(0, Number(lineIdx) || 0);
  const w = Math.max(0, Number(wordIdx) || 0);
  const amp = Math.max(0, Number(amplitude) || 0);
  const raw = Math.sin((l * 5.1 + w) * 1.48 + 0.35) * 0.72 + Math.cos((l * 2.3 + w) * 2.45) * 0.28;
  return Math.round(raw * amp * 10) / 10;
}

function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildConstellationGroups(lines = [], maxWords = 11, maxGapSec = 1.8) {
  if (!Array.isArray(lines) || !lines.length) return [];
  const cap = clamp(Math.round(Number(maxWords) || 11), 4, 16);
  const groups = [];
  let currentWords = [];
  let startLineIdx = 0;
  let endLineIdx = 0;
  let prevLineEnd = -1;

  const flushGroup = () => {
    if (!currentWords.length) return;
    const first = currentWords[0];
    const last = currentWords[currentWords.length - 1];
    groups.push({
      groupIdx: groups.length,
      startLineIdx,
      endLineIdx,
      start: first.start,
      end: Math.max(last.end, first.start + 0.4),
      words: currentWords,
    });
    currentWords = [];
  };

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    if (!line) continue;
    const rawWords = Array.isArray(line.words) && line.words.length
      ? line.words
      : String(line.text || "")
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map((t) => ({ text: t, start: line.start ?? 0, end: line.end ?? (line.start ?? 0) + 2 }));

    const romanList = Array.isArray(line.romanWords) ? line.romanWords : [];
    const lineWords = rawWords.map((w, wIdx) => ({
      text: String(w.text || ""),
      romanText: String(romanList[wIdx]?.text || w.text || ""),
      start: Number.isFinite(Number(w.start)) ? Number(w.start) : Number(line.start) || 0,
      end: Number.isFinite(Number(w.end)) ? Number(w.end) : Number(line.end) || 0,
      lineIdx,
      wordIdx: wIdx,
    }));
    if (!lineWords.length) continue;

    const lineStart = Number(line.start) || lineWords[0].start || 0;
    const lineEnd = Number(line.end) || lineWords[lineWords.length - 1].end || lineStart + 1;
    const bigGap = prevLineEnd >= 0 && lineStart - prevLineEnd >= maxGapSec;

    if (currentWords.length > 0 && (bigGap || currentWords.length + lineWords.length > cap)) {
      flushGroup();
    }

    if (lineWords.length > cap) {
      for (let off = 0; off < lineWords.length; off += cap) {
        if (!currentWords.length) startLineIdx = lineIdx;
        currentWords.push(...lineWords.slice(off, off + cap));
        endLineIdx = lineIdx;
        if (currentWords.length >= cap) flushGroup();
      }
    } else {
      if (!currentWords.length) startLineIdx = lineIdx;
      currentWords.push(...lineWords);
      endLineIdx = lineIdx;
    }
    prevLineEnd = lineEnd;
  }

  flushGroup();
  return groups;
}

export function layoutConstellationStars(count, width, height, seed = 1) {
  const n = clamp(Math.round(Number(count) || 0), 0, 24);
  if (n === 0) return [];
  const w = Math.max(260, Number(width) || 640);
  const h = Math.max(240, Number(height) || 520);
  const rng = mulberry32((seed + 1) * 2654435761);

  const padX = clamp(w * 0.19, 74, 155);
  const padTop = clamp(h * 0.17, 58, 120);
  const padBottom = clamp(h * 0.24, 92, 165);
  const usableW = Math.max(80, w - padX * 2);
  const usableH = Math.max(80, h - padTop - padBottom);

  if (n === 1) {
    return [{ x: Math.round(w * 0.5), y: Math.round(padTop + usableH * 0.45) }];
  }

  // Organic scattered star positions across the 2D sky
  const pts = [];
  const baseAngle = rng() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const t = i / Math.max(1, n - 1);
    const orbit = baseAngle + i * 2.15 + (rng() - 0.5) * 0.7;
    const rx = 0.5 + Math.cos(orbit) * (0.28 + rng() * 0.2);
    const ry = 0.5 + Math.sin(orbit) * (0.28 + rng() * 0.2);
    const sweepX = 0.16 + 0.68 * ((t + (rng() - 0.5) * 0.55 + 1) % 1);
    const nx = clamp(rx * 0.58 + sweepX * 0.42, 0.04, 0.96);
    const ny = clamp(ry, 0.04, 0.96);
    pts.push({
      x: padX + nx * usableW,
      y: padTop + ny * usableH,
    });
  }

  // Elliptical repulsion passes keep neighboring stars & word labels well separated
  const minSepX = clamp(usableW / Math.sqrt(n * 1.15), 76, 150);
  const minSepY = clamp(usableH / Math.sqrt(n * 1.25), 56, 98);
  for (let iter = 0; iter < 22; iter++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = pts[j].x - pts[i].x;
        let dy = pts[j].y - pts[i].y;
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
          dx = (rng() - 0.5) * 8;
          dy = (rng() - 0.5) * 8;
        }
        const norm = Math.hypot(dx / minSepX, dy / minSepY);
        if (norm < 1 && norm > 0.0001) {
          const push = (1 - norm) * 0.45;
          const ox = (dx / norm) * push;
          const oy = (dy / norm) * push;
          pts[i].x = clamp(pts[i].x - ox, padX, w - padX);
          pts[i].y = clamp(pts[i].y - oy, padTop, h - padBottom);
          pts[j].x = clamp(pts[j].x + ox, padX, w - padX);
          pts[j].y = clamp(pts[j].y + oy, padTop, h - padBottom);
        }
      }
    }
  }

  return pts.map((p) => ({
    x: Math.round(p.x * 10) / 10,
    y: Math.round(p.y * 10) / 10,
  }));
}

export function buildConstellationEdges(points = []) {
  const n = Array.isArray(points) ? points.length : 0;
  if (n < 2) return [];
  const edges = [];
  const seen = new Set();

  const addEdge = (a, b, isPrimary) => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = `${lo}:${hi}`;
    if (lo === hi || seen.has(key)) return;
    seen.add(key);
    edges.push({ from: a, to: b, maxIdx: hi, isPrimary });
  };

  for (let i = 1; i < n; i++) {
    addEdge(i - 1, i, true);
    if (i >= 2) {
      let bestJ = -1;
      let bestDist = Infinity;
      const startJ = Math.max(0, i - 4);
      for (let j = startJ; j <= i - 2; j++) {
        const d = Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y);
        if (d < bestDist) {
          bestDist = d;
          bestJ = j;
        }
      }
      if (bestJ >= 0) {
        addEdge(bestJ, i, false);
      }
    }
  }

  return edges;
}

export function computeAerialMotion(index) {
  const i = Math.max(0, Number(index) || 0);
  const laneWave = 0.5 + 0.5 * Math.sin(i * 1.65 + 0.3);
  return {
    laneOffsetPct: Math.round(clamp(laneWave, 0, 1) * 13 * 10) / 10,
    bobAmpPx: Math.round((4.4 + (i % 3) * 1.35) * 10) / 10,
    durationSec: Math.round((4.6 + (i % 4) * 0.72) * 100) / 100,
    delaySec: Math.round(-((i * 1.15) % 5.0) * 100) / 100,
    tiltDeg: Math.round(Math.sin(i * 2.1) * 0.85 * 100) / 100,
  };
}

export function buildConstellationStars(width, height, count = 52, random = Math.random) {
  const w = Math.max(120, Number(width) || 640);
  const h = Math.max(120, Number(height) || 640);
  const total = clamp(Math.round(Number(count) || 0), 0, 140);
  const stars = [];
  for (let i = 0; i < total; i++) {
    const tier = random();
    stars.push({
      x: random() * w,
      y: random() * h,
      radius: tier > 0.88 ? 1.6 + random() * 1.1 : 0.65 + random() * 0.95,
      baseAlpha: tier > 0.88 ? 0.42 + random() * 0.35 : 0.14 + random() * 0.28,
      twinkleSpeed: 0.9 + random() * 2.2,
      phase: random() * Math.PI * 2,
      driftVx: (random() - 0.5) * 4.5,
      driftVy: (random() - 0.5) * 3.0,
      crossFlare: tier > 0.88,
    });
  }
  return stars;
}

const GLYPH_WORD_GROUPS = [
  ["arrow-down", ["down", "low", "lower", "below", "fall", "falling", "fell", "drop", "dropping", "sink", "deep", "deeper", "under", "underneath", "beneath", "downward"]],
  ["arrow-up", ["up", "high", "higher", "rise", "rising", "sky", "heaven", "above", "fly", "flying", "float", "floating", "lift", "soar", "climb", "top"]],
  ["music", ["song", "songs", "music", "sing", "singing", "melody", "tune", "rhythm", "beat", "chorus", "verse", "sound", "lyrics", "chord", "note", "symphony"]],
  ["clock", ["time", "times", "clock", "hour", "hours", "minute", "minutes", "second", "seconds", "moment", "wait", "waiting", "midnight", "forever", "late", "early"]],
  ["heart", ["heart", "love", "loving", "loved", "kiss", "kisses", "soul", "darling", "romance", "adore", "feel", "feeling"]],
  ["star", ["star", "stars", "light", "lights", "shine", "shining", "glow", "glowing", "spark", "bright", "sun", "sunlight", "gold"]],
  ["moon", ["moon", "moonlight", "night", "nights", "dream", "dreams", "dreaming", "sleep", "dark", "darkness", "shadow"]],
  ["arrow-right", ["run", "running", "fast", "rush", "away", "far", "forward", "ahead", "drive"]],
];

const GLYPH_WORD_MAP = (() => {
  const map = new Map();
  for (const [glyph, list] of GLYPH_WORD_GROUPS) {
    for (const word of list) map.set(word, glyph);
  }
  return map;
})();

const COLLAGE_CONNECTOR_WORDS = new Set([
  "a", "an", "and", "as", "at", "be", "but", "by", "for", "from",
  "in", "into", "is", "it", "its", "my", "no", "nor", "of", "on",
  "onto", "or", "our", "out", "so", "than", "that", "the", "their",
  "this", "to", "too", "up", "us", "via", "was", "we", "were",
  "with", "you", "your",
]);

export function getWordContextualGlyph(rawText) {
  const cleaned = String(rawText || "")
    .trim()
    .toLowerCase()
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
  if (!cleaned) return null;
  return GLYPH_WORD_MAP.get(cleaned) || null;
}

export function buildWordFlowSegments(lines = [], maxGapSec = 2.1) {
  if (!Array.isArray(lines) || !lines.length) return { segments: [], words: [] };
  const segments = [];
  const flatWords = [];
  let curWords = [];
  let prevEnd = -1;

  const flushSegment = () => {
    if (!curWords.length) return;
    const first = curWords[0];
    const last = curWords[curWords.length - 1];
    segments.push({
      segmentIdx: segments.length,
      start: first.start,
      end: Math.max(last.end, first.start + 0.3),
      words: curWords,
    });
    curWords = [];
  };

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    if (!line) continue;
    const rawWords = Array.isArray(line.words) && line.words.length
      ? line.words
      : String(line.text || "")
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map((t) => ({ text: t, start: line.start ?? 0, end: line.end ?? (line.start ?? 0) + 2 }));

    const romanList = Array.isArray(line.romanWords) ? line.romanWords : [];
    const lineStart = Number(line.start) || 0;
    const lineEnd = Number(line.end) || lineStart + 1.5;

    if (curWords.length > 0 && prevEnd >= 0 && lineStart - prevEnd >= maxGapSec) {
      flushSegment();
    }

    for (let wIdx = 0; wIdx < rawWords.length; wIdx++) {
      const w = rawWords[wIdx];
      const text = String(w?.text || "").trim();
      if (!text) continue;
      const rawStart = Number.isFinite(Number(w.start)) ? Number(w.start) : lineStart;
      const start = curWords.length > 0 ? Math.max(curWords[curWords.length - 1].start, rawStart) : rawStart;
      const end = Math.max(start + 0.08, Number.isFinite(Number(w.end)) ? Number(w.end) : lineEnd);
      if (curWords.length > 0 && prevEnd >= 0 && start - prevEnd >= maxGapSec) {
        flushSegment();
      }
      const romanText = String(romanList[wIdx]?.text || text).trim() || text;
      const item = {
        text,
        romanText,
        glyph: getWordContextualGlyph(romanText) || getWordContextualGlyph(text),
        start,
        end,
        lineIdx,
        wordIdx: wIdx,
        segmentIdx: segments.length,
        segWordIdx: curWords.length,
        flatIdx: flatWords.length,
      };
      curWords.push(item);
      flatWords.push(item);
      prevEnd = Math.max(prevEnd, end);
    }
    prevEnd = Math.max(prevEnd, lineEnd);
  }

  flushSegment();
  return { segments, words: flatWords };
}

export function computeWarpWordScatter(flatIdx) {
  const i = Math.max(0, Number(flatIdx) || 0);
  const side = i % 2 === 0 ? -1 : 1;
  const xMag = 0.065 + 0.075 * (0.5 + 0.5 * Math.sin(i * 1.73 + 0.6));
  const xNorm = Math.round((side * xMag + Math.sin(i * 2.91) * 0.025) * 1000) / 1000;
  const yNorm = Math.round((Math.cos(i * 1.87 + 0.4) * 0.16) * 1000) / 1000;
  const exitSign = Math.abs(xNorm) > 0.025 ? Math.sign(xNorm) : side;
  const exitDirX = Math.round(exitSign * (0.24 + 0.14 * (0.5 + 0.5 * Math.cos(i * 2.17))) * 1000) / 1000;
  const exitTiltDeg = Math.round((exitSign * 9.5 + Math.sin(i * 1.4) * 3.5) * 10) / 10;
  return { xNorm, yNorm, exitDirX, exitTiltDeg };
}

export function buildWarpDust(width, height, count = 68, random = Math.random) {
  const total = clamp(Math.round(Number(count) || 0), 0, 140);
  const dust = [];
  for (let i = 0; i < total; i++) {
    const tier = random();
    dust.push({
      angle: random() * Math.PI * 2,
      radiusNorm: 0.04 + Math.pow(random(), 0.72) * 1.04,
      speed: 0.08 + random() * 0.24,
      size: tier > 0.85 ? 1.5 + random() * 0.9 : 0.65 + random() * 0.95,
      alpha: tier > 0.85 ? 0.34 + random() * 0.34 : 0.14 + random() * 0.26,
      phase: random() * Math.PI * 2,
    });
  }
  return dust;
}

export function computeWaveY(x, width, centerY, elapsed = 0, beat = 0, intensity = 1) {
  const w = Math.max(1, Number(width) || 640);
  const cy = Number(centerY) || 260;
  const u = clamp((Number(x) || 0) / w, 0, 1);
  const dxNorm = (u - 0.5) * 2;
  const env = 0.32 + 0.68 * Math.sin(u * Math.PI);
  const crest = -20 * (1 + beat * 0.26) * intensity * Math.exp(-(dxNorm * dxNorm) / 0.16);
  const harmonic = -10 * intensity * Math.cos(dxNorm * Math.PI * 2.15) * env;
  const ripple = 5.5 * intensity * Math.sin(u * Math.PI * 3.4 - elapsed * 1.45) * env * (1 + beat * 0.3);
  return cy + crest + harmonic + ripple;
}

export function computeWaveSlopeDeg(x, width, centerY, elapsed = 0, beat = 0, intensity = 1) {
  const y1 = computeWaveY(x - 6, width, centerY, elapsed, beat, intensity);
  const y2 = computeWaveY(x + 6, width, centerY, elapsed, beat, intensity);
  return Math.atan2(y2 - y1, 12) * (180 / Math.PI);
}

export function buildCollageChunks(lines = [], maxWordsPerCard = 8) {
  if (!Array.isArray(lines) || !lines.length) return [];
  const cap = clamp(Math.round(Number(maxWordsPerCard) || 8), 3, 12);
  const chunks = [];

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    if (!line) continue;
    const rawWords = Array.isArray(line.words) && line.words.length
      ? line.words
      : String(line.text || "")
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .map((t) => ({ text: t, start: line.start ?? 0, end: line.end ?? (line.start ?? 0) + 2 }));

    const romanList = Array.isArray(line.romanWords) ? line.romanWords : [];
    const words = rawWords.map((w, wIdx) => ({
      text: String(w?.text || "").trim(),
      romanText: String(romanList[wIdx]?.text || w?.text || "").trim(),
      start: Number.isFinite(Number(w?.start)) ? Number(w.start) : Number(line.start) || 0,
      end: Math.max(
        (Number.isFinite(Number(w?.start)) ? Number(w.start) : Number(line.start) || 0) + 0.08,
        Number.isFinite(Number(w?.end)) ? Number(w.end) : Number(line.end) || 0
      ),
      lineIdx,
      wordIdx: wIdx,
    })).filter((w) => w.text);

    if (!words.length) continue;

    if (words.length <= cap) {
      chunks.push({
        chunkIdx: chunks.length,
        lineIdx,
        start: words[0].start,
        end: words[words.length - 1].end,
        romanLineText: line.hasIndic && line.romanText && line.romanText !== line.text ? line.romanText : "",
        words,
      });
    } else {
      const numParts = Math.ceil(words.length / cap);
      const partSize = Math.ceil(words.length / numParts);
      for (let off = 0; off < words.length; off += partSize) {
        const slice = words.slice(off, off + partSize);
        if (!slice.length) continue;
        chunks.push({
          chunkIdx: chunks.length,
          lineIdx,
          start: slice[0].start,
          end: slice[slice.length - 1].end,
          romanLineText: line.hasIndic && line.romanText && line.romanText !== line.text ? line.romanText : "",
          words: slice,
        });
      }
    }
  }
  return chunks;
}

export function buildCollageLineTokens(words = [], seedIdx = 0, useRomanPrimary = false) {
  if (!Array.isArray(words) || !words.length) return [];
  const total = words.length;
  const rng = mulberry32((seedIdx + 17) * 2654435761);
  const lastContentIdx = (() => {
    for (let i = total - 1; i >= 0; i--) {
      const raw = String(useRomanPrimary ? (words[i].romanText || words[i].text) : words[i].text)
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
      if (!COLLAGE_CONNECTOR_WORDS.has(raw) || total === 1) return i;
    }
    return total - 1;
  })();

  let prevContentVariant = "";
  let prevWasConnector = false;
  const cutoutVariants = ["cutout-dark", "cutout-cream", "cutout-ash"];

  return words.map((w, idx) => {
    const rawText = String(useRomanPrimary ? (w.romanText || w.text) : w.text).trim();
    const cleaned = rawText.toLowerCase().replace(/[^a-z0-9]/g, "");
    const r1 = rng();
    const r2 = rng();

    const isConnector =
      total > 2 &&
      idx > 0 &&
      idx !== lastContentIdx &&
      !prevWasConnector &&
      cleaned.length > 0 &&
      cleaned.length <= 5 &&
      COLLAGE_CONNECTOR_WORDS.has(cleaned);

    let variant = "hero-plain";
    let casing = "keep";
    let tiltDeg = Math.round(((r1 - 0.5) * 5.6) * 10) / 10;
    let offsetY = Math.round(((r2 - 0.5) * 4.5) * 10) / 10;

    if (isConnector) {
      variant = "connector-italic";
      casing = "lower";
      tiltDeg = Math.round(((r1 - 0.5) * 4.2) * 10) / 10;
      offsetY = -4;
      prevWasConnector = true;
    } else {
      prevWasConnector = false;
      if (idx === lastContentIdx && total > 1) {
        variant = seedIdx % 3 !== 2 ? "cutout-cream" : "cutout-dark";
        if (variant === prevContentVariant) {
          variant = variant === "cutout-cream" ? "cutout-dark" : "cutout-cream";
        }
      } else if (idx === 0) {
        variant = seedIdx % 4 === 3 ? "cutout-dark" : "hero-plain";
      } else {
        const useBox = prevContentVariant === "hero-plain" ? r1 < 0.72 : r1 < 0.48;
        if (useBox) {
          const pool = cutoutVariants.filter((v) => v !== prevContentVariant);
          variant = pool[Math.floor(r2 * pool.length) % pool.length];
        } else {
          variant = "hero-plain";
        }
      }

      if (variant === "cutout-cream") {
        casing = "upper";
      } else if (variant === "cutout-dark") {
        casing = cleaned.length >= 5 || r2 > 0.55 ? "upper" : "lower";
      } else if (variant === "cutout-ash") {
        casing = "lower";
      } else {
        casing = idx === 0 && seedIdx % 3 === 0 ? "lower" : r2 > 0.38 ? "upper" : "lower";
      }
      prevContentVariant = variant;
    }

    let displayText = rawText;
    if (casing === "upper") displayText = rawText.toUpperCase();
    else if (casing === "lower") displayText = rawText.toLowerCase();

    return {
      ...w,
      displayText,
      variant,
      casing,
      tiltDeg,
      offsetY,
    };
  });
}

export function buildAerialMotes(width, height, count = 34, random = Math.random) {
  const w = Math.max(120, Number(width) || 640);
  const h = Math.max(120, Number(height) || 640);
  const total = clamp(Math.round(Number(count) || 0), 0, 90);
  const motes = [];
  for (let i = 0; i < total; i++) {
    const depth = random();
    motes.push({
      x: random() * w,
      y: random() * h,
      depth,
      radius: 1.6 + depth * 5.2,
      alpha: 0.08 + (1 - depth * 0.45) * 0.22,
      vy: -(10 + depth * 20),
      vx: 4 + random() * 10,
      swayAmp: 6 + depth * 12,
      swayFreq: 0.45 + random() * 0.75,
      phase: random() * Math.PI * 2,
      isStreak: i % 5 === 0,
      streakLen: 26 + random() * 38,
    });
  }
  return motes;
}

function parseColorRgb(colorStr, fallback = [236, 72, 153]) {
  if (typeof colorStr !== "string") return fallback;
  const s = colorStr.trim();
  const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(s);
  if (hexMatch) {
    let hex = hexMatch[1];
    if (hex.length === 3) {
      hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
    }
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  const rgbMatch = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(s);
  if (rgbMatch) {
    return [
      clamp(parseInt(rgbMatch[1], 10), 0, 255),
      clamp(parseInt(rgbMatch[2], 10), 0, 255),
      clamp(parseInt(rgbMatch[3], 10), 0, 255),
    ];
  }
  return fallback;
}

function rgba(rgb, alpha) {
  return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${clamp(alpha, 0, 1).toFixed(3)})`;
}

function edgeMaskAlpha(y, height) {
  if (height <= 0) return 1;
  const norm = y / height;
  if (norm < 0.03 || norm > 0.97) return 0;
  if (norm < 0.16) return (norm - 0.03) / 0.13;
  if (norm > 0.84) return (0.97 - norm) / 0.13;
  return 1;
}

export class LyricsFxOverlay {
  constructor(canvas, colEl, viewportEl, lyricsEngine) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext("2d") : null;
    this.colEl = colEl;
    this.viewportEl = viewportEl;
    this.lyricsEngine = lyricsEngine;

    this.style = "kinetic";
    this.intensity = "balanced";
    this.beatSync = true;
    this.brightMode = false;

    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.lastNowMs = 0;
    this.elapsed = 0;
    this.stars = [];
    this.motes = [];
    this.warpDust = [];
    this.shootingStar = null;
    this.lastDownbeatTrigger = 0;
    this._warpBurst = 0;
    this._lastWarpEpoch = -1;
    this._skyGroupKey = "";
    this._skyLayout = [];
    this._skyEdges = [];
    this._skyRevealTimes = new Map();
    this._skyLastRevealed = -1;
    this._accentCacheMs = 0;
    this._accent1 = [236, 72, 153];
    this._accent2 = [56, 189, 248];

    this._reducedMotionQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    if (this.colEl && typeof ResizeObserver === "function") {
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.colEl);
    }
    this.resize();
  }

  setStyle(style) {
    const next = normalizeLyricsStyle(style);
    if (this.style === next) return;
    this.style = next;
    const activeCanvas =
      next === "constellation" ||
      next === "aerial" ||
      next === "warp" ||
      next === "wave";
    this.canvas?.classList.toggle("hidden", !activeCanvas);
    if (!activeCanvas) {
      this.clear();
    } else {
      this.resize();
      this._ensurePools();
    }
  }

  setOptions({ style, intensity, beatSync, brightMode } = {}) {
    if (style !== undefined) this.setStyle(style);
    if (intensity && INTENSITY_SCALE[intensity]) this.intensity = intensity;
    if (beatSync !== undefined) this.beatSync = Boolean(beatSync);
    if (brightMode !== undefined) this.brightMode = Boolean(brightMode);
  }

  resize() {
    if (!this.canvas || !this.ctx || !this.colEl) return;
    const rect = this.colEl.getBoundingClientRect();
    const w = Math.round(rect.width);
    const h = Math.round(rect.height);
    if (w < 10 || h < 10) return;

    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const changed = w !== this.width || h !== this.height || dpr !== this.dpr;
    this.width = w;
    this.height = h;
    this.dpr = dpr;

    if (changed) {
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this._ensurePools(true);
    }
  }

  _ensurePools(forceResize = false) {
    if (this.width < 10 || this.height < 10) return;
    const starTarget = clamp(Math.round((this.width * this.height) / 9200), 26, 78);
    if (forceResize || Math.abs(this.stars.length - starTarget) > 8) {
      this.stars = buildConstellationStars(this.width, this.height, starTarget);
    }
    const moteTarget = clamp(Math.round((this.width * this.height) / 14500), 18, 46);
    if (forceResize || Math.abs(this.motes.length - moteTarget) > 6) {
      this.motes = buildAerialMotes(this.width, this.height, moteTarget);
    }
    const dustTarget = clamp(Math.round((this.width * this.height) / 6800), 34, 96);
    if (forceResize || Math.abs(this.warpDust.length - dustTarget) > 10) {
      this.warpDust = buildWarpDust(this.width, this.height, dustTarget);
    }
  }

  clear() {
    if (!this.ctx || !this.canvas) return;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  _refreshAccents(nowMs) {
    if (nowMs - this._accentCacheMs < 350) return;
    this._accentCacheMs = nowMs;
    if (typeof getComputedStyle !== "function") return;
    const styles = getComputedStyle(document.documentElement);
    this._accent1 = parseColorRgb(styles.getPropertyValue("--accent-1"), this._accent1);
    this._accent2 = parseColorRgb(styles.getPropertyValue("--accent-2"), this._accent2);
  }

  _getVisibleLineIndices() {
    const engine = this.lyricsEngine;
    const vp = this.viewportEl;
    if (!engine || !vp || !engine.lineNodes?.length) return { start: 0, end: -1 };
    const nodes = engine.lineNodes;
    const topBound = vp.scrollTop - 160;
    const botBound = vp.scrollTop + vp.clientHeight + 160;

    let start = 0;
    while (start < nodes.length && nodes[start].offsetTop + nodes[start].offsetHeight < topBound) {
      start++;
    }
    if (start > 0) start--;

    let end = start;
    while (end < nodes.length - 1 && nodes[end].offsetTop <= botBound) {
      end++;
    }
    return { start, end };
  }

  _drawFourPointStar(ctx, x, y, outerR, innerR, rot = 0) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const angle = rot + (i * Math.PI) / 4;
      const r = i % 2 === 0 ? outerR : innerR;
      const px = x + Math.cos(angle) * r;
      const py = y + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }

  _renderConstellation(ctx, dt, state) {
    const w = this.width;
    const h = this.height;
    const inten = INTENSITY_SCALE[this.intensity] ?? 1.0;
    const { high = 0, beatPulse = 0, downbeat = 0, isPlaying = false } = state;
    const beat = this.beatSync && isPlaying ? beatPulse : 0;
    const reduced = Boolean(this._reducedMotionQuery?.matches);

    const starInk = this.brightMode ? [49, 32, 89] : [248, 250, 252];
    const lineTintA = this.brightMode ? [124, 58, 237] : this._accent2;
    const lineTintB = this.brightMode ? [219, 39, 119] : this._accent1;

    // 1. Twinkling ambient sky starfield
    for (const s of this.stars) {
      if (!reduced) {
        s.x += s.driftVx * dt;
        s.y += s.driftVy * dt;
        if (s.x < -8) s.x = w + 8;
        else if (s.x > w + 8) s.x = -8;
        if (s.y < -8) s.y = h + 8;
        else if (s.y > h + 8) s.y = -8;
      }
      const twinkle = 0.58 + 0.42 * Math.sin(this.elapsed * s.twinkleSpeed + s.phase);
      const alpha = clamp(s.baseAlpha * twinkle * (0.85 + high * 0.45 + beat * 0.25) * inten, 0.04, 0.92);
      ctx.fillStyle = rgba(starInk, alpha);
      if (s.crossFlare) {
        const r = s.radius * (1.7 + beat * 0.65);
        this._drawFourPointStar(ctx, s.x, s.y, r, r * 0.24, this.elapsed * 0.15 + s.phase);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Occasional subtle shooting star on strong downbeat
    if (!reduced && isPlaying && downbeat > 0.72 && !this.shootingStar && this.elapsed - this.lastDownbeatTrigger > 4.2) {
      this.lastDownbeatTrigger = this.elapsed;
      this.shootingStar = {
        x: w * (0.25 + Math.random() * 0.65),
        y: h * (0.08 + Math.random() * 0.28),
        vx: -260 - Math.random() * 140,
        vy: 145 + Math.random() * 85,
        life: 0,
        maxLife: 0.58,
      };
    }
    if (this.shootingStar) {
      const sh = this.shootingStar;
      sh.life += dt;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      const p = sh.life / sh.maxLife;
      if (p >= 1) {
        this.shootingStar = null;
      } else {
        const alpha = Math.sin(p * Math.PI) * 0.65 * inten;
        const tailX = sh.x - sh.vx * 0.11;
        const tailY = sh.y - sh.vy * 0.11;
        const grad = ctx.createLinearGradient(sh.x, sh.y, tailX, tailY);
        grad.addColorStop(0, rgba(starInk, alpha));
        grad.addColorStop(0.5, rgba(lineTintA, alpha * 0.55));
        grad.addColorStop(1, rgba(lineTintA, 0));
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(sh.x, sh.y);
        ctx.lineTo(tailX, tailY);
        ctx.stroke();
      }
    }

    // 2. 2D Sky Constellation Stage (when synced & not in quote-card selection)
    const engine = this.lyricsEngine;
    if (!engine) return;

    if (engine.isConstellationSkyActive?.()) {
      const groupIdx = engine.activeConstellationGroupIdx;
      const group = groupIdx >= 0 ? engine.constellationGroups?.[groupIdx] : null;
      if (!group || !group.words?.length) return;

      const colRect = this.colEl.getBoundingClientRect();
      const vpRect = this.viewportEl ? this.viewportEl.getBoundingClientRect() : colRect;
      const vpOffsetX = Math.round(vpRect.left - colRect.left);
      const vpOffsetY = Math.round(vpRect.top - colRect.top);
      const vpW = Math.max(240, Math.round(vpRect.width || w));
      const vpH = Math.max(220, Math.round(vpRect.height || h));

      const words = group.words;
      const epoch = engine.constellationEpoch || 0;
      const layoutKey = `${epoch}:${groupIdx}:${words.length}:${vpW}x${vpH}:${vpOffsetX},${vpOffsetY}`;
      if (this._skyGroupKey !== layoutKey) {
        const groupChanged = !this._skyGroupKey.startsWith(`${epoch}:${groupIdx}:`);
        this._skyGroupKey = layoutKey;
        const localPts = layoutConstellationStars(words.length, vpW, vpH, groupIdx + 7);
        this._skyLayout = localPts.map((pt) => ({
          x: pt.x + vpOffsetX,
          y: pt.y + vpOffsetY,
        }));
        this._skyEdges = buildConstellationEdges(this._skyLayout);
        if (groupChanged) {
          this._skyRevealTimes.clear();
          this._skyLastRevealed = -1;
        }
        engine.applyConstellationLayout?.(localPts, vpW, vpH);
      }

      const revealedIdx = engine.revealedConstellationWordIdx;
      const activeIdx = engine.activeConstellationWordIdx;
      const nowMs = performance.now();

      if (revealedIdx > this._skyLastRevealed) {
        for (let i = Math.max(0, this._skyLastRevealed + 1); i <= revealedIdx; i++) {
          if (!this._skyRevealTimes.has(i)) {
            this._skyRevealTimes.set(i, nowMs);
          }
        }
        this._skyLastRevealed = revealedIdx;
      }

      if (revealedIdx < 0) return;

      // 2a. Constellation filaments & shooting lines
      ctx.save();
      for (const edge of this._skyEdges) {
        if (edge.maxIdx > revealedIdx) continue;
        const a = this._skyLayout[edge.from];
        const b = this._skyLayout[edge.to];
        if (!a || !b) continue;

        const birthMs = this._skyRevealTimes.get(edge.maxIdx) ?? 0;
        const ageNorm = reduced || birthMs <= 0 ? 1 : clamp((nowMs - birthMs) / 260, 0, 1);
        const ease = 1 - Math.pow(1 - ageNorm, 3);
        const endX = a.x + (b.x - a.x) * ease;
        const endY = a.y + (b.y - a.y) * ease;

        const touchesActive = edge.from === activeIdx || edge.to === activeIdx;
        ctx.beginPath();
        if (touchesActive) {
          const grad = ctx.createLinearGradient(a.x, a.y, endX, endY);
          grad.addColorStop(0, rgba(starInk, (0.62 + beat * 0.2) * inten));
          grad.addColorStop(1, rgba(lineTintA, (0.88 + beat * 0.12) * inten));
          ctx.strokeStyle = grad;
          ctx.lineWidth = edge.isPrimary ? 1.45 + beat * 0.35 : 1.1;
        } else {
          ctx.strokeStyle = rgba(
            this.brightMode ? lineTintA : starInk,
            (edge.isPrimary ? 0.56 : 0.38) * inten
          );
          ctx.lineWidth = edge.isPrimary ? 1.1 : 0.9;
        }
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(endX, endY);
        ctx.stroke();

        // Bright star-tip glider while line shoots out to a newly born star
        if (ease < 0.99 && edge.isPrimary) {
          ctx.fillStyle = rgba(starInk, 0.95);
          this._drawFourPointStar(ctx, endX, endY, 5.5, 1.5, this.elapsed * 2.2);
          ctx.fill();
        }
      }
      ctx.restore();

      // 2b. Star nodes: small crisp '+' pips for charted words, radiant halo + flare for active word
      for (let i = 0; i <= revealedIdx && i < this._skyLayout.length; i++) {
        const pt = this._skyLayout[i];
        if (!pt) continue;
        const isActive = i === activeIdx;

        if (isActive) {
          const birthMs = this._skyRevealTimes.get(i) ?? 0;
          const ageNorm = reduced || birthMs <= 0 ? 1 : clamp((nowMs - birthMs) / 220, 0, 1);
          const pop = 0.55 + 0.45 * (1 - Math.pow(1 - ageNorm, 3));

          const haloR = (30 + beat * 11) * inten * pop;
          const glow = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, haloR);
          glow.addColorStop(0, rgba(starInk, 0.92));
          glow.addColorStop(0.28, rgba(lineTintA, 0.45));
          glow.addColorStop(0.65, rgba(lineTintB, 0.16));
          glow.addColorStop(1, rgba(lineTintB, 0));
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, haloR, 0, Math.PI * 2);
          ctx.fill();

          // Clean thin circular orbital ring around active star
          ctx.strokeStyle = rgba(this.brightMode ? lineTintA : starInk, (0.58 + beat * 0.25) * pop);
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, (21 + beat * 3.5) * pop, 0, Math.PI * 2);
          ctx.stroke();

          // Radiant 4-point star flare
          const flareR = (17 + beat * 4.5) * pop;
          ctx.fillStyle = rgba(starInk, 0.98);
          this._drawFourPointStar(ctx, pt.x, pt.y, flareR, flareR * 0.19, 0);
          ctx.fill();
        } else {
          ctx.fillStyle = rgba(this.brightMode ? lineTintA : starInk, 0.78);
          this._drawFourPointStar(ctx, pt.x, pt.y, 5.2, 1.35, 0);
          ctx.fill();
        }
      }
      return;
    }

    // Fallback for plain unsynced scrollable Constellation lines
    if (!engine.lineNodes?.length) return;
    const colRect = this.colEl.getBoundingClientRect();
    const { start, end } = this._getVisibleLineIndices();
    if (end < start) return;

    const activeIdx = engine.activeLineIdx;
    const activeWordIdx = engine.activeWordIdx;
    const visibleLines = [];

    for (let idx = start; idx <= end; idx++) {
      const starEls = engine.wordStarNodes?.[idx];
      const fallbackStar = !starEls?.length ? engine.lineNodes[idx]?.querySelector(".lyric-star-node") : null;
      const targets = starEls?.length ? starEls : (fallbackStar ? [fallbackStar] : []);
      if (!targets.length) continue;

      const isActiveLine = idx === activeIdx;
      const isPastLine = activeIdx >= 0 && idx < activeIdx;
      const pts = [];

      for (let wIdx = 0; wIdx < targets.length; wIdx++) {
        const starEl = targets[wIdx];
        if (!starEl) continue;
        const r = starEl.getBoundingClientRect();
        const x = r.left - colRect.left + r.width / 2;
        const y = r.top - colRect.top + r.height / 2;
        const mask = edgeMaskAlpha(y, h);
        const fillPct = engine.wordLastFill?.[idx]?.[wIdx] ?? 0;
        const isWordActive = isActiveLine && wIdx === activeWordIdx;
        const isWordSung = isPastLine || (isActiveLine && (fillPct >= 99 || (activeWordIdx >= 0 && wIdx < activeWordIdx)));
        pts.push({ idx, wIdx, x, y, mask, isActiveLine, isPastLine, isWordActive, isWordSung });
      }
      if (pts.length) visibleLines.push({ idx, isActiveLine, isPastLine, pts });
    }

    if (!visibleLines.length) return;

    // 2a. Intra-line word-to-word constellation filaments & inter-line bridges
    ctx.save();
    for (let l = 0; l < visibleLines.length; l++) {
      const lineGroup = visibleLines[l];
      const pts = lineGroup.pts;

      for (let wIdx = 0; wIdx < pts.length - 1; wIdx++) {
        const a = pts[wIdx];
        const b = pts[wIdx + 1];
        const pairMask = Math.min(a.mask, b.mask);
        if (pairMask <= 0.02) continue;

        const isLitSegment = lineGroup.isActiveLine && (a.isWordSung || a.isWordActive) && (b.isWordSung || b.isWordActive);
        const isLeadingIntoActive = lineGroup.isActiveLine && b.isWordActive;

        ctx.beginPath();
        if (isLitSegment || isLeadingIntoActive) {
          ctx.setLineDash([]);
          const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
          grad.addColorStop(0, rgba(lineTintB, (0.62 + beat * 0.24) * pairMask * inten));
          grad.addColorStop(1, rgba(lineTintA, (0.68 + beat * 0.24) * pairMask * inten));
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.5 + beat * 0.55;
        } else if (lineGroup.isPastLine) {
          ctx.setLineDash([]);
          ctx.strokeStyle = rgba(lineTintA, 0.24 * pairMask * inten);
          ctx.lineWidth = 1.0;
        } else if (lineGroup.isActiveLine) {
          ctx.setLineDash([2.5, 4.5]);
          ctx.strokeStyle = rgba(lineTintA, 0.28 * pairMask * inten);
          ctx.lineWidth = 1.0;
        } else {
          ctx.setLineDash([2.5, 5.5]);
          ctx.strokeStyle = rgba(starInk, 0.14 * pairMask * inten);
          ctx.lineWidth = 0.9;
        }
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();

        // Traveling starlight pulse into the actively singing word star
        if (isLeadingIntoActive && !reduced) {
          const travel = (this.elapsed * 1.45) % 1;
          const px = a.x + (b.x - a.x) * travel;
          const py = a.y + (b.y - a.y) * travel;
          const orbGrad = ctx.createRadialGradient(px, py, 0, px, py, 6.5);
          orbGrad.addColorStop(0, rgba(starInk, 0.92 * pairMask));
          orbGrad.addColorStop(0.5, rgba(lineTintA, 0.45 * pairMask));
          orbGrad.addColorStop(1, rgba(lineTintA, 0));
          ctx.fillStyle = orbGrad;
          ctx.beginPath();
          ctx.arc(px, py, 6.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Subtle inter-line constellation bridge from last word star to next line's first word star
      if (l < visibleLines.length - 1) {
        const nextGroup = visibleLines[l + 1];
        const a = pts[pts.length - 1];
        const b = nextGroup.pts[0];
        const pairMask = Math.min(a.mask, b.mask);
        if (pairMask > 0.02) {
          const bridgesActive = lineGroup.isActiveLine || nextGroup.isActiveLine;
          ctx.beginPath();
          if (bridgesActive) {
            ctx.setLineDash([4, 4]);
            ctx.strokeStyle = rgba(lineTintA, (0.34 + beat * 0.18) * pairMask * inten);
            ctx.lineWidth = 1.1;
          } else if (nextGroup.isPastLine) {
            ctx.setLineDash([3, 5]);
            ctx.strokeStyle = rgba(lineTintA, 0.17 * pairMask * inten);
            ctx.lineWidth = 0.9;
          } else {
            ctx.setLineDash([2, 6]);
            ctx.strokeStyle = rgba(starInk, 0.1 * pairMask * inten);
            ctx.lineWidth = 0.85;
          }
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
    }
    ctx.restore();

    // 2b. Star flares & halos at every word's star
    for (const lineGroup of visibleLines) {
      for (const pt of lineGroup.pts) {
        if (pt.mask <= 0.02) continue;

        if (pt.isWordActive) {
          const haloR = (15 + beat * 9) * inten;
          const glow = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, haloR);
          glow.addColorStop(0, rgba(starInk, 0.9 * pt.mask));
          glow.addColorStop(0.35, rgba(lineTintA, 0.55 * pt.mask));
          glow.addColorStop(0.7, rgba(lineTintB, 0.22 * pt.mask));
          glow.addColorStop(1, rgba(lineTintB, 0));
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, haloR, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = rgba(lineTintA, (0.36 + beat * 0.28) * pt.mask);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 8 + beat * 3, 0, Math.PI * 2);
          ctx.stroke();

          const flareR = 8.2 + beat * 3.4;
          ctx.fillStyle = rgba(starInk, 0.96 * pt.mask);
          this._drawFourPointStar(ctx, pt.x, pt.y, flareR, flareR * 0.22, reduced ? 0 : this.elapsed * 0.65);
          ctx.fill();
        } else if (pt.isActiveLine && pt.isWordSung) {
          const haloR = 8.5 * inten;
          const glow = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, haloR);
          glow.addColorStop(0, rgba(starInk, 0.65 * pt.mask));
          glow.addColorStop(0.55, rgba(lineTintA, 0.28 * pt.mask));
          glow.addColorStop(1, rgba(lineTintA, 0));
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, haloR, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = rgba(starInk, 0.82 * pt.mask);
          this._drawFourPointStar(ctx, pt.x, pt.y, 4.8, 1.35, pt.wIdx * 0.4);
          ctx.fill();
        } else if (pt.isActiveLine) {
          ctx.fillStyle = rgba(starInk, 0.52 * pt.mask);
          this._drawFourPointStar(ctx, pt.x, pt.y, 3.8, 1.15, pt.wIdx * 0.35);
          ctx.fill();
        } else {
          const baseA = (pt.isPastLine ? 0.42 : 0.28) * pt.mask;
          const flareR = pt.isPastLine ? 3.5 : 2.8;
          ctx.fillStyle = rgba(pt.isPastLine ? lineTintA : starInk, baseA);
          this._drawFourPointStar(ctx, pt.x, pt.y, flareR, flareR * 0.3, (pt.idx + pt.wIdx) * 0.35);
          ctx.fill();
        }
      }
    }
  }

  _renderAerial(ctx, dt, state) {
    const w = this.width;
    const h = this.height;
    const inten = INTENSITY_SCALE[this.intensity] ?? 1.0;
    const { mid = 0, high = 0, beatPulse = 0, isPlaying = false } = state;
    const beat = this.beatSync && isPlaying ? beatPulse : 0;
    const reduced = Boolean(this._reducedMotionQuery?.matches);

    const moteCore = this.brightMode ? [255, 252, 255] : [248, 250, 252];
    const tintA = this.brightMode ? [244, 114, 182] : this._accent2;
    const tintB = this.brightMode ? [129, 140, 248] : this._accent1;

    // 1. Ethereal active-line sky aura
    const engine = this.lyricsEngine;
    if (engine?.activeLineIdx >= 0) {
      const activeEl = engine.lineNodes[engine.activeLineIdx]?.querySelector(".lyric-aerial-inner");
      if (activeEl) {
        const colRect = this.colEl.getBoundingClientRect();
        const r = activeEl.getBoundingClientRect();
        const cx = r.left - colRect.left + r.width * 0.5;
        const cy = r.top - colRect.top + r.height * 0.5;
        const mask = edgeMaskAlpha(cy, h);
        if (mask > 0.04) {
          const rx = Math.max(120, r.width * 0.66);
          const ry = Math.max(46, r.height * 1.45);
          ctx.save();
          ctx.translate(cx, cy);
          ctx.scale(1, ry / rx);
          const aura = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
          aura.addColorStop(0, rgba(tintA, (0.14 + beat * 0.09) * mask * inten));
          aura.addColorStop(0.55, rgba(tintB, (0.07 + mid * 0.05) * mask * inten));
          aura.addColorStop(1, rgba(tintB, 0));
          ctx.fillStyle = aura;
          ctx.beginPath();
          ctx.arc(0, 0, rx, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    // 2. Weightless rising bokeh motes & subtle breeze streaks
    for (const m of this.motes) {
      if (!reduced) {
        const speedBoost = 1 + mid * 0.4 + beat * 0.35;
        const sway = Math.sin(this.elapsed * m.swayFreq + m.phase) * m.swayAmp;
        m.x += (m.vx + sway * 0.45) * dt;
        m.y += m.vy * speedBoost * dt;
        if (m.y < -24) {
          m.y = h + 24;
          m.x = Math.random() * w;
        }
        if (m.x > w + 24) m.x = -24;
        else if (m.x < -24) m.x = w + 24;
      }

      const mask = edgeMaskAlpha(m.y, h);
      if (mask <= 0.02) continue;

      if (m.isStreak) {
        const a = clamp(m.alpha * 0.72 * (0.8 + high * 0.5) * mask * inten, 0.02, 0.36);
        const grad = ctx.createLinearGradient(m.x, m.y, m.x + m.streakLen, m.y - m.streakLen * 0.32);
        grad.addColorStop(0, rgba(moteCore, 0));
        grad.addColorStop(0.5, rgba(tintA, a));
        grad.addColorStop(1, rgba(moteCore, 0));
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(m.x, m.y);
        ctx.quadraticCurveTo(
          m.x + m.streakLen * 0.5,
          m.y - m.streakLen * 0.24,
          m.x + m.streakLen,
          m.y - m.streakLen * 0.32
        );
        ctx.stroke();
      } else {
        const r = m.radius * (1 + beat * 0.25);
        const a = clamp(m.alpha * (0.85 + beat * 0.35) * mask * inten, 0.03, 0.42);
        const grad = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, r * 2.2);
        grad.addColorStop(0, rgba(moteCore, a));
        grad.addColorStop(0.55, rgba(tintA, a * 0.42));
        grad.addColorStop(1, rgba(tintA, 0));
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(m.x, m.y, r * 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _renderWarp(ctx, dt, state) {
    const w = this.width;
    const h = this.height;
    const inten = INTENSITY_SCALE[this.intensity] ?? 1.0;
    const { high = 0, beatPulse = 0, isPlaying = false } = state;
    const beat = this.beatSync && isPlaying ? beatPulse : 0;
    const reduced = Boolean(this._reducedMotionQuery?.matches);

    const engine = this.lyricsEngine;
    const epoch = engine?.warpEpoch ?? 0;
    if (epoch !== this._lastWarpEpoch) {
      if (this._lastWarpEpoch >= 0 && !reduced) {
        this._warpBurst = Math.min(1.6, this._warpBurst + 0.95);
      }
      this._lastWarpEpoch = epoch;
    }
    this._warpBurst = Math.max(0, this._warpBurst - dt * 2.8);

    const cx = w * 0.5;
    const cy = h * 0.34;
    const maxR = Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy));
    const ink = this.brightMode ? [49, 32, 89] : [255, 240, 230];
    const warmCoral = this.brightMode ? [220, 74, 36] : [241, 106, 67];

    // Warm radial ambient depth glow behind the center vanishing corridor
    const mistR = Math.min(w, h) * 0.58;
    const mist = ctx.createRadialGradient(cx, h * 0.43, 0, cx, h * 0.43, mistR);
    mist.addColorStop(0, rgba(warmCoral, (0.13 + beat * 0.045) * inten));
    mist.addColorStop(0.45, rgba(warmCoral, (0.045 + high * 0.02) * inten));
    mist.addColorStop(1, rgba(warmCoral, 0));
    ctx.fillStyle = mist;
    ctx.beginPath();
    ctx.arc(cx, h * 0.43, mistR, 0, Math.PI * 2);
    ctx.fill();

    // Radial starfield dust streaking outward from Z-vanishing point
    const speedFactor = isPlaying ? 1 + this._warpBurst * 2.15 + beat * 0.55 : 0.25;
    for (const d of this.warpDust) {
      const prevR = d.radiusNorm;
      if (!reduced) {
        d.radiusNorm += d.speed * (0.28 + d.radiusNorm * 1.35) * speedFactor * dt;
        if (d.radiusNorm > 1.08) {
          d.radiusNorm = 0.03 + Math.random() * 0.06;
        }
      }
      const rPx = d.radiusNorm * maxR;
      const x = cx + Math.cos(d.angle) * rPx;
      const y = cy + Math.sin(d.angle) * rPx;
      if (x < -16 || x > w + 16 || y < -16 || y > h + 16) continue;

      const twinkle = 0.65 + 0.35 * Math.sin(this.elapsed * 2.1 + d.phase);
      const edgeFade = clamp(d.radiusNorm * 3.4, 0, 1) * clamp((1.08 - d.radiusNorm) * 4.5, 0, 1);
      const alpha = clamp(d.alpha * twinkle * edgeFade * inten, 0.02, 0.78);

      const streakLen = (!reduced && (this._warpBurst > 0.15 || d.radiusNorm > 0.25))
        ? Math.min(28, Math.max(0, (d.radiusNorm - prevR) * maxR * 1.4 + this._warpBurst * 12 * d.radiusNorm))
        : 0;

      if (streakLen > 1.5) {
        const tailR = Math.max(0, rPx - streakLen);
        const tx = cx + Math.cos(d.angle) * tailR;
        const ty = cy + Math.sin(d.angle) * tailR;
        const grad = ctx.createLinearGradient(tx, ty, x, y);
        grad.addColorStop(0, rgba(ink, 0));
        grad.addColorStop(1, rgba(ink, alpha * 0.9));
        ctx.strokeStyle = grad;
        ctx.lineWidth = d.size * (0.65 + d.radiusNorm * 0.35);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(x, y);
        ctx.stroke();
      } else {
        ctx.fillStyle = rgba(ink, alpha);
        ctx.beginPath();
        ctx.arc(x, y, d.size * (0.65 + d.radiusNorm * 0.55), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Drive 60fps 3D perspective word tunnel in lockstep with radial starfield
    if (engine?.isWarpStageActive?.()) {
      const colRect = this.colEl.getBoundingClientRect();
      const vpRect = this.viewportEl ? this.viewportEl.getBoundingClientRect() : colRect;
      const vpW = Math.max(240, vpRect.width || w);
      const vpH = Math.max(200, vpRect.height || h);
      engine.applyWarpFrame?.(vpW, vpH, dt, beat);
    }
  }

  _renderWave(ctx, dt, state) {
    const w = this.width;
    const h = this.height;
    const inten = INTENSITY_SCALE[this.intensity] ?? 1.0;
    const { mid = 0, beatPulse = 0, isPlaying = false } = state;
    const beat = this.beatSync && isPlaying ? beatPulse : 0;
    const reduced = Boolean(this._reducedMotionQuery?.matches);
    const tWave = reduced ? 0 : this.elapsed;

    const engine = this.lyricsEngine;
    const colRect = this.colEl.getBoundingClientRect();
    const vpRect = this.viewportEl ? this.viewportEl.getBoundingClientRect() : colRect;
    const vpOffsetX = vpRect.left - colRect.left;
    const vpOffsetY = vpRect.top - colRect.top;
    const vpW = Math.max(240, vpRect.width || w);
    const vpH = Math.max(200, vpRect.height || h);

    const waveCenterY = vpOffsetY + vpH * 0.57;
    const ampScale = (0.88 + mid * 0.25) * inten;
    const coreInk = this.brightMode ? [49, 32, 89] : [255, 255, 255];
    const haloTint = this.brightMode ? [124, 58, 237] : this._accent2;

    // 1. Secondary ghostly harmonic filament weaving subtly with the main wave
    const samples = 88;
    ctx.save();
    const makeHorizontalFade = (alphaMid, alphaCenter) => {
      const g = ctx.createLinearGradient(0, 0, w, 0);
      g.addColorStop(0, rgba(coreInk, 0));
      g.addColorStop(0.12, rgba(coreInk, alphaMid));
      g.addColorStop(0.5, rgba(coreInk, alphaCenter));
      g.addColorStop(0.88, rgba(coreInk, alphaMid));
      g.addColorStop(1, rgba(coreInk, 0));
      return g;
    };

    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const x = u * w;
      const localX = x - vpOffsetX;
      const baseY = computeWaveY(localX, vpW, waveCenterY, tWave, beat, ampScale);
      const env = Math.sin(u * Math.PI);
      const ghostOffset = (9 * Math.sin(u * Math.PI * 3.1 + tWave * 1.15) - 5 * Math.cos(u * Math.PI * 1.8 - tWave * 0.7)) * env * ampScale;
      const y = baseY + ghostOffset;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = makeHorizontalFade(0.14 * inten, 0.34 * inten);
    ctx.lineWidth = 2.6;
    ctx.stroke();
    ctx.strokeStyle = makeHorizontalFade(0.22 * inten, 0.44 * inten);
    ctx.lineWidth = 1.0;
    ctx.stroke();

    // 2. Primary glowing wave filament (soft outer aura + bright crisp core)
    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const u = i / samples;
      const x = u * w;
      const localX = x - vpOffsetX;
      const y = computeWaveY(localX, vpW, waveCenterY, tWave, beat, ampScale);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    const glowGrad = ctx.createLinearGradient(0, 0, w, 0);
    glowGrad.addColorStop(0, rgba(haloTint, 0));
    glowGrad.addColorStop(0.14, rgba(haloTint, 0.14 * inten));
    glowGrad.addColorStop(0.5, rgba(coreInk, 0.28 * inten));
    glowGrad.addColorStop(0.86, rgba(haloTint, 0.14 * inten));
    glowGrad.addColorStop(1, rgba(haloTint, 0));
    ctx.strokeStyle = glowGrad;
    ctx.lineWidth = 9 + beat * 3;
    ctx.stroke();

    ctx.strokeStyle = makeHorizontalFade(0.28 * inten, 0.56 * inten);
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.strokeStyle = makeHorizontalFade(0.45 * inten, 0.94 * inten);
    ctx.lineWidth = 1.45;
    ctx.stroke();

    // 3. Center starlight spark anchored directly beneath the active spotlight word
    const sparkLocalX = vpW * 0.5;
    const sparkX = vpOffsetX + sparkLocalX;
    const sparkY = computeWaveY(sparkLocalX, vpW, waveCenterY, tWave, beat, ampScale);
    const haloR = (18 + beat * 11) * inten;
    const sparkGlow = ctx.createRadialGradient(sparkX, sparkY, 0, sparkX, sparkY, haloR);
    sparkGlow.addColorStop(0, rgba(coreInk, 0.95));
    sparkGlow.addColorStop(0.35, rgba(haloTint, 0.48 * inten));
    sparkGlow.addColorStop(1, rgba(haloTint, 0));
    ctx.fillStyle = sparkGlow;
    ctx.beginPath();
    ctx.arc(sparkX, sparkY, haloR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = rgba(coreInk, 0.98);
    this._drawFourPointStar(ctx, sparkX, sparkY, 5.2 + beat * 2.4, 1.35, 0);
    ctx.fill();
    ctx.restore();

    // 4. Synchronize 60fps word ribbon positions along the exact same wave curve
    if (engine?.isWaveStageActive?.()) {
      engine.applyWaveFrame?.(vpW, vpH, dt, tWave, beat, ampScale);
    }
  }

  render(nowMs = performance.now(), state = {}) {
    if (
      this.style !== "constellation" &&
      this.style !== "aerial" &&
      this.style !== "warp" &&
      this.style !== "wave"
    ) {
      return;
    }
    if (!this.ctx || !this.canvas || !this.colEl) return;

    if (this.width < 10 || this.height < 10) {
      this.resize();
      if (this.width < 10 || this.height < 10) return;
    }

    const dt = this.lastNowMs > 0 ? Math.min(0.05, Math.max(0.001, (nowMs - this.lastNowMs) / 1000)) : 0.016;
    this.lastNowMs = nowMs;
    this.elapsed += dt;

    this._refreshAccents(nowMs);
    this._ensurePools(false);

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    if (this.style === "constellation") {
      this._renderConstellation(ctx, dt, state);
    } else if (this.style === "aerial") {
      this._renderAerial(ctx, dt, state);
    } else if (this.style === "warp") {
      this._renderWarp(ctx, dt, state);
    } else if (this.style === "wave") {
      this._renderWave(ctx, dt, state);
    }
  }
}
