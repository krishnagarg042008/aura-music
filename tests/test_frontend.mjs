import test from "node:test";
import assert from "node:assert/strict";
import {
  buildShuffledQueue,
  detectExternalMusicUrl,
  isLocalOrLanHostname,
  parseClientLrc,
} from "../frontend/js/lrc-utils.js";
import {
  detectIndicScript,
  hasIndicScript,
  transliterateLine,
  transliterateWords,
} from "../frontend/js/transliterate.js";
import {
  BeatEngine,
  VIBE_BEAT_GAIN,
  VIBE_DEFAULT_BPM,
} from "../frontend/js/beat-engine.js";
import {
  DEFAULT_SOUND_FX,
  SOUND_MODE_PRESETS,
  buildTapeDriveCurve,
  computeReverbMix,
  computeWarmthParams,
  detectSoundPresetMatch,
  mapYoutubeRate,
  normalizeSoundFx,
} from "../frontend/js/audio-fx.js";
import {
  MOOD_EXPLORE_CHIPS,
  buildCommandItems,
  computeScrubPreview,
  detectSwipeGesture,
  formatSleepCountdown,
  recordPlayEntry,
} from "../frontend/js/premium-utils.js";
import {
  computeLocalHistoryStats,
  formatListenDuration,
  formatRelativeTime,
  getInitials,
  groupHistoryByDate,
  mergeGuestAndCloudLibrary,
  mergeHistoryLists,
} from "../frontend/js/auth-history-utils.js";
import {
  SNOW_MODES,
  computeSnowFlakeCount,
  createSnowFlake,
  normalizeSnowMode,
  stepSnowFlake,
} from "../frontend/js/snow.js";
import {
  LYRICS_STYLES,
  buildAerialMotes,
  buildCollageChunks,
  buildCollageLineTokens,
  buildConstellationEdges,
  buildConstellationGroups,
  buildConstellationStars,
  buildWarpDust,
  buildWordFlowSegments,
  computeAerialMotion,
  computeConstellationOffset,
  computeWarpWordScatter,
  computeWaveSlopeDeg,
  computeWaveY,
  computeWordStarOffsetY,
  formatTerminalTimestamp,
  getWordContextualGlyph,
  layoutConstellationStars,
  normalizeLyricsStyle,
} from "../frontend/js/lyrics-fx.js";
import { LyricsEngine } from "../frontend/js/lyrics.js";

test("parseClientLrc parses standard LRC and skips metadata headers", () => {
  const raw = [
    "[00:00.00] 作词 : Writer",
    "[00:01.00] Producer: Studio",
    "[00:05.50] Neon lights across the sky",
    "[00:10.00] Floating in the night",
  ].join("\n");

  const parsed = parseClientLrc(raw, 180);
  assert.equal(parsed.synced, true);
  assert.equal(parsed.word_native, false);
  assert.equal(parsed.lines.length, 2);
  assert.equal(parsed.lines[0].text, "Neon lights across the sky");
  assert.equal(parsed.lines[0].start, 5.5);
  assert.ok(parsed.lines[0].words.length > 0);
});

test("parseClientLrc detects enhanced word timestamps", () => {
  const raw = "[00:04.00] <00:04.10>Aura <00:04.50>spatial <00:05.10>sound";
  const parsed = parseClientLrc(raw, 120);
  assert.equal(parsed.synced, true);
  assert.equal(parsed.word_native, true);
  assert.equal(parsed.lines[0].words.length, 3);
  assert.equal(parsed.lines[0].words[1].start, 4.5);
});

test("parseClientLrc falls back cleanly to plain lyrics", () => {
  const raw = "[Chorus]\nFirst line\nSecond line";
  const parsed = parseClientLrc(raw, 120);
  assert.equal(parsed.synced, false);
  assert.equal(parsed.lines.length, 2);
  assert.equal(parsed.lines[0].start, -1);
});

test("isLocalOrLanHostname detects localhost and private LAN IPs", () => {
  assert.equal(isLocalOrLanHostname("localhost"), true);
  assert.equal(isLocalOrLanHostname("127.0.0.1"), true);
  assert.equal(isLocalOrLanHostname("[::1]"), true);
  assert.equal(isLocalOrLanHostname("macbook.local"), true);
  assert.equal(isLocalOrLanHostname("192.168.1.42"), true);
  assert.equal(isLocalOrLanHostname("10.12.43.56"), true);
  assert.equal(isLocalOrLanHostname("172.16.0.10"), true);
  assert.equal(isLocalOrLanHostname("172.31.255.1"), true);

  assert.equal(isLocalOrLanHostname("172.32.0.1"), false);
  assert.equal(isLocalOrLanHostname("aura-music.onrender.com"), false);
  assert.equal(isLocalOrLanHostname("aura-music.vercel.app"), false);
});

test("buildShuffledQueue keeps current track first and preserves all tracks", () => {
  const tracks = [
    { videoId: "a" },
    { videoId: "b" },
    { videoId: "c" },
    { videoId: "d" },
  ];
  const { queue, currentIndex } = buildShuffledQueue(tracks, 2, () => 0.1);
  assert.equal(currentIndex, 0);
  assert.equal(queue[0].videoId, "c");
  assert.deepEqual(
    queue.map((t) => t.videoId).sort(),
    ["a", "b", "c", "d"]
  );
});

test("detectIndicScript identifies Devanagari, Gurmukhi, and mixed lyrics", () => {
  assert.deepEqual(detectIndicScript(["मुझको इतना बताए कोई"]), {
    hasDevanagari: true,
    hasGurmukhi: false,
    hasIndic: true,
    label: "Hindi",
  });
  assert.deepEqual(detectIndicScript(["ਦੱਸ ਪੁੱਤ, ਤੇਰਾ head down ਕਾਸਤੋਂ?"]), {
    hasDevanagari: false,
    hasGurmukhi: true,
    hasIndic: true,
    label: "Punjabi",
  });
  assert.deepEqual(detectIndicScript(["ਤੇਰੀ-ਮੇਰੀ ਗੱਲਾਂ", "कर ना कभी तू"]), {
    hasDevanagari: true,
    hasGurmukhi: true,
    hasIndic: true,
    label: "Hindi & Punjabi",
  });
  assert.equal(hasIndicScript("Midnight neon sky"), false);
});

test("transliterateLine converts Hindi Devanagari and Punjabi Gurmukhi into clean Hinglish", () => {
  assert.equal(transliterateLine("मुझको इतना बताए कोई"), "Mujhko itna bataaye koi");
  assert.equal(transliterateLine("केसरिया तेरा इश्क़ है, पिया"), "Kesariya tera ishq hai, piya");
  assert.equal(transliterateLine("अच्छा धड़कन ज़िंदगी हमसफ़र अजनबी मतलब"), "Achchha dhadkan zindagi hamsafar ajnabi matlab");
  assert.equal(transliterateLine("ਦੱਸ ਪੁੱਤ, ਤੇਰਾ head down ਕਾਸਤੋਂ?"), "Dass putt, tera head down kaaston?");
  assert.equal(transliterateLine("ਕਿੱਥੇ ਚੱਲੀਏ? ਤੂੰ ਕਿੱਥੇ ਚੱਲੀਏ?"), "Kitthe challiye? Tu kitthe challiye?");
  assert.equal(transliterateLine("ਤੇਰੀ-ਮੇਰੀ ਗੱਲਾਂ ਹੋ ਗਈ ਮਸ਼ਹੂਰ"), "Teri-meri gallan ho gayi mashhoor");
});

test("transliterateWords preserves 1:1 timestamps for karaoke sync", () => {
  const input = [
    { text: "मुझको", start: 9.44, end: 11.2 },
    { text: "इतना", start: 11.2, end: 13.0 },
    { text: "बताए", start: 13.0, end: 15.1 },
    { text: "कोई?", start: 15.1, end: 17.5 },
  ];
  const out = transliterateWords(input);
  assert.deepEqual(
    out.map((w) => w.text),
    ["Mujhko", "itna", "bataaye", "koi?"]
  );
  assert.equal(out[1].start, 11.2);
  assert.equal(out[3].end, 17.5);
});

test("detectExternalMusicUrl recognizes Spotify, Apple Music, and YouTube playlist URLs", () => {
  assert.equal(detectExternalMusicUrl("https://open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b"), "spotify");
  assert.equal(detectExternalMusicUrl("open.spotify.com/track/0VjIjW4GlUZAMYd2vXMi3b"), "spotify");
  assert.equal(detectExternalMusicUrl("https://open.spotify.com/intl-en/playlist/37i9dQZF1DXcBWIGoYBM5M"), "spotify");
  assert.equal(detectExternalMusicUrl("Spotify:album:4yP0hdKOZPNshxUOjY0cZj"), "spotify");
  assert.equal(detectExternalMusicUrl("https://spotify.link/abc123"), "spotify");

  assert.equal(detectExternalMusicUrl("https://music.apple.com/in/album/after-hours/1499378108?i=1499378117"), "apple");
  assert.equal(detectExternalMusicUrl("music.apple.com/us/playlist/todays-hits/pl.f4d106fed2"), "apple");
  assert.equal(detectExternalMusicUrl("https://music.apple.com/us/playlist/todays-hits/pl.f4d106fed2"), "apple");

  assert.equal(detectExternalMusicUrl("https://music.youtube.com/playlist?list=PL123456"), "youtube");
  assert.equal(detectExternalMusicUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"), null);
  assert.equal(detectExternalMusicUrl("Blinding Lights The Weeknd"), null);
});

test("BeatEngine detects periodic 120 BPM kick onsets from live FFT spectrum", () => {
  const engine = new BeatEngine();
  const quiet = new Uint8Array(256).fill(8);
  const kick = new Uint8Array(256).fill(18);
  kick[0] = 245;
  kick[1] = 235;
  kick[2] = 210;
  kick[3] = 175;
  for (let i = 4; i < 16; i++) kick[i] = 135;

  let beatsDetected = 0;
  let lastState = null;

  // Simulate 60fps for 4.5 seconds with a kick every 500ms (120 BPM)
  for (let frame = 0; frame < 270; frame++) {
    const nowMs = frame * (1000 / 60);
    const msIntoBeat = nowMs % 500;
    const spectrum = msIntoBeat < 45 ? kick : quiet;
    lastState = engine.update(nowMs, spectrum, {
      isPlaying: true,
      hasLiveFFT: true,
      vibeId: "hype",
      enabled: true,
      intensity: "balanced",
    });
    if (lastState.isBeat) beatsDetected += 1;
  }

  assert.ok(beatsDetected >= 6, `expected >= 6 beats, got ${beatsDetected}`);
  assert.equal(lastState.bpmSource, "live");
  assert.ok(
    lastState.bpm >= 115 && lastState.bpm <= 125,
    `expected ~120 BPM, got ${lastState.bpm}`
  );
  assert.ok(lastState.confidence > 0.5);
});

test("BeatEngine gates silence and resets cleanly on track change", () => {
  const engine = new BeatEngine();
  const silence = new Uint8Array(256).fill(0);
  let state = null;
  for (let i = 0; i < 60; i++) {
    state = engine.update(i * 16.67, silence, {
      isPlaying: true,
      hasLiveFFT: true,
      vibeId: "synth",
      enabled: true,
      intensity: "balanced",
    });
    assert.equal(state.isBeat, false);
  }
  assert.equal(state.bpmSource, "detecting");
  assert.equal(state.bpm, VIBE_DEFAULT_BPM.synth);

  engine.tap(1000);
  engine.tap(1500);
  assert.equal(engine.tapBpm, 120);

  engine.resetTrack(0);
  assert.equal(engine.tapBpm, 0);
  assert.equal(engine.beatCount, 0);
});

test("BeatEngine supports Tap Tempo, vibe scaling, and YouTube Embed fallback", () => {
  const engine = new BeatEngine();

  // Fallback mode without live FFT synthesizes BPM-locked beats
  let fallbackBeats = 0;
  let last = null;
  for (let f = 0; f < 180; f++) {
    last = engine.update(f * (1000 / 60), null, {
      isPlaying: true,
      hasLiveFFT: false,
      vibeId: "synth",
      enabled: true,
      intensity: "balanced",
    });
    if (last.isBeat) fallbackBeats += 1;
  }
  assert.equal(last.bpmSource, "est");
  assert.equal(last.bpm, VIBE_DEFAULT_BPM.synth);
  assert.ok(fallbackBeats >= 4, `expected fallback beats, got ${fallbackBeats}`);
  assert.ok(last.synthBands.bass > 0.1);

  // Tap Tempo overrides fallback BPM (462ms -> ~130 BPM)
  engine.tap(2000);
  const tapped = engine.tap(2462);
  assert.ok(tapped.tapBpm >= 128 && tapped.tapBpm <= 132);

  const hypeSnap = engine.getSnapshot({ isPlaying: true, vibeId: "hype", enabled: true, intensity: "balanced" });
  const chillSnap = engine.getSnapshot({ isPlaying: true, vibeId: "chill", enabled: true, intensity: "balanced" });
  assert.equal(hypeSnap.bpmSource, "tap");
  assert.ok(hypeSnap.pulse > chillSnap.pulse);
  assert.ok(VIBE_BEAT_GAIN.hype > VIBE_BEAT_GAIN.chill);

  // Disabled Beat Sync zeros visual beat pulse while keeping tempo tracking
  const mutedSnap = engine.getSnapshot({ isPlaying: true, vibeId: "hype", enabled: false, intensity: "punchy" });
  assert.equal(mutedSnap.pulse, 0);
  assert.equal(mutedSnap.downbeat, 0);

  engine.clearTap();
  const autoSnap = engine.getSnapshot({ isPlaying: true, hasLiveFFT: false, vibeId: "chill", enabled: true });
  assert.equal(autoSnap.bpmSource, "est");
  assert.equal(autoSnap.bpm, VIBE_DEFAULT_BPM.chill);
});

test("audio-fx presets, warmth curve, reverb mix, and YouTube speed fallback", () => {
  const norm = normalizeSoundFx({ speed: 2.5, reverb: -0.5, warmth: 1.5, crackle: 1 });
  assert.equal(norm.speed, 1.35);
  assert.equal(norm.reverb, 0);
  assert.equal(norm.warmth, 1);
  assert.equal(norm.crackle, true);

  assert.equal(detectSoundPresetMatch(DEFAULT_SOUND_FX), "normal");
  assert.equal(detectSoundPresetMatch(SOUND_MODE_PRESETS.slowed), "slowed");
  assert.equal(detectSoundPresetMatch(SOUND_MODE_PRESETS.lofi), "lofi");
  assert.equal(detectSoundPresetMatch(SOUND_MODE_PRESETS.vaporwave), "vaporwave");
  assert.equal(detectSoundPresetMatch(SOUND_MODE_PRESETS.nightcore), "nightcore");
  assert.equal(detectSoundPresetMatch(SOUND_MODE_PRESETS["8d"]), "8d");
  assert.equal(detectSoundPresetMatch(SOUND_MODE_PRESETS.underwater), "underwater");
  assert.equal(detectSoundPresetMatch({ ...SOUND_MODE_PRESETS.slowed, speed: 0.89 }), "custom");

  const dryWarmth = computeWarmthParams(0);
  const lofiWarmth = computeWarmthParams(0.68);
  const deepWarmth = computeWarmthParams(1);
  assert.equal(dryWarmth.cutoffHz, 20000);
  assert.ok(lofiWarmth.cutoffHz < 3000 && lofiWarmth.cutoffHz > 1000);
  assert.equal(deepWarmth.cutoffHz, 580);
  assert.ok(lofiWarmth.midWarmthDb > 0);

  const mix0 = computeReverbMix(0);
  const mix1 = computeReverbMix(1);
  assert.equal(mix0.dryGain, 1);
  assert.equal(mix0.wetGain, 0);
  assert.ok(mix1.dryGain < 1 && mix1.wetGain > 0.7);

  const curve = buildTapeDriveCurve(1.4, 128);
  assert.equal(curve.length, 128);
  assert.ok(curve[0] < -0.9 && curve[127] > 0.9);

  assert.equal(mapYoutubeRate(0.84), 0.75);
  assert.equal(mapYoutubeRate(0.94), 1);
  assert.equal(mapYoutubeRate(1.22), 1.25);
});

test("premium-utils scrub preview, sleep countdown, swipe detection, history, and command palette", () => {
  assert.ok(Array.isArray(MOOD_EXPLORE_CHIPS) && MOOD_EXPLORE_CHIPS.length >= 5);
  assert.equal(MOOD_EXPLORE_CHIPS[0].id, "all");

  const mid = computeScrubPreview(150, { left: 50, width: 200 }, 180);
  assert.equal(mid.ratio, 0.5);
  assert.equal(mid.seconds, 90);
  assert.equal(mid.pct, 50);

  const clampedLeft = computeScrubPreview(10, { left: 50, width: 200 }, 180);
  const clampedRight = computeScrubPreview(500, { left: 50, width: 200 }, 180);
  assert.equal(clampedLeft.seconds, 0);
  assert.equal(clampedRight.seconds, 180);
  assert.deepEqual(computeScrubPreview(100, { left: 0, width: 0 }, 120), { ratio: 0, seconds: 0, pct: 0 });

  assert.equal(formatSleepCountdown(0), "0:00");
  assert.equal(formatSleepCountdown(1500), "0:02");
  assert.equal(formatSleepCountdown(65000), "1:05");
  assert.equal(formatSleepCountdown(900000), "15:00");

  assert.equal(detectSwipeGesture(-90, 12, 220), "next");
  assert.equal(detectSwipeGesture(88, -15, 180), "prev");
  assert.equal(detectSwipeGesture(-40, 0, 150), null);
  assert.equal(detectSwipeGesture(-90, 80, 150), null);
  assert.equal(detectSwipeGesture(-120, 5, 650), null);

  let hist = recordPlayEntry(null, { videoId: "vid1", title: "Night Drive", artist: "Arijit Singh feat. Mithoon" }, 1000);
  hist = recordPlayEntry(hist, { videoId: "vid2", title: "Starlight", artist: "Arijit Singh" }, 2000);
  hist = recordPlayEntry(hist, { videoId: "vid1", title: "Night Drive", artist: "Arijit Singh feat. Mithoon" }, 3000);
  assert.equal(hist.plays.length, 2);
  assert.equal(hist.plays[0].videoId, "vid1");
  assert.equal(hist.plays[0].timestamp, 3000);
  assert.equal(hist.artistCounts["Arijit Singh"], 3);

  const defaultCmds = buildCommandItems({
    query: "",
    vibes: [{ id: "synth", label: "Neon Synth" }],
    soundModes: [{ id: "lofi", label: "Lo-Fi", speed: 0.94 }],
    pipSupported: true,
  });
  assert.ok(defaultCmds.length > 0 && defaultCmds.length <= 14);
  assert.ok(defaultCmds.some((c) => c.action === "pip"));

  const matchedCmds = buildCommandItems({
    query: "night synth",
    tracks: [{ videoId: "t1", title: "Night Synthwave", artist: "Aura" }],
    playlists: [{ id: "favorites", name: "Favorites", tracks: [] }],
    vibes: [{ id: "synth", label: "Neon Synth" }],
    soundModes: [{ id: "lofi", label: "Lo-Fi", speed: 0.94 }],
    pipSupported: false,
  });
  assert.equal(matchedCmds.length, 1);
  assert.equal(matchedCmds[0].action, "track");
  assert.equal(matchedCmds[0].payload.videoId, "t1");
  assert.equal(buildCommandItems({ pipSupported: false, query: "floating mini player" }).length, 0);
});

test("parseClientLrc handles [offset:], compressed timestamps, break boundaries, and solo caps", () => {
  const raw = [
    "[offset:+500]",
    "[00:00.00] Written by : Composer",
    "[00:10.50][01:00.50] Hook line",
    "[00:14.50] ",
    "[00:45.50] Verse two",
  ].join("\n");
  const parsed = parseClientLrc(raw, 200);
  assert.equal(parsed.synced, true);
  assert.equal(parsed.lines.length, 3);
  assert.equal(parsed.lines[0].text, "Hook line");
  assert.equal(parsed.lines[0].start, 10);
  assert.equal(parsed.lines[0].end, 14);
  assert.equal(parsed.lines[1].start, 45);
  assert.ok(parsed.lines[1].end < 60);
  assert.equal(parsed.lines[2].start, 60);
  assert.ok(parsed.lines[2].end < 80);
});

test("auth-history-utils groups history, computes stats, formats duration, and merges guest/cloud libraries", () => {
  assert.equal(getInitials("Krishna Garg", "k@example.com"), "KG");
  assert.equal(getInitials("", "aura@example.com"), "AU");
  assert.equal(formatListenDuration(45), "45s");
  assert.equal(formatListenDuration(180), "3m");
  assert.equal(formatListenDuration(3900), "1h 5m");

  const now = new Date(2026, 11, 4, 15, 0, 0).getTime();
  assert.equal(formatRelativeTime(now - 20_000, now), "Just now");
  assert.equal(formatRelativeTime(now - 5 * 60_000, now), "5m ago");
  assert.equal(formatRelativeTime(now - 22 * 3_600_000, now), "Yesterday");

  const grouped = groupHistoryByDate([
    { videoId: "a", playedAt: now - 10_000 },
    { videoId: "b", playedAt: now - 23 * 3_600_000 },
    { videoId: "c", playedAt: now - 3 * 86_400_000 },
    { videoId: "d", playedAt: now - 20 * 86_400_000 },
  ], now);
  assert.deepEqual(grouped.map((g) => g.label), ["Today", "Yesterday", "This Week", "Earlier"]);

  const stats = computeLocalHistoryStats([
    { videoId: "v1", artist: "Arijit Singh, Pritam", duration: 200 },
    { videoId: "v2", artist: "Arijit Singh", listenSeconds: 120 },
  ]);
  assert.equal(stats.totalPlays, 2);
  assert.equal(stats.uniqueTracks, 2);
  assert.equal(stats.topArtists[0].name, "Arijit Singh");

  const mergedLib = mergeGuestAndCloudLibrary(
    {
      playlists: [
        { id: "favorites", name: "Favorites", tracks: [{ videoId: "v1" }, { videoId: "v2" }] },
        { id: "pl-local", name: "Late Night", tracks: [{ videoId: "v3" }] },
      ],
      customLyrics: { v1: "[00:01.00] local line" },
      syncOffsets: { v1: "0.25" },
      prefs: { volume: 0.8 },
    },
    {
      playlists: [
        { id: "favorites", name: "Favorites", tracks: [{ videoId: "v2" }, { videoId: "v4" }] },
      ],
      customLyrics: { v4: "[00:02.00] cloud line" },
      prefs: { themeSkin: "pastel" },
    }
  );
  assert.equal(mergedLib.playlists.length, 2);
  assert.equal(mergedLib.playlists[0].tracks.length, 3);
  assert.equal(mergedLib.customLyrics.v1, "[00:01.00] local line");
  assert.equal(mergedLib.customLyrics.v4, "[00:02.00] cloud line");
  assert.equal(mergedLib.prefs.volume, 0.8);
  assert.equal(mergedLib.prefs.themeSkin, "pastel");

  const mergedHist = mergeHistoryLists(
    [{ videoId: "v1", timestamp: 1000 }, { videoId: "v2", timestamp: 500 }],
    [{ videoId: "v1", playedAt: 2000 }, { videoId: "v3", playedAt: 1500 }],
    10
  );
  assert.deepEqual(mergedHist.map((x) => x.videoId), ["v1", "v3", "v2"]);
});

test("winter snow engine normalizes modes, scales density, steps flakes, and exposes command actions", () => {
  assert.equal(normalizeSnowMode(undefined), "gentle");
  assert.equal(normalizeSnowMode("COZY"), "cozy");
  assert.equal(normalizeSnowMode("invalid", "off"), "off");
  assert.equal(SNOW_MODES.blizzard.label, "Flurry");

  assert.equal(computeSnowFlakeCount(1440, 900, "off", "balanced"), 0);
  const gentleCount = computeSnowFlakeCount(1440, 900, "gentle", "balanced");
  const cozyCount = computeSnowFlakeCount(1440, 900, "cozy", "balanced");
  const flurryCount = computeSnowFlakeCount(1440, 900, "blizzard", "balanced");
  const minimalCount = computeSnowFlakeCount(1440, 900, "gentle", "minimal");
  assert.ok(gentleCount > 0 && minimalCount < gentleCount);
  assert.ok(gentleCount < cozyCount && cozyCount < flurryCount);

  let seqIdx = 0;
  const crystalSeq = [0.6, 0.2, 0.1, 0.5];
  const flake = createSnowFlake(
    1280,
    720,
    () => crystalSeq[Math.min(seqIdx++, crystalSeq.length - 1)],
    true
  );
  assert.equal(flake.kind, "crystal");
  assert.ok(flake.y < 0);

  const bokehFlake = createSnowFlake(1280, 720, () => 0.92, false);
  assert.equal(bokehFlake.kind, "bokeh");

  const startY = flake.y;
  const startX = flake.x;
  flake.gustVx = 40;
  stepSnowFlake(flake, 0.05, {
    width: 1280,
    height: 720,
    elapsed: 1.0,
    speedScale: 1.0,
    wind: 20,
    swayScale: 1.0,
    motionScale: 1.0,
  });
  assert.ok(flake.y > startY);
  assert.ok(flake.x > startX);
  assert.ok(flake.gustVx < 40);

  // Wrapping past bottom edge returns flake cleanly above viewport
  flake.y = 760;
  stepSnowFlake(flake, 0.016, {
    width: 1280,
    height: 720,
    elapsed: 1.1,
    speedScale: 1.0,
    wind: 0,
    swayScale: 1.0,
    motionScale: 1.0,
  });
  assert.ok(flake.y < 0);

  const snowCmds = buildCommandItems({ query: "winter snow" });
  assert.ok(snowCmds.some((c) => c.action === "snow-toggle"));
  assert.ok(snowCmds.some((c) => c.action === "winter-snow" && c.payload === "blizzard"));
});

test("lyrics-fx normalizes styles, formats terminal timestamps, and computes constellation/aerial geometry", () => {
  assert.equal(normalizeLyricsStyle(undefined), "kinetic");
  assert.equal(normalizeLyricsStyle("TERMINAL"), "terminal");
  assert.equal(normalizeLyricsStyle("cli"), "terminal");
  assert.equal(normalizeLyricsStyle("star-constellation"), "constellation");
  assert.equal(normalizeLyricsStyle("floating"), "aerial");
  assert.equal(normalizeLyricsStyle("depth"), "warp");
  assert.equal(normalizeLyricsStyle("tunnel"), "warp");
  assert.equal(normalizeLyricsStyle("ribbon"), "wave");
  assert.equal(normalizeLyricsStyle("ransom"), "collage");
  assert.equal(normalizeLyricsStyle("editorial"), "collage");
  assert.equal(normalizeLyricsStyle("unknown", "aerial"), "aerial");
  assert.equal(Object.keys(LYRICS_STYLES).length, 7);

  assert.equal(formatTerminalTimestamp(-1), "--:--.--");
  assert.equal(formatTerminalTimestamp(0), "00:00.00");
  assert.equal(formatTerminalTimestamp(72.45), "01:12.45");

  const offsets = [0, 1, 2, 3, 4, 5].map((i) => computeConstellationOffset(i, 76));
  assert.ok(offsets.every((v) => v >= 0 && v <= 76));
  assert.ok(new Set(offsets).size >= 4);

  const wordYOffsets = [0, 1, 2, 3, 4].map((w) => computeWordStarOffsetY(1, w, 6));
  assert.ok(wordYOffsets.every((v) => v >= -6 && v <= 6));
  assert.ok(new Set(wordYOffsets).size >= 4);

  const groups = buildConstellationGroups([
    {
      text: "One two three four",
      start: 1,
      end: 4,
      words: [
        { text: "One", start: 1, end: 1.7 },
        { text: "two", start: 1.7, end: 2.4 },
        { text: "three", start: 2.4, end: 3.1 },
        { text: "four", start: 3.1, end: 4 },
      ],
    },
    {
      text: "Five six seven eight",
      start: 4.1,
      end: 7,
      words: [
        { text: "Five", start: 4.1, end: 4.8 },
        { text: "six", start: 4.8, end: 5.5 },
        { text: "seven", start: 5.5, end: 6.2 },
        { text: "eight", start: 6.2, end: 7 },
      ],
    },
    {
      text: "Nine ten eleven twelve",
      start: 7.1,
      end: 10,
      words: [
        { text: "Nine", start: 7.1, end: 7.8 },
        { text: "ten", start: 7.8, end: 8.5 },
        { text: "eleven", start: 8.5, end: 9.2 },
        { text: "twelve", start: 9.2, end: 10 },
      ],
    },
  ], 10);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].words.length, 8);
  assert.equal(groups[1].words.length, 4);

  const skyPts = layoutConstellationStars(8, 600, 500, 1);
  assert.equal(skyPts.length, 8);
  assert.ok(skyPts.every((p) => p.x >= 70 && p.x <= 530 && p.y >= 50 && p.y <= 410));
  const skyEdges = buildConstellationEdges(skyPts);
  assert.ok(skyEdges.some((e) => e.isPrimary && e.from === 0 && e.to === 1));
  assert.ok(skyEdges.some((e) => !e.isPrimary));

  const motion = computeAerialMotion(3);
  assert.ok(motion.laneOffsetPct >= 0 && motion.laneOffsetPct <= 13);
  assert.ok(motion.bobAmpPx > 0);
  assert.ok(motion.durationSec >= 4.6);
  assert.ok(motion.delaySec <= 0);

  const stars = buildConstellationStars(600, 500, 40, () => 0.5);
  assert.equal(stars.length, 40);
  assert.ok(stars[0].x >= 0 && stars[0].x <= 600);

  const motes = buildAerialMotes(600, 500, 24, () => 0.5);
  assert.equal(motes.length, 24);
  assert.ok(motes[0].vy < 0);

  const styleCmds = buildCommandItems({
    query: "constellation",
    lyricsStyles: Object.values(LYRICS_STYLES),
    currentLyricsStyleId: "kinetic",
  });
  assert.ok(styleCmds.some((c) => c.action === "lyrics-style" && c.payload === "constellation"));

  const termCmds = buildCommandItems({
    query: "terminal",
    lyricsStyles: Object.values(LYRICS_STYLES),
  });
  assert.ok(termCmds.some((c) => c.action === "lyrics-style" && c.payload === "terminal"));

  const aerialCmds = buildCommandItems({
    query: "aerial",
    lyricsStyles: Object.values(LYRICS_STYLES),
  });
  assert.ok(aerialCmds.some((c) => c.action === "lyrics-style" && c.payload === "aerial"));

  const warpCmds = buildCommandItems({
    query: "warp",
    lyricsStyles: Object.values(LYRICS_STYLES),
  });
  assert.ok(warpCmds.some((c) => c.action === "lyrics-style" && c.payload === "warp"));

  const waveCmds = buildCommandItems({
    query: "wave",
    lyricsStyles: Object.values(LYRICS_STYLES),
  });
  assert.ok(waveCmds.some((c) => c.action === "lyrics-style" && c.payload === "wave"));

  const collageCmds = buildCommandItems({
    query: "collage",
    lyricsStyles: Object.values(LYRICS_STYLES),
  });
  assert.ok(collageCmds.some((c) => c.action === "lyrics-style" && c.payload === "collage"));
});

test("lyrics-fx builds Warp glyphs/dust, Wave curve geometry, and Collage cutout tokens", () => {
  assert.equal(getWordContextualGlyph("down"), "arrow-down");
  assert.equal(getWordContextualGlyph("Low!"), "arrow-down");
  assert.equal(getWordContextualGlyph("song,"), "music");
  assert.equal(getWordContextualGlyph("time"), "clock");
  assert.equal(getWordContextualGlyph("needle"), null);

  const flow = buildWordFlowSegments([
    {
      text: "Turn the lights down low",
      start: 2.0,
      end: 5.0,
      words: [
        { text: "Turn", start: 2.0, end: 2.6 },
        { text: "the", start: 2.6, end: 3.1 },
        { text: "lights", start: 3.1, end: 3.8 },
        { text: "down", start: 3.8, end: 4.4 },
        { text: "low", start: 4.4, end: 5.0 },
      ],
    },
    {
      text: "Let the needle find the song",
      start: 5.2,
      end: 8.5,
      words: [
        { text: "Let", start: 5.2, end: 5.7 },
        { text: "the", start: 5.7, end: 6.1 },
        { text: "needle", start: 6.1, end: 6.8 },
        { text: "find", start: 6.8, end: 7.4 },
        { text: "the", start: 7.4, end: 7.8 },
        { text: "song", start: 7.8, end: 8.5 },
      ],
    },
    {
      text: "Every word arrives on time",
      start: 12.0,
      end: 15.0,
      words: [
        { text: "Every", start: 12.0, end: 12.6 },
        { text: "word", start: 12.6, end: 13.2 },
        { text: "arrives", start: 13.2, end: 13.9 },
        { text: "on", start: 13.9, end: 14.3 },
        { text: "time", start: 14.3, end: 15.0 },
      ],
    },
  ]);

  assert.equal(flow.segments.length, 2);
  assert.equal(flow.segments[0].words.length, 11);
  assert.equal(flow.segments[1].words.length, 5);
  assert.equal(flow.words[3].glyph, "arrow-down");
  assert.equal(flow.words[10].glyph, "music");
  assert.equal(flow.words[15].glyph, "clock");

  const dust = buildWarpDust(640, 480, 32, () => 0.5);
  assert.equal(dust.length, 32);
  assert.ok(dust[0].radiusNorm > 0 && dust[0].alpha > 0);

  const s0 = computeWarpWordScatter(0);
  const s1 = computeWarpWordScatter(1);
  assert.ok(s0.xNorm < 0 && s1.xNorm > 0);
  assert.ok(Math.abs(s0.exitDirX) > 0.15 && Math.abs(s1.exitDirX) > 0.15);

  const centerY = computeWaveY(320, 640, 260, 0, 0, 1);
  const sideY = computeWaveY(160, 640, 260, 0, 0, 1);
  assert.ok(centerY < sideY);
  const slopeLeft = computeWaveSlopeDeg(240, 640, 260, 0, 0, 1);
  assert.ok(Number.isFinite(slopeLeft));

  const chunks = buildCollageChunks([
    {
      text: "Let the needle find the song",
      start: 1.0,
      end: 4.0,
      words: [
        { text: "Let", start: 1.0, end: 1.4 },
        { text: "the", start: 1.4, end: 1.8 },
        { text: "needle", start: 1.8, end: 2.5 },
        { text: "find", start: 2.5, end: 3.1 },
        { text: "the", start: 3.1, end: 3.4 },
        { text: "song", start: 3.4, end: 4.0 },
      ],
    },
  ]);
  assert.equal(chunks.length, 1);

  const tokens = buildCollageLineTokens(chunks[0].words, 0, false);
  assert.equal(tokens.length, 6);
  assert.equal(tokens[1].variant, "connector-italic");
  assert.equal(tokens[4].variant, "connector-italic");
  assert.ok(["cutout-cream", "cutout-dark"].includes(tokens[5].variant));
});

function createMockElement(tagName = "div") {
  const el = {
    tagName: tagName.toUpperCase(),
    className: "",
    textContent: "",
    children: [],
    parentNode: null,
    dataset: {},
    style: {
      props: {},
      setProperty(k, v) {
        this.props[k] = String(v);
      },
    },
    attributes: {},
    setAttribute(k, v) {
      this.attributes[k] = String(v);
    },
    getAttribute(k) {
      return this.attributes[k];
    },
    classList: {
      set: new Set(),
      add(...cls) {
        cls.forEach((c) => this.set.add(c));
      },
      remove(...cls) {
        cls.forEach((c) => this.set.delete(c));
      },
      toggle(c, force) {
        if (force === undefined) {
          if (this.set.has(c)) this.set.delete(c);
          else this.set.add(c);
        } else if (force) {
          this.set.add(c);
        } else {
          this.set.delete(c);
        }
      },
      contains(c) {
        return this.set.has(c);
      },
    },
    appendChild(child) {
      if (child.isFragment) {
        child.children.forEach((c) => el.appendChild(c));
        return child;
      }
      child.remove?.();
      child.parentNode = el;
      el.children.push(child);
      return child;
    },
    prepend(child) {
      child.remove?.();
      child.parentNode = el;
      el.children.unshift(child);
    },
    before(node) {
      if (!el.parentNode) return;
      node.remove?.();
      const idx = el.parentNode.children.indexOf(el);
      if (idx >= 0) {
        node.parentNode = el.parentNode;
        el.parentNode.children.splice(idx, 0, node);
      }
    },
    after(node) {
      if (!el.parentNode) return;
      node.remove?.();
      const idx = el.parentNode.children.indexOf(el);
      if (idx >= 0) {
        node.parentNode = el.parentNode;
        el.parentNode.children.splice(idx + 1, 0, node);
      }
    },
    remove() {
      if (!el.parentNode) return;
      const idx = el.parentNode.children.indexOf(el);
      if (idx >= 0) el.parentNode.children.splice(idx, 1);
      el.parentNode = null;
    },
    addEventListener() {},
    scrollTo() {},
    set innerHTML(val) {
      if (val === "") el.children = [];
    },
  };
  return el;
}

test("LyricsEngine switches between Terminal, Constellation, and Aerial styles cleanly", () => {
  const prevDoc = globalThis.document;
  globalThis.document = {
    hidden: true,
    createElement: (tag) => createMockElement(tag),
    createDocumentFragment: () => ({ isFragment: true, children: [], appendChild(c) { this.children.push(c); } }),
  };

  try {
    const viewport = createMockElement("div");
    viewport.clientHeight = 400;
    viewport.scrollTop = 0;
    const container = createMockElement("div");
    const engine = new LyricsEngine(viewport, container, () => {});

    const sample = {
      synced: true,
      word_native: true,
      lines: [
        {
          text: "Stars across the sky",
          start: 10.0,
          end: 13.0,
          words: [
            { text: "Stars", start: 10.0, end: 11.0 },
            { text: "across", start: 11.0, end: 12.0 },
            { text: "sky", start: 12.0, end: 13.0 },
          ],
        },
        {
          text: "Floating weightless high",
          start: 14.0,
          end: 17.0,
          words: [
            { text: "Floating", start: 14.0, end: 15.5 },
            { text: "high", start: 15.5, end: 17.0 },
          ],
        },
      ],
    };

    engine.load(sample);
    assert.equal(engine.displayStyle, "kinetic");
    assert.equal(container.getAttribute("data-lyrics-style"), "kinetic");

    // Terminal mode renders timestamp prefix, body, and places cursor next to active word
    engine.setDisplayStyle("terminal", 11.4);
    assert.equal(engine.displayStyle, "terminal");
    assert.equal(container.getAttribute("data-lyrics-style"), "terminal");
    assert.equal(engine.lineNodes[0].className, "lyric-line lyric-line--terminal");
    assert.equal(engine.lineNodes[0].children[0].children[0].textContent, "00:10.00");
    assert.equal(engine.activeLineIdx, 0);
    assert.equal(engine.activeWordIdx, 1);
    const bodyChildren = engine.lineBodyNodes[0].children;
    const cursorIdx = bodyChildren.indexOf(engine.termCursorEl);
    assert.equal(cursorIdx, 2); // Placed right after 2nd word ("across")

    // Constellation mode renders 2D Sky Stage with progressive word-by-word star groups
    engine.setDisplayStyle("constellation", 14.4);
    assert.equal(engine.displayStyle, "constellation");
    assert.equal(engine.isConstellationSkyActive(), true);
    assert.equal(engine.activeConstellationGroupIdx, 0);
    assert.equal(engine.constellationWordNodes.length, 5);
    assert.equal(engine.revealedConstellationWordIdx, 3);
    assert.equal(engine.activeConstellationWordIdx, 3);
    assert.equal(engine.constellationWordNodes[3].classList.contains("is-active"), true);
    assert.equal(engine.constellationWordNodes[0].classList.contains("is-past"), true);
    assert.equal(engine.constellationWordNodes[4].classList.contains("is-revealed"), false);
    assert.equal(engine.activeLineIdx, 1);
    assert.equal(engine.activeWordIdx, 0);

    // Entering selection mode temporarily exposes selectable lines for Share Card
    engine.setSelectionMode(true);
    assert.equal(engine.isConstellationSkyActive(), false);
    assert.equal(engine.lineNodes.length, 2);
    engine.setSelectionMode(false);
    assert.equal(engine.isConstellationSkyActive(), true);

    // Aerial floating mode renders floating inner wrapper and motion CSS variables
    engine.setDisplayStyle("aerial", 14.4);
    assert.equal(engine.displayStyle, "aerial");
    assert.equal(engine.lineNodes[1].children[0].className, "lyric-aerial-inner");
    assert.ok(engine.lineNodes[1].style.props["--aerial-x"]);
    assert.ok(engine.lineNodes[1].style.props["--aerial-dur"]);
    assert.equal(engine.activeLineIdx, 1);

    // Warp mode renders 3D Z-depth word tunnel with organic scatter & 60fps exit flight
    const warpSample = {
      synced: true,
      word_native: true,
      lines: [
        {
          text: "kar diya Guzaare the",
          start: 5.0,
          end: 9.0,
          words: [
            { text: "kar", start: 5.0, end: 6.0 },
            { text: "diya", start: 6.0, end: 7.0 },
            { text: "Guzaare", start: 7.0, end: 8.0 },
            { text: "the", start: 8.0, end: 9.0 },
          ],
        },
        {
          text: "jo lamhein pyaar ke",
          start: 9.2,
          end: 13.0,
          words: [
            { text: "jo", start: 9.2, end: 10.0 },
            { text: "lamhein", start: 10.0, end: 11.0 },
            { text: "pyaar", start: 11.0, end: 12.0 },
            { text: "ke", start: 12.0, end: 13.0 },
          ],
        },
      ],
    };
    engine.load(warpSample);
    engine.setDisplayStyle("warp", 5.3);
    assert.equal(engine.displayStyle, "warp");
    assert.equal(engine.isWarpStageActive(), true);
    assert.equal(engine.activeWarpWordIdx, 0);
    assert.equal(engine.warpNodeMap.get(0).el.getAttribute("data-depth"), "0");
    assert.equal(engine.warpNodeMap.get(0).el.classList.contains("is-hero"), true);
    assert.ok(engine.warpNodeMap.get(0).el.style.transform.includes("translate3d("));
    assert.equal(engine.warpNodeMap.get(1).el.getAttribute("data-depth"), "1");
    assert.equal(engine.warpNodeMap.get(2).el.getAttribute("data-depth"), "2");
    assert.equal(engine.warpNodeMap.get(3).el.getAttribute("data-depth"), "3");
    // Step forward one word and advance 60fps flight: previous word enters blurred radial exit
    engine.update(6.2);
    engine.applyWarpFrame(640, 480, 0.25, 0);
    assert.equal(engine.activeWarpWordIdx, 1);
    assert.equal(engine.warpNodeMap.get(0).el.getAttribute("data-depth"), "-1");
    assert.equal(engine.warpNodeMap.get(0).el.classList.contains("is-exiting"), true);
    assert.equal(engine.warpNodeMap.get(1).el.getAttribute("data-depth"), "0");
    assert.equal(engine.warpNodeMap.get(1).el.classList.contains("is-hero"), true);

    // Wave mode renders horizontal wave surfer words and applies live wave coordinates
    engine.setDisplayStyle("wave", 7.2);
    assert.equal(engine.displayStyle, "wave");
    assert.equal(engine.isWaveStageActive(), true);
    assert.equal(engine.activeWaveWordIdx, 2);
    const activeWaveRec = engine.waveNodeMap.get(2);
    assert.equal(activeWaveRec.el.classList.contains("is-active"), true);
    assert.ok(activeWaveRec.el.style.transform.includes("translate3d("));

    // Collage mode builds phrase cutouts word-by-word and falls back during selectionMode
    engine.setDisplayStyle("collage", 10.4);
    assert.equal(engine.displayStyle, "collage");
    assert.equal(engine.isCollageStageActive(), true);
    assert.equal(engine.activeCollageChunkIdx, 1);
    assert.equal(engine.revealedCollageWordIdx, 1);
    assert.equal(engine.activeCollageWordIdx, 1);
    assert.equal(engine.collageWordNodes[1].classList.contains("is-active"), true);
    assert.equal(engine.collageWordNodes[0].classList.contains("is-past"), true);
    assert.equal(engine.collageWordNodes[2].classList.contains("is-revealed"), false);

    engine.setSelectionMode(true);
    assert.equal(engine.isCollageStageActive(), false);
    assert.equal(engine.lineNodes.length, 2);
    engine.setSelectionMode(false);
    assert.equal(engine.isCollageStageActive(), true);
  } finally {
    globalThis.document = prevDoc;
  }
});
