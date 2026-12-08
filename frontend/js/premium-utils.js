/**
 * Pure utilities for Command Palette filtering, Discover mood chips,
 * scrub preview math, sleep timer formatting, mobile cover gestures, and history records.
 */

export const MOOD_EXPLORE_CHIPS = [
  { id: "all", label: "For You", query: "" },
  { id: "latenight", label: "Late Night", query: "late night r&b chill vibes" },
  { id: "lofi", label: "Lo-Fi", query: "lofi hip hop study beats" },
  { id: "hype", label: "Hype", query: "hip hop trap hype hits" },
  { id: "romantic", label: "Romantic", query: "arijit singh romantic melodies" },
  { id: "anime", label: "Anime", query: "anime opening jpop hits" },
  { id: "synth", label: "Synthwave", query: "synthwave dark electronic" },
];

export function computeScrubPreview(clientX, rect, duration) {
  const width = rect?.width || 0;
  const left = rect?.left || 0;
  const dur = Number(duration) || 0;
  if (width <= 0 || dur <= 0) {
    return { ratio: 0, seconds: 0, pct: 0 };
  }
  const ratio = Math.min(1, Math.max(0, (clientX - left) / width));
  return {
    ratio,
    seconds: ratio * dur,
    pct: ratio * 100,
  };
}

export function formatSleepCountdown(remainingMs) {
  const sec = Math.max(0, Math.ceil((Number(remainingMs) || 0) / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

export function detectSwipeGesture(dx, dy, elapsedMs) {
  const absX = Math.abs(dx || 0);
  const absY = Math.abs(dy || 0);
  if (elapsedMs > 500 || absX < 52 || absX < absY * 1.5) {
    return null;
  }
  return dx < 0 ? "next" : "prev";
}

export function recordPlayEntry(history, track, nowMs = Date.now()) {
  const state = history && typeof history === "object"
    ? {
        plays: Array.isArray(history.plays) ? [...history.plays] : [],
        artistCounts: { ...(history.artistCounts || {}) },
      }
    : { plays: [], artistCounts: {} };

  if (!track || !track.videoId) return state;

  state.plays = state.plays.filter((p) => p && p.videoId !== track.videoId);
  state.plays.unshift({
    videoId: track.videoId,
    title: track.title || "Unknown Track",
    artist: track.artist || "",
    thumbnail: track.thumbnail || `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`,
    duration: track.duration || 0,
    durationText: track.durationText || "",
    timestamp: nowMs,
  });
  if (state.plays.length > 50) state.plays.length = 50;

  const artist = track.artist || "";
  if (artist) {
    const primary = artist.split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
    if (primary) {
      state.artistCounts[primary] = (state.artistCounts[primary] || 0) + 1;
    }
  }
  return state;
}

export function buildCommandItems({
  query = "",
  tracks = [],
  playlists = [],
  vibes = [],
  soundModes = [],
  lyricsStyles = [],
  currentVibeId = "synth",
  currentSoundModeId = "normal",
  currentLyricsStyleId = "kinetic",
  pipSupported = false,
} = {}) {
  const q = String(query || "").trim().toLowerCase();
  const items = [];

  const actions = [
    { id: "play-pause", kind: "Action", title: "Play / Pause", subtitle: "Space", shortcut: "Space", action: "play-pause" },
    { id: "next-track", kind: "Action", title: "Next Track", subtitle: "Skip forward", shortcut: "→", action: "next" },
    { id: "prev-track", kind: "Action", title: "Previous Track", subtitle: "Restart or go back", shortcut: "←", action: "prev" },
    { id: "cinema", kind: "Action", title: "Toggle Cinema Mode", subtitle: "Immersive lyrics view", action: "cinema" },
    { id: "fx-sound", kind: "Action", title: "Open Studio Console (Sound Modes)", subtitle: "Lo-Fi, Slowed + Reverb, EQ", action: "fx-sound" },
    { id: "fx-atmosphere", kind: "Action", title: "Open Beat Sync & Atmosphere", subtitle: "BPM, themes, particles", action: "fx-atmosphere" },
    { id: "open-history", kind: "Action", title: "View Listening History", subtitle: "Recent plays & listening stats", action: "history" },
    { id: "open-account", kind: "Action", title: "Account & Cloud Sync", subtitle: "Sign in, Google Auth & link phone", action: "account" },
    { id: "shuffle", kind: "Action", title: "Toggle Shuffle", subtitle: "Shortcut: S", shortcut: "S", action: "shuffle" },
    { id: "repeat", kind: "Action", title: "Cycle Repeat Mode", subtitle: "Shortcut: R", shortcut: "R", action: "repeat" },
    { id: "sleep-15", kind: "Timer", title: "Sleep Timer: 15 Minutes", subtitle: "Fade out automatically", action: "sleep-15" },
    { id: "sleep-30", kind: "Timer", title: "Sleep Timer: 30 Minutes", subtitle: "Fade out automatically", action: "sleep-30" },
    { id: "sleep-off", kind: "Timer", title: "Cancel Sleep Timer", subtitle: "Turn off sleep timer", action: "sleep-off" },
    { id: "snow-toggle", kind: "Atmosphere", title: "Toggle Winter Snow", subtitle: "Cycle or toggle snowfall overlay", action: "snow-toggle" },
    { id: "snow-gentle", kind: "Atmosphere", title: "Winter Snow: Gentle", subtitle: "Soft drifting winter snowflakes", action: "winter-snow", payload: "gentle" },
    { id: "snow-cozy", kind: "Atmosphere", title: "Winter Snow: Cozy", subtitle: "Layered snowfall with crystals & bokeh", action: "winter-snow", payload: "cozy" },
    { id: "snow-flurry", kind: "Atmosphere", title: "Winter Snow: Flurry", subtitle: "Brisk wind-swept winter snow", action: "winter-snow", payload: "blizzard" },
    { id: "snow-off", kind: "Atmosphere", title: "Winter Snow: Off", subtitle: "Hide winter snowfall overlay", action: "winter-snow", payload: "off" },
  ];
  if (pipSupported) {
    actions.splice(4, 0, {
      id: "pip",
      kind: "Action",
      title: "Toggle Floating Mini Player (PiP)",
      subtitle: "Always-on-top lyrics & controls",
      action: "pip",
    });
  }

  const trackItems = [];
  const playlistItems = [];
  const vibeItems = [];
  const soundItems = [];
  const lyricsItems = [];

  for (const mode of soundModes) {
    soundItems.push({
      id: `sound:${mode.id}`,
      kind: "Sound Mode",
      title: mode.label,
      subtitle: mode.id === currentSoundModeId ? "Active" : `${mode.speed.toFixed(2)}× speed`,
      action: "sound-mode",
      payload: mode.id,
    });
  }

  for (const vibe of vibes) {
    vibeItems.push({
      id: `vibe:${vibe.id}`,
      kind: "Vibe",
      title: vibe.label,
      subtitle: vibe.id === currentVibeId ? "Active mood" : `Switch atmosphere to ${vibe.id}`,
      action: "vibe",
      payload: vibe.id,
    });
  }

  for (const style of lyricsStyles) {
    lyricsItems.push({
      id: `lyrics-style:${style.id}`,
      kind: "Lyrics",
      title: `Lyrics Style: ${style.label}`,
      subtitle: style.id === currentLyricsStyleId ? "Active style" : style.description,
      action: "lyrics-style",
      payload: style.id,
    });
  }

  for (const pl of playlists) {
    playlistItems.push({
      id: `playlist:${pl.id}`,
      kind: "Playlist",
      title: pl.name,
      subtitle: `${(pl.tracks || []).length} songs`,
      action: "playlist",
      payload: pl.id,
    });
  }

  const seenVid = new Set();
  for (const tr of tracks) {
    if (!tr || !tr.videoId || seenVid.has(tr.videoId)) continue;
    seenVid.add(tr.videoId);
    trackItems.push({
      id: `track:${tr.videoId}`,
      kind: "Track",
      title: tr.title || "Unknown Track",
      subtitle: tr.artist || "YouTube Music",
      action: "track",
      payload: tr,
    });
  }

  items.push(...soundItems, ...vibeItems, ...lyricsItems, ...playlistItems, ...trackItems, ...actions);

  if (!q) {
    const curated = [];
    const seenIds = new Set();
    const pushUnique = (list, limit) => {
      let added = 0;
      for (const item of list) {
        if (curated.length >= 14 || added >= limit) break;
        if (!item || seenIds.has(item.id)) continue;
        seenIds.add(item.id);
        curated.push(item);
        added += 1;
      }
    };

    const priorityActions = pipSupported
      ? actions.filter((a) => ["play-pause", "next-track", "pip", "fx-sound", "fx-atmosphere"].includes(a.id))
      : actions.filter((a) => ["play-pause", "next-track", "fx-sound", "fx-atmosphere", "cinema"].includes(a.id));

    pushUnique(priorityActions, 5);
    pushUnique(trackItems, 2);
    pushUnique(playlistItems, 2);
    pushUnique(vibeItems, 3);
    pushUnique(soundItems, 3);
    pushUnique(lyricsItems, 2);
    pushUnique(actions, 14);
    const kindOrder = { Action: 0, Track: 1, Playlist: 2, Vibe: 3, "Sound Mode": 4, Lyrics: 5, Timer: 6, Atmosphere: 7 };
    curated.sort((a, b) => (kindOrder[a.kind] ?? 99) - (kindOrder[b.kind] ?? 99));
    return curated;
  }

  const tokens = q.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const item of items) {
    const hay = `${item.title} ${item.subtitle} ${item.kind}`.toLowerCase();
    if (!tokens.every((t) => hay.includes(t))) continue;
    let score = 1;
    const titleLow = item.title.toLowerCase();
    if (titleLow === q) score += 10;
    else if (titleLow.startsWith(q)) score += 6;
    else if (titleLow.includes(q)) score += 3;
    if (item.kind === "Track") score += 1.5;
    scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 16).map((s) => s.item);
}
