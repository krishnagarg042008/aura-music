/**
 * Pure utility helpers for client-side LRC parsing, LAN host detection, and queue shuffling.
 */

const MULTI_TS_PREFIX_RE = /^((?:\[\d{1,3}:\d{2}(?:[.:]\d{1,3})?\]\s*)+)(.*)$/;
const SINGLE_TS_RE = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const LRC_OFFSET_RE = /^\[offset:\s*([+-]?\d+)\s*\]$/i;
const ENHANCED_WORD_RE = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>([^<]+)/g;
const LRC_HEADER_RE = /^(作词|作曲|制作人?|编曲|混音|母带|出品|监制|策划|producer|lyricist|lyrics|artist|album|composer|arranger|written\s*by|produced\s*by|music(?:\s*by)?|vocals?(?:\s*by)?|singer|starring|label|copyright|by|encoded|offset|ti|ar|al)\s*[:：]/i;
const BREAK_SYMBOL_ONLY_RE = /^[♪♫🎵🎶•.\-~\s()\[\]]+$/;
const SECTION_TAG_RE = /^(\[|\()(verse|chorus|hook|bridge|intro|outro|pre-chorus|refrain|\d+).*?(\]|\))$/i;

function parseTimestamp(m, s, frac) {
  const minutes = parseInt(m, 10);
  const seconds = parseInt(s, 10);
  if (!frac) return minutes * 60 + seconds;
  const denom = Math.pow(10, frac.length);
  return minutes * 60 + seconds + parseInt(frac, 10) / denom;
}

function estimateNaturalMaxLineDuration(text) {
  const tokens = String(text || "").split(/\s+/).filter(Boolean);
  if (!tokens.length) return 4.5;
  const weightSum = tokens.reduce((sum, w) => sum + Math.max(1, w.length * 0.45), 0);
  return Math.max(6.5, weightSum * 0.65 + 2.0);
}

function interpolateWords(text, start, end) {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const lineSpan = Math.max(0.4, end - start);
  const singingSpan = lineSpan > 1.2 ? Math.max(0.35, lineSpan - 0.25) : lineSpan;
  const weights = tokens.map((w) => Math.max(1, w.length * 0.6));
  const total = weights.reduce((acc, v) => acc + v, 0) || 1;
  let cursor = start;

  return tokens.map((w, idx) => {
    const dur = (weights[idx] / total) * singingSpan;
    const item = {
      text: w,
      start: Math.round(cursor * 1000) / 1000,
      end: Math.round((cursor + dur) * 1000) / 1000,
    };
    cursor += dur;
    return item;
  });
}

/**
 * Parse user-supplied LRC (standard, compressed multi-timestamp, [offset:], or enhanced)
 * or plain text into AURA's lyrics structure.
 */
export function parseClientLrc(rawText, trackDuration = 240) {
  const trimmed = String(rawText || "").trim();
  if (!trimmed) {
    return { synced: false, word_native: false, smart_sync: false, plain_text: "", lines: [] };
  }

  let offsetMs = 0;
  const rawEntries = [];
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const offMatch = LRC_OFFSET_RE.exec(line);
    if (offMatch) {
      offsetMs += parseInt(offMatch[1], 10) || 0;
      continue;
    }

    const prefixMatch = MULTI_TS_PREFIX_RE.exec(line);
    if (!prefixMatch) continue;
    const tsBlock = prefixMatch[1];
    const body = prefixMatch[2].trim();
    const isBreak = !body || BREAK_SYMBOL_ONLY_RE.test(body);

    SINGLE_TS_RE.lastIndex = 0;
    let tm;
    while ((tm = SINGLE_TS_RE.exec(tsBlock)) !== null) {
      const start = parseTimestamp(tm[1], tm[2], tm[3]);
      if (!isBreak && start < 25.0 && LRC_HEADER_RE.test(body)) continue;
      rawEntries.push({ start, body: isBreak ? "" : body, isBreak });
    }
  }

  const offsetSec = offsetMs / 1000;
  if (offsetSec !== 0) {
    for (const entry of rawEntries) {
      entry.start = Math.max(0, Math.round((entry.start - offsetSec) * 1000) / 1000);
    }
  }

  const lyricEntries = rawEntries.filter((e) => !e.isBreak);
  if (lyricEntries.length > 0) {
    rawEntries.sort((a, b) => (a.start - b.start) || ((a.isBreak ? 0 : 1) - (b.isBreak ? 0 : 1)));
    let hasEnhanced = false;
    const lines = [];

    for (let idx = 0; idx < rawEntries.length; idx++) {
      const entry = rawEntries[idx];
      if (entry.isBreak) continue;
      const start = entry.start;
      let boundaryNext = Math.max(trackDuration || 240, start + 4.5);
      for (let j = idx + 1; j < rawEntries.length; j++) {
        if (rawEntries[j].isBreak || rawEntries[j].start > start + 0.05) {
          boundaryNext = rawEntries[j].start;
          break;
        }
      }

      ENHANCED_WORD_RE.lastIndex = 0;
      const enhMatches = [...entry.body.matchAll(ENHANCED_WORD_RE)];
      if (enhMatches.length > 0) {
        hasEnhanced = true;
        const end = Math.max(start + 0.5, boundaryNext);
        const words = [];
        const cleanTokens = [];
        enhMatches.forEach((em, wIdx) => {
          const ws = Math.max(0, parseTimestamp(em[1], em[2], em[3]) - offsetSec);
          const wt = em[4].trim();
          if (!wt) return;
          let we;
          if (wIdx + 1 < enhMatches.length) {
            const nm = enhMatches[wIdx + 1];
            we = Math.max(0, parseTimestamp(nm[1], nm[2], nm[3]) - offsetSec);
          } else {
            we = Math.min(end, ws + 0.8);
          }
          words.push({
            text: wt,
            start: Math.round(ws * 1000) / 1000,
            end: Math.round(Math.max(we, ws + 0.12) * 1000) / 1000,
          });
          cleanTokens.push(wt);
        });
        if (cleanTokens.length) {
          lines.push({
            text: cleanTokens.join(" "),
            start: Math.round(start * 1000) / 1000,
            end: Math.round(Math.max(end, words[words.length - 1].end) * 1000) / 1000,
            words,
          });
        }
      } else {
        const rawEnd = Math.max(start + 0.5, boundaryNext);
        const maxSing = estimateNaturalMaxLineDuration(entry.body);
        const end = rawEnd - start > maxSing + 3.0 ? Math.round((start + maxSing) * 1000) / 1000 : rawEnd;
        lines.push({
          text: entry.body,
          start: Math.round(start * 1000) / 1000,
          end: Math.round(end * 1000) / 1000,
          words: interpolateWords(entry.body, start, end),
        });
      }
    }

    return {
      synced: true,
      word_native: hasEnhanced,
      smart_sync: false,
      plain_text: lines.map((l) => l.text).join("\n"),
      lines,
    };
  }

  // Fallback to plain lyrics
  const plainLines = [];
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const clean = rawLine.trim();
    if (!clean || SECTION_TAG_RE.test(clean)) continue;
    plainLines.push({
      text: clean,
      start: -1,
      end: -1,
      words: clean.split(/\s+/).filter(Boolean).map((w) => ({ text: w, start: -1, end: -1 })),
    });
  }

  return {
    synced: false,
    word_native: false,
    smart_sync: false,
    plain_text: trimmed,
    lines: plainLines,
  };
}

/**
 * Determine whether the current hostname is local or on a private LAN (supports mobile Wi-Fi streaming).
 */
export function isLocalOrLanHostname(hostname) {
  const h = String(hostname || "").toLowerCase().replace(/^\[|\]$/g, "");
  if (!h) return false;
  if (h === "localhost" || h === "127.0.0.1" || h === "::1" || h.endsWith(".local")) {
    return true;
  }
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
  const m172 = /^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (m172) {
    const second = parseInt(m172[1], 10);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

/**
 * Shuffle upcoming tracks in queue while keeping the currently playing track at index 0.
 */
export function buildShuffledQueue(queue, currentIndex, rng = Math.random) {
  if (!Array.isArray(queue) || queue.length <= 1) {
    return { queue: Array.isArray(queue) ? [...queue] : [], currentIndex };
  }
  const hasCurrent = currentIndex >= 0 && currentIndex < queue.length;
  const active = hasCurrent ? queue[currentIndex] : null;
  const rest = hasCurrent ? queue.filter((_, i) => i !== currentIndex) : [...queue];

  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }

  if (active) {
    return { queue: [active, ...rest], currentIndex: 0 };
  }
  return { queue: rest, currentIndex: -1 };
}

const SCHEMELESS_EXTERNAL_RE = /^(?:(?:open|play)\.spotify\.com|spotify\.link|spotify\.app\.link|spoti\.fi|(?:geo\.)?(?:music|itunes)\.apple\.com|apple\.co)\//i;

/**
 * Detect whether raw user input is a Spotify, Apple Music, or YouTube playlist link/URI.
 * Returns "spotify" | "apple" | "youtube" | null.
 */
export function detectExternalMusicUrl(rawInput) {
  let raw = String(rawInput || "").trim();
  if (!raw) return null;

  if (/^spotify:(?:track|album|playlist):[A-Za-z0-9]{10,40}$/i.test(raw)) {
    return "spotify";
  }

  if (SCHEMELESS_EXTERNAL_RE.test(raw)) {
    raw = `https://${raw}`;
  }

  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    const host = u.hostname.toLowerCase().replace(/\.+$/, "");

    if (
      host === "open.spotify.com" ||
      host === "play.spotify.com" ||
      host === "spotify.link" ||
      host === "spotify.app.link" ||
      host === "spoti.fi"
    ) {
      return "spotify";
    }

    if (
      host === "music.apple.com" ||
      host === "geo.music.apple.com" ||
      host === "itunes.apple.com" ||
      host === "geo.itunes.apple.com" ||
      host === "apple.co"
    ) {
      return "apple";
    }

    if (
      (host === "youtube.com" || host === "www.youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") &&
      Boolean(u.searchParams.get("list"))
    ) {
      return "youtube";
    }
  } catch {
    return null;
  }
  return null;
}
