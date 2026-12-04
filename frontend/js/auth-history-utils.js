/**
 * Pure utilities for listening history grouping/formatting, local stats,
 * initials, and guest <-> cloud library merging.
 */

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function getInitials(displayName = "", email = "") {
  const src = String(displayName || "").trim() || String(email || "").split("@")[0] || "AU";
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

export function formatListenDuration(totalSeconds) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0));
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

export function formatRelativeTime(playedAtMs, nowMs = Date.now()) {
  const ts = Number(playedAtMs) || 0;
  if (!ts) return "";
  const diff = Math.max(0, nowMs - ts);
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;

  const nowDay = new Date(nowMs);
  const startToday = new Date(nowDay.getFullYear(), nowDay.getMonth(), nowDay.getDate()).getTime();
  const startYesterday = startToday - 86_400_000;

  if (ts >= startToday) {
    return `${Math.max(1, Math.floor(diff / 3_600_000))}h ago`;
  }
  if (ts >= startYesterday) {
    return "Yesterday";
  }
  if (diff < 7 * 86_400_000) {
    return `${Math.max(2, Math.floor(diff / 86_400_000))}d ago`;
  }
  const d = new Date(ts);
  return `${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`;
}

export function groupHistoryByDate(items, nowMs = Date.now()) {
  if (!Array.isArray(items) || !items.length) return [];
  const dNow = new Date(nowMs);
  const startToday = new Date(dNow.getFullYear(), dNow.getMonth(), dNow.getDate()).getTime();
  const startYesterday = startToday - 86_400_000;
  const startWeek = startToday - 6 * 86_400_000;

  const buckets = {
    Today: [],
    Yesterday: [],
    "This Week": [],
    Earlier: [],
  };

  for (const item of items) {
    if (!item) continue;
    const ts = Number(item.playedAt || item.timestamp || 0);
    if (ts >= startToday) buckets.Today.push(item);
    else if (ts >= startYesterday) buckets.Yesterday.push(item);
    else if (ts >= startWeek) buckets["This Week"].push(item);
    else buckets.Earlier.push(item);
  }

  return ["Today", "Yesterday", "This Week", "Earlier"]
    .filter((label) => buckets[label].length > 0)
    .map((label) => ({ label, items: buckets[label] }));
}

export function computeLocalHistoryStats(plays = []) {
  const list = Array.isArray(plays) ? plays : [];
  const uniq = new Set();
  const artists = {};
  let totalSec = 0;

  for (const p of list) {
    if (!p || !p.videoId) continue;
    uniq.add(p.videoId);
    totalSec += Number(p.listenSeconds || 0) || (p.duration ? Math.round(p.duration * 0.65) : 30);
    const rawArtist = String(p.artist || "").trim();
    if (rawArtist && rawArtist !== "YouTube Artist") {
      const primary = rawArtist.split(/[,&]|\bfeat\.?\b|\bft\.?\b/i)[0].trim();
      if (primary) artists[primary] = (artists[primary] || 0) + 1;
    }
  }

  const topArtists = Object.entries(artists)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([name, count]) => ({ name, count }));

  return {
    totalPlays: list.length,
    uniqueTracks: uniq.size,
    totalSeconds: Math.round(totalSec),
    topArtists,
  };
}

function dedupeTrackList(tracks = []) {
  const seen = new Set();
  const out = [];
  for (const t of tracks) {
    if (!t || !t.videoId || seen.has(t.videoId)) continue;
    seen.add(t.videoId);
    out.push({ ...t });
  }
  return out;
}

export function mergeGuestAndCloudLibrary(localLib = {}, cloudLib = null) {
  const safeLocal = localLib && typeof localLib === "object" ? localLib : {};
  const hasCloud = Boolean(cloudLib && typeof cloudLib === "object");
  const safeCloud = hasCloud ? cloudLib : {};

  const localPlaylists = Array.isArray(safeLocal.playlists) ? safeLocal.playlists : [];
  const cloudPlaylists = Array.isArray(safeCloud.playlists) ? safeCloud.playlists : [];

  const mergedById = new Map();
  const nameToId = new Map();

  const ingestPlaylist = (pl) => {
    if (!pl || !pl.name) return;
    const id = String(pl.id || pl.name.toLowerCase());
    const nameKey = String(pl.name).trim().toLowerCase();
    const targetId = mergedById.has(id) ? id : (nameToId.get(nameKey) || id);
    const existing = mergedById.get(targetId);
    if (!existing) {
      mergedById.set(targetId, {
        id: targetId,
        name: pl.name,
        tracks: dedupeTrackList(pl.tracks || []),
      });
      nameToId.set(nameKey, targetId);
    } else {
      existing.tracks = dedupeTrackList([...(existing.tracks || []), ...(pl.tracks || [])]);
    }
  };

  // Cloud playlists take base identity priority, then union local tracks/playlists
  cloudPlaylists.forEach(ingestPlaylist);
  localPlaylists.forEach(ingestPlaylist);

  if (!mergedById.has("favorites")) {
    mergedById.set("favorites", { id: "favorites", name: "Favorites", tracks: [] });
  }
  const fav = mergedById.get("favorites");
  const otherPlaylists = [...mergedById.values()].filter((p) => p.id !== "favorites");
  const playlists = [fav, ...otherPlaylists];

  return {
    playlists,
    prefs: { ...(safeLocal.prefs || {}), ...(safeCloud.prefs || {}) },
    syncOffsets: { ...(safeLocal.syncOffsets || {}), ...(safeCloud.syncOffsets || {}) },
    customLyrics: { ...(safeLocal.customLyrics || {}), ...(safeCloud.customLyrics || {}) },
    trackBpms: { ...(safeLocal.trackBpms || {}), ...(safeCloud.trackBpms || {}) },
    scriptMode: safeCloud.scriptMode || safeLocal.scriptMode || "original",
  };
}

export function mergeHistoryLists(localPlays = [], cloudItems = [], maxLen = 50) {
  const byVid = new Map();
  const ingest = (item) => {
    if (!item || !item.videoId) return;
    const ts = Number(item.playedAt || item.timestamp || 0);
    const prev = byVid.get(item.videoId);
    if (!prev || ts > Number(prev.playedAt || prev.timestamp || 0)) {
      byVid.set(item.videoId, {
        ...item,
        timestamp: ts,
        playedAt: ts,
      });
    }
  };
  (Array.isArray(localPlays) ? localPlays : []).forEach(ingest);
  (Array.isArray(cloudItems) ? cloudItems : []).forEach(ingest);
  return [...byVid.values()]
    .sort((a, b) => (Number(b.playedAt) || 0) - (Number(a.playedAt) || 0))
    .slice(0, maxLen);
}
