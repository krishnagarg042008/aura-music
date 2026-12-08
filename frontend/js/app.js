import { VibeScene3D } from "./scene3d.js?v=25";
import { WinterSnowOverlay, SNOW_MODES, normalizeSnowMode } from "./snow.js?v=1";
import { BeatEngine } from "./beat-engine.js?v=2";
import {
  DEFAULT_SOUND_FX,
  SOUND_MODE_PRESETS,
  applyDeckSpeedAndPitch,
  createAudioFxRack,
  detectSoundPresetMatch,
  mapYoutubeRate,
  normalizeSoundFx,
} from "./audio-fx.js?v=1";
import { LyricsEngine, renderLyricCardBlob } from "./lyrics.js?v=23";
import {
  LYRICS_STYLES,
  LyricsFxOverlay,
  formatTerminalTimestamp,
  normalizeLyricsStyle,
} from "./lyrics-fx.js";
import { buildShuffledQueue, detectExternalMusicUrl, isLocalOrLanHostname, parseClientLrc } from "./lrc-utils.js?v=21";
import {
  MOOD_EXPLORE_CHIPS,
  buildCommandItems,
  computeScrubPreview,
  detectSwipeGesture,
  formatSleepCountdown,
  recordPlayEntry,
} from "./premium-utils.js?v=4";
import {
  computeLocalHistoryStats,
  formatListenDuration,
  formatRelativeTime,
  getInitials,
  groupHistoryByDate,
  mergeGuestAndCloudLibrary,
  mergeHistoryLists,
} from "./auth-history-utils.js?v=1";

const STORAGE_KEY = "aura_playlists_v1";
const HISTORY_KEY = "aura_listen_history_v1";
const QUEUE_KEY = "aura_queue_v1";
const QUEUE_IDX_KEY = "aura_queue_idx_v1";
const PREFS_KEY = "aura_prefs_v1";
const SCRIPT_MODE_KEY = "aura_lyrics_script_mode_v1";

const VIBE_PRESETS = {
  chill: { id: "chill", label: "Liquid Chill", particle_mode: "float", speed: 0.45, turbulence: 0.65, default_colors: ["#0f1829", "#4fd1c5", "#81e6d9"] },
  hype: { id: "hype", label: "Kinetic Hype", particle_mode: "burst", speed: 1.45, turbulence: 1.85, default_colors: ["#260642", "#f97316", "#facc15"] },
  synth: { id: "synth", label: "Neon Synth", particle_mode: "warp", speed: 1.15, turbulence: 1.1, default_colors: ["#0b071e", "#ec4899", "#06b6d4"] },
  melancholy: { id: "melancholy", label: "Velvet Rain", particle_mode: "rain", speed: 0.35, turbulence: 0.45, default_colors: ["#0c1322", "#38bdf8", "#94a3b8"] },
  rock: { id: "rock", label: "Molten Core", particle_mode: "embers", speed: 1.35, turbulence: 2.1, default_colors: ["#1f0507", "#ef4444", "#fb923c"] },
  romantic: { id: "romantic", label: "Golden Bloom", particle_mode: "stardust", speed: 0.55, turbulence: 0.75, default_colors: ["#24081d", "#f43f5e", "#fda4af"] },
  spiritual: { id: "spiritual", label: "Sacred Aura", particle_mode: "diya", speed: 0.40, turbulence: 0.55, default_colors: ["#160b04", "#f59e0b", "#fde68a"] },
  cosmic: { id: "cosmic", label: "Cosmic Drift", particle_mode: "astral", speed: 0.68, turbulence: 0.85, default_colors: ["#080517", "#8b5cf6", "#38bdf8"] },
  anime: { id: "anime", label: "Sakura Drift", particle_mode: "sakura", speed: 0.72, turbulence: 0.90, default_colors: ["#15091d", "#f472b6", "#38bdf8"] },
};

const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000];
const EQ_PRESETS = {
  flat: [0, 0, 0, 0, 0],
  bass: [6, 4, 0, 1, 2],
  vocal: [-2, -1, 4, 4, 1],
  electronic: [5, 2, -1, 3, 5],
  night: [-3, 2, 3, -1, -3],
};

// Core Audio Decks (Dual-deck for seamless WebAudio crossfading)
const audioA = document.getElementById("audio-player");
const audioB = document.getElementById("audio-player-b");
let activeDeck = audioA;
let inactiveDeck = audioB;

// DOM References
const searchInput = document.getElementById("search-input");
const clearSearchBtn = document.getElementById("clear-search");
const cmdKTrigger = document.getElementById("cmd-k-trigger");
const discoverShelf = document.getElementById("discover-shelf");
const moodChipsRow = document.getElementById("mood-chips-row");
const recentShelf = document.getElementById("recent-shelf");
const recentShelfRow = document.getElementById("recent-shelf-row");
const listHeading = document.getElementById("list-heading");
const trackListEl = document.getElementById("track-list");
const extImportBanner = document.getElementById("external-import-banner");
const extBannerBadge = document.getElementById("ext-banner-badge");
const extBannerInfo = document.getElementById("ext-banner-info");
const extPlayAllBtn = document.getElementById("ext-play-all-btn");
const extQueueAllBtn = document.getElementById("ext-queue-all-btn");
const extSavePlBtn = document.getElementById("ext-save-pl-btn");

const albumArt = document.getElementById("album-art");
const artPlaceholder = document.getElementById("art-placeholder");
const artContainer = document.getElementById("art-container");
const coverHeartBurst = document.getElementById("cover-heart-burst");
const trackTitleEl = document.getElementById("track-title");
const trackArtistEl = document.getElementById("track-artist");
const activeFxChip = document.getElementById("active-fx-chip");
const favBtn = document.getElementById("fav-btn");
const addToPlBtn = document.getElementById("add-to-pl-btn");

const playBtn = document.getElementById("play-btn");
const playIcon = document.getElementById("play-icon");
const pauseIcon = document.getElementById("pause-icon");
const prevBtn = document.getElementById("prev-btn");
const nextBtn = document.getElementById("next-btn");
const shuffleBtn = document.getElementById("shuffle-btn");
const repeatBtn = document.getElementById("repeat-btn");
const repeatOneBadge = document.getElementById("repeat-one-badge");
const autoRadioBtn = document.getElementById("autoradio-btn");
const seekBar = document.getElementById("seek-bar");
const scrubPreview = document.getElementById("scrub-preview");
const volumeBar = document.getElementById("volume-bar");
const timeCurrent = document.getElementById("time-current");
const timeTotal = document.getElementById("time-total");
const syncBadge = document.getElementById("sync-badge");

const vibeTrigger = document.getElementById("vibe-trigger");
const vibePopover = document.getElementById("vibe-popover");
const vibeLabel = document.getElementById("vibe-label");
const vibePills = document.getElementById("vibe-pills");
const syncTrigger = document.getElementById("sync-trigger");
const syncPopover = document.getElementById("sync-popover");
const syncResetBtn = document.getElementById("sync-reset-btn");
const offsetVal = document.getElementById("offset-val");
const syncPopoverVal = document.getElementById("sync-popover-val");
const immersionBtn = document.getElementById("immersion-btn");
const pipBtn = document.getElementById("pip-btn");
const authPillBtn = document.getElementById("auth-pill-btn");
const authPillAvatar = document.getElementById("auth-pill-avatar");
const authPillInitials = document.getElementById("auth-pill-initials");
const authPillIcon = document.getElementById("auth-pill-icon");
const authPillLabel = document.getElementById("auth-pill-label");
const authSyncDot = document.getElementById("auth-sync-dot");
const cinemaHud = document.getElementById("cinema-hud");
const cinemaFxBtn = document.getElementById("cinema-fx-btn");
const cinemaExitBtn = document.getElementById("cinema-exit-btn");
const cinemaFsBtn = document.getElementById("cinema-fs-btn");
const appShell = document.getElementById("app");
const lyricsTools = document.getElementById("lyrics-tools");

// Playlist & Backup DOM
const tabDiscover = document.getElementById("tab-discover");
const tabPlaylists = document.getElementById("tab-playlists");
const discoverPanel = document.getElementById("discover-panel");
const playlistsPanel = document.getElementById("playlists-panel");
const playlistHome = document.getElementById("playlist-home");
const playlistDetail = document.getElementById("playlist-detail");
const playlistsListEl = document.getElementById("playlists-list");
const newPlaylistBtn = document.getElementById("new-playlist-btn");
const toggleImportBtn = document.getElementById("toggle-import-btn");
const importBox = document.getElementById("import-box");
const importUrlInput = document.getElementById("import-url-input");
const importSubmitBtn = document.getElementById("import-submit-btn");
const importStatus = document.getElementById("import-status");
const plBackBtn = document.getElementById("pl-back-btn");
const plDetailName = document.getElementById("pl-detail-name");
const plDetailCount = document.getElementById("pl-detail-count");
const plPlayAllBtn = document.getElementById("pl-play-all-btn");
const plTracksListEl = document.getElementById("pl-tracks-list");
const exportLibraryBtn = document.getElementById("export-library-btn");
const importLibraryBtn = document.getElementById("import-library-btn");
const importLibraryFile = document.getElementById("import-library-file");

// Modals & Toast DOM
const playlistModal = document.getElementById("playlist-modal");
const modalTrackName = document.getElementById("modal-track-name");
const modalOptions = document.getElementById("modal-playlist-options");
const modalNewPlInput = document.getElementById("modal-new-pl-input");
const modalCreateBtn = document.getElementById("modal-create-btn");
const modalCloseBtn = document.getElementById("modal-close-btn");
const toastEl = document.getElementById("toast");
const toastMsg = document.getElementById("toast-msg");
const toastAction = document.getElementById("toast-action");
const cmdPaletteModal = document.getElementById("cmd-palette-modal");
const cmdPaletteInput = document.getElementById("cmd-palette-input");
const cmdPaletteClose = document.getElementById("cmd-palette-close");
const cmdPaletteList = document.getElementById("cmd-palette-list");

// Auth Modal & History Panel DOM
const tabHistory = document.getElementById("tab-history");
const historySidebarPanel = document.getElementById("history-sidebar-panel");
const historySyncPill = document.getElementById("history-sync-pill");
const historyClearBtn = document.getElementById("history-clear-btn");
const histStatPlays = document.getElementById("hist-stat-plays");
const histStatTime = document.getElementById("hist-stat-time");
const histStatArtist = document.getElementById("hist-stat-artist");
const historySearchInput = document.getElementById("history-search-input");
const historySearchClear = document.getElementById("history-search-clear");
const historyListEl = document.getElementById("history-list");

const authModal = document.getElementById("auth-modal");
const authCloseBtn = document.getElementById("auth-close-btn");
const authGuestView = document.getElementById("auth-guest-view");
const authProfileView = document.getElementById("auth-profile-view");
const authModeTabs = document.getElementById("auth-mode-tabs");
const authGoogleWrap = document.getElementById("auth-google-wrap");
const authGoogleBtn = document.getElementById("auth-google-btn");
const authLanNote = document.getElementById("auth-lan-note");
const authCredentialsForm = document.getElementById("auth-credentials-form");
const authNameGroup = document.getElementById("auth-name-group");
const authNameInput = document.getElementById("auth-name-input");
const authEmailInput = document.getElementById("auth-email-input");
const authPasswordInput = document.getElementById("auth-password-input");
const authSubmitBtn = document.getElementById("auth-submit-btn");
const authPairForm = document.getElementById("auth-pair-form");
const deviceClaimInput = document.getElementById("device-claim-input");
const deviceClaimBtn = document.getElementById("device-claim-btn");
const authErrorMsg = document.getElementById("auth-error-msg");
const profileAvatarImg = document.getElementById("profile-avatar-img");
const profileAvatarInitials = document.getElementById("profile-avatar-initials");
const profileDisplayName = document.getElementById("profile-display-name");
const profileEmail = document.getElementById("profile-email");
const profileProviderBadge = document.getElementById("profile-provider-badge");
const profileSyncStatus = document.getElementById("profile-sync-status");
const profileSyncNowBtn = document.getElementById("profile-sync-now-btn");
const generateDeviceCodeBtn = document.getElementById("generate-device-code-btn");
const deviceCodeBox = document.getElementById("device-code-box");
const deviceCodeValue = document.getElementById("device-code-value");
const deviceCodeTtl = document.getElementById("device-code-ttl");
const profileHistoryBtn = document.getElementById("profile-history-btn");
const authLogoutBtn = document.getElementById("auth-logout-btn");
const authLogoutAllBtn = document.getElementById("auth-logout-all-btn");

const dialogModal = document.getElementById("dialog-modal");
const dialogTitle = document.getElementById("dialog-title");
const dialogMessage = document.getElementById("dialog-message");
const dialogInput = document.getElementById("dialog-input");
const dialogCancelBtn = document.getElementById("dialog-cancel-btn");
const dialogConfirmBtn = document.getElementById("dialog-confirm-btn");
const dialogCloseBtn = document.getElementById("dialog-close-btn");

const audioFxBtn = document.getElementById("audio-fx-btn");
const audioFxModal = document.getElementById("audio-fx-modal");
const audioFxCloseBtn = document.getElementById("audio-fx-close-btn");
const fxTabBar = document.getElementById("fx-tab-bar");
const fxTabBtns = Array.from(document.querySelectorAll("#fx-tab-bar .fx-tab-btn"));
const fxTabPanes = Array.from(document.querySelectorAll(".fx-tab-pane"));
const fxYtNotice = document.getElementById("fx-yt-notice");
const eqPresetsEl = document.getElementById("eq-presets");
const eqCurveSvg = document.getElementById("eq-curve-svg");
const eqBandSliders = Array.from(document.querySelectorAll("#eq-bands input[type='range']"));
const eqNormalizeToggle = document.getElementById("eq-normalize-toggle");
const crossfadePills = document.getElementById("crossfade-pills");
const soundModePills = document.getElementById("sound-mode-pills");
const fxSpeedSlider = document.getElementById("fx-speed-slider");
const fxSpeedVal = document.getElementById("fx-speed-val");
const fxReverbSlider = document.getElementById("fx-reverb-slider");
const fxReverbVal = document.getElementById("fx-reverb-val");
const fxWarmthSlider = document.getElementById("fx-warmth-slider");
const fxWarmthVal = document.getElementById("fx-warmth-val");
const fxPitchLockToggle = document.getElementById("fx-pitchlock-toggle");
const fxCrackleToggle = document.getElementById("fx-crackle-toggle");
const fx8dToggle = document.getElementById("fx-8d-toggle");
const sleepTimerPills = document.getElementById("sleep-timer-pills");
const sleepTimerStatus = document.getElementById("sleep-timer-status");

const ambientCoverLayer = document.getElementById("ambient-cover-layer");
const ambientCoverImg = document.getElementById("ambient-cover-img");
const coverHaloCanvas = document.getElementById("cover-halo-canvas");
const coverHaloCtx = coverHaloCanvas ? coverHaloCanvas.getContext("2d") : null;
const visIntensityPills = document.getElementById("vis-intensity-pills");
const themeSkinPills = document.getElementById("theme-skin-pills");
const lyricsStylePills = document.getElementById("lyrics-style-pills");
const pastelBgPills = document.getElementById("pastel-bg-pills");
const winterSnowPills = document.getElementById("winter-snow-pills");
const snowCanvas = document.getElementById("snow-canvas");
const visBackdropToggle = document.getElementById("vis-backdrop-toggle");
const visSilhouetteToggle = document.getElementById("vis-silhouette-toggle");
const animeSilhouetteLayer = document.getElementById("anime-silhouette-layer");
const visParticlesToggle = document.getElementById("vis-particles-toggle");
const visHaloToggle = document.getElementById("vis-halo-toggle");
const visBeatSyncToggle = document.getElementById("vis-beatsync-toggle");
const beatIntensityRow = document.getElementById("beat-intensity-row");
const beatIntensityPills = document.getElementById("beat-intensity-pills");
const beatTempoRow = document.getElementById("beat-tempo-row");
const beatLed = document.getElementById("beat-led");
const beatBpmVal = document.getElementById("beat-bpm-val");
const beatBpmSource = document.getElementById("beat-bpm-source");
const beatTapBtn = document.getElementById("beat-tap-btn");
const beatAutoBtn = document.getElementById("beat-auto-btn");

const scriptToggleBtn = document.getElementById("script-toggle-btn");
const pasteLrcBtn = document.getElementById("paste-lrc-btn");
const lyricStyleMenuWrap = document.getElementById("lyric-style-menu-wrap");
const lyricStyleBtn = document.getElementById("lyric-style-btn");
const lyricStyleBtnLabel = document.getElementById("lyric-style-btn-label");
const lyricStylePopover = document.getElementById("lyric-style-popover");
const lyricStylePopoverOptions = document.getElementById("lyric-style-popover-options");
const lyricsViewCol = document.getElementById("lyrics-view-col");
const lyricsViewportEl = document.getElementById("lyrics-viewport");
const lyricsFxCanvas = document.getElementById("lyrics-fx-canvas");
const lyricsTerminalBar = document.getElementById("lyrics-terminal-bar");
const lyricsTermPath = document.getElementById("lyrics-term-path");
const lyricsTermSync = document.getElementById("lyrics-term-sync");
const lyricsTermClock = document.getElementById("lyrics-term-clock");
const lyricCardBtn = document.getElementById("lyric-card-btn");
const lyricCardBar = document.getElementById("lyric-card-bar");
const lyricCardCount = document.getElementById("lyric-card-count");
const generateCardBtn = document.getElementById("generate-card-btn");
const cancelCardBtn = document.getElementById("cancel-card-btn");

const lrcModal = document.getElementById("lrc-modal");
const lrcModalInput = document.getElementById("lrc-modal-input");
const lrcCloseBtn = document.getElementById("lrc-close-btn");
const lrcClearBtn = document.getElementById("lrc-clear-btn");
const lrcSaveBtn = document.getElementById("lrc-save-btn");

const cardModal = document.getElementById("card-modal");
const cardCloseBtn = document.getElementById("card-close-btn");
const cardStylePills = document.getElementById("card-style-pills");
const cardPreviewImg = document.getElementById("card-preview-img");
const cardDownloadBtn = document.getElementById("card-download-btn");
const cardShareBtn = document.getElementById("card-share-btn");

// Queue DOM & Context Menu DOM
const tabQueue = document.getElementById("tab-queue");
const tabQueueCount = document.getElementById("tab-queue-count");
const queueSidebarPanel = document.getElementById("queue-sidebar-panel");
const sidebarQueueSub = document.getElementById("sidebar-queue-sub");
const sidebarQueueClearBtn = document.getElementById("sidebar-queue-clear-btn");
const sidebarQueueCurrent = document.getElementById("sidebar-queue-current");
const sidebarQueueUpNextBadge = document.getElementById("sidebar-queue-up-next-badge");
const sidebarQueueList = document.getElementById("sidebar-queue-list");

const queueToggleBtn = document.getElementById("queue-toggle-btn");
const queueBadge = document.getElementById("queue-badge");
const cinemaQueueBtn = document.getElementById("cinema-queue-btn");
const cinemaQueueCount = document.getElementById("cinema-queue-count");

const queueDrawer = document.getElementById("queue-drawer");
const queueBackdrop = document.getElementById("queue-drawer-backdrop");
const queueCloseBtn = document.getElementById("queue-close-btn");
const queueClearBtn = document.getElementById("queue-clear-btn");
const queueCountSub = document.getElementById("queue-count-sub");
const queueCurrentCard = document.getElementById("queue-current-card");
const queueUpNextBadge = document.getElementById("queue-up-next-badge");
const queueUpNextList = document.getElementById("queue-up-next-list");

const contextMenu = document.getElementById("context-menu");

// Mobile Navigation & Mini-Player DOM
const mobileTabPlayer = document.getElementById("mobile-tab-player");
const mobileTabLyrics = document.getElementById("mobile-tab-lyrics");
const mobileTabDiscover = document.getElementById("mobile-tab-discover");
const mobileMiniPlayer = document.getElementById("mobile-mini-player");
const miniAlbumArt = document.getElementById("mini-album-art");
const miniTitle = document.getElementById("mini-title");
const miniArtist = document.getElementById("mini-artist");
const miniPlayBtn = document.getElementById("mini-play-btn");
const miniPlayIcon = document.getElementById("mini-play-icon");
const miniPauseIcon = document.getElementById("mini-pause-icon");
const miniProgressFill = document.getElementById("mini-progress-fill");
const mobileLyricsQuickBtn = document.getElementById("mobile-lyrics-quick-btn");
const lyricsBackBtn = document.getElementById("lyrics-back-btn");
const sidebarCloseBtn = document.getElementById("sidebar-close-btn");
const volMuteBtn = document.getElementById("vol-mute-btn");

// App State
let mobileView = "player";
let discoverTracks = [];
let queue = [];
let unshuffledQueue = null;
let currentIndex = -1;
let currentTrack = null;
let openPlaylistId = null;
let pendingTrackToAdd = null;
let isScrubbing = false;
let currentPalette = null;
let toastTimer = null;

// Playback Preferences
function loadPrefs() {
  const defaults = {
    volume: 0.85,
    eqPreset: "flat",
    eqBands: [0, 0, 0, 0, 0],
    normalize: true,
    crossfadeSec: 0,
    shuffle: false,
    repeatMode: "off",
    autoRadio: true,
    visualIntensity: "balanced",
    themeSkin: "default",
    lyricsStyle: "kinetic",
    pastelBg: "off",
    winterSnow: "off",
    animeSilhouette: null,
    albumBackdrop: true,
    particlesEnabled: true,
    spectrumHalo: true,
    beatSync: true,
    beatIntensity: "balanced",
    soundFx: { ...DEFAULT_SOUND_FX },
  };
  try {
    const parsed = JSON.parse(localStorage.getItem(PREFS_KEY) || "null");
    if (parsed && typeof parsed === "object") {
      return {
        ...defaults,
        ...parsed,
        soundFx: normalizeSoundFx(parsed.soundFx),
      };
    }
  } catch {}
  return defaults;
}

const prefs = loadPrefs();
let previousVolume = prefs.volume || 0.85;
volumeBar.value = String(prefs.volume);

const EXTRA_FONT_STYLESHEET_URL =
  "https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Playfair+Display:ital,wght@0,600;1,600&family=Shippori+Mincho:wght@600;700&family=Syne:wght@600;700;800&family=Zen+Kaku+Gothic+New:wght@500;700&display=swap";
let extraDisplayFontsLoaded = false;

function ensureDynamicDisplayFonts(vibeId = currentVibeId, styleId = prefs.lyricsStyle) {
  if (extraDisplayFontsLoaded || typeof document === "undefined") return;
  const needsExtraVibe = ["hype", "rock", "anime", "romantic"].includes(vibeId);
  const needsExtraStyle = ["constellation", "aerial", "warp", "wave", "collage"].includes(styleId);
  if (!needsExtraVibe && !needsExtraStyle) return;
  extraDisplayFontsLoaded = true;
  if (document.getElementById("aura-extra-fonts")) return;
  const link = document.createElement("link");
  link.id = "aura-extra-fonts";
  link.rel = "stylesheet";
  link.href = EXTRA_FONT_STYLESHEET_URL;
  document.head.appendChild(link);
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {}
  if (typeof scheduleLibrarySync === "function") scheduleLibrarySync();
}

// WebAudio Graph State
let audioCtx = null;
let analyser = null;
let freqData = null;
let masterGain = null;
let compressorNode = null;
let audioFxRack = null;
let eqFilters = [];
const deckNodes = new Map();
let isCrossfading = false;
let crossfadeCleanupTimer = null;
let smoothBass = 0;
let smoothMid = 0;
let currentVibeId = "chill";
let lastBeatState = null;
let silentFftFrames = 0;

// Hi-Fi Playback, Sleep Timer, Prewarm & PiP State
let sleepTimerMode = "off";
let sleepEndMs = 0;
let sleepFadeFactor = 1.0;
let lastSleepUiRefreshMs = 0;
let playRampToken = 0;
let isPausingRamp = false;
const prewarmedIds = new Set();
let activeMoodId = "all";
let pipWin = null;
let lastPiPLyricKey = "";

// Auth, Cloud Sync & Qualified History Logging State
let authUser = null;
let authProviders = { google: false, emailPassword: true, deviceLink: true };
let authMode = "login";
let cloudHistoryItems = [];
let cloudHistoryStats = null;
let librarySyncTimer = null;
let deviceCodeTimer = null;
let historySearchTimer = null;
let isSyncingLibrary = false;
let activePlayLog = {
  videoId: "",
  track: null,
  playedAt: 0,
  listenedSec: 0,
  lastTickMs: 0,
  reported: false,
};

// YouTube IFrame Fallback State
let ytPlayer = null;
let isUsingYTPlayer = false;

// Engines
const scene3D = new VibeScene3D(document.getElementById("bg-canvas"));
const snowOverlay = new WinterSnowOverlay(snowCanvas);
const beatEngine = new BeatEngine();
const lyricsEngine = new LyricsEngine(
  lyricsViewportEl,
  document.getElementById("lyrics-container"),
  (seconds) => seekToSeconds(seconds),
  (selectedLines) => {
    const count = selectedLines.length;
    if (lyricCardCount) {
      lyricCardCount.textContent = count > 0 ? `${count}/4 selected` : "Select 1–4 lines";
    }
    if (generateCardBtn) {
      generateCardBtn.disabled = count === 0;
    }
  }
);
const lyricsFxOverlay = new LyricsFxOverlay(
  lyricsFxCanvas,
  lyricsViewCol,
  lyricsViewportEl,
  lyricsEngine
);

let ytClockTrackId = "";
let ytLastSampleTime = 0;
let ytLastSamplePerfMs = 0;
const metaFetchedWithDur = new Map();

function resetYtClock(timeSec = 0) {
  ytClockTrackId = currentTrack?.videoId || "";
  ytLastSampleTime = Math.max(0, Number(timeSec) || 0);
  ytLastSamplePerfMs = performance.now();
}

function getCurrentPlaybackTime() {
  if (isUsingYTPlayer && ytPlayer && typeof ytPlayer.getCurrentTime === "function") {
    const raw = Number(ytPlayer.getCurrentTime()) || 0;
    const nowMs = performance.now();
    const st = typeof ytPlayer.getPlayerState === "function" ? ytPlayer.getPlayerState() : 0;
    const ytPlayingState = window.YT ? YT.PlayerState.PLAYING : 1;
    const curVid = currentTrack?.videoId || "";
    if (curVid !== ytClockTrackId || st !== ytPlayingState) {
      ytClockTrackId = curVid;
      ytLastSampleTime = raw;
      ytLastSamplePerfMs = nowMs;
      return raw;
    }
    if (Math.abs(raw - ytLastSampleTime) > 0.02) {
      ytLastSampleTime = raw;
      ytLastSamplePerfMs = nowMs;
      return raw;
    }
    const elapsedSec = Math.min(0.45, Math.max(0, (nowMs - ytLastSamplePerfMs) / 1000));
    const rate = typeof ytPlayer.getPlaybackRate === "function"
      ? (Number(ytPlayer.getPlaybackRate()) || 1)
      : getActivePlaybackRate();
    return ytLastSampleTime + elapsedSec * rate;
  }
  return Number.isFinite(activeDeck.currentTime) ? activeDeck.currentTime : 0;
}

function getEffectiveDuration() {
  if (isUsingYTPlayer && ytPlayer && typeof ytPlayer.getDuration === "function") {
    const ytDur = ytPlayer.getDuration();
    if (ytDur > 0) return ytDur;
  }
  if (Number.isFinite(activeDeck.duration) && activeDeck.duration > 0) {
    return activeDeck.duration;
  }
  return currentTrack?.duration || 0;
}

function seekToSeconds(seconds) {
  const target = Math.max(0, Number(seconds) || 0);
  beatEngine.onSeek();
  resetYtClock(target);
  if (isUsingYTPlayer && ytPlayer && typeof ytPlayer.seekTo === "function") {
    ytPlayer.seekTo(target, true);
  } else {
    activeDeck.currentTime = target;
  }
  updateMediaSessionPosition();
}

function setMobileView(view) {
  mobileView = view;
  appShell.setAttribute("data-mobile-view", view);

  mobileTabPlayer?.classList.toggle("active", view === "player");
  mobileTabLyrics?.classList.toggle("active", view === "lyrics");
  mobileTabDiscover?.classList.toggle("active", view === "discover");

  if (view === "player") {
    mobileMiniPlayer?.classList.add("hidden");
  } else if (currentTrack) {
    mobileMiniPlayer?.classList.remove("hidden");
  }

  if (view === "lyrics") {
    lyricsEngine.update(getCurrentPlaybackTime());
    lyricsFxOverlay.resize();
  }
}

// ================= SYNC OFFSET & CUSTOM LRC =================
function loadTrackOffset(videoId) {
  if (!videoId) return 0.0;
  try {
    const saved = localStorage.getItem("aura_sync_offset_" + videoId);
    if (saved !== null) {
      const val = parseFloat(saved);
      if (!isNaN(val)) return Math.round(val * 100) / 100;
    }
  } catch {}
  return 0.0;
}

function saveTrackOffset(videoId, offset) {
  if (!videoId) return;
  try {
    const val = Math.round(offset * 100) / 100;
    if (Math.abs(val) < 0.01) {
      localStorage.removeItem("aura_sync_offset_" + videoId);
    } else {
      localStorage.setItem("aura_sync_offset_" + videoId, String(val));
    }
  } catch {}
  scheduleLibrarySync();
}

function loadCustomLrc(videoId) {
  if (!videoId) return null;
  try {
    return localStorage.getItem("aura_custom_lrc_" + videoId);
  } catch {
    return null;
  }
}

function saveCustomLrc(videoId, rawText) {
  if (!videoId) return;
  try {
    if (!rawText || !rawText.trim()) {
      localStorage.removeItem("aura_custom_lrc_" + videoId);
    } else {
      localStorage.setItem("aura_custom_lrc_" + videoId, rawText);
    }
  } catch {}
  scheduleLibrarySync();
}

function loadTrackBpm(videoId) {
  if (!videoId) return 0;
  try {
    const saved = parseInt(localStorage.getItem("aura_track_bpm_" + videoId) || "", 10);
    if (Number.isFinite(saved) && saved >= 45 && saved <= 220) return saved;
  } catch {}
  return 0;
}

function saveTrackBpm(videoId, bpm) {
  if (!videoId) return;
  try {
    const val = Math.round(Number(bpm) || 0);
    if (val >= 45 && val <= 220) {
      localStorage.setItem("aura_track_bpm_" + videoId, String(val));
    } else {
      localStorage.removeItem("aura_track_bpm_" + videoId);
    }
  } catch {}
  scheduleLibrarySync();
}

function updateSyncUI(offset) {
  const val = Math.round(offset * 100) / 100;
  const text = `${val >= 0 ? "+" : ""}${val.toFixed(2)}s`;
  const isActive = Math.abs(val) > 0.01;
  [offsetVal, syncPopoverVal].forEach((el) => {
    if (!el) return;
    el.textContent = text;
    el.classList.toggle("offset-active", isActive);
  });
}

function applyOffsetDelta(delta) {
  const newOffset = lyricsEngine.setOffset(delta);
  updateSyncUI(newOffset);
  if (currentTrack?.videoId) {
    saveTrackOffset(currentTrack.videoId, newOffset);
    showToast(`Sync offset: ${newOffset >= 0 ? "+" : ""}${newOffset.toFixed(2)}s (saved)`);
  }
}

function resetOffset() {
  lyricsEngine.resetOffset();
  updateSyncUI(0.0);
  if (currentTrack?.videoId) {
    saveTrackOffset(currentTrack.videoId, 0.0);
    showToast("Sync offset reset to 0.00s");
  }
}

let lyricsScriptMode = (() => {
  try {
    const saved = localStorage.getItem(SCRIPT_MODE_KEY);
    return ["original", "roman", "dual"].includes(saved) ? saved : "original";
  } catch {
    return "original";
  }
})();

function saveScriptMode(mode) {
  lyricsScriptMode = mode;
  try {
    localStorage.setItem(SCRIPT_MODE_KEY, mode);
  } catch {}
  scheduleLibrarySync();
}

function updateScriptToggleUI(scriptInfo, mode) {
  if (!scriptToggleBtn) return;
  if (!scriptInfo?.hasIndic) {
    scriptToggleBtn.classList.add("hidden");
    scriptToggleBtn.classList.remove("active");
    return;
  }
  scriptToggleBtn.classList.remove("hidden");
  const langLabel = scriptInfo.label || "Indic";
  if (mode === "roman") {
    scriptToggleBtn.textContent = "Hinglish ✓";
    scriptToggleBtn.classList.add("active");
    scriptToggleBtn.title = `${langLabel} transliterated to Hinglish — click for Dual-Script`;
  } else if (mode === "dual") {
    scriptToggleBtn.textContent = "Dual Script";
    scriptToggleBtn.classList.add("active");
    scriptToggleBtn.title = `Dual-Script (${langLabel} + Hinglish) — click for Original`;
  } else {
    scriptToggleBtn.textContent = "Hinglish";
    scriptToggleBtn.classList.remove("active");
    scriptToggleBtn.title = `${langLabel} detected — click to transliterate to Hinglish`;
  }
}

// ================= YOUTUBE IFRAME FALLBACK =================
function initYouTubePlayer() {
  if (ytPlayer || typeof YT === "undefined" || !YT.Player) return;
  try {
    ytPlayer = new YT.Player("yt-player-box", {
      height: "200",
      width: "200",
      playerVars: {
        autoplay: 0,
        controls: 0,
        disablekb: 1,
        fs: 0,
        rel: 0,
        playsinline: 1,
        enablejsapi: 1,
        origin: window.location.origin,
      },
      events: {
        onReady: () => {
          console.log("YouTube Player API Ready");
        },
        onStateChange: (event) => {
          if (!isUsingYTPlayer) return;
          if (event.data === YT.PlayerState.PLAYING) {
            try {
              if (typeof ytPlayer.setPlaybackRate === "function") {
                const avail = typeof ytPlayer.getAvailablePlaybackRates === "function"
                  ? ytPlayer.getAvailablePlaybackRates()
                  : undefined;
                ytPlayer.setPlaybackRate(mapYoutubeRate(prefs.soundFx?.speed, avail));
              }
            } catch {}
            setPlayingVisualState(true);
            if (syncBadge.textContent === "SYNCING..." || syncBadge.textContent === "STREAM ERROR") {
              syncBadge.textContent = "PLAYING";
            }
            if (typeof ytPlayer.getDuration === "function") {
              const ytDur = ytPlayer.getDuration();
              if (ytDur > 0) maybeRefreshMetadataWithDuration(currentTrack, ytDur);
            }
            onPlaybackStateChanged(true);
          } else if (event.data === YT.PlayerState.PAUSED) {
            setPlayingVisualState(false);
            onPlaybackStateChanged(false);
          } else if (event.data === YT.PlayerState.ENDED) {
            handleTrackEnded();
          }
        },
        onError: (err) => {
          console.warn("YT Embed error:", err);
          syncBadge.textContent = "PLAYBACK ERROR";
          showToast("Track unavailable. Skipping to next...");
          setTimeout(() => {
            advanceToNextTrack(true);
          }, 1500);
        },
      },
    });
  } catch (err) {
    console.warn("Error creating YT.Player:", err);
  }
}

window.onYouTubeIframeAPIReady = initYouTubePlayer;
if (typeof window !== "undefined" && window.YT && window.YT.Player) {
  initYouTubePlayer();
}

function stopHtml5Decks() {
  clearTimeout(crossfadeCleanupTimer);
  isCrossfading = false;
  [audioA, audioB].forEach((el) => {
    try {
      el.pause();
      el.removeAttribute("src");
      el.load();
    } catch {}
  });
}

function playViaYouTubeEmbed(videoId) {
  isUsingYTPlayer = true;
  stopHtml5Decks();
  fxYtNotice?.classList.remove("hidden");

  const vol = Math.round(parseFloat(volumeBar.value) * 100);

  const tryPlay = (attempts = 0) => {
    if (!isUsingYTPlayer || currentTrack?.videoId !== videoId) return;
    if (ytPlayer && typeof ytPlayer.loadVideoById === "function") {
      try {
        if (typeof ytPlayer.setVolume === "function") ytPlayer.setVolume(vol);
        ytPlayer.loadVideoById(videoId);
        ytPlayer.playVideo();
        setPlayingVisualState(true);
        if (syncBadge.textContent === "STREAM ERROR" || syncBadge.textContent === "SYNCING...") {
          syncBadge.textContent = "PLAYING";
        }
        return;
      } catch (err) {
        console.warn("YT play exception:", err);
      }
    }

    if (attempts < 20) {
      if (!ytPlayer && window.YT && window.YT.Player) {
        initYouTubePlayer();
      }
      setTimeout(() => tryPlay(attempts + 1), 250);
    }
  };

  tryPlay();
}

function setPlayingVisualState(isPlaying) {
  playIcon.classList.toggle("hidden", isPlaying);
  pauseIcon.classList.toggle("hidden", !isPlaying);
  miniPlayIcon?.classList.toggle("hidden", isPlaying);
  miniPauseIcon?.classList.toggle("hidden", !isPlaying);
  artContainer.classList.toggle("playing", isPlaying);
  document.body.setAttribute("data-playing", String(Boolean(isPlaying)));
  audioFxRack?.setPlaying(Boolean(isPlaying && !isUsingYTPlayer));
  updateMediaSessionState(isPlaying);
  renderQueue();
  syncPiPWindow();
}

// ================= GLASSMORPHIC DIALOG MODAL =================
let activeDialogResolve = null;

function openDialog({ title, message = "", mode = "confirm", placeholder = "", defaultValue = "", confirmLabel = "Confirm", danger = false }) {
  return new Promise((resolve) => {
    activeDialogResolve = resolve;
    dialogTitle.textContent = title;
    dialogMessage.textContent = message;
    dialogMessage.style.whiteSpace = mode === "alert" ? "pre-line" : "";
    dialogMessage.classList.toggle("hidden", !message);

    dialogCancelBtn?.classList.toggle("hidden", mode === "alert");

    if (mode === "prompt") {
      dialogInput.classList.remove("hidden");
      dialogInput.placeholder = placeholder;
      dialogInput.value = defaultValue;
    } else {
      dialogInput.classList.add("hidden");
      dialogInput.value = "";
    }

    dialogConfirmBtn.textContent = confirmLabel;
    dialogConfirmBtn.className = `dialog-btn ${danger ? "danger" : "primary"}`;
    dialogModal.classList.remove("hidden");
    if (mode === "prompt") {
      setTimeout(() => dialogInput.focus(), 20);
    }
  });
}

function closeDialog(result) {
  dialogModal.classList.add("hidden");
  const resolve = activeDialogResolve;
  activeDialogResolve = null;
  if (resolve) resolve(result);
}

dialogCancelBtn?.addEventListener("click", () => closeDialog(null));
dialogCloseBtn?.addEventListener("click", () => closeDialog(null));
dialogModal?.addEventListener("click", (e) => {
  if (e.target === dialogModal) closeDialog(null);
});
dialogConfirmBtn?.addEventListener("click", () => {
  const val = dialogInput.classList.contains("hidden") ? true : dialogInput.value;
  closeDialog(val);
});
dialogInput?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    closeDialog(dialogInput.value);
  }
});

// ================= PLAYLIST STORAGE & BACKUP =================
function loadPlaylists() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (Array.isArray(raw) && raw.length) return raw;
  } catch {}
  return [{ id: "favorites", name: "Favorites", tracks: [] }];
}

let playlists = loadPlaylists();

function savePlaylists() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(playlists));
  scheduleLibrarySync();
}

function loadHistory() {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || "null");
    if (raw && typeof raw === "object" && raw.plays) return raw;
  } catch {}
  return { plays: [], artistCounts: {} };
}

let listenHistory = loadHistory();

function saveHistory() {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(listenHistory));
}

function recordPlay(track) {
  if (!track || !track.videoId) return;
  listenHistory = recordPlayEntry(listenHistory, track, Date.now());
  saveHistory();
  renderRecentShelf();
  if (!historySidebarPanel?.classList.contains("hidden")) {
    renderHistoryView();
  }
}

function getTopArtists(n = 5) {
  const entries = Object.entries(listenHistory.artistCounts || {});
  entries.sort((a, b) => b[1] - a[1]);
  return entries.slice(0, n).map(([name]) => name);
}

function getRecentVideoIds(n = 5) {
  return (listenHistory.plays || []).slice(0, n).map((p) => p.videoId);
}

function hasListeningHistory() {
  return (listenHistory.plays || []).length >= 2;
}

function getPlaylist(id) {
  return playlists.find((p) => p.id === id);
}

function showToast(msg, options = {}) {
  const { actionLabel = "", onAction = null, durationMs = null } = options;
  if (toastMsg) toastMsg.textContent = msg;
  else toastEl.textContent = msg;

  if (toastAction) {
    if (actionLabel && typeof onAction === "function") {
      toastAction.textContent = actionLabel;
      toastAction.classList.remove("hidden");
      toastAction.onclick = () => {
        clearTimeout(toastTimer);
        toastEl.classList.add("hidden");
        onAction();
      };
    } else {
      toastAction.classList.add("hidden");
      toastAction.onclick = null;
    }
  }

  toastEl.classList.remove("hidden");
  clearTimeout(toastTimer);
  const timeout = durationMs || (actionLabel ? 4500 : 2400);
  toastTimer = setTimeout(() => toastEl.classList.add("hidden"), timeout);
}

function exportLibraryBackup() {
  const syncOffsets = {};
  const customLyrics = {};
  const trackBpms = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith("aura_sync_offset_")) {
      syncOffsets[k.slice("aura_sync_offset_".length)] = localStorage.getItem(k);
    } else if (k?.startsWith("aura_custom_lrc_")) {
      customLyrics[k.slice("aura_custom_lrc_".length)] = localStorage.getItem(k);
    } else if (k?.startsWith("aura_track_bpm_")) {
      trackBpms[k.slice("aura_track_bpm_".length)] = localStorage.getItem(k);
    }
  }

  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    playlists,
    listenHistory,
    prefs,
    syncOffsets,
    customLyrics,
    trackBpms,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `aura-music-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Library backup exported");
}

function importLibraryBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result || "{}"));
      if (!Array.isArray(data.playlists)) {
        throw new Error("Invalid backup file");
      }
      const hasFav = data.playlists.some((p) => p && p.id === "favorites");
      playlists = hasFav ? data.playlists : [{ id: "favorites", name: "Favorites", tracks: [] }, ...data.playlists];
      savePlaylists();

      if (data.listenHistory && Array.isArray(data.listenHistory.plays)) {
        listenHistory = data.listenHistory;
        saveHistory();
      }
      if (data.syncOffsets && typeof data.syncOffsets === "object") {
        Object.entries(data.syncOffsets).forEach(([vid, val]) => {
          localStorage.setItem("aura_sync_offset_" + vid, String(val));
        });
      }
      if (data.customLyrics && typeof data.customLyrics === "object") {
        Object.entries(data.customLyrics).forEach(([vid, val]) => {
          localStorage.setItem("aura_custom_lrc_" + vid, String(val));
        });
      }
      if (data.trackBpms && typeof data.trackBpms === "object") {
        Object.entries(data.trackBpms).forEach(([vid, val]) => {
          localStorage.setItem("aura_track_bpm_" + vid, String(val));
        });
      }
      renderPlaylistsHome();
      updateFavoriteButton();
      showToast(`Restored ${playlists.length} playlists`);
    } catch {
      showToast("Could not read backup JSON");
    }
  };
  reader.readAsText(file);
}

exportLibraryBtn?.addEventListener("click", exportLibraryBackup);
importLibraryBtn?.addEventListener("click", () => importLibraryFile?.click());
importLibraryFile?.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (file) importLibraryBackup(file);
  e.target.value = "";
});

// ================= PLAY QUEUE, SHUFFLE, REPEAT & AUTO-RADIO =================
let playNextCount = 0;
let isTransitioningTrack = false;
let isFetchingRadio = false;
let activeContextTrack = null;
let activeContextOptions = null;

function updateTransportModeUI() {
  shuffleBtn?.classList.toggle("active", prefs.shuffle);
  shuffleBtn?.setAttribute("aria-pressed", String(prefs.shuffle));

  repeatBtn?.classList.toggle("active", prefs.repeatMode !== "off");
  repeatOneBadge?.classList.toggle("hidden", prefs.repeatMode !== "one");
  if (repeatBtn) {
    const labelMap = { off: "Repeat: Off (R)", all: "Repeat: Queue (R)", one: "Repeat: Track (R)" };
    repeatBtn.title = labelMap[prefs.repeatMode] || labelMap.off;
  }

  autoRadioBtn?.classList.toggle("active", prefs.autoRadio);
  autoRadioBtn?.setAttribute("aria-pressed", String(prefs.autoRadio));
}

function toggleShuffle() {
  prefs.shuffle = !prefs.shuffle;
  if (prefs.shuffle) {
    unshuffledQueue = [...queue];
    const shuffled = buildShuffledQueue(queue, currentIndex);
    queue = shuffled.queue;
    currentIndex = shuffled.currentIndex;
    showToast("Shuffle enabled");
  } else {
    if (Array.isArray(unshuffledQueue) && unshuffledQueue.length) {
      const currentVid = currentTrack?.videoId;
      queue = [...unshuffledQueue];
      if (currentVid) {
        const restoredIdx = queue.findIndex((t) => t.videoId === currentVid);
        if (restoredIdx >= 0) currentIndex = restoredIdx;
      }
    }
    unshuffledQueue = null;
    showToast("Shuffle disabled");
  }
  savePrefs();
  saveQueueState();
  updateTransportModeUI();
  renderQueue();
}

function cycleRepeatMode() {
  const order = ["off", "all", "one"];
  const nextIdx = (order.indexOf(prefs.repeatMode) + 1) % order.length;
  prefs.repeatMode = order[nextIdx];
  savePrefs();
  updateTransportModeUI();
  const labels = { off: "Repeat Off", all: "Repeat Queue", one: "Repeat Current Track" };
  showToast(labels[prefs.repeatMode]);
}

function toggleAutoRadio() {
  prefs.autoRadio = !prefs.autoRadio;
  savePrefs();
  updateTransportModeUI();
  showToast(prefs.autoRadio ? "Endless Radio enabled" : "Endless Radio disabled");
}

function saveQueueState() {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    localStorage.setItem(QUEUE_IDX_KEY, String(currentIndex));
  } catch {}
}

function loadQueueState() {
  try {
    const rawQueue = JSON.parse(localStorage.getItem(QUEUE_KEY) || "null");
    const rawIdx = parseInt(localStorage.getItem(QUEUE_IDX_KEY) || "-1", 10);
    if (Array.isArray(rawQueue) && rawQueue.length > 0) {
      queue = rawQueue;
      currentIndex = rawIdx >= 0 && rawIdx < rawQueue.length ? rawIdx : 0;
      currentTrack = queue[currentIndex] || null;
      if (currentTrack) {
        updateTrackDisplay(currentTrack);
        updateFavoriteButton();
      }
      return true;
    }
  } catch {}
  return false;
}

function attachThumbFallback(imgEl, videoId) {
  if (!imgEl || !videoId) return;
  const fallback = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  imgEl.addEventListener("error", () => {
    if (imgEl.src !== fallback) imgEl.src = fallback;
  }, { once: true });
}

function updateTrackDisplay(track) {
  if (!track) return;
  trackTitleEl.textContent = track.title;
  trackArtistEl.textContent = track.artist;
  const fallback = `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`;
  const nextSrc = track.thumbnail || fallback;
  if (albumArt.getAttribute("src") !== nextSrc) {
    albumArt.classList.add("art-switching");
    albumArt.onload = () => albumArt.classList.remove("art-switching");
    albumArt.onerror = () => {
      if (albumArt.src !== fallback) albumArt.src = fallback;
      albumArt.classList.remove("art-switching");
    };
    albumArt.src = nextSrc;
    if (albumArt.complete) albumArt.classList.remove("art-switching");
  }
  albumArt.classList.remove("hidden");
  artPlaceholder.classList.add("hidden");
  document.body.setAttribute("data-has-track", "true");
  if (ambientCoverImg) {
    ambientCoverImg.classList.remove("loaded");
    ambientCoverImg.onload = () => ambientCoverImg.classList.add("loaded");
    ambientCoverImg.onerror = () => {
      if (ambientCoverImg.src !== fallback) ambientCoverImg.src = fallback;
    };
    ambientCoverImg.src = nextSrc;
    ambientCoverLayer?.classList.toggle("visible", Boolean(prefs.albumBackdrop));
  }
  if (miniTitle) miniTitle.textContent = track.title;
  if (miniArtist) miniArtist.textContent = track.artist;
  if (miniAlbumArt) {
    attachThumbFallback(miniAlbumArt, track.videoId);
    miniAlbumArt.src = nextSrc;
  }
}

function getNextTrackIndex() {
  if (prefs.repeatMode === "one" && currentIndex >= 0) return currentIndex;
  if (currentIndex + 1 < queue.length) return currentIndex + 1;
  if (prefs.repeatMode === "all" && queue.length > 0) return 0;
  return null;
}

async function fetchAutoRadioNext() {
  if (isFetchingRadio || !currentTrack) return false;
  isFetchingRadio = true;
  try {
    syncBadge.textContent = "RADIO...";
    const res = await fetch("/api/recommendations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        seedVideoIds: [currentTrack.videoId, ...getRecentVideoIds(4)].slice(0, 5),
        topArtists: getTopArtists(5),
        excludeIds: queue.map((t) => t.videoId),
      }),
    });
    const data = await res.json();
    const fresh = (data.results || []).filter(
      (t) => t?.videoId && !queue.some((q) => q.videoId === t.videoId)
    );
    if (fresh.length) {
      queue.push(...fresh.slice(0, 10));
      saveQueueState();
      renderQueue();
      showToast(`Radio queued ${Math.min(10, fresh.length)} similar tracks`);
      return true;
    }
  } catch (err) {
    console.warn("Auto-radio fetch failed:", err);
  } finally {
    isFetchingRadio = false;
  }
  return false;
}

async function advanceToNextTrack(fromError = false) {
  const nextIdx = getNextTrackIndex();
  if (nextIdx !== null) {
    if (nextIdx === currentIndex && !fromError) {
      seekToSeconds(0);
      if (isUsingYTPlayer && ytPlayer?.playVideo) ytPlayer.playVideo();
      else activeDeck.play().catch(() => {});
      return;
    }
    if (nextIdx !== currentIndex) {
      playTrack(nextIdx);
      return;
    }
  }

  if (!fromError && prefs.autoRadio && currentTrack) {
    const added = await fetchAutoRadioNext();
    if (added && currentIndex + 1 < queue.length) {
      playTrack(currentIndex + 1);
      return;
    }
  }

  setPlayingVisualState(false);
  syncBadge.textContent = "IDLE";
}

function handleTrackEnded() {
  if (isTransitioningTrack || isCrossfading) return;
  isTransitioningTrack = true;
  setTimeout(() => { isTransitioningTrack = false; }, 800);

  flushActivePlayLog(true);
  onPlaybackStateChanged(false);
  if (sleepTimerMode === "eot") {
    setSleepTimer("off", false);
    setPlayingVisualState(false);
    syncBadge.textContent = "SLEEP";
    showToast("Sleep timer paused at track end");
    return;
  }
  advanceToNextTrack(false);
}

function addToQueue(track) {
  if (!track || !track.videoId) return;
  queue.push({ ...track });
  saveQueueState();
  renderQueue();
  updateQueueBadges();
  showToast("Added to queue");
}

function addTracksToQueue(tracks) {
  const valid = (tracks || []).filter((t) => t && t.videoId);
  if (!valid.length) return;
  valid.forEach((t) => queue.push({ ...t }));
  saveQueueState();
  renderQueue();
  updateQueueBadges();
  showToast(`Added ${valid.length} ${valid.length === 1 ? "track" : "tracks"} to queue`);
}

function playNext(track) {
  if (!track || !track.videoId) return;
  if (currentIndex < 0 || queue.length === 0) {
    queue.splice(playNextCount, 0, { ...track });
  } else {
    queue.splice(currentIndex + 1 + playNextCount, 0, { ...track });
  }
  playNextCount++;
  saveQueueState();
  renderQueue();
  updateQueueBadges();
  showToast("Will play next");
}

function removeFromQueue(uIdx) {
  const actualIdx = currentIndex + 1 + uIdx;
  if (actualIdx >= 0 && actualIdx < queue.length) {
    const prevPlayNext = playNextCount;
    const [removed] = queue.splice(actualIdx, 1);
    if (playNextCount > 0 && uIdx < playNextCount) {
      playNextCount = Math.max(0, playNextCount - 1);
    }
    saveQueueState();
    renderQueue();
    updateQueueBadges();
    showToast("Removed from queue", {
      actionLabel: "Undo",
      onAction: () => {
        queue.splice(Math.min(actualIdx, queue.length), 0, removed);
        playNextCount = prevPlayNext;
        saveQueueState();
        renderQueue();
        updateQueueBadges();
        showToast("Restored to queue");
      },
    });
  }
}

function clearQueue() {
  const upcomingCount = Math.max(0, queue.length - (currentIndex + 1));
  if (upcomingCount === 0 && !currentTrack) return;

  const snapshot = {
    queue: [...queue],
    currentIndex,
    playNextCount,
    unshuffledQueue: unshuffledQueue ? [...unshuffledQueue] : null,
  };

  if (currentIndex >= 0 && currentIndex < queue.length) {
    queue = [queue[currentIndex]];
    currentIndex = 0;
  } else {
    queue = [];
    currentIndex = -1;
  }
  playNextCount = 0;
  unshuffledQueue = null;
  saveQueueState();
  renderQueue();
  updateQueueBadges();

  if (upcomingCount > 0) {
    showToast("Queue cleared", {
      actionLabel: "Undo",
      onAction: () => {
        queue = snapshot.queue;
        currentIndex = snapshot.currentIndex;
        playNextCount = snapshot.playNextCount;
        unshuffledQueue = snapshot.unshuffledQueue;
        saveQueueState();
        renderQueue();
        updateQueueBadges();
        showToast("Queue restored");
      },
    });
  } else {
    showToast("Queue cleared");
  }
}

function reorderQueue(fromIdx, toIdx) {
  const actualFrom = currentIndex + 1 + fromIdx;
  const actualTo = currentIndex + 1 + toIdx;
  if (actualFrom >= 0 && actualFrom < queue.length && actualTo >= 0 && actualTo < queue.length) {
    const [moved] = queue.splice(actualFrom, 1);
    queue.splice(actualTo, 0, moved);
    saveQueueState();
    renderQueue();
    updateQueueBadges();
  }
}

function updateQueueBadges() {
  const upcomingCount = Math.max(0, queue.length - (currentIndex + 1));
  const subText = `${upcomingCount} ${upcomingCount === 1 ? "track" : "tracks"} upcoming`;

  if (queueCountSub) queueCountSub.textContent = subText;
  if (sidebarQueueSub) sidebarQueueSub.textContent = subText;
  if (queueUpNextBadge) queueUpNextBadge.textContent = `${upcomingCount} ${upcomingCount === 1 ? "track" : "tracks"}`;
  if (sidebarQueueUpNextBadge) sidebarQueueUpNextBadge.textContent = `${upcomingCount} ${upcomingCount === 1 ? "track" : "tracks"}`;

  if (queueBadge) {
    queueBadge.textContent = String(upcomingCount);
    queueBadge.classList.toggle("hidden", upcomingCount === 0);
  }
  if (cinemaQueueCount) cinemaQueueCount.textContent = String(upcomingCount);
  if (tabQueueCount) {
    tabQueueCount.textContent = String(upcomingCount);
    tabQueueCount.classList.toggle("hidden", upcomingCount === 0);
  }
}

function renderQueue() {
  const upcomingTracks = queue.slice(currentIndex + 1);
  const upcomingCount = upcomingTracks.length;
  updateQueueBadges();

  const renderCurrentCard = (targetEl) => {
    if (!targetEl) return;
    targetEl.innerHTML = "";
    targetEl.classList.toggle("playing", Boolean(currentTrack && artContainer.classList.contains("playing")));
    if (!currentTrack) {
      targetEl.innerHTML = `<div class="queue-empty-now">No track currently playing</div>`;
      return;
    }
    targetEl.innerHTML = `
      <div class="queue-current-thumb-wrap">
        <img src="${escapeHtml(currentTrack.thumbnail)}" referrerpolicy="no-referrer" alt="" />
        <div class="queue-current-eq"><span></span><span></span><span></span></div>
      </div>
      <div class="queue-current-info">
        <div class="queue-current-title">${escapeHtml(currentTrack.title)}</div>
        <div class="queue-current-artist">${escapeHtml(currentTrack.artist)}</div>
      </div>
      <span class="queue-current-dur">${escapeHtml(currentTrack.durationText || formatTime(currentTrack.duration))}</span>
    `;
    attachThumbFallback(targetEl.querySelector("img"), currentTrack.videoId);
  };

  renderCurrentCard(queueCurrentCard);
  renderCurrentCard(sidebarQueueCurrent);

  const renderUpcomingList = (containerEl) => {
    if (!containerEl) return;
    containerEl.innerHTML = "";

    if (upcomingCount === 0) {
      containerEl.innerHTML = `
        <div class="queue-empty-state">
          <svg viewBox="0 0 24 24" class="icon"><path fill="currentColor" d="M15 6H3v2h12V6zm0 4H3v2h12v-2zM3 16h8v-2H3v2zM17 6v8.18c-.31-.11-.65-.18-1-.18-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3V8h3V6h-5z"/></svg>
          <p>Your queue is empty</p>
          <span>Use "Play Next" or "Add to Queue" on any song to queue it up.</span>
        </div>
      `;
      return;
    }

    upcomingTracks.forEach((t, uIdx) => {
      const item = document.createElement("div");
      item.className = "queue-item";
      item.setAttribute("draggable", "true");
      item.dataset.index = String(uIdx);

      item.innerHTML = `
        <div class="queue-drag-handle" title="Drag to reorder">
          <svg viewBox="0 0 24 24"><path fill="currentColor" d="M9 18c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0-6c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0-6c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm6 12c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0-6c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0-6c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2z"/></svg>
        </div>
        <span class="queue-item-num">${uIdx + 1}</span>
        <img class="queue-item-thumb" src="${escapeHtml(t.thumbnail)}" referrerpolicy="no-referrer" alt="" />
        <div class="queue-item-info">
          <div class="queue-item-title">${escapeHtml(t.title)}</div>
          <div class="queue-item-artist">${escapeHtml(t.artist)}</div>
        </div>
        <span class="queue-item-dur">${escapeHtml(t.durationText || formatTime(t.duration))}</span>
        <div class="queue-move-btns">
          <button class="queue-move-btn queue-move-up" title="Move up" aria-label="Move up" ${uIdx === 0 ? "disabled" : ""}>&#9650;</button>
          <button class="queue-move-btn queue-move-down" title="Move down" aria-label="Move down" ${uIdx === upcomingCount - 1 ? "disabled" : ""}>&#9660;</button>
        </div>
        <button class="queue-item-remove" title="Remove from queue" aria-label="Remove from queue">&times;</button>
      `;

      attachThumbFallback(item.querySelector(".queue-item-thumb"), t.videoId);

      item.addEventListener("click", (e) => {
        if (e.target.closest(".queue-item-remove") || e.target.closest(".queue-drag-handle") || e.target.closest(".queue-move-btn")) return;
        playTrack(currentIndex + 1 + uIdx);
      });

      item.querySelector(".queue-move-up")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (uIdx > 0) reorderQueue(uIdx, uIdx - 1);
      });

      item.querySelector(".queue-move-down")?.addEventListener("click", (e) => {
        e.stopPropagation();
        if (uIdx < upcomingCount - 1) reorderQueue(uIdx, uIdx + 1);
      });

      item.querySelector(".queue-item-remove").addEventListener("click", (e) => {
        e.stopPropagation();
        removeFromQueue(uIdx);
      });

      item.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        openContextMenu(e.clientX, e.clientY, t, { queueIndex: uIdx });
      });

      item.addEventListener("dragstart", (e) => {
        item.classList.add("dragging");
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(uIdx));
      });
      item.addEventListener("dragover", (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        item.classList.add("drag-over");
      });
      item.addEventListener("dragleave", () => item.classList.remove("drag-over"));
      item.addEventListener("drop", (e) => {
        e.preventDefault();
        item.classList.remove("drag-over");
        const fromIdx = parseInt(e.dataTransfer.getData("text/plain"), 10);
        if (!isNaN(fromIdx) && fromIdx !== uIdx) reorderQueue(fromIdx, uIdx);
      });
      item.addEventListener("dragend", () => {
        item.classList.remove("dragging");
        containerEl.querySelectorAll(".queue-item").forEach((el) => el.classList.remove("drag-over"));
      });

      containerEl.appendChild(item);
    });
  };

  renderUpcomingList(queueUpNextList);
  renderUpcomingList(sidebarQueueList);
}

function toggleQueueDrawer(show) {
  if (!queueDrawer) return;
  const isCurrentlyOpen = !queueDrawer.classList.contains("hidden");
  const targetOpen = typeof show === "boolean" ? show : !isCurrentlyOpen;

  if (targetOpen) {
    renderQueue();
    queueDrawer.classList.remove("hidden");
    queueBackdrop?.classList.remove("hidden");
    queueToggleBtn?.classList.add("active");
    if (isCinemaMode) resetCinemaInactivity();
  } else {
    queueDrawer.classList.add("hidden");
    queueBackdrop?.classList.add("hidden");
    queueToggleBtn?.classList.remove("active");
  }
}

function openContextMenu(x, y, track, options = {}) {
  if (!contextMenu || !track) return;
  activeContextTrack = track;
  activeContextOptions = options;

  const removeBtn = contextMenu.querySelector('[data-action="remove-item"]');
  const removeText = document.getElementById("context-remove-text");

  if (options.removable && options.playlistId) {
    removeBtn?.classList.remove("hidden");
    if (removeText) removeText.textContent = "Remove from Playlist";
  } else if (options.queueIndex !== undefined) {
    removeBtn?.classList.remove("hidden");
    if (removeText) removeText.textContent = "Remove from Queue";
  } else {
    removeBtn?.classList.add("hidden");
  }

  contextMenu.classList.remove("hidden");
  const menuWidth = contextMenu.offsetWidth || 195;
  const menuHeight = contextMenu.offsetHeight || 190;
  contextMenu.style.left = `${Math.max(10, Math.min(x, window.innerWidth - menuWidth - 12))}px`;
  contextMenu.style.top = `${Math.max(10, Math.min(y, window.innerHeight - menuHeight - 12))}px`;
}

function closeContextMenu() {
  if (!contextMenu) return;
  contextMenu.classList.add("hidden");
  activeContextTrack = null;
  activeContextOptions = null;
}

function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

function formatTime(sec) {
  if (!sec || !Number.isFinite(sec)) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

function updateFavoriteButton() {
  const fav = getPlaylist("favorites");
  const isLiked = Boolean(currentTrack && fav?.tracks.some((t) => t.videoId === currentTrack.videoId));
  favBtn.classList.toggle("liked", isLiked);
}

function highlightPlayingRows() {
  document.querySelectorAll(".track-item[data-vid]").forEach((el) => {
    el.classList.toggle("active", Boolean(currentTrack && el.dataset.vid === currentTrack.videoId));
  });
}

function getActivePlaybackRate() {
  const fx = normalizeSoundFx(prefs.soundFx);
  if (isUsingYTPlayer) return mapYoutubeRate(fx.speed);
  return fx.speed;
}

function applySoundFxSettings() {
  const fx = normalizeSoundFx(prefs.soundFx);
  prefs.soundFx = fx;
  [audioA, audioB].forEach((deck) => applyDeckSpeedAndPitch(deck, fx.speed, fx.pitchLock));

  if (isUsingYTPlayer && ytPlayer && typeof ytPlayer.setPlaybackRate === "function") {
    try {
      const avail = typeof ytPlayer.getAvailablePlaybackRates === "function"
        ? ytPlayer.getAvailablePlaybackRates()
        : undefined;
      ytPlayer.setPlaybackRate(mapYoutubeRate(fx.speed, avail));
    } catch {}
  }

  const isDirectPlaying = !isUsingYTPlayer && Boolean(activeDeck && !activeDeck.paused && !activeDeck.ended);
  audioFxRack?.applySettings(fx, isDirectPlaying);
  updateMediaSessionPosition(true);
}

// ================= WEB AUDIO: 5-BAND EQ, SOUND MODES, COMPRESSOR & CROSSFADE =================
function applyAudioFxSettings() {
  eqFilters.forEach((filter, idx) => {
    filter.gain.value = Number(prefs.eqBands?.[idx] ?? 0);
  });

  if (compressorNode) {
    if (prefs.normalize) {
      compressorNode.threshold.value = -18;
      compressorNode.knee.value = 18;
      compressorNode.ratio.value = 4;
      compressorNode.attack.value = 0.004;
      compressorNode.release.value = 0.25;
    } else {
      compressorNode.threshold.value = 0;
      compressorNode.ratio.value = 1;
    }
  }

  if (masterGain) {
    masterGain.gain.value = getEffectiveVolumeGain();
  }

  applySoundFxSettings();
}

function getEffectiveVolumeGain() {
  const base = Math.max(0, Math.min(1, parseFloat(volumeBar.value || "0") || 0));
  return base * sleepFadeFactor;
}

function applyVolumeOutput() {
  const val = getEffectiveVolumeGain();
  if (masterGain && audioCtx && !isPausingRamp) {
    masterGain.gain.setTargetAtTime(val, audioCtx.currentTime, 0.015);
  } else if (!isUsingYTPlayer && !audioCtx) {
    activeDeck.volume = val;
  }
  if (isUsingYTPlayer && ytPlayer && typeof ytPlayer.setVolume === "function") {
    try { ytPlayer.setVolume(Math.round(val * 100)); } catch {}
  }
}

function updateVolumeIcon(vol) {
  if (!volMuteBtn) return;
  const v = Number(vol) || 0;
  let path = "M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z";
  if (v <= 0.005) {
    path = "M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z";
  } else if (v <= 0.45) {
    path = "M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02z";
  }
  volMuteBtn.innerHTML = `<svg viewBox="0 0 24 24" class="vol-icon"><path fill="currentColor" d="${path}"/></svg>`;
}

function adjustVolumeBy(delta) {
  const cur = parseFloat(volumeBar.value || "0") || 0;
  const next = Math.round(Math.min(1, Math.max(0, cur + delta)) * 100) / 100;
  volumeBar.value = String(next);
  syncRangeFill(volumeBar);
  if (next > 0) previousVolume = next;
  prefs.volume = next;
  savePrefs();
  updateVolumeIcon(next);
  applyVolumeOutput();
}

function updateSleepTimerUI(force = false) {
  sleepTimerPills?.querySelectorAll(".sleep-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.sleep === sleepTimerMode);
  });
  if (!sleepTimerStatus) return;
  if (sleepTimerMode === "off") {
    sleepTimerStatus.classList.add("hidden");
    sleepTimerStatus.textContent = "";
    return;
  }
  if (sleepTimerMode === "eot") {
    sleepTimerStatus.textContent = "Stops at track end";
    sleepTimerStatus.classList.remove("hidden");
    return;
  }
  const now = Date.now();
  if (!force && now - lastSleepUiRefreshMs < 450) return;
  lastSleepUiRefreshMs = now;
  sleepTimerStatus.textContent = `Fades in ${formatSleepCountdown(sleepEndMs - now)}`;
  sleepTimerStatus.classList.remove("hidden");
}

function setSleepTimer(mode = "off", notify = true) {
  sleepTimerMode = ["15", "30", "60", "eot"].includes(mode) ? mode : "off";
  sleepFadeFactor = 1.0;
  if (sleepTimerMode === "15" || sleepTimerMode === "30" || sleepTimerMode === "60") {
    sleepEndMs = Date.now() + parseInt(sleepTimerMode, 10) * 60 * 1000;
    if (notify) showToast(`Sleep timer set for ${sleepTimerMode} minutes`);
  } else {
    sleepEndMs = 0;
    if (notify) {
      showToast(sleepTimerMode === "eot" ? "Will pause after this track" : "Sleep timer off");
    }
  }
  applyVolumeOutput();
  updateSleepTimerUI(true);
}

function syncRangeFill(inputEl) {
  if (!inputEl) return;
  const min = parseFloat(inputEl.min || "0");
  const max = parseFloat(inputEl.max || "100");
  const val = parseFloat(inputEl.value || "0");
  const span = max - min;
  const pct = span > 0 ? Math.min(100, Math.max(0, ((val - min) / span) * 100)) : 0;
  const formatted = `${pct.toFixed(1)}%`;
  if (inputEl.dataset.lastPct !== formatted) {
    inputEl.dataset.lastPct = formatted;
    inputEl.style.setProperty("--range-pct", formatted);
  }
}

function switchFxTab(tabId = "sound") {
  fxTabBtns.forEach((btn) => {
    const isActive = btn.dataset.fxTab === tabId;
    btn.classList.toggle("active", isActive);
    btn.setAttribute("aria-selected", String(isActive));
  });
  fxTabPanes.forEach((pane) => {
    pane.classList.toggle("hidden", pane.dataset.fxPane !== tabId);
  });
}

function updateActiveFxChip(fx, matchedPreset) {
  if (!activeFxChip) return;
  if (!fx || matchedPreset === "normal") {
    activeFxChip.classList.add("hidden");
    activeFxChip.textContent = "";
    return;
  }
  const presetLabel = SOUND_MODE_PRESETS[matchedPreset]?.label || "Custom FX";
  const parts = [presetLabel];
  if (Math.abs(fx.speed - 1) >= 0.015) {
    parts.push(`${fx.speed.toFixed(2)}×`);
  }
  if (fx.spatial8D && matchedPreset !== "8d") parts.push("8D");
  if (fx.crackle && matchedPreset === "custom") parts.push("Vinyl");
  activeFxChip.textContent = parts.join(" · ");
  activeFxChip.classList.remove("hidden");
}

function renderEqCurveSvg(bands = [0, 0, 0, 0, 0]) {
  if (!eqCurveSvg) return;
  const W = 380;
  const H = 86;
  const padX = 24;
  const topY = 12;
  const botY = 66;
  const midY = (topY + botY) / 2;
  const freqs = ["60Hz", "230Hz", "910Hz", "3.6k", "14k"];
  const pts = freqs.map((_, idx) => {
    const raw = Number(bands?.[idx] ?? 0);
    const clamped = Math.max(-12, Math.min(12, Number.isFinite(raw) ? raw : 0));
    const x = padX + (idx / (freqs.length - 1)) * (W - padX * 2);
    const y = midY - (clamped / 12) * ((botY - topY) / 2);
    return { x, y, db: clamped };
  });

  let curveD = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i];
    const p1 = pts[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    curveD += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  const areaD = `${curveD} L ${pts[pts.length - 1].x.toFixed(1)} ${botY} L ${pts[0].x.toFixed(1)} ${botY} Z`;

  const gridLines = [-12, 0, 12]
    .map((db) => {
      const y = midY - (db / 12) * ((botY - topY) / 2);
      const isZero = db === 0;
      return `<line x1="${padX}" y1="${y.toFixed(1)}" x2="${W - padX}" y2="${y.toFixed(1)}" stroke="currentColor" stroke-opacity="${isZero ? "0.22" : "0.08"}" stroke-width="1" ${isZero ? "" : 'stroke-dasharray="3 4"'} />`;
    })
    .join("");

  const nodes = pts
    .map((p, idx) => `
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4" fill="var(--accent-2)" stroke="var(--text-main)" stroke-opacity="0.7" stroke-width="1.2" />
      <text x="${p.x.toFixed(1)}" y="${H - 4}" text-anchor="middle" fill="currentColor" fill-opacity="0.5" font-size="9" font-family="var(--font-mono)">${freqs[idx]}</text>
    `)
    .join("");

  eqCurveSvg.innerHTML = `
    <defs>
      <linearGradient id="eq-area-fill" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="var(--accent-2)" stop-opacity="0.34" />
        <stop offset="100%" stop-color="var(--accent-2)" stop-opacity="0.02" />
      </linearGradient>
    </defs>
    ${gridLines}
    <path d="${areaD}" fill="url(#eq-area-fill)" />
    <path d="${curveD}" fill="none" stroke="var(--accent-2)" stroke-width="2.2" stroke-linecap="round" />
    ${nodes}
  `;
}

function syncAudioFxUI() {
  eqBandSliders.forEach((slider, idx) => {
    const val = Number(prefs.eqBands?.[idx] ?? 0);
    slider.value = String(val);
    syncRangeFill(slider);
    const label = document.getElementById(`eq-val-${idx}`);
    if (label) label.textContent = `${val > 0 ? "+" : ""}${val} dB`;
  });
  renderEqCurveSvg(prefs.eqBands);

  eqPresetsEl?.querySelectorAll(".eq-preset-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.preset === prefs.eqPreset);
  });

  if (eqNormalizeToggle) eqNormalizeToggle.checked = Boolean(prefs.normalize);
  crossfadePills?.querySelectorAll(".cf-btn").forEach((btn) => {
    btn.classList.toggle("active", Number(btn.dataset.cf) === Number(prefs.crossfadeSec || 0));
  });

  const fx = normalizeSoundFx(prefs.soundFx);
  const matchedPreset = detectSoundPresetMatch(fx);
  soundModePills?.querySelectorAll(".sound-mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.soundMode === matchedPreset);
  });
  if (fxSpeedSlider) {
    fxSpeedSlider.value = fx.speed.toFixed(2);
    syncRangeFill(fxSpeedSlider);
  }
  if (fxSpeedVal) fxSpeedVal.textContent = `${fx.speed.toFixed(2)}×`;
  if (fxReverbSlider) {
    fxReverbSlider.value = String(Math.round(fx.reverb * 100));
    syncRangeFill(fxReverbSlider);
  }
  if (fxReverbVal) fxReverbVal.textContent = `${Math.round(fx.reverb * 100)}%`;
  if (fxWarmthSlider) {
    fxWarmthSlider.value = String(Math.round(fx.warmth * 100));
    syncRangeFill(fxWarmthSlider);
  }
  if (fxWarmthVal) fxWarmthVal.textContent = `${Math.round(fx.warmth * 100)}%`;
  if (fxPitchLockToggle) fxPitchLockToggle.checked = Boolean(fx.pitchLock);
  if (fxCrackleToggle) fxCrackleToggle.checked = Boolean(fx.crackle);
  if (fx8dToggle) fx8dToggle.checked = Boolean(fx.spatial8D);
  updateActiveFxChip(fx, matchedPreset);
  updateSleepTimerUI(true);
  visIntensityPills?.querySelectorAll(".vis-int-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.intensity === (prefs.visualIntensity || "balanced"));
  });
  themeSkinPills?.querySelectorAll(".skin-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.skin === (prefs.themeSkin || "default"));
  });
  syncLyricsStyleUI(normalizeLyricsStyle(prefs.lyricsStyle));
  pastelBgPills?.querySelectorAll(".pastel-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.pastel === (prefs.pastelBg || "off"));
  });
  const activeSnow = normalizeSnowMode(prefs.winterSnow);
  winterSnowPills?.querySelectorAll(".snow-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.snow === activeSnow);
  });
  if (visBackdropToggle) visBackdropToggle.checked = prefs.albumBackdrop !== false;
  if (visSilhouetteToggle) {
    const autoSil = prefs.themeSkin === "anime" || prefs.themeSkin === "pastel" || (prefs.pastelBg && prefs.pastelBg !== "off");
    visSilhouetteToggle.checked = prefs.animeSilhouette === null ? autoSil : Boolean(prefs.animeSilhouette);
  }
  if (visParticlesToggle) visParticlesToggle.checked = prefs.particlesEnabled !== false;
  if (visHaloToggle) visHaloToggle.checked = prefs.spectrumHalo !== false;
  const beatEnabled = prefs.beatSync !== false;
  if (visBeatSyncToggle) visBeatSyncToggle.checked = beatEnabled;
  beatIntensityRow?.classList.toggle("is-disabled", !beatEnabled);
  beatTempoRow?.classList.toggle("is-disabled", !beatEnabled);
  beatIntensityPills?.querySelectorAll(".beat-int-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.beatInt === (prefs.beatIntensity || "balanced"));
  });
  updateBeatTempoUI(lastBeatState, document.body.getAttribute("data-playing") === "true", true);
  fxYtNotice?.classList.toggle("hidden", !isUsingYTPlayer);
}

function applyVisualPreferences() {
  const intensity = ["minimal", "balanced", "vivid"].includes(prefs.visualIntensity)
    ? prefs.visualIntensity
    : "balanced";
  const beatIntensity = ["subtle", "balanced", "punchy"].includes(prefs.beatIntensity)
    ? prefs.beatIntensity
    : "balanced";
  const beatSync = prefs.beatSync !== false;
  const skin = ["default", "anime", "pastel", "manga"].includes(prefs.themeSkin)
    ? prefs.themeSkin
    : "default";
  const pastelBg = ["off", "daydream", "peach", "ghibli", "lavender"].includes(prefs.pastelBg)
    ? prefs.pastelBg
    : "off";
  const isBrightCanvas = skin !== "pastel" && ["daydream", "peach", "ghibli"].includes(pastelBg);
  const winterSnow = normalizeSnowMode(prefs.winterSnow);
  const lyricsStyle = normalizeLyricsStyle(prefs.lyricsStyle);
  const particlesEnabled = prefs.particlesEnabled !== false;
  const albumBackdrop = prefs.albumBackdrop !== false;
  const spectrumHalo = prefs.spectrumHalo !== false;
  const autoSilhouette = skin === "anime" || skin === "pastel" || pastelBg !== "off";
  const showSilhouette = prefs.animeSilhouette === null ? autoSilhouette : Boolean(prefs.animeSilhouette);

  document.body.setAttribute("data-visual-intensity", intensity);
  document.body.setAttribute("data-beat-sync", String(beatSync));
  document.body.setAttribute("data-beat-intensity", beatIntensity);
  document.body.setAttribute("data-skin", skin);
  document.body.setAttribute("data-pastel-bg", pastelBg);
  document.body.setAttribute("data-bright-bg", String(isBrightCanvas));
  document.body.setAttribute("data-winter-snow", winterSnow);
  document.body.setAttribute("data-lyrics-style", lyricsStyle);
  ensureDynamicDisplayFonts(currentVibeId, lyricsStyle);
  scene3D.setVisualOptions({ intensity, particlesEnabled, skin, pastelBg });
  snowOverlay.setOptions({
    mode: winterSnow,
    intensity,
    brightMode: skin === "pastel" || isBrightCanvas,
  });
  lyricsEngine.setDisplayStyle(lyricsStyle, getCurrentPlaybackTime());
  lyricsFxOverlay.setOptions({
    style: lyricsStyle,
    intensity,
    beatSync,
    brightMode: skin === "pastel",
  });
  lyricsTerminalBar?.classList.toggle("hidden", lyricsStyle !== "terminal");
  syncLyricsStyleUI(lyricsStyle);
  updateTerminalTelemetry(getCurrentPlaybackTime());

  if (animeSilhouetteLayer) {
    animeSilhouetteLayer.classList.toggle("hidden", !showSilhouette);
  }
  if (ambientCoverLayer) {
    ambientCoverLayer.classList.toggle("hidden", !albumBackdrop);
    ambientCoverLayer.classList.toggle("visible", albumBackdrop && Boolean(currentTrack));
  }
  if (coverHaloCanvas) {
    coverHaloCanvas.classList.toggle("hidden", !spectrumHalo);
  }
}

function initWebAudio() {
  if (audioCtx) {
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return;
  }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = new Ctx();

    eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const f = audioCtx.createBiquadFilter();
      f.type = idx === 0 ? "lowshelf" : idx === EQ_FREQUENCIES.length - 1 ? "highshelf" : "peaking";
      f.frequency.value = freq;
      f.Q.value = 1.0;
      return f;
    });

    compressorNode = audioCtx.createDynamicsCompressor();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.55;
    masterGain = audioCtx.createGain();

    for (let i = 0; i < eqFilters.length - 1; i++) {
      eqFilters[i].connect(eqFilters[i + 1]);
    }
    audioFxRack = createAudioFxRack(audioCtx, eqFilters[eqFilters.length - 1], compressorNode);
    compressorNode.connect(analyser);
    analyser.connect(masterGain);
    masterGain.connect(audioCtx.destination);

    [audioA, audioB].forEach((el) => {
      const source = audioCtx.createMediaElementSource(el);
      const deckGain = audioCtx.createGain();
      deckGain.gain.value = el === activeDeck ? 1.0 : 0.0;
      el.volume = 1.0;
      source.connect(deckGain);
      deckGain.connect(eqFilters[0]);
      deckNodes.set(el, { source, deckGain });
    });

    freqData = new Uint8Array(analyser.frequencyBinCount);
    applyAudioFxSettings();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  } catch (err) {
    console.warn("WebAudio init fallback:", err);
  }
}

function resetDeckGains() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const activeNode = deckNodes.get(activeDeck);
  const inactiveNode = deckNodes.get(inactiveDeck);
  if (activeNode) {
    activeNode.deckGain.gain.cancelScheduledValues(now);
    activeNode.deckGain.gain.setValueAtTime(1.0, now);
  }
  if (inactiveNode) {
    inactiveNode.deckGain.gain.cancelScheduledValues(now);
    inactiveNode.deckGain.gain.setValueAtTime(0.0, now);
  }
}

audioFxBtn?.addEventListener("click", () => {
  syncAudioFxUI();
  audioFxModal?.classList.remove("hidden");
});
activeFxChip?.addEventListener("click", () => {
  switchFxTab("sound");
  syncAudioFxUI();
  audioFxModal?.classList.remove("hidden");
});
fxTabBar?.addEventListener("click", (e) => {
  const btn = e.target.closest(".fx-tab-btn");
  if (btn?.dataset.fxTab) switchFxTab(btn.dataset.fxTab);
});
audioFxCloseBtn?.addEventListener("click", () => audioFxModal?.classList.add("hidden"));
audioFxModal?.addEventListener("click", (e) => {
  if (e.target === audioFxModal) audioFxModal.classList.add("hidden");
});

eqPresetsEl?.addEventListener("click", (e) => {
  const btn = e.target.closest(".eq-preset-btn");
  if (!btn) return;
  const preset = btn.dataset.preset;
  if (!EQ_PRESETS[preset]) return;
  prefs.eqPreset = preset;
  prefs.eqBands = [...EQ_PRESETS[preset]];
  savePrefs();
  applyAudioFxSettings();
  syncAudioFxUI();
});

eqBandSliders.forEach((slider) => {
  slider.addEventListener("input", () => {
    const idx = parseInt(slider.dataset.band, 10);
    prefs.eqBands[idx] = parseFloat(slider.value);
    prefs.eqPreset = "custom";
    savePrefs();
    applyAudioFxSettings();
    syncAudioFxUI();
  });
});

eqNormalizeToggle?.addEventListener("change", () => {
  prefs.normalize = Boolean(eqNormalizeToggle.checked);
  savePrefs();
  applyAudioFxSettings();
});

crossfadePills?.addEventListener("click", (e) => {
  const btn = e.target.closest(".cf-btn");
  if (!btn) return;
  prefs.crossfadeSec = parseInt(btn.dataset.cf, 10) || 0;
  savePrefs();
  syncAudioFxUI();
});

sleepTimerPills?.addEventListener("click", (e) => {
  const btn = e.target.closest(".sleep-btn");
  if (!btn) return;
  setSleepTimer(btn.dataset.sleep || "off", true);
});

function updateSoundFx(patch) {
  const merged = normalizeSoundFx({ ...prefs.soundFx, ...patch });
  merged.preset = detectSoundPresetMatch(merged);
  prefs.soundFx = merged;
  savePrefs();
  applySoundFxSettings();
  syncAudioFxUI();
}

soundModePills?.addEventListener("click", (e) => {
  const btn = e.target.closest(".sound-mode-btn");
  if (!btn) return;
  const preset = SOUND_MODE_PRESETS[btn.dataset.soundMode];
  if (!preset) return;
  const keepPitchLock = Boolean(prefs.soundFx?.pitchLock);
  prefs.soundFx = normalizeSoundFx({
    ...preset,
    preset: preset.id,
    pitchLock: preset.id === "normal" ? keepPitchLock : preset.pitchLock,
  });
  savePrefs();
  applySoundFxSettings();
  syncAudioFxUI();
  showToast(`Sound mode: ${preset.label}`);
});

fxSpeedSlider?.addEventListener("input", () => {
  updateSoundFx({ speed: parseFloat(fxSpeedSlider.value) });
});

fxReverbSlider?.addEventListener("input", () => {
  updateSoundFx({ reverb: (parseFloat(fxReverbSlider.value) || 0) / 100 });
});

fxWarmthSlider?.addEventListener("input", () => {
  updateSoundFx({ warmth: (parseFloat(fxWarmthSlider.value) || 0) / 100 });
});

fxPitchLockToggle?.addEventListener("change", () => {
  updateSoundFx({ pitchLock: Boolean(fxPitchLockToggle.checked) });
});

fxCrackleToggle?.addEventListener("change", () => {
  updateSoundFx({ crackle: Boolean(fxCrackleToggle.checked) });
});

fx8dToggle?.addEventListener("change", () => {
  updateSoundFx({ spatial8D: Boolean(fx8dToggle.checked) });
});

visIntensityPills?.addEventListener("click", (e) => {
  const btn = e.target.closest(".vis-int-btn");
  if (!btn) return;
  prefs.visualIntensity = btn.dataset.intensity || "balanced";
  savePrefs();
  applyVisualPreferences();
  syncAudioFxUI();
});

themeSkinPills?.addEventListener("click", (e) => {
  const btn = e.target.closest(".skin-btn");
  if (!btn) return;
  const nextSkin = btn.dataset.skin || "default";
  prefs.themeSkin = nextSkin;
  if (nextSkin === "pastel") {
    if (!prefs.pastelBg || prefs.pastelBg === "off") {
      prefs.pastelBg = "daydream";
    }
  } else {
    prefs.pastelBg = "off";
    if (nextSkin === "default" || nextSkin === "manga") {
      prefs.animeSilhouette = null;
    }
  }
  savePrefs();
  applyVisualPreferences();
  syncAudioFxUI();
});

let lastTerminalPathKey = "";
let lastTerminalSyncKey = "";
let lastTerminalClockKey = "";

function syncLyricsStyleUI(styleId) {
  const meta = LYRICS_STYLES[styleId] || LYRICS_STYLES.kinetic;
  if (lyricStyleBtnLabel) {
    lyricStyleBtnLabel.textContent = `Style: ${meta.shortLabel}`;
  }
  lyricStyleBtn?.classList.toggle("active", styleId !== "kinetic");
  lyricStylePopoverOptions?.querySelectorAll(".lyric-style-option").forEach((btn) => {
    const isMatch = btn.dataset.lyricsStyle === styleId;
    btn.classList.toggle("active", isMatch);
    btn.setAttribute("aria-checked", isMatch ? "true" : "false");
  });
  lyricsStylePills?.querySelectorAll(".lyric-style-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.lyricsStyle === styleId);
  });
}

function updateTerminalTelemetry(curTime = 0) {
  if (normalizeLyricsStyle(prefs.lyricsStyle) !== "terminal") return;
  const rawTitle = (currentTrack?.title || "stream")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 28) || "stream";
  const pathText = currentTrack
    ? `~/lyrics$ stream "${rawTitle}"`
    : "~/lyrics$ awaiting --track";
  if (lyricsTermPath && pathText !== lastTerminalPathKey) {
    lastTerminalPathKey = pathText;
    lyricsTermPath.textContent = pathText;
  }

  const syncRaw = (syncBadge?.textContent || "IDLE").trim();
  const totalLines = lyricsEngine.lines.length;
  const activeLn = lyricsEngine.activeLineIdx >= 0 ? lyricsEngine.activeLineIdx + 1 : 0;
  const syncText = totalLines > 0 && activeLn > 0
    ? `${syncRaw} · ${String(activeLn).padStart(2, "0")}/${String(totalLines).padStart(2, "0")}`
    : syncRaw;
  if (lyricsTermSync && syncText !== lastTerminalSyncKey) {
    lastTerminalSyncKey = syncText;
    lyricsTermSync.textContent = syncText;
  }

  const clockText = formatTerminalTimestamp(Math.max(0, Number(curTime) || 0));
  if (lyricsTermClock && clockText !== lastTerminalClockKey) {
    lastTerminalClockKey = clockText;
    lyricsTermClock.textContent = clockText;
  }
}

function setLyricsStyle(style, showFeedback = false) {
  const nextStyle = normalizeLyricsStyle(style);
  prefs.lyricsStyle = nextStyle;
  savePrefs();
  applyVisualPreferences();
  syncAudioFxUI();
  if (showFeedback) {
    showToast(`Lyrics Style: ${LYRICS_STYLES[nextStyle]?.label || "Classic"}`);
  }
}

lyricsStylePills?.addEventListener("click", (e) => {
  const btn = e.target.closest(".lyric-style-btn");
  if (!btn) return;
  setLyricsStyle(btn.dataset.lyricsStyle, true);
});

lyricStyleBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  if (!lyricStylePopover) return;
  const shouldOpen = lyricStylePopover.classList.contains("hidden");
  closeHeaderPopovers();
  if (shouldOpen) {
    lyricStylePopover.classList.remove("hidden");
    lyricStyleBtn.setAttribute("aria-expanded", "true");
    lyricStyleBtn.classList.add("open");
    if (isCinemaMode) resetCinemaInactivity();
  }
});

lyricStylePopoverOptions?.addEventListener("click", (e) => {
  const btn = e.target.closest(".lyric-style-option");
  if (!btn) return;
  setLyricsStyle(btn.dataset.lyricsStyle, true);
  closeHeaderPopovers();
});

pastelBgPills?.addEventListener("click", (e) => {
  const btn = e.target.closest(".pastel-btn");
  if (!btn) return;
  prefs.pastelBg = btn.dataset.pastel || "off";
  savePrefs();
  applyVisualPreferences();
  syncAudioFxUI();
});

winterSnowPills?.addEventListener("click", (e) => {
  const btn = e.target.closest(".snow-btn");
  if (!btn) return;
  const nextMode = normalizeSnowMode(btn.dataset.snow);
  prefs.winterSnow = nextMode;
  savePrefs();
  applyVisualPreferences();
  syncAudioFxUI();
  showToast(`Winter Snow: ${SNOW_MODES[nextMode]?.label || "Gentle"}`);
});

visSilhouetteToggle?.addEventListener("change", () => {
  prefs.animeSilhouette = Boolean(visSilhouetteToggle.checked);
  savePrefs();
  applyVisualPreferences();
});

visBackdropToggle?.addEventListener("change", () => {
  prefs.albumBackdrop = Boolean(visBackdropToggle.checked);
  savePrefs();
  applyVisualPreferences();
});

visParticlesToggle?.addEventListener("change", () => {
  prefs.particlesEnabled = Boolean(visParticlesToggle.checked);
  savePrefs();
  applyVisualPreferences();
});

visHaloToggle?.addEventListener("change", () => {
  prefs.spectrumHalo = Boolean(visHaloToggle.checked);
  savePrefs();
  applyVisualPreferences();
});

function handleTapTempo(showFeedbackToast = false) {
  const { tapBpm, tapsCount } = beatEngine.tap(performance.now());
  if (tapBpm > 0 && currentTrack?.videoId) {
    saveTrackBpm(currentTrack.videoId, tapBpm);
  }
  const isPlaying = document.body.getAttribute("data-playing") === "true";
  const hasLiveFFT = !isUsingYTPlayer && Boolean(analyser && freqData && silentFftFrames < 120);
  const snapState = beatEngine.getSnapshot({
    isPlaying,
    hasLiveFFT,
    vibeId: currentVibeId,
    enabled: prefs.beatSync !== false,
    intensity: prefs.beatIntensity || "balanced",
    playbackRate: getActivePlaybackRate(),
  });
  lastBeatState = snapState;
  updateBeatTempoUI(snapState, isPlaying, true);
  if (showFeedbackToast) {
    showToast(tapBpm > 0 ? `Tap Tempo: ${tapBpm} BPM` : `Tap ${tapsCount} — tap again to lock BPM`);
  }
}

visBeatSyncToggle?.addEventListener("change", () => {
  prefs.beatSync = Boolean(visBeatSyncToggle.checked);
  savePrefs();
  applyVisualPreferences();
  syncAudioFxUI();
});

beatIntensityPills?.addEventListener("click", (e) => {
  const btn = e.target.closest(".beat-int-btn");
  if (!btn) return;
  prefs.beatIntensity = btn.dataset.beatInt || "balanced";
  savePrefs();
  applyVisualPreferences();
  syncAudioFxUI();
});

beatTapBtn?.addEventListener("click", () => handleTapTempo(false));

beatAutoBtn?.addEventListener("click", () => {
  beatEngine.clearTap();
  if (currentTrack?.videoId) saveTrackBpm(currentTrack.videoId, 0);
  const isPlaying = document.body.getAttribute("data-playing") === "true";
  const hasLiveFFT = !isUsingYTPlayer && Boolean(analyser && freqData && silentFftFrames < 120);
  const snapState = beatEngine.getSnapshot({
    isPlaying,
    hasLiveFFT,
    vibeId: currentVibeId,
    enabled: prefs.beatSync !== false,
    intensity: prefs.beatIntensity || "balanced",
    playbackRate: getActivePlaybackRate(),
  });
  lastBeatState = snapState;
  updateBeatTempoUI(snapState, isPlaying, true);
  showToast("Returned to automatic BPM sync");
});

// ================= MEDIA SESSION API =================
let lastMediaPosUpdate = 0;

function initMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const handlers = {
    play: () => playBtn.click(),
    pause: () => playBtn.click(),
    previoustrack: () => prevBtn.click(),
    nexttrack: () => nextBtn.click(),
    seekbackward: (details) => seekToSeconds(Math.max(0, getCurrentPlaybackTime() - (details?.seekOffset || 10))),
    seekforward: (details) => seekToSeconds(getCurrentPlaybackTime() + (details?.seekOffset || 10)),
    seekto: (details) => {
      if (details?.seekTime !== undefined) seekToSeconds(details.seekTime);
    },
  };
  Object.entries(handlers).forEach(([action, fn]) => {
    try {
      navigator.mediaSession.setActionHandler(action, fn);
    } catch {}
  });
}

function updateMediaSessionMetadata(track) {
  if (!("mediaSession" in navigator) || typeof MediaMetadata === "undefined" || !track) return;
  const thumb = track.thumbnail || `https://i.ytimg.com/vi/${track.videoId}/hqdefault.jpg`;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || "AURA Music",
      artist: track.artist || "YouTube Music",
      album: track.album || "AURA Spatial",
      artwork: [
        { src: thumb, sizes: "512x512", type: "image/jpeg" },
      ],
    });
  } catch {}
}

function updateMediaSessionState(isPlaying) {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
  } catch {}
}

function updateMediaSessionPosition(force = false) {
  if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") return;
  const now = performance.now();
  if (!force && now - lastMediaPosUpdate < 1000) return;
  const dur = getEffectiveDuration();
  const pos = getCurrentPlaybackTime();
  if (!Number.isFinite(dur) || dur <= 0 || !Number.isFinite(pos) || pos < 0) return;
  lastMediaPosUpdate = now;
  try {
    navigator.mediaSession.setPositionState({
      duration: dur,
      playbackRate: getActivePlaybackRate(),
      position: Math.min(pos, dur),
    });
  } catch {}
}

// ================= ALBUM ART 3D TILT, GLARE, SWIPES & VIBES =================
artContainer.addEventListener("mousemove", (e) => {
  const rect = artContainer.getBoundingClientRect();
  const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
  const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
  const nx = relX - 0.5;
  const ny = relY - 0.5;
  artContainer.style.setProperty("--ry", `${(nx * 16).toFixed(2)}deg`);
  artContainer.style.setProperty("--rx", `${(-ny * 16).toFixed(2)}deg`);
  artContainer.style.setProperty("--gx", `${(relX * 100).toFixed(1)}%`);
  artContainer.style.setProperty("--gy", `${(relY * 100).toFixed(1)}%`);
});

artContainer.addEventListener("mouseleave", () => {
  artContainer.style.setProperty("--rx", "0deg");
  artContainer.style.setProperty("--ry", "0deg");
});

artContainer.addEventListener("wheel", (e) => {
  if (e.ctrlKey || Math.abs(e.deltaY) < 2) return;
  e.preventDefault();
  adjustVolumeBy(e.deltaY < 0 ? 0.04 : -0.04);
}, { passive: false });

document.querySelector(".volume-row")?.addEventListener("wheel", (e) => {
  if (e.ctrlKey || Math.abs(e.deltaY) < 2) return;
  e.preventDefault();
  adjustVolumeBy(e.deltaY < 0 ? 0.04 : -0.04);
}, { passive: false });

let coverTouchStart = null;
let lastCoverTap = { time: 0, x: 0, y: 0 };

function triggerHeartBurst() {
  if (!coverHeartBurst) return;
  coverHeartBurst.classList.remove("pop");
  void coverHeartBurst.offsetWidth;
  coverHeartBurst.classList.add("pop");
}

artContainer.addEventListener("touchstart", (e) => {
  if (!e.touches || !e.touches[0]) return;
  coverTouchStart = {
    x: e.touches[0].clientX,
    y: e.touches[0].clientY,
    time: performance.now(),
  };
}, { passive: true });

artContainer.addEventListener("touchend", (e) => {
  if (!coverTouchStart || !e.changedTouches || !e.changedTouches[0]) return;
  const touch = e.changedTouches[0];
  const dx = touch.clientX - coverTouchStart.x;
  const dy = touch.clientY - coverTouchStart.y;
  const elapsed = performance.now() - coverTouchStart.time;
  coverTouchStart = null;

  const swipe = detectSwipeGesture(dx, dy, elapsed);
  if (swipe === "next") {
    nextBtn.click();
    return;
  }
  if (swipe === "prev") {
    prevBtn.click();
    return;
  }

  if (Math.hypot(dx, dy) < 16 && elapsed < 260 && currentTrack) {
    const now = performance.now();
    if (now - lastCoverTap.time < 300 && Math.hypot(touch.clientX - lastCoverTap.x, touch.clientY - lastCoverTap.y) < 36) {
      lastCoverTap.time = 0;
      const fav = getPlaylist("favorites");
      if (!fav?.tracks.some((t) => t.videoId === currentTrack.videoId)) {
        addTrackToPlaylist("favorites", currentTrack);
      } else {
        showToast("Already in Favorites");
      }
      triggerHeartBurst();
    } else {
      lastCoverTap = { time: now, x: touch.clientX, y: touch.clientY };
    }
  }
}, { passive: true });

function applyVibe(vibeObj, keepAlbumColors = false) {
  const merged = { ...VIBE_PRESETS[vibeObj.id || "synth"], ...vibeObj };
  currentVibeId = merged.id || "synth";
  const colors = keepAlbumColors && currentPalette ? currentPalette : (merged.colors || merged.default_colors);
  merged.colors = colors;

  document.body.setAttribute("data-vibe", merged.id);
  ensureDynamicDisplayFonts(merged.id, normalizeLyricsStyle(prefs.lyricsStyle));
  document.documentElement.style.setProperty("--bg-base", colors[0]);
  document.documentElement.style.setProperty("--accent-1", colors[1]);
  document.documentElement.style.setProperty("--accent-2", colors[2]);

  vibeLabel.textContent = merged.label;
  vibePills.querySelectorAll("button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.vibe === merged.id);
  });

  scene3D.setVibe(merged);
}

const DISCOVER_CACHE_KEY = "aura_discover_cache_v1";

function saveDiscoverCache(tracks) {
  if (!Array.isArray(tracks) || !tracks.length) return;
  try {
    localStorage.setItem(DISCOVER_CACHE_KEY, JSON.stringify(tracks.slice(0, 24)));
  } catch {}
}

function loadDiscoverCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem(DISCOVER_CACHE_KEY) || "null");
    return Array.isArray(parsed) ? parsed.filter((t) => t && t.videoId) : [];
  } catch {
    return [];
  }
}

function renderDiscoverEmptyState(container, { title, subtitle, retryLabel = "Try Again", onRetry = null } = {}) {
  if (!container) return;
  container.innerHTML = "";
  const card = document.createElement("div");
  card.className = "discover-empty-card";
  card.innerHTML = `
    <div class="discover-empty-icon" aria-hidden="true">
      <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 3v10.55c-.59-.34-1.27-.55-2-.55-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4V7h4V3h-6z"/></svg>
    </div>
    <div class="discover-empty-title">${escapeHtml(title || "No tracks available")}</div>
    <div class="discover-empty-sub">${escapeHtml(subtitle || "Check your connection or search by song, artist, or Spotify / YouTube URL.")}</div>
  `;
  if (typeof onRetry === "function") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "discover-retry-btn";
    btn.textContent = retryLabel;
    btn.addEventListener("click", onRetry);
    card.appendChild(btn);
  }
  container.appendChild(card);
}

// ================= TRACK RENDERING & PLAYBACK =================
function createTrackRow(track, idx, sourceList, options = {}) {
  const row = document.createElement("div");
  row.className = "track-item";
  row.tabIndex = 0;
  row.setAttribute("role", "button");
  row.dataset.vid = track.videoId;
  if (currentTrack && currentTrack.videoId === track.videoId) row.classList.add("active");

  const actionSymbol = options.removable ? "&times;" : "+";
  const actionTitle = options.removable ? "Remove from playlist" : "Add to playlist";

  row.innerHTML = `
    <img src="${escapeHtml(track.thumbnail)}" referrerpolicy="no-referrer" alt="" loading="lazy" />
    <div class="track-item-info">
      <div class="track-item-title">${escapeHtml(track.title)}</div>
      <div class="track-item-artist">${escapeHtml(track.artist)}</div>
    </div>
    <span class="track-item-dur">${escapeHtml(track.durationText || formatTime(track.duration))}</span>
    <div class="track-actions-wrap">
      <button type="button" class="track-action-btn" title="${actionTitle}">${actionSymbol}</button>
      <button type="button" class="track-menu-btn" title="More options" aria-label="More options">
        <svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z"/></svg>
      </button>
    </div>
  `;

  attachThumbFallback(row.querySelector("img"), track.videoId);

  const activateRow = () => {
    if (options.queueOnlyClicked) {
      unshuffledQueue = null;
      queue = [{ ...track }];
      playTrack(0);
      return;
    }
    playTrackList(sourceList, idx);
  };

  row.addEventListener("click", activateRow);
  row.addEventListener("keydown", (e) => {
    if (e.target !== row) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      activateRow();
    }
  });

  row.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    openContextMenu(e.clientX, e.clientY, track, { ...options, sourceList, index: idx });
  });

  row.querySelector(".track-action-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    if (options.removable && options.playlistId) {
      removeTrackFromPlaylist(options.playlistId, track.videoId);
    } else {
      openAddModal(track);
    }
  });

  row.querySelector(".track-menu-btn").addEventListener("click", (e) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    openContextMenu(rect.left - 130, rect.bottom + 6, track, { ...options, sourceList, index: idx });
  });

  return row;
}

function playTrackList(tracks, startIdx = 0) {
  if (!Array.isArray(tracks) || !tracks.length) return;
  unshuffledQueue = null;
  if (prefs.shuffle) {
    const picked = tracks[startIdx] || tracks[0];
    const rest = tracks.filter((_, i) => i !== startIdx);
    const shuffled = buildShuffledQueue([picked, ...rest], 0);
    queue = shuffled.queue;
    playTrack(0);
  } else {
    queue = [...tracks];
    playTrack(startIdx);
  }
}

function renderDiscoverList(tracks, rowOptions = {}) {
  discoverTracks = tracks;
  trackListEl.innerHTML = "";
  if (!tracks.length) {
    renderDiscoverEmptyState(trackListEl, rowOptions.emptyState || {
      title: "No tracks found",
      subtitle: "Try another title, artist, mood filter, or paste a YouTube or Spotify URL.",
      retryLabel: "Reload Mix",
      onRetry: () => loadDiscover(),
    });
    return;
  }
  tracks.forEach((t, idx) => {
    trackListEl.appendChild(createTrackRow(t, idx, discoverTracks, rowOptions));
  });
}

function maybeRefreshMetadataWithDuration(track, actualDur) {
  if (!track || !track.videoId || !(actualDur > 0)) return;
  if (currentTrack?.videoId !== track.videoId) return;
  if (loadCustomLrc(track.videoId)) return;
  const roundedDur = Math.round(actualDur);
  const sentDur = metaFetchedWithDur.get(track.videoId);
  if (sentDur === undefined) return;
  if (sentDur === 0 || (sentDur > 0 && Math.abs(sentDur - roundedDur) > 15)) {
    track.duration = roundedDur;
    loadTrackMetadata(track);
  }
}

let metaRequestSeq = 0;

async function loadTrackMetadata(track) {
  const mySeq = ++metaRequestSeq;
  const customRaw = loadCustomLrc(track.videoId);
  if (!customRaw) updateScriptToggleUI(null, "original");
  const reqDur = Math.round(Number(track.duration) || 0);
  metaFetchedWithDur.set(track.videoId, reqDur);
  if (metaFetchedWithDur.size > 60) {
    const oldest = metaFetchedWithDur.keys().next().value;
    if (oldest) metaFetchedWithDur.delete(oldest);
  }
  try {
    const params = new URLSearchParams({
      title: track.title,
      artist: track.artist,
      duration: String(reqDur),
      thumb: track.thumbnail,
    });
    const res = await fetch(`/api/track/${encodeURIComponent(track.videoId)}/meta?${params}`);
    const meta = await res.json();
    if (currentTrack?.videoId !== track.videoId || mySeq !== metaRequestSeq) return;

    currentPalette = meta.vibe.colors;
    applyVibe(meta.vibe, false);

    if (customRaw) {
      const parsedCustom = parseClientLrc(customRaw, track.duration || 240);
      const scriptInfo = lyricsEngine.load(parsedCustom, lyricsScriptMode);
      updateScriptToggleUI(scriptInfo, lyricsEngine.scriptMode);
      syncBadge.textContent = parsedCustom.synced ? "CUSTOM LRC" : "CUSTOM";
    } else {
      const scriptInfo = lyricsEngine.load(meta.lyrics, lyricsScriptMode);
      updateScriptToggleUI(scriptInfo, lyricsEngine.scriptMode);
      if (meta.lyrics.word_native) syncBadge.textContent = "WORD SYNC";
      else if (meta.lyrics.synced) syncBadge.textContent = "LRC SYNC";
      else if (meta.lyrics.lines?.length) syncBadge.textContent = "PLAIN";
      else syncBadge.textContent = "AUDIO ONLY";
    }
    syncPiPLyric();
  } catch (err) {
    console.error("Metadata error:", err);
    if (customRaw && currentTrack?.videoId === track.videoId) {
      const parsedCustom = parseClientLrc(customRaw, track.duration || 240);
      const scriptInfo = lyricsEngine.load(parsedCustom, lyricsScriptMode);
      updateScriptToggleUI(scriptInfo, lyricsEngine.scriptMode);
      syncBadge.textContent = parsedCustom.synced ? "CUSTOM LRC" : "CUSTOM";
    } else if (currentTrack?.videoId === track.videoId) {
      lyricsEngine.load({ synced: false, lines: [] }, lyricsScriptMode);
      updateScriptToggleUI(null, "original");
      syncBadge.textContent = "AUDIO ONLY";
    }
    syncPiPLyric();
  }
}

async function playTrack(idx) {
  if (idx < 0 || idx >= queue.length) return;
  currentIndex = idx;
  const track = queue[idx];
  currentTrack = track;

  playNextCount = 0;
  clearTimeout(crossfadeCleanupTimer);
  isCrossfading = false;

  saveQueueState();
  renderQueue();
  updateQueueBadges();

  isUsingYTPlayer = false;
  fxYtNotice?.classList.add("hidden");
  if (ytPlayer && ytPlayer.stopVideo) {
    try { ytPlayer.stopVideo(); } catch {}
  }

  initWebAudio();
  resetDeckGains();
  isPausingRamp = false;
  playRampToken += 1;
  applyVolumeOutput();
  try {
    inactiveDeck.pause();
    inactiveDeck.removeAttribute("src");
    inactiveDeck.load();
  } catch {}

  const savedOffset = loadTrackOffset(track.videoId);
  lyricsEngine.offset = savedOffset;
  updateSyncUI(savedOffset);
  beatEngine.resetTrack(loadTrackBpm(track.videoId));
  silentFftFrames = 0;
  lastBeatState = null;
  highlightPlayingRows();
  updateFavoriteButton();
  updateTrackDisplay(track);
  updateMediaSessionMetadata(track);

  userExitedCinemaManually = false;
  onPlaybackStateChanged(false);
  flushActivePlayLog(false);
  resetActivePlayLog(track);
  recordPlay(track);

  if (window.innerWidth <= 960 && mobileView === "discover") {
    setMobileView("player");
  } else if (mobileView !== "player") {
    mobileMiniPlayer?.classList.remove("hidden");
  }

  syncBadge.textContent = "SYNCING...";
  resetYtClock(0);
  if (!loadCustomLrc(track.videoId)) {
    lyricsEngine.clear("Loading synced lyrics...");
  }
  syncPiPWindow();
  syncPiPLyric();

  const canDirectStream = isLocalOrLanHostname(window.location.hostname);
  if (!canDirectStream) {
    playViaYouTubeEmbed(track.videoId);
  } else {
    activeDeck.src = `/api/stream/${encodeURIComponent(track.videoId)}`;
    if (!audioCtx) activeDeck.volume = getEffectiveVolumeGain();
    applySoundFxSettings();
    activeDeck.play().catch((err) => {
      console.warn("HTML5 audio stream blocked or failed. Switching to YouTube player...", err);
      playViaYouTubeEmbed(track.videoId);
    });
  }

  loadTrackMetadata(track);
}

function triggerCrossfade(nextIdx) {
  if (isCrossfading || isUsingYTPlayer || !audioCtx) return;
  const nextTrack = queue[nextIdx];
  if (!nextTrack?.videoId) return;

  isCrossfading = true;
  const outgoingDeck = activeDeck;
  const incomingDeck = inactiveDeck;
  const outgoingNode = deckNodes.get(outgoingDeck);
  const incomingNode = deckNodes.get(incomingDeck);
  const fadeDur = Math.max(1, Number(prefs.crossfadeSec) || 2);

  incomingDeck.src = `/api/stream/${encodeURIComponent(nextTrack.videoId)}`;
  incomingDeck.currentTime = 0;
  applyDeckSpeedAndPitch(incomingDeck, prefs.soundFx?.speed, prefs.soundFx?.pitchLock);

  incomingDeck.play().then(() => {
    if (outgoingNode && incomingNode && audioCtx) {
      const now = audioCtx.currentTime;
      outgoingNode.deckGain.gain.cancelScheduledValues(now);
      outgoingNode.deckGain.gain.setValueAtTime(outgoingNode.deckGain.gain.value, now);
      outgoingNode.deckGain.gain.linearRampToValueAtTime(0.0, now + fadeDur);

      incomingNode.deckGain.gain.cancelScheduledValues(now);
      incomingNode.deckGain.gain.setValueAtTime(0.0, now);
      incomingNode.deckGain.gain.linearRampToValueAtTime(1.0, now + fadeDur);
    }

    activeDeck = incomingDeck;
    inactiveDeck = outgoingDeck;
    currentIndex = nextIdx;
    currentTrack = nextTrack;
    playNextCount = 0;

    saveQueueState();
    renderQueue();
    updateQueueBadges();
    highlightPlayingRows();
    updateFavoriteButton();
    updateTrackDisplay(nextTrack);
    updateMediaSessionMetadata(nextTrack);
    flushActivePlayLog(true);
    resetActivePlayLog(nextTrack);
    recordPlay(nextTrack);
    syncPiPWindow();

    const savedOffset = loadTrackOffset(nextTrack.videoId);
    lyricsEngine.offset = savedOffset;
    updateSyncUI(savedOffset);
    beatEngine.resetTrack(loadTrackBpm(nextTrack.videoId));
    silentFftFrames = 0;
    lastBeatState = null;
    resetYtClock(0);
    if (!loadCustomLrc(nextTrack.videoId)) {
      lyricsEngine.clear("Loading synced lyrics...");
    }
    loadTrackMetadata(nextTrack);

    crossfadeCleanupTimer = setTimeout(() => {
      try {
        outgoingDeck.pause();
        outgoingDeck.removeAttribute("src");
        outgoingDeck.load();
      } catch {}
      isCrossfading = false;
    }, fadeDur * 1000 + 180);
  }).catch(() => {
    isCrossfading = false;
  });
}

// ================= PLAYLIST & QUEUE SIDEBAR UI =================
function switchTab(tab) {
  tabDiscover.classList.toggle("active", tab === "discover");
  tabPlaylists.classList.toggle("active", tab === "playlists");
  tabQueue?.classList.toggle("active", tab === "queue");
  tabHistory?.classList.toggle("active", tab === "history");

  discoverPanel.classList.toggle("hidden", tab !== "discover");
  playlistsPanel.classList.toggle("hidden", tab !== "playlists");
  queueSidebarPanel?.classList.toggle("hidden", tab !== "queue");
  historySidebarPanel?.classList.toggle("hidden", tab !== "history");

  if (tab === "playlists") {
    if (openPlaylistId && getPlaylist(openPlaylistId)) renderPlaylistDetail(openPlaylistId);
    else renderPlaylistsHome();
  } else if (tab === "queue") {
    renderQueue();
  } else if (tab === "history") {
    renderHistoryView();
    if (authUser) loadCloudHistory(historySearchInput?.value.trim() || "");
  }
}

tabDiscover.addEventListener("click", () => switchTab("discover"));
tabPlaylists.addEventListener("click", () => switchTab("playlists"));
tabQueue?.addEventListener("click", () => switchTab("queue"));
tabHistory?.addEventListener("click", () => switchTab("history"));

function renderPlaylistsHome() {
  openPlaylistId = null;
  playlistHome.classList.remove("hidden");
  playlistDetail.classList.add("hidden");
  playlistsListEl.innerHTML = "";

  playlists.forEach((pl) => {
    const card = document.createElement("div");
    card.className = "playlist-card";
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    const cover = pl.tracks[0]?.thumbnail;
    const isFav = pl.id === "favorites";

    card.innerHTML = `
      <div class="playlist-thumb">
        ${cover ? `<img src="${escapeHtml(cover)}" referrerpolicy="no-referrer" alt="" />` : (isFav ? "&#9829;" : "&#9835;")}
      </div>
      <div class="playlist-card-info">
        <div class="playlist-card-title">${escapeHtml(pl.name)}</div>
        <div class="playlist-card-sub">${pl.tracks.length} ${pl.tracks.length === 1 ? "song" : "songs"}</div>
      </div>
      ${isFav ? "" : `<button type="button" class="track-action-btn" title="Delete playlist">&times;</button>`}
    `;

    card.addEventListener("click", () => renderPlaylistDetail(pl.id));
    card.addEventListener("keydown", (e) => {
      if (e.target !== card) return;
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        renderPlaylistDetail(pl.id);
      }
    });

    const delBtn = card.querySelector(".track-action-btn");
    if (delBtn) {
      delBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const confirmed = await openDialog({
          title: "Delete Playlist",
          message: `Remove "${pl.name}" and its ${pl.tracks.length} track references?`,
          mode: "confirm",
          confirmLabel: "Delete",
          danger: true,
        });
        if (!confirmed) return;
        playlists = playlists.filter((p) => p.id !== pl.id);
        savePlaylists();
        renderPlaylistsHome();
        showToast(`Deleted "${pl.name}"`);
      });
    }

    playlistsListEl.appendChild(card);
  });
}

function renderPlaylistDetail(plId) {
  const pl = getPlaylist(plId);
  if (!pl) {
    renderPlaylistsHome();
    return;
  }

  openPlaylistId = plId;
  playlistHome.classList.add("hidden");
  playlistDetail.classList.remove("hidden");

  plDetailName.textContent = pl.name;
  plDetailCount.textContent = `${pl.tracks.length} ${pl.tracks.length === 1 ? "song" : "songs"}`;
  plTracksListEl.innerHTML = "";

  if (!pl.tracks.length) {
    plTracksListEl.innerHTML = `<div class="skeleton-loader">No songs yet. Click + on any track in Discover to add it here.</div>`;
    return;
  }

  pl.tracks.forEach((track, idx) => {
    plTracksListEl.appendChild(
      createTrackRow(track, idx, pl.tracks, { removable: true, playlistId: pl.id })
    );
  });
}

function addTrackToPlaylist(plId, track) {
  const pl = getPlaylist(plId);
  if (!pl) return;
  if (pl.tracks.some((t) => t.videoId === track.videoId)) {
    showToast(`Already in "${pl.name}"`);
    return;
  }
  pl.tracks.push({ ...track });
  savePlaylists();
  updateFavoriteButton();
  if (openPlaylistId === plId) renderPlaylistDetail(plId);
  showToast(`Added to "${pl.name}"`);
}

function removeTrackFromPlaylist(plId, videoId) {
  const pl = getPlaylist(plId);
  if (!pl) return;
  const idx = pl.tracks.findIndex((t) => t.videoId === videoId);
  if (idx < 0) return;
  const removed = pl.tracks[idx];
  pl.tracks.splice(idx, 1);
  savePlaylists();
  updateFavoriteButton();
  if (openPlaylistId === plId) renderPlaylistDetail(plId);
  showToast(`Removed from "${pl.name}"`, {
    actionLabel: "Undo",
    onAction: () => {
      if (!pl.tracks.some((t) => t.videoId === removed.videoId)) {
        pl.tracks.splice(Math.min(idx, pl.tracks.length), 0, removed);
        savePlaylists();
        updateFavoriteButton();
        if (openPlaylistId === plId) renderPlaylistDetail(plId);
        showToast(`Restored to "${pl.name}"`);
      }
    },
  });
}

function createPlaylist(name, initialTracks = []) {
  const clean = name.trim();
  if (!clean) return null;
  const pl = {
    id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: clean,
    tracks: initialTracks,
  };
  playlists.push(pl);
  savePlaylists();
  return pl;
}

plBackBtn.addEventListener("click", renderPlaylistsHome);
plPlayAllBtn.addEventListener("click", () => {
  const pl = getPlaylist(openPlaylistId);
  if (!pl || !pl.tracks.length) {
    showToast("Playlist is empty");
    return;
  }
  unshuffledQueue = null;
  if (prefs.shuffle) {
    const shuffled = buildShuffledQueue(pl.tracks, -1);
    queue = shuffled.queue;
  } else {
    queue = [...pl.tracks];
  }
  playTrack(0);
});

newPlaylistBtn.addEventListener("click", async () => {
  const name = await openDialog({
    title: "Create Playlist",
    mode: "prompt",
    placeholder: "Late Night Spatial Mix...",
    confirmLabel: "Create",
  });
  if (!name || !String(name).trim()) return;
  const pl = createPlaylist(String(name));
  if (pl) {
    renderPlaylistsHome();
    showToast(`Created "${pl.name}"`);
  }
});

const PROVIDER_META = {
  spotify: { label: "Spotify", badge: "SPOTIFY", cls: "spotify" },
  apple: { label: "Apple Music", badge: "APPLE MUSIC", cls: "apple" },
  youtube: { label: "YouTube", badge: "YOUTUBE", cls: "youtube" },
};

let activeExternalCollection = null;

function getProviderMeta(provider) {
  return PROVIDER_META[provider] || PROVIDER_META.youtube;
}

function hideExternalImportBanner() {
  activeExternalCollection = null;
  extImportBanner?.classList.add("hidden");
}

function showExternalImportBanner({ title, provider, tracks, matchedCount, totalSourceTracks }) {
  if (!extImportBanner || !tracks?.length) return;
  const meta = getProviderMeta(provider);
  activeExternalCollection = { title: title || `${meta.label} Import`, provider, tracks };

  if (extBannerBadge) {
    extBannerBadge.textContent = meta.badge;
    extBannerBadge.className = `ext-provider-badge ${meta.cls}`;
  }
  if (extBannerInfo) {
    const countLabel =
      totalSourceTracks && matchedCount !== undefined && matchedCount < totalSourceTracks
        ? `${matchedCount}/${totalSourceTracks} matched`
        : `${tracks.length} ${tracks.length === 1 ? "song" : "songs"}`;
    extBannerInfo.textContent = `${title || meta.label} (${countLabel})`;
  }
  extImportBanner.classList.remove("hidden");
}

extPlayAllBtn?.addEventListener("click", () => {
  if (!activeExternalCollection?.tracks?.length) return;
  playTrackList(activeExternalCollection.tracks, 0);
});

extQueueAllBtn?.addEventListener("click", () => {
  if (!activeExternalCollection?.tracks?.length) return;
  addTracksToQueue(activeExternalCollection.tracks);
});

extSavePlBtn?.addEventListener("click", () => {
  if (!activeExternalCollection?.tracks?.length) return;
  const { title, tracks } = activeExternalCollection;
  const pl = createPlaylist(title, tracks);
  if (!pl) return;
  switchTab("playlists");
  renderPlaylistDetail(pl.id);
  showToast(`Saved ${pl.tracks.length} songs to "${pl.name}"`);
});

async function fetchImportByUrl(url, provider) {
  const endpoint =
    provider === "spotify" || provider === "apple"
      ? `/api/import-external?url=${encodeURIComponent(url)}`
      : `/api/playlist?url=${encodeURIComponent(url)}`;
  const res = await fetch(endpoint);
  const rawText = await res.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {}
  if (!res.ok) {
    throw new Error(data.detail || `Server error (${res.status}).`);
  }
  return data;
}

function renderSingleImportMatchCard(containerEl, track, sourceLabel, sourceBadgeCls) {
  containerEl.innerHTML = "";
  const card = document.createElement("div");
  card.className = "import-single-card";
  card.innerHTML = `
    <div class="import-single-head">
      <img src="${escapeHtml(track.thumbnail)}" referrerpolicy="no-referrer" alt="" />
      <div class="import-single-meta">
        <div class="import-single-title">${escapeHtml(track.title)}</div>
        <div class="import-single-artist">${escapeHtml(track.artist)}</div>
      </div>
      <span class="ext-provider-badge ${sourceBadgeCls}">${escapeHtml(sourceLabel)}</span>
    </div>
    <div class="ext-banner-actions">
      <button type="button" class="ext-banner-btn primary" data-ext-action="play">Play</button>
      <button type="button" class="ext-banner-btn" data-ext-action="queue">Queue</button>
      <button type="button" class="ext-banner-btn" data-ext-action="playlist">+ Playlist</button>
    </div>
  `;
  attachThumbFallback(card.querySelector("img"), track.videoId);

  card.querySelector('[data-ext-action="play"]')?.addEventListener("click", () => {
    playTrackList([track], 0);
  });
  card.querySelector('[data-ext-action="queue"]')?.addEventListener("click", () => {
    addToQueue(track);
  });
  card.querySelector('[data-ext-action="playlist"]')?.addEventListener("click", () => {
    openAddModal(track);
  });
  containerEl.appendChild(card);
}

toggleImportBtn.addEventListener("click", () => {
  importBox.classList.toggle("hidden");
  importStatus.classList.add("hidden");
  importStatus.innerHTML = "";
  if (!importBox.classList.contains("hidden")) importUrlInput.focus();
});

async function runPlaylistImport() {
  const url = importUrlInput.value.trim();
  if (!url) return;

  const provider = detectExternalMusicUrl(url) || "youtube";
  const meta = getProviderMeta(provider);

  importSubmitBtn.disabled = true;
  importStatus.textContent =
    provider === "youtube"
      ? "Importing playlist from YouTube..."
      : `Reading ${meta.label} link & matching on YouTube...`;
  importStatus.classList.remove("hidden");

  try {
    const data = await fetchImportByUrl(url, provider);
    const tracks = data.results || [];

    if (data.kind === "track") {
      if (!tracks.length) {
        throw new Error("Could not find a matching playable track on YouTube.");
      }
      const best = tracks[0];
      renderSingleImportMatchCard(importStatus, best, meta.badge, meta.cls);
      importUrlInput.value = "";
      showToast(`Matched "${best.title}" from ${meta.label}`);
      return;
    }

    if (!tracks.length) {
      throw new Error("Could not find any matching playable tracks on YouTube.");
    }

    const pl = createPlaylist(data.title || `${meta.label} Import`, tracks);
    if (!pl) {
      throw new Error("Could not save imported playlist.");
    }
    importUrlInput.value = "";
    importBox.classList.add("hidden");
    importStatus.classList.add("hidden");
    importStatus.innerHTML = "";
    renderPlaylistDetail(pl.id);

    if (data.totalSourceTracks && data.matchedCount < data.totalSourceTracks) {
      showToast(`Imported ${data.matchedCount}/${data.totalSourceTracks} songs into "${pl.name}"`);
    } else {
      showToast(`Imported ${pl.tracks.length} songs into "${pl.name}"`);
    }
  } catch (err) {
    importStatus.textContent = err.message || "Could not import link.";
  } finally {
    importSubmitBtn.disabled = false;
  }
}

importSubmitBtn.addEventListener("click", runPlaylistImport);
importUrlInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    runPlaylistImport();
  }
});

// ================= ADD-TO-PLAYLIST MODAL =================
function openAddModal(track) {
  if (!track) {
    showToast("Play or pick a song first");
    return;
  }
  pendingTrackToAdd = track;
  modalTrackName.textContent = `${track.title} — ${track.artist}`;
  modalNewPlInput.value = "";
  modalOptions.innerHTML = "";

  playlists.forEach((pl) => {
    const btn = document.createElement("button");
    btn.className = "modal-pl-row";
    const exists = pl.tracks.some((t) => t.videoId === track.videoId);
    btn.innerHTML = `${escapeHtml(pl.name)} <span>${exists ? "Added" : `${pl.tracks.length} songs`}</span>`;
    btn.addEventListener("click", () => {
      addTrackToPlaylist(pl.id, pendingTrackToAdd);
      closeAddModal();
    });
    modalOptions.appendChild(btn);
  });

  playlistModal.classList.remove("hidden");
}

function closeAddModal() {
  playlistModal.classList.add("hidden");
  pendingTrackToAdd = null;
}

modalCloseBtn.addEventListener("click", closeAddModal);
playlistModal.addEventListener("click", (e) => {
  if (e.target === playlistModal) closeAddModal();
});

function createAndAddFromModal() {
  const name = modalNewPlInput.value.trim();
  if (!name || !pendingTrackToAdd) return;
  const pl = createPlaylist(name, [{ ...pendingTrackToAdd }]);
  if (pl) {
    updateFavoriteButton();
    if (!playlistsPanel.classList.contains("hidden") && !openPlaylistId) renderPlaylistsHome();
    showToast(`Created "${pl.name}" & added song`);
  }
  closeAddModal();
}

modalCreateBtn.addEventListener("click", createAndAddFromModal);
modalNewPlInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    createAndAddFromModal();
  }
});

favBtn.addEventListener("click", () => {
  if (!currentTrack) return;
  const fav = getPlaylist("favorites");
  if (fav.tracks.some((t) => t.videoId === currentTrack.videoId)) {
    removeTrackFromPlaylist("favorites", currentTrack.videoId);
  } else {
    addTrackToPlaylist("favorites", currentTrack);
  }
});

addToPlBtn.addEventListener("click", () => openAddModal(currentTrack));

// ================= CUSTOM LRC, SCRIPT TOGGLE & LYRIC QUOTE CARDS =================
let generatedCardBlob = null;
let generatedCardUrl = null;
let selectedCardStyle = "obsidian";
let lastCardLines = [];

async function generateAndPreviewCard(lines, style = selectedCardStyle) {
  if (!lines?.length || !currentTrack) return;
  selectedCardStyle = style;
  cardStylePills?.querySelectorAll(".card-style-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.cardStyle === style);
  });

  const fx = normalizeSoundFx(prefs.soundFx);
  const fxMatch = detectSoundPresetMatch(fx);
  const soundStamp = fxMatch !== "normal"
    ? (SOUND_MODE_PRESETS[fxMatch]?.label || "Custom FX")
    : "";

  const blob = await renderLyricCardBlob({
    lines,
    title: currentTrack.title,
    artist: currentTrack.artist,
    thumbUrl: currentTrack.thumbnail,
    colors: currentPalette,
    style,
    soundModeLabel: soundStamp,
  });
  if (!blob) return;

  if (generatedCardUrl) URL.revokeObjectURL(generatedCardUrl);
  generatedCardBlob = blob;
  generatedCardUrl = URL.createObjectURL(blob);
  cardPreviewImg.src = generatedCardUrl;

  const canWebShare = Boolean(
    navigator.share &&
    navigator.canShare &&
    navigator.canShare({ files: [new File([blob], "aura-lyric-card.png", { type: "image/png" })] })
  );
  cardShareBtn?.classList.toggle("hidden", !canWebShare);
}

scriptToggleBtn?.addEventListener("click", () => {
  if (!lyricsEngine.scriptInfo?.hasIndic) return;
  const order = ["original", "roman", "dual"];
  const next = order[(order.indexOf(lyricsEngine.scriptMode) + 1) % order.length];
  saveScriptMode(next);
  const info = lyricsEngine.setScriptMode(next, getCurrentPlaybackTime());
  updateScriptToggleUI(info, next);
  if (next === "roman") showToast("Hinglish romanized lyrics enabled");
  else if (next === "dual") showToast("Dual-Script display enabled");
  else showToast(`Original ${info.label || "script"} lyrics restored`);
});

pasteLrcBtn?.addEventListener("click", () => {
  if (!currentTrack) {
    showToast("Play a track first");
    return;
  }
  lrcModalInput.value = loadCustomLrc(currentTrack.videoId) || "";
  lrcModal?.classList.remove("hidden");
  setTimeout(() => lrcModalInput.focus(), 20);
});

lrcCloseBtn?.addEventListener("click", () => lrcModal?.classList.add("hidden"));
lrcModal?.addEventListener("click", (e) => {
  if (e.target === lrcModal) lrcModal.classList.add("hidden");
});

lrcSaveBtn?.addEventListener("click", () => {
  if (!currentTrack) return;
  const raw = lrcModalInput.value.trim();
  if (!raw) {
    showToast("Paste LRC or plain lyrics first");
    return;
  }
  saveCustomLrc(currentTrack.videoId, raw);
  const parsed = parseClientLrc(raw, currentTrack.duration || 240);
  const scriptInfo = lyricsEngine.load(parsed, lyricsScriptMode);
  updateScriptToggleUI(scriptInfo, lyricsEngine.scriptMode);
  syncBadge.textContent = parsed.synced ? "CUSTOM LRC" : "CUSTOM";
  lrcModal?.classList.add("hidden");
  showToast(parsed.synced ? "Custom synced LRC applied" : "Custom plain lyrics applied");
});

lrcClearBtn?.addEventListener("click", () => {
  if (!currentTrack) return;
  saveCustomLrc(currentTrack.videoId, "");
  lrcModalInput.value = "";
  lrcModal?.classList.add("hidden");
  loadTrackMetadata(currentTrack);
  showToast("Restored automatic lyrics");
});

function setCardSelectionUI(enabled) {
  lyricsEngine.setSelectionMode(enabled);
  lyricCardBtn?.classList.toggle("active", enabled);
  lyricCardBar?.classList.toggle("hidden", !enabled);
  lyricsTools?.classList.toggle("hidden", enabled);
  if (enabled) {
    closeHeaderPopovers();
  } else {
    lyricsEngine.update(getCurrentPlaybackTime());
  }
}

lyricCardBtn?.addEventListener("click", () => {
  if (!currentTrack || !lyricsEngine.lines.length) {
    showToast("Load a track with lyrics first");
    return;
  }
  setCardSelectionUI(!lyricsEngine.selectionMode);
});

cancelCardBtn?.addEventListener("click", () => setCardSelectionUI(false));

generateCardBtn?.addEventListener("click", async () => {
  const lines = lyricsEngine.getSelectedLines();
  if (!lines.length || !currentTrack) return;
  lastCardLines = lines;
  generateCardBtn.disabled = true;
  try {
    await generateAndPreviewCard(lines, selectedCardStyle);
    cardModal?.classList.remove("hidden");
    setCardSelectionUI(false);
  } finally {
    generateCardBtn.disabled = false;
  }
});

cardStylePills?.addEventListener("click", (e) => {
  const btn = e.target.closest(".card-style-btn");
  if (!btn || !lastCardLines.length) return;
  generateAndPreviewCard(lastCardLines, btn.dataset.cardStyle || "obsidian");
});

cardCloseBtn?.addEventListener("click", () => cardModal?.classList.add("hidden"));
cardModal?.addEventListener("click", (e) => {
  if (e.target === cardModal) cardModal.classList.add("hidden");
});

cardDownloadBtn?.addEventListener("click", () => {
  if (!generatedCardUrl) return;
  const a = document.createElement("a");
  a.href = generatedCardUrl;
  const slug = (currentTrack?.title || "aura-lyrics").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
  a.download = `${slug}-aura-card.png`;
  a.click();
});

cardShareBtn?.addEventListener("click", async () => {
  if (!generatedCardBlob || !navigator.share) return;
  try {
    const file = new File([generatedCardBlob], "aura-lyric-card.png", { type: "image/png" });
    await navigator.share({
      title: currentTrack ? `${currentTrack.title} — ${currentTrack.artist}` : "AURA Lyrics",
      files: [file],
    });
  } catch {}
});

function renderTrackSkeletons(targetEl, count = 6) {
  if (!targetEl) return;
  const rows = Array.from({ length: count }, () => `
    <div class="skeleton-row" aria-hidden="true">
      <div class="skeleton-thumb"></div>
      <div class="skeleton-lines">
        <div class="skeleton-line title"></div>
        <div class="skeleton-line sub"></div>
      </div>
    </div>
  `).join("");
  targetEl.innerHTML = `<div class="skeleton-list">${rows}</div>`;
}

function renderMoodChips() {
  if (!moodChipsRow) return;
  moodChipsRow.innerHTML = "";
  MOOD_EXPLORE_CHIPS.forEach((chip) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `mood-chip${chip.id === activeMoodId ? " active" : ""}`;
    btn.dataset.moodId = chip.id;
    btn.textContent = chip.label;
    btn.addEventListener("click", () => selectMoodChip(chip));
    moodChipsRow.appendChild(btn);
  });
}

function renderRecentShelf() {
  if (!recentShelf || !recentShelfRow) return;
  const recent = (listenHistory.plays || []).filter((p) => p && p.videoId).slice(0, 8);
  if (!recent.length || activeMoodId !== "all") {
    recentShelf.classList.add("hidden");
    return;
  }
  recentShelfRow.innerHTML = "";
  recent.forEach((item) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "recent-card";
    const thumb = item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;
    btn.innerHTML = `
      <img src="${escapeHtml(thumb)}" referrerpolicy="no-referrer" alt="" loading="lazy" />
      <span>${escapeHtml(item.title)}</span>
    `;
    attachThumbFallback(btn.querySelector("img"), item.videoId);
    btn.addEventListener("click", () => {
      playTrackList([{ ...item, thumbnail: thumb }], 0);
    });
    recentShelfRow.appendChild(btn);
  });
  recentShelf.classList.remove("hidden");
}

async function selectMoodChip(chip) {
  activeMoodId = chip.id;
  renderMoodChips();
  renderRecentShelf();
  if (!chip.query) {
    loadDiscover();
    return;
  }
  listHeading.textContent = `${chip.label} Mix`;
  renderTrackSkeletons(trackListEl, 6);
  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(chip.query)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (activeMoodId !== chip.id) return;
    renderDiscoverList(data.results || [], {
      emptyState: {
        title: `No ${chip.label} tracks reached`,
        subtitle: "Upstream catalog returned no tracks right now. Check connection or retry.",
        retryLabel: `Retry ${chip.label}`,
        onRetry: () => selectMoodChip(chip),
      },
    });
  } catch {
    if (activeMoodId !== chip.id) return;
    renderDiscoverEmptyState(trackListEl, {
      title: `${chip.label} mix unavailable`,
      subtitle: "Could not reach YouTube Music search right now.",
      retryLabel: "Retry",
      onRetry: () => selectMoodChip(chip),
    });
  }
}

// ================= SEARCH, EXTERNAL URL & TRENDING =================
let searchTimer = null;
searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim();
  clearSearchBtn.classList.toggle("hidden", !q);
  discoverShelf?.classList.toggle("hidden", Boolean(q));
  clearTimeout(searchTimer);
  hideExternalImportBanner();

  if (!q) {
    activeMoodId = "all";
    renderMoodChips();
    renderRecentShelf();
    loadDiscover();
    return;
  }

  const provider = detectExternalMusicUrl(q);
  const delayMs = provider ? 140 : 420;

  searchTimer = setTimeout(async () => {
    if (provider) {
      const meta = getProviderMeta(provider);
      listHeading.textContent = `Resolving ${meta.label} Link...`;
      trackListEl.innerHTML = `<div class="skeleton-loader">Reading ${meta.label} link &amp; matching on YouTube...</div>`;
      try {
        const data = await fetchImportByUrl(q, provider);
        if (searchInput.value.trim() !== q) return;
        const tracks = data.results || [];
        if (data.kind === "track") {
          const srcLabel = data.sourceTrack?.title || data.title || "Track";
          listHeading.textContent = `${meta.label}: ${srcLabel}`;
          renderDiscoverList(tracks, { queueOnlyClicked: true });
        } else {
          const colTitle = data.title || `${meta.label} Import`;
          listHeading.textContent = `${meta.label}: ${colTitle}`;
          showExternalImportBanner({
            title: colTitle,
            provider,
            tracks,
            matchedCount: data.matchedCount ?? tracks.length,
            totalSourceTracks: data.totalSourceTracks ?? tracks.length,
          });
          renderDiscoverList(tracks);
        }
      } catch (err) {
        if (searchInput.value.trim() !== q) return;
        listHeading.textContent = `${meta.label} Import Error`;
        trackListEl.innerHTML = `<div class="skeleton-loader">${escapeHtml(err.message || "Could not resolve that link.")}</div>`;
      }
      return;
    }

    listHeading.textContent = `YouTube Results for "${q}"`;
    renderTrackSkeletons(trackListEl, 6);
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (searchInput.value.trim() !== q) return;
      renderDiscoverList(data.results || []);
    } catch {
      if (searchInput.value.trim() !== q) return;
      renderDiscoverEmptyState(trackListEl, {
        title: "Search unavailable",
        subtitle: "YouTube Music search could not be reached. Verify connection and try again.",
        retryLabel: "Retry Search",
        onRetry: () => searchInput.dispatchEvent(new Event("input")),
      });
    }
  }, delayMs);
});

clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  clearSearchBtn.classList.add("hidden");
  discoverShelf?.classList.remove("hidden");
  activeMoodId = "all";
  renderMoodChips();
  renderRecentShelf();
  hideExternalImportBanner();
  loadDiscover();
});

async function loadDiscover() {
  hideExternalImportBanner();
  if (hasListeningHistory()) {
    listHeading.textContent = "Recommended For You";
    renderTrackSkeletons(trackListEl, 6);
    try {
      const payload = {
        seedVideoIds: getRecentVideoIds(5),
        topArtists: getTopArtists(5),
        excludeIds: getRecentVideoIds(10),
      };
      const res = await fetch("/api/recommendations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.results && data.results.length) {
          saveDiscoverCache(data.results);
          renderDiscoverList(data.results);
          return;
        }
      }
    } catch (err) {
      console.warn("Recommendations failed, falling back to trending:", err);
    }
  }

  listHeading.textContent = "Curated Spatial Mix";
  renderTrackSkeletons(trackListEl, 6);
  try {
    const res = await fetch("/api/trending");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const results = data.results || [];
    if (results.length) {
      saveDiscoverCache(results);
      renderDiscoverList(results);
      return;
    }
  } catch {
    // Fall through to cached tracks or clean offline card
  }

  const cached = loadDiscoverCache();
  if (cached.length) {
    listHeading.textContent = "Saved Spatial Mix (Offline Cache)";
    renderDiscoverList(cached);
    return;
  }

  renderDiscoverEmptyState(trackListEl, {
    title: "Catalog Offline",
    subtitle: "Connect to the internet to stream YouTube Music charts, or open your saved playlists.",
    retryLabel: "Reconnect",
    onRetry: () => loadDiscover(),
  });
}

// ================= TRANSPORT & AUDIO EVENTS =================
shuffleBtn?.addEventListener("click", toggleShuffle);
repeatBtn?.addEventListener("click", cycleRepeatMode);
autoRadioBtn?.addEventListener("click", toggleAutoRadio);

function togglePlayPauseSmooth() {
  if (isUsingYTPlayer && ytPlayer && typeof ytPlayer.getPlayerState === "function") {
    const st = ytPlayer.getPlayerState();
    if (st === (window.YT ? YT.PlayerState.PLAYING : 1)) {
      ytPlayer.pauseVideo();
    } else {
      ytPlayer.playVideo();
    }
    return;
  }
  if (!activeDeck.src && !isUsingYTPlayer) {
    if (queue.length > 0 && currentIndex >= 0 && currentIndex < queue.length) {
      playTrack(currentIndex);
      return;
    }
    if (discoverTracks.length) {
      queue = [...discoverTracks];
      playTrack(0);
      return;
    }
  }
  initWebAudio();
  const token = ++playRampToken;
  if (activeDeck.paused) {
    isPausingRamp = false;
    if (masterGain && audioCtx) {
      const now = audioCtx.currentTime;
      const targetGain = getEffectiveVolumeGain();
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(0.0001, Math.min(targetGain || 0.0001, masterGain.gain.value || 0.0001)), now);
      masterGain.gain.linearRampToValueAtTime(targetGain, now + 0.09);
    }
    activeDeck.play().catch(() => {});
  } else if (masterGain && audioCtx) {
    isPausingRamp = true;
    const now = audioCtx.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setValueAtTime(masterGain.gain.value, now);
    masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.09);
    setTimeout(() => {
      if (token !== playRampToken) return;
      isPausingRamp = false;
      activeDeck.pause();
      if (masterGain && audioCtx) {
        masterGain.gain.cancelScheduledValues(audioCtx.currentTime);
        masterGain.gain.setValueAtTime(getEffectiveVolumeGain(), audioCtx.currentTime);
      }
    }, 95);
  } else {
    isPausingRamp = false;
    activeDeck.pause();
  }
}

playBtn.addEventListener("click", togglePlayPauseSmooth);

prevBtn.addEventListener("click", () => {
  if (getCurrentPlaybackTime() > 3) {
    seekToSeconds(0);
  } else if (currentIndex > 0) {
    playTrack(currentIndex - 1);
  } else if (prefs.repeatMode === "all" && queue.length > 0) {
    playTrack(queue.length - 1);
  }
});

nextBtn.addEventListener("click", () => {
  advanceToNextTrack(false);
});

[audioA, audioB].forEach((deck) => {
  deck.addEventListener("loadedmetadata", () => {
    const fx = normalizeSoundFx(prefs.soundFx);
    applyDeckSpeedAndPitch(deck, fx.speed, fx.pitchLock);
    if (deck === activeDeck && !isUsingYTPlayer && Number.isFinite(deck.duration) && deck.duration > 0) {
      maybeRefreshMetadataWithDuration(currentTrack, deck.duration);
    }
  });

  deck.addEventListener("play", () => {
    if (deck !== activeDeck || isUsingYTPlayer) return;
    isPausingRamp = false;
    const fx = normalizeSoundFx(prefs.soundFx);
    applyDeckSpeedAndPitch(deck, fx.speed, fx.pitchLock);
    setPlayingVisualState(true);
    onPlaybackStateChanged(true);
  });

  deck.addEventListener("pause", () => {
    if (deck !== activeDeck || isUsingYTPlayer) return;
    setPlayingVisualState(false);
    onPlaybackStateChanged(false);
  });

  deck.addEventListener("ended", () => {
    if (deck !== activeDeck || isUsingYTPlayer) return;
    handleTrackEnded();
  });

  deck.addEventListener("error", (e) => {
    if (deck !== activeDeck || isUsingYTPlayer) return;
    onPlaybackStateChanged(false);
    const errCode = deck.error ? deck.error.code : "unknown";
    console.warn("Audio playback stream error:", e, "code:", errCode);
    if (currentTrack && !isUsingYTPlayer) {
      playViaYouTubeEmbed(currentTrack.videoId);
      return;
    }
    syncBadge.textContent = "STREAM ERROR";
    showToast("Audio error loading track. Trying next song...");
    setTimeout(() => advanceToNextTrack(true), 2000);
  });
});

function updateScrubPreview(clientX) {
  if (!scrubPreview) return;
  const dur = getEffectiveDuration();
  const { seconds, pct } = computeScrubPreview(clientX, seekBar.getBoundingClientRect(), dur);
  if (dur <= 0) {
    scrubPreview.classList.add("hidden");
    return;
  }
  scrubPreview.textContent = formatTime(seconds);
  scrubPreview.style.left = `${pct.toFixed(2)}%`;
  scrubPreview.classList.remove("hidden");
}

seekBar.addEventListener("input", () => {
  isScrubbing = true;
  syncRangeFill(seekBar);
  timeCurrent.textContent = formatTime(parseFloat(seekBar.value));
});

seekBar.addEventListener("mousemove", (e) => {
  updateScrubPreview(e.clientX);
});

seekBar.addEventListener("touchstart", (e) => {
  if (e.touches && e.touches[0]) updateScrubPreview(e.touches[0].clientX);
}, { passive: true });

seekBar.addEventListener("touchmove", (e) => {
  if (e.touches && e.touches[0]) updateScrubPreview(e.touches[0].clientX);
}, { passive: true });

seekBar.addEventListener("mouseleave", () => {
  scrubPreview?.classList.add("hidden");
});

seekBar.addEventListener("touchend", () => {
  scrubPreview?.classList.add("hidden");
});

seekBar.addEventListener("change", () => {
  seekToSeconds(parseFloat(seekBar.value));
  isScrubbing = false;
  scrubPreview?.classList.add("hidden");
});

volumeBar.addEventListener("input", () => {
  const val = parseFloat(volumeBar.value);
  syncRangeFill(volumeBar);
  if (val > 0) previousVolume = val;
  prefs.volume = val;
  savePrefs();
  updateVolumeIcon(val);
  applyVolumeOutput();
});

const HEADER_POPOVERS = [
  [vibePopover, vibeTrigger],
  [syncPopover, syncTrigger],
  [lyricStylePopover, lyricStyleBtn],
];

function closeHeaderPopovers() {
  HEADER_POPOVERS.forEach(([popoverEl, triggerEl]) => {
    popoverEl?.classList.add("hidden");
    triggerEl?.setAttribute("aria-expanded", "false");
    triggerEl?.classList.remove("open");
  });
}

function toggleHeaderPopover(popoverEl, triggerEl) {
  if (!popoverEl) return;
  const shouldOpen = popoverEl.classList.contains("hidden");
  closeHeaderPopovers();
  if (shouldOpen) {
    popoverEl.classList.remove("hidden");
    triggerEl?.setAttribute("aria-expanded", "true");
    triggerEl?.classList.add("open");
    if (isCinemaMode) resetCinemaInactivity();
  }
}

vibeTrigger?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleHeaderPopover(vibePopover, vibeTrigger);
});

syncTrigger?.addEventListener("click", (e) => {
  e.stopPropagation();
  toggleHeaderPopover(syncPopover, syncTrigger);
});

vibePills.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-vibe]");
  if (!btn) return;
  const preset = VIBE_PRESETS[btn.dataset.vibe];
  if (preset) applyVibe(preset, false);
  closeHeaderPopovers();
});

document.querySelectorAll(".sync-step-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const delta = parseFloat(btn.dataset.delta);
    if (!isNaN(delta)) applyOffsetDelta(delta);
  });
});

syncResetBtn?.addEventListener("click", resetOffset);
syncPopoverVal?.addEventListener("click", resetOffset);

// ================= AUTOMATIC IMMERSIVE CINEMA MODE =================
const CINEMA_AUTO_TRIGGER_MS = 10000;
const CINEMA_IDLE_TIMEOUT_MS = 3000;

let isCinemaMode = false;
let userExitedCinemaManually = false;
let cinemaCountdownTimer = null;
let cinemaIdleTimer = null;

function onPlaybackStateChanged(isPlaying) {
  clearTimeout(cinemaCountdownTimer);
  cinemaCountdownTimer = null;
  if (!isPlaying || isCinemaMode || userExitedCinemaManually) return;

  cinemaCountdownTimer = setTimeout(() => {
    const stillPlaying = isUsingYTPlayer
      ? Boolean(ytPlayer && ytPlayer.getPlayerState && ytPlayer.getPlayerState() === YT.PlayerState.PLAYING)
      : Boolean(activeDeck && !activeDeck.paused && !activeDeck.ended && Number.isFinite(activeDeck.currentTime) && activeDeck.currentTime > 0);

    if (stillPlaying && !isCinemaMode && !userExitedCinemaManually) {
      enterCinemaMode(true);
    }
  }, CINEMA_AUTO_TRIGGER_MS);
}

function enterCinemaMode(isAuto = false) {
  if (isCinemaMode) return;
  isCinemaMode = true;
  clearTimeout(cinemaCountdownTimer);
  cinemaCountdownTimer = null;

  appShell.classList.add("cinema-mode");
  cinemaHud?.classList.remove("hidden");
  closeHeaderPopovers();
  const immText = immersionBtn?.querySelector(".immersion-text");
  if (immText) immText.textContent = "Exit";

  try {
    if (!document.fullscreenElement) {
      const p = document.documentElement.requestFullscreen?.();
      if (p && typeof p.catch === "function") p.catch(() => {});
    }
  } catch {}

  setTimeout(() => window.dispatchEvent(new Event("resize")), 250);
  setTimeout(() => window.dispatchEvent(new Event("resize")), 550);
  resetCinemaInactivity();
  if (isAuto) showToast("Cinema Mode activated");
}

function exitCinemaMode(manual = true) {
  if (!isCinemaMode) return;
  isCinemaMode = false;
  if (manual) userExitedCinemaManually = true;

  clearTimeout(cinemaCountdownTimer);
  clearTimeout(cinemaIdleTimer);
  cinemaCountdownTimer = null;
  cinemaIdleTimer = null;

  appShell.classList.remove("cinema-mode", "cinema-idle");
  cinemaHud?.classList.add("hidden");
  closeHeaderPopovers();
  const immText = immersionBtn?.querySelector(".immersion-text");
  if (immText) immText.textContent = "Cinema";

  if (document.fullscreenElement) {
    try { document.exitFullscreen?.().catch(() => {}); } catch {}
  }

  setTimeout(() => window.dispatchEvent(new Event("resize")), 250);
  setTimeout(() => window.dispatchEvent(new Event("resize")), 550);
  if (manual) showToast("Restored sidebar and playlist view");
}

function resetCinemaInactivity() {
  if (!isCinemaMode) return;
  appShell.classList.remove("cinema-idle");
  clearTimeout(cinemaIdleTimer);
  cinemaIdleTimer = setTimeout(() => {
    if (isCinemaMode) {
      closeHeaderPopovers();
      appShell.classList.add("cinema-idle");
    }
  }, CINEMA_IDLE_TIMEOUT_MS);
}

function toggleFullscreen() {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().then(() => updateFullscreenBtnState(true)).catch(() => {
      showToast("Fullscreen not allowed by browser");
    });
  } else {
    document.exitFullscreen?.().then(() => updateFullscreenBtnState(false)).catch(() => {});
  }
}

function updateFullscreenBtnState(isFs) {
  const expandIcon = cinemaFsBtn?.querySelector(".fs-expand");
  const compressIcon = cinemaFsBtn?.querySelector(".fs-compress");
  const fsText = cinemaFsBtn?.querySelector(".fs-text");
  if (expandIcon) expandIcon.classList.toggle("hidden", isFs);
  if (compressIcon) compressIcon.classList.toggle("hidden", !isFs);
  if (fsText) fsText.textContent = isFs ? "Exit Fullscreen" : "Fullscreen";
}

document.addEventListener("fullscreenchange", () => updateFullscreenBtnState(Boolean(document.fullscreenElement)));
window.addEventListener("mousemove", () => { if (isCinemaMode) resetCinemaInactivity(); }, { passive: true });
window.addEventListener("touchstart", () => { if (isCinemaMode) resetCinemaInactivity(); }, { passive: true });

immersionBtn?.addEventListener("click", () => (isCinemaMode ? exitCinemaMode(true) : enterCinemaMode(false)));
cinemaFxBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  syncAudioFxUI();
  audioFxModal?.classList.remove("hidden");
});
cinemaExitBtn?.addEventListener("click", (e) => { e.stopPropagation(); exitCinemaMode(true); });
cinemaFsBtn?.addEventListener("click", (e) => { e.stopPropagation(); toggleFullscreen(); });
cinemaQueueBtn?.addEventListener("click", (e) => { e.stopPropagation(); toggleQueueDrawer(); });
queueToggleBtn?.addEventListener("click", (e) => { e.stopPropagation(); toggleQueueDrawer(); });
queueCloseBtn?.addEventListener("click", () => toggleQueueDrawer(false));
queueBackdrop?.addEventListener("click", () => toggleQueueDrawer(false));
queueClearBtn?.addEventListener("click", clearQueue);
sidebarQueueClearBtn?.addEventListener("click", clearQueue);

// Context Menu Listeners
contextMenu?.addEventListener("click", (e) => {
  const item = e.target.closest(".context-menu-item");
  if (!item || !activeContextTrack) return;
  const action = item.dataset.action;

  if (action === "play-now") {
    unshuffledQueue = null;
    if (activeContextOptions?.sourceList && typeof activeContextOptions?.index === "number") {
      queue = [...activeContextOptions.sourceList];
      playTrack(activeContextOptions.index);
    } else {
      queue = [activeContextTrack];
      playTrack(0);
    }
    closeContextMenu();
  } else if (action === "play-next") {
    playNext(activeContextTrack);
    closeContextMenu();
  } else if (action === "add-queue") {
    addToQueue(activeContextTrack);
    closeContextMenu();
  } else if (action === "add-playlist") {
    const tr = activeContextTrack;
    closeContextMenu();
    openAddModal(tr);
  } else if (action === "remove-item") {
    if (activeContextOptions?.removable && activeContextOptions?.playlistId) {
      removeTrackFromPlaylist(activeContextOptions.playlistId, activeContextTrack.videoId);
    } else if (activeContextOptions?.queueIndex !== undefined) {
      removeFromQueue(activeContextOptions.queueIndex);
    }
    closeContextMenu();
  }
});

window.addEventListener("click", (e) => {
  if (
    !e.target.closest("#vibe-menu-wrap") &&
    !e.target.closest("#sync-menu-wrap") &&
    !e.target.closest("#lyric-style-menu-wrap")
  ) {
    closeHeaderPopovers();
  }
  if (contextMenu && !contextMenu.classList.contains("hidden")) {
    if (!e.target.closest("#context-menu") && !e.target.closest(".track-menu-btn")) {
      closeContextMenu();
    }
  }
});
window.addEventListener("scroll", () => {
  closeContextMenu();
  closeHeaderPopovers();
}, { passive: true });

function prewarmNextTrack(curTime, effectiveDuration) {
  if (!currentTrack || !(effectiveDuration > 25) || effectiveDuration - curTime > 18) return;
  const nextIdx = getNextTrackIndex();
  if (nextIdx === null || nextIdx === currentIndex) return;
  const nextTrack = queue[nextIdx];
  if (!nextTrack || !nextTrack.videoId || prewarmedIds.has(nextTrack.videoId)) return;

  prewarmedIds.add(nextTrack.videoId);
  if (prewarmedIds.size > 40) {
    const first = prewarmedIds.values().next().value;
    if (first) prewarmedIds.delete(first);
  }
  const encodedId = encodeURIComponent(nextTrack.videoId);
  fetch(`/api/track/${encodedId}/meta`).catch(() => {});
  if (!isUsingYTPlayer && isLocalOrLanHostname(window.location.hostname)) {
    fetch(`/api/stream/${encodedId}`, { method: "HEAD" }).catch(() => {});
  }
}

// ================= COMMAND PALETTE, SHORTCUTS & DOCUMENT PIP =================
let cmdSelectedIdx = 0;
let cmdRenderedItems = [];
let cmdRemoteTracks = [];
let cmdSearchTimer = null;
let cmdSearchAbort = null;

function getCommandTracksPool() {
  const histPlays = loadHistory().plays || [];
  return [
    ...(currentTrack ? [currentTrack] : []),
    ...queue,
    ...discoverTracks,
    ...cmdRemoteTracks,
    ...histPlays,
  ];
}

function renderCommandPalette() {
  if (!cmdPaletteList) return;
  const query = cmdPaletteInput ? cmdPaletteInput.value : "";
  const fxMatch = detectSoundPresetMatch(normalizeSoundFx(prefs.soundFx));
  const items = buildCommandItems({
    query,
    tracks: getCommandTracksPool(),
    playlists,
    vibes: Object.values(VIBE_PRESETS),
    soundModes: Object.values(SOUND_MODE_PRESETS),
    lyricsStyles: Object.values(LYRICS_STYLES),
    currentVibeId,
    currentSoundModeId: fxMatch,
    currentLyricsStyleId: normalizeLyricsStyle(prefs.lyricsStyle),
    pipSupported: "documentPictureInPicture" in window,
  });
  cmdRenderedItems = items;
  if (cmdSelectedIdx >= items.length) cmdSelectedIdx = Math.max(0, items.length - 1);
  if (!items.length) {
    cmdPaletteList.innerHTML = `<div class="empty-msg">No matching tracks or commands</div>`;
    return;
  }
  const showSections = !query.trim();
  const groupLabels = {
    Action: "Quick Actions",
    Track: "Tracks",
    Playlist: "Playlists",
    Vibe: "Atmospheres",
    "Sound Mode": "Sound Modes",
    Lyrics: "Lyrics Styles",
    Timer: "Sleep Timer",
    Atmosphere: "Visual FX",
  };
  let lastGroup = "";
  cmdPaletteList.innerHTML = items.map((item, idx) => {
    let headerHtml = "";
    if (showSections && item.kind !== lastGroup) {
      lastGroup = item.kind;
      const heading = groupLabels[item.kind] || item.kind;
      headerHtml = `<div class="cmd-section-title" role="presentation">${escapeHtml(heading)}</div>`;
    }
    const shortcutHtml = item.shortcut ? `<kbd class="cmd-kbd">${escapeHtml(item.shortcut)}</kbd>` : "";
    return `${headerHtml}
    <button type="button" class="cmd-item${idx === cmdSelectedIdx ? " selected" : ""}" data-cmd-idx="${idx}" role="option" aria-selected="${idx === cmdSelectedIdx ? "true" : "false"}">
      <div class="cmd-item-main">
        <div class="cmd-item-title">${escapeHtml(item.title)}</div>
        <div class="cmd-item-sub">${escapeHtml(item.subtitle || "")}</div>
      </div>
      <div class="cmd-item-right">
        ${shortcutHtml}
        <span class="cmd-item-kind">${escapeHtml(item.kind)}</span>
      </div>
    </button>`;
  }).join("");
}

function closeCommandPalette() {
  cmdPaletteModal?.classList.add("hidden");
  clearTimeout(cmdSearchTimer);
  if (cmdSearchAbort) {
    try { cmdSearchAbort.abort(); } catch {}
    cmdSearchAbort = null;
  }
}

function openCommandPalette() {
  if (!cmdPaletteModal) return;
  closeHeaderPopovers();
  closeContextMenu();
  cmdSelectedIdx = 0;
  cmdRemoteTracks = [];
  if (cmdPaletteInput) cmdPaletteInput.value = "";
  cmdPaletteModal.classList.remove("hidden");
  renderCommandPalette();
  setTimeout(() => cmdPaletteInput?.focus(), 20);
}

function executeCommandItem(item) {
  if (!item) return;
  closeCommandPalette();
  switch (item.action) {
    case "play-pause":
      togglePlayPauseSmooth();
      break;
    case "next":
      advanceToNextTrack(false);
      break;
    case "prev":
      prevBtn.click();
      break;
    case "cinema":
      if (isCinemaMode) exitCinemaMode(true);
      else enterCinemaMode(false);
      break;
    case "pip":
      toggleDocumentPiP();
      break;
    case "fx-sound":
      switchFxTab("sound");
      audioFxModal?.classList.remove("hidden");
      break;
    case "fx-atmosphere":
      switchFxTab("atmosphere");
      audioFxModal?.classList.remove("hidden");
      break;
    case "history":
      switchTab("history");
      if (window.innerWidth <= 960) setMobileView("discover");
      break;
    case "account":
      openAuthModal();
      break;
    case "shuffle":
      toggleShuffle();
      break;
    case "repeat":
      cycleRepeatMode();
      break;
    case "sleep-15":
      setSleepTimer("15");
      break;
    case "sleep-30":
      setSleepTimer("30");
      break;
    case "sleep-off":
      setSleepTimer("off");
      break;
    case "snow-toggle": {
      const curr = normalizeSnowMode(prefs.winterSnow);
      const next = curr === "off" ? "gentle" : "off";
      prefs.winterSnow = next;
      savePrefs();
      applyVisualPreferences();
      syncAudioFxUI();
      showToast(`Winter Snow: ${SNOW_MODES[next].label}`);
      break;
    }
    case "winter-snow": {
      const next = normalizeSnowMode(item.payload);
      prefs.winterSnow = next;
      savePrefs();
      applyVisualPreferences();
      syncAudioFxUI();
      showToast(`Winter Snow: ${SNOW_MODES[next].label}`);
      break;
    }
    case "sound-mode": {
      const preset = SOUND_MODE_PRESETS[item.payload];
      if (!preset) break;
      prefs.soundFx = normalizeSoundFx(preset);
      savePrefs();
      applySoundFxSettings();
      syncAudioFxUI();
      showToast(`Sound Mode: ${preset.label}`);
      break;
    }
    case "vibe": {
      const preset = VIBE_PRESETS[item.payload];
      if (!preset) break;
      applyVibe(preset, false);
      showToast(`Vibe: ${preset.label}`);
      break;
    }
    case "lyrics-style": {
      setLyricsStyle(item.payload, true);
      break;
    }
    case "playlist":
      switchTab("playlists");
      renderPlaylistDetail(item.payload);
      if (window.innerWidth <= 960) setMobileView("discover");
      break;
    case "track": {
      const tr = item.payload;
      if (!tr || !tr.videoId) break;
      const qIdx = queue.findIndex((t) => t && t.videoId === tr.videoId);
      if (qIdx >= 0) {
        playTrack(qIdx);
      } else {
        const dIdx = discoverTracks.findIndex((t) => t && t.videoId === tr.videoId);
        if (dIdx >= 0) playTrackList(discoverTracks, dIdx);
        else playTrackList([tr], 0);
      }
      break;
    }
    default:
      break;
  }
}

cmdKTrigger?.addEventListener("click", openCommandPalette);
cmdPaletteClose?.addEventListener("click", closeCommandPalette);
cmdPaletteModal?.addEventListener("click", (e) => {
  if (e.target === cmdPaletteModal) closeCommandPalette();
});
cmdPaletteList?.addEventListener("click", (e) => {
  const btn = e.target.closest(".cmd-item");
  if (!btn) return;
  const idx = parseInt(btn.dataset.cmdIdx || "-1", 10);
  if (idx >= 0 && cmdRenderedItems[idx]) executeCommandItem(cmdRenderedItems[idx]);
});
cmdPaletteInput?.addEventListener("input", () => {
  cmdSelectedIdx = 0;
  renderCommandPalette();
  clearTimeout(cmdSearchTimer);
  const q = cmdPaletteInput.value.trim();
  if (q.length < 2) {
    cmdRemoteTracks = [];
    if (cmdSearchAbort) {
      try { cmdSearchAbort.abort(); } catch {}
      cmdSearchAbort = null;
    }
    return;
  }
  cmdSearchTimer = setTimeout(async () => {
    if (cmdSearchAbort) {
      try { cmdSearchAbort.abort(); } catch {}
    }
    cmdSearchAbort = new AbortController();
    try {
      const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal: cmdSearchAbort.signal });
      if (!res.ok) return;
      const data = await res.json();
      if (!cmdPaletteModal || cmdPaletteModal.classList.contains("hidden")) return;
      if (cmdPaletteInput.value.trim() !== q) return;
      cmdRemoteTracks = Array.isArray(data.results) ? data.results.slice(0, 8) : [];
      renderCommandPalette();
    } catch {}
  }, 260);
});
cmdPaletteInput?.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    closeCommandPalette();
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    if (cmdRenderedItems.length) {
      cmdSelectedIdx = (cmdSelectedIdx + 1) % cmdRenderedItems.length;
      renderCommandPalette();
      cmdPaletteList?.querySelector(".cmd-item.selected")?.scrollIntoView({ block: "nearest" });
    }
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (cmdRenderedItems.length) {
      cmdSelectedIdx = (cmdSelectedIdx - 1 + cmdRenderedItems.length) % cmdRenderedItems.length;
      renderCommandPalette();
      cmdPaletteList?.querySelector(".cmd-item.selected")?.scrollIntoView({ block: "nearest" });
    }
  } else if (e.key === "Enter") {
    e.preventDefault();
    if (cmdRenderedItems[cmdSelectedIdx]) executeCommandItem(cmdRenderedItems[cmdSelectedIdx]);
  }
});

function showShortcutsDialog() {
  openDialog({
    title: "Keyboard Shortcuts",
    message: [
      "Space — Play / Pause",
      "Cmd/Ctrl + K — Command Palette",
      "← / → — Seek -5s / +5s",
      "[ / ] — Lyric sync -0.1s / +0.1s (Shift: ±0.5s)",
      "\\ — Reset lyric sync offset",
      "S — Toggle Shuffle",
      "R — Cycle Repeat mode",
      "T — Tap Beat Sync tempo",
      "? — Show Shortcuts",
      "Esc — Close modals & Cinema Mode",
    ].join("\n"),
    mode: "alert",
    confirmLabel: "Got it",
  });
}

function syncPiPWindow() {
  if (!pipWin || pipWin.closed) {
    pipWin = null;
    return;
  }
  const doc = pipWin.document;
  const rootStyle = doc.body.style;
  const isPastel = prefs.themeSkin === "pastel";
  const colors = Array.isArray(currentPalette) && currentPalette.length >= 2
    ? currentPalette
    : (VIBE_PRESETS[currentVibeId]?.default_colors || ["#101424", "#ec4899", "#38bdf8"]);

  if (isPastel) {
    rootStyle.setProperty("--pip-bg1", "#fff4fb");
    rootStyle.setProperty("--pip-bg2", "#ece9ff");
    rootStyle.setProperty("--pip-fg", "#231638");
    rootStyle.setProperty("--pip-accent", "#ec4899");
  } else {
    rootStyle.setProperty("--pip-bg1", colors[0] || "#101424");
    rootStyle.setProperty("--pip-bg2", "#070911");
    rootStyle.setProperty("--pip-fg", "#f8fafc");
    rootStyle.setProperty("--pip-accent", colors[1] || "#38bdf8");
  }

  const artEl = doc.getElementById("pip-art");
  const titleEl = doc.getElementById("pip-title");
  const artistEl = doc.getElementById("pip-artist");
  const playEl = doc.getElementById("pip-play");
  if (titleEl) titleEl.textContent = currentTrack?.title || "Nothing Playing";
  if (artistEl) artistEl.textContent = currentTrack?.artist || "AURA Music";
  if (artEl) {
    const nextSrc = currentTrack?.thumbnail || "";
    if (nextSrc && artEl.src !== nextSrc) artEl.src = nextSrc;
    artEl.style.display = nextSrc ? "block" : "none";
  }
  if (playEl) {
    const isPlayingNow = document.body.getAttribute("data-playing") === "true";
    playEl.innerHTML = isPlayingNow
      ? '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>'
      : '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>';
  }
}

function syncPiPLyric() {
  if (!pipWin || pipWin.closed) return;
  const idx = lyricsEngine.activeLineIdx;
  const lineObj = idx >= 0 ? lyricsEngine.lines[idx] : null;
  let text = currentTrack ? "Listening..." : "Select a track to start listening";
  if (lineObj) {
    text = (lyricsEngine.scriptInfo?.hasIndic && lyricsEngine.scriptMode === "roman" && lineObj.romanText)
      ? lineObj.romanText
      : lineObj.text;
  }
  const key = `${currentTrack?.videoId || ""}:${idx}:${text}`;
  if (key === lastPiPLyricKey) return;
  lastPiPLyricKey = key;
  const lyricEl = pipWin.document.getElementById("pip-lyric");
  if (lyricEl) lyricEl.textContent = text;
}

async function toggleDocumentPiP() {
  if (!("documentPictureInPicture" in window)) {
    showToast("Floating Mini Player requires a Chromium desktop browser");
    return;
  }
  if (pipWin && !pipWin.closed) {
    pipWin.close();
    pipWin = null;
    return;
  }
  try {
    const win = await window.documentPictureInPicture.requestWindow({
      width: 340,
      height: 176,
    });
    pipWin = win;
    lastPiPLyricKey = "";
    win.document.title = "AURA Mini Player";
    const style = win.document.createElement("style");
    style.textContent = `
      * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Plus Jakarta Sans", "Inter", sans-serif; }
      body {
        min-height: 100vh; display: flex; flex-direction: column; justify-content: space-between; gap: 10px;
        padding: 12px 14px;
        background: linear-gradient(145deg, var(--pip-bg1, #101424), var(--pip-bg2, #070911));
        color: var(--pip-fg, #f8fafc); overflow: hidden; user-select: none;
      }
      .pip-top { display: flex; align-items: center; gap: 11px; min-width: 0; }
      .pip-art {
        width: 48px; height: 48px; border-radius: 10px; object-fit: cover; flex-shrink: 0;
        box-shadow: 0 6px 18px rgba(0,0,0,0.38); background: rgba(255,255,255,0.08);
      }
      .pip-meta { min-width: 0; flex: 1; }
      .pip-title { font-size: 13.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .pip-artist { font-size: 11.5px; opacity: 0.72; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
      .pip-lyric {
        font-size: 12px; font-weight: 600; line-height: 1.32; color: var(--pip-accent, #38bdf8);
        display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; min-height: 31px;
      }
      .pip-controls { display: flex; align-items: center; justify-content: center; gap: 14px; }
      .pip-btn {
        width: 34px; height: 34px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.16);
        background: rgba(255,255,255,0.10); color: inherit; cursor: pointer;
        display: inline-flex; align-items: center; justify-content: center; transition: transform 0.12s ease, background 0.15s ease;
      }
      .pip-btn:hover { background: rgba(255,255,255,0.22); transform: scale(1.06); }
      .pip-btn.primary { width: 38px; height: 38px; background: var(--pip-accent, #ec4899); color: #fff; border-color: transparent; }
      .pip-btn svg { width: 17px; height: 17px; }
    `;
    win.document.head.appendChild(style);
    win.document.body.innerHTML = `
      <div class="pip-top">
        <img id="pip-art" class="pip-art" alt="" referrerpolicy="no-referrer" />
        <div class="pip-meta">
          <div id="pip-title" class="pip-title">Nothing Playing</div>
          <div id="pip-artist" class="pip-artist">AURA Music</div>
        </div>
      </div>
      <div id="pip-lyric" class="pip-lyric">Select a track to start listening</div>
      <div class="pip-controls">
        <button id="pip-prev" class="pip-btn" type="button" title="Previous">
          <svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 6h2v12H6zm3.5 6l8.5 6V6z"/></svg>
        </button>
        <button id="pip-play" class="pip-btn primary" type="button" title="Play / Pause"></button>
        <button id="pip-next" class="pip-btn" type="button" title="Next">
          <svg viewBox="0 0 24 24"><path fill="currentColor" d="M6 18l8.5-6L6 6v12zM16 6v12h2V6h-2z"/></svg>
        </button>
      </div>
    `;
    win.document.getElementById("pip-prev")?.addEventListener("click", () => prevBtn.click());
    win.document.getElementById("pip-play")?.addEventListener("click", () => togglePlayPauseSmooth());
    win.document.getElementById("pip-next")?.addEventListener("click", () => advanceToNextTrack(false));
    win.addEventListener("pagehide", () => {
      if (pipWin === win) pipWin = null;
    });
    syncPiPWindow();
    syncPiPLyric();
  } catch {
    pipWin = null;
    showToast("Could not open floating mini player");
  }
}

pipBtn?.addEventListener("click", toggleDocumentPiP);

window.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && (e.key === "k" || e.key === "K")) {
    e.preventDefault();
    if (cmdPaletteModal && !cmdPaletteModal.classList.contains("hidden")) closeCommandPalette();
    else openCommandPalette();
    return;
  }

  if (e.key === "Escape" && authModal && !authModal.classList.contains("hidden")) {
    e.preventDefault();
    closeAuthModal();
    return;
  }

  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA") return;

  if (e.key === "Escape" || e.code === "Escape") {
    if (cmdPaletteModal && !cmdPaletteModal.classList.contains("hidden")) { closeCommandPalette(); return; }
    if (
      (vibePopover && !vibePopover.classList.contains("hidden")) ||
      (syncPopover && !syncPopover.classList.contains("hidden")) ||
      (lyricStylePopover && !lyricStylePopover.classList.contains("hidden"))
    ) {
      closeHeaderPopovers();
      return;
    }
    if (contextMenu && !contextMenu.classList.contains("hidden")) { closeContextMenu(); return; }
    if (dialogModal && !dialogModal.classList.contains("hidden")) { closeDialog(null); return; }
    if (authModal && !authModal.classList.contains("hidden")) { closeAuthModal(); return; }
    if (audioFxModal && !audioFxModal.classList.contains("hidden")) { audioFxModal.classList.add("hidden"); return; }
    if (lrcModal && !lrcModal.classList.contains("hidden")) { lrcModal.classList.add("hidden"); return; }
    if (cardModal && !cardModal.classList.contains("hidden")) { cardModal.classList.add("hidden"); return; }
    if (queueDrawer && !queueDrawer.classList.contains("hidden")) { toggleQueueDrawer(false); return; }
    if (isCinemaMode) { exitCinemaMode(true); return; }
  }

  if (isCinemaMode) resetCinemaInactivity();
  if (e.code === "Space") {
    e.preventDefault();
    playBtn.click();
  } else if (e.key === "?") {
    e.preventDefault();
    showShortcutsDialog();
  } else if (e.code === "ArrowRight") {
    seekToSeconds(getCurrentPlaybackTime() + 5);
  } else if (e.code === "ArrowLeft") {
    seekToSeconds(Math.max(0, getCurrentPlaybackTime() - 5));
  } else if (e.key === "[") {
    e.preventDefault();
    applyOffsetDelta(e.shiftKey ? -0.50 : -0.10);
  } else if (e.key === "]") {
    e.preventDefault();
    applyOffsetDelta(e.shiftKey ? 0.50 : 0.10);
  } else if (e.key === "\\") {
    e.preventDefault();
    resetOffset();
  } else if (e.key === "s" || e.key === "S") {
    toggleShuffle();
  } else if (e.key === "r" || e.key === "R") {
    cycleRepeatMode();
  } else if (e.key === "t" || e.key === "T") {
    handleTapTempo(true);
  }
});

// ================= 60FPS SYNC LOOP =================
let lastBeatCssVal = "";
let lastDownbeatCssVal = "";
let lastBeatPeriodCss = "";
let lastBpmText = "";
let lastBpmSrcText = "";
let lastBpmRefreshMs = 0;

function applyBeatCssVars(pulse, downbeat, bpm) {
  const pulseStr = pulse.toFixed(3);
  const downStr = downbeat.toFixed(3);
  const periodStr = `${(60 / Math.max(45, bpm || 118)).toFixed(3)}s`;

  if (pulseStr !== lastBeatCssVal) {
    lastBeatCssVal = pulseStr;
    document.documentElement.style.setProperty("--beat", pulseStr);
    artContainer.style.setProperty("--beat", pulseStr);
  }
  if (downStr !== lastDownbeatCssVal) {
    lastDownbeatCssVal = downStr;
    document.documentElement.style.setProperty("--downbeat", downStr);
    artContainer.style.setProperty("--downbeat", downStr);
  }
  if (periodStr !== lastBeatPeriodCss) {
    lastBeatPeriodCss = periodStr;
    document.documentElement.style.setProperty("--beat-period", periodStr);
  }
}

function updateBeatTempoUI(beatState, isPlaying, force = false) {
  if (!audioFxModal || (!force && audioFxModal.classList.contains("hidden"))) return;

  if (beatLed) {
    const raw = isPlaying && beatState ? beatState.rawPulse : 0;
    const isLit = raw > 0.32;
    beatLed.classList.toggle("lit", isLit);
    beatLed.style.transform = `scale(${(1 + raw * 0.45).toFixed(2)})`;
  }

  const now = performance.now();
  if (!force && now - lastBpmRefreshMs < 140) return;
  lastBpmRefreshMs = now;

  const hasTap = beatState?.bpmSource === "tap";
  const showBpm = Boolean(beatState && (isPlaying || hasTap));
  const bpmText = showBpm ? `${beatState.bpm} BPM` : "-- BPM";
  const srcMap = {
    live: "LIVE",
    tap: "TAP",
    detecting: "SYNC...",
    est: "EST",
  };
  const srcText = beatState ? (srcMap[beatState.bpmSource] || "AUTO") : "AUTO";

  if (beatBpmVal && bpmText !== lastBpmText) {
    lastBpmText = bpmText;
    beatBpmVal.textContent = bpmText;
  }
  if (beatBpmSource && srcText !== lastBpmSrcText) {
    lastBpmSrcText = srcText;
    beatBpmSource.textContent = srcText;
  }
  beatAutoBtn?.classList.toggle("hidden", !hasTap);
}

function mainLoop(now) {
  requestAnimationFrame(mainLoop);

  const isYtPlaying = Boolean(
    isUsingYTPlayer &&
    ytPlayer &&
    typeof ytPlayer.getPlayerState === "function" &&
    ytPlayer.getPlayerState() === (window.YT ? YT.PlayerState.PLAYING : 1)
  );
  const isPlaying = isYtPlaying || !activeDeck.paused;
  const curTime = getCurrentPlaybackTime();
  const effectiveDuration = getEffectiveDuration();

  // Check dual-deck crossfade trigger for direct streams
  if (
    !isUsingYTPlayer &&
    !isCrossfading &&
    prefs.crossfadeSec > 0 &&
    !activeDeck.paused &&
    Number.isFinite(activeDeck.duration) &&
    activeDeck.duration > prefs.crossfadeSec + 3
  ) {
    const rate = Math.max(0.5, Number(activeDeck.playbackRate) || 1.0);
    const remaining = (activeDeck.duration - activeDeck.currentTime) / rate;
    if (remaining > 0 && remaining <= prefs.crossfadeSec) {
      const nextIdx = getNextTrackIndex();
      if (nextIdx !== null && nextIdx !== currentIndex) {
        triggerCrossfade(nextIdx);
      }
    }
  }

  const hasAnalyser = !isUsingYTPlayer && Boolean(analyser && freqData && freqData.length >= 16);
  const currentRate = getActivePlaybackRate();
  let frameHigh = 0;
  let frameBeatPulse = 0;
  let frameDownbeat = 0;

  if (isPlaying) {
    let bNorm = 0;
    let mNorm = 0;
    let hNorm = 0;
    let hasLiveFFT = false;

    if (hasAnalyser) {
      analyser.getByteFrequencyData(freqData);
      let bass = 0, mid = 0, high = 0;
      for (let i = 0; i < 6; i++) bass += freqData[i];
      for (let i = 6; i < 33; i++) mid += freqData[i];
      for (let i = 33; i < 106; i++) high += freqData[i];

      bNorm = bass / (6 * 255);
      mNorm = mid / (27 * 255);
      hNorm = high / (73 * 255);

      if (bNorm + mNorm + hNorm < 0.008) {
        silentFftFrames += 1;
      } else {
        silentFftFrames = 0;
      }
      hasLiveFFT = silentFftFrames < 120;
    } else {
      silentFftFrames = 0;
    }

    const beatState = beatEngine.update(now, hasLiveFFT ? freqData : null, {
      isPlaying: true,
      hasLiveFFT,
      vibeId: currentVibeId,
      enabled: prefs.beatSync !== false,
      intensity: prefs.beatIntensity || "balanced",
      playbackRate: currentRate,
    });
    lastBeatState = beatState;

    if (!hasLiveFFT) {
      bNorm = beatState.synthBands.bass;
      mNorm = beatState.synthBands.mid;
      hNorm = beatState.synthBands.high;
    }

    smoothBass += (bNorm - smoothBass) * 0.28;
    smoothMid += (mNorm - smoothMid) * 0.22;

    const beatPulse = beatState.pulse;
    const downbeat = beatState.downbeat;
    frameHigh = hNorm;
    frameBeatPulse = beatPulse;
    frameDownbeat = downbeat;
    scene3D.updateAudio(bNorm, mNorm, hNorm, beatPulse, downbeat, beatState.phase);
    snowOverlay.updateAudio(bNorm, hNorm, beatPulse);
    applyBeatCssVars(beatPulse, downbeat, beatState.bpm);
    artContainer.style.setProperty("--bass", smoothBass.toFixed(3));
    artContainer.style.setProperty("--mid", smoothMid.toFixed(3));

    drawCoverSpectrumHalo(now, bNorm, mNorm, hNorm, true, beatState, hasLiveFFT);
    updateBeatTempoUI(beatState, true);
    updateMediaSessionPosition(false);
    prewarmNextTrack(curTime, effectiveDuration);
    trackQualifiedPlayTime(now);
  } else {
    if (activePlayLog.lastTickMs > 0) activePlayLog.lastTickMs = 0;
    silentFftFrames = 0;
    const beatState = beatEngine.update(now, null, {
      isPlaying: false,
      hasLiveFFT: false,
      vibeId: currentVibeId,
      enabled: prefs.beatSync !== false,
      intensity: prefs.beatIntensity || "balanced",
      playbackRate: currentRate,
    });
    lastBeatState = beatState;

    smoothBass *= 0.85;
    smoothMid *= 0.85;
    scene3D.updateAudio(0.11, 0.09, 0.06, 0, 0, beatState.phase);
    snowOverlay.updateAudio(0, 0, 0);
    applyBeatCssVars(0, 0, beatState.bpm);
    artContainer.style.setProperty("--bass", smoothBass.toFixed(3));
    artContainer.style.setProperty("--mid", smoothMid.toFixed(3));
    drawCoverSpectrumHalo(now, 0.03, 0.02, 0.02, false, beatState, false);
    updateBeatTempoUI(beatState, false);
  }

  if (sleepEndMs > 0 && sleepTimerMode !== "off" && sleepTimerMode !== "eot") {
    const remainingMs = sleepEndMs - Date.now();
    if (remainingMs <= 0) {
      sleepTimerMode = "off";
      sleepEndMs = 0;
      sleepFadeFactor = 1.0;
      if (isUsingYTPlayer && ytPlayer && typeof ytPlayer.pauseVideo === "function") {
        ytPlayer.pauseVideo();
      } else {
        isPausingRamp = false;
        activeDeck.pause();
      }
      applyVolumeOutput();
      updateSleepTimerUI(true);
      showToast("Sleep timer paused playback");
    } else {
      if (remainingMs <= 10000) {
        sleepFadeFactor = Math.max(0, Math.min(1, remainingMs / 10000));
        applyVolumeOutput();
      } else if (sleepFadeFactor !== 1.0) {
        sleepFadeFactor = 1.0;
        applyVolumeOutput();
      }
      updateSleepTimerUI(false);
    }
  }

  if (effectiveDuration > 0) {
    seekBar.max = effectiveDuration;
    timeTotal.textContent = formatTime(effectiveDuration);
  }

  if (!isScrubbing && Number.isFinite(curTime)) {
    seekBar.value = curTime;
    syncRangeFill(seekBar);
    timeCurrent.textContent = formatTime(curTime);
  }

  if (miniProgressFill && effectiveDuration > 0 && Number.isFinite(curTime)) {
    const pct = Math.min(100, Math.max(0, (curTime / effectiveDuration) * 100));
    miniProgressFill.style.width = `${pct.toFixed(2)}%`;
  }

  if (Number.isFinite(curTime) && (curTime > 0 || isPlaying)) {
    lyricsEngine.update(curTime);
  }
  updateTerminalTelemetry(Number.isFinite(curTime) ? curTime : 0);
  if (!document.hidden) {
    lyricsFxOverlay.render(now, {
      bass: isPlaying ? smoothBass : 0,
      mid: isPlaying ? smoothMid : 0,
      high: frameHigh,
      beatPulse: frameBeatPulse,
      downbeat: frameDownbeat,
      isPlaying,
    });
  }
  syncPiPLyric();
}

let activeHaloAccent1 = "#ec4899";
let activeHaloAccent2 = "#06b6d4";

function drawCoverSpectrumHalo(now, bass, mid, high, isPlaying, beatState = null, hasLiveFFTArg = null) {
  if (!coverHaloCanvas || !coverHaloCtx || prefs.spectrumHalo === false || document.hidden) return;

  const rect = coverHaloCanvas.getBoundingClientRect();
  if (rect.width < 10 || rect.height < 10) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.round(rect.width * dpr);
  const targetH = Math.round(rect.height * dpr);
  if (coverHaloCanvas.width !== targetW || coverHaloCanvas.height !== targetH) {
    coverHaloCanvas.width = targetW;
    coverHaloCanvas.height = targetH;
  }

  const ctx = coverHaloCtx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, rect.width, rect.height);

  const inten = prefs.visualIntensity === "minimal" ? 0.38 : prefs.visualIntensity === "vivid" ? 1.45 : 1.0;
  if (!isPlaying && smoothBass < 0.01) return;

  const styles = getComputedStyle(document.documentElement);
  activeHaloAccent1 = styles.getPropertyValue("--accent-1").trim() || activeHaloAccent1;
  activeHaloAccent2 = styles.getPropertyValue("--accent-2").trim() || activeHaloAccent2;

  const cx = rect.width / 2;
  const cy = rect.height / 2;
  const baseHalf = Math.min(cx, cy) - 34;
  if (baseHalf <= 16) return;

  const beatPulse = beatState?.enabled ? (beatState.pulse || 0) : 0;
  const downbeat = beatState?.enabled ? (beatState.downbeat || 0) : 0;
  const beatPhase = beatState?.phase || 0;
  const haloRadius = baseHalf + beatPulse * 4.5 * inten;

  const bars = 48;
  const phaseShift = now * 0.0008;
  const grad = ctx.createLinearGradient(0, 0, rect.width, rect.height);
  grad.addColorStop(0, activeHaloAccent1);
  grad.addColorStop(1, activeHaloAccent2);

  const squircle = (theta, radius) => {
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    return {
      x: cx + Math.sign(c) * Math.pow(Math.abs(c), 0.28) * radius,
      y: cy + Math.sign(s) * Math.pow(Math.abs(s), 0.28) * radius,
    };
  };

  // Subtle squircle orbital perimeter hugging the rounded album art
  ctx.save();
  ctx.strokeStyle = grad;
  ctx.globalAlpha = Math.min(0.75, (0.14 + smoothBass * 0.32 + beatPulse * 0.22) * inten);
  ctx.lineWidth = 1.5 + beatPulse * 0.9;
  ctx.beginPath();
  for (let i = 0; i <= 72; i++) {
    const pt = squircle((i / 72) * Math.PI * 2, haloRadius);
    if (i === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  }
  ctx.closePath();
  ctx.stroke();

  // Expanding downbeat shockwave ring
  if (downbeat > 0.05 && isPlaying) {
    const shockAlpha = Math.max(0, (1 - beatPhase) * Math.min(1, downbeat) * 0.45 * inten);
    if (shockAlpha > 0.01) {
      const shockRad = haloRadius + 2 + beatPhase * 22 * inten;
      ctx.save();
      ctx.globalAlpha = shockAlpha;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      for (let i = 0; i <= 72; i++) {
        const pt = squircle((i / 72) * Math.PI * 2, shockRad);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }
  }

  // Radial spectrum rays extending smoothly from the squircle perimeter
  ctx.lineCap = "round";
  ctx.lineWidth = 1.8;
  ctx.globalAlpha = Math.min(0.68, (isPlaying ? 0.42 + beatPulse * 0.14 : 0.14) * inten);

  const hasLiveFFT = hasLiveFFTArg !== null
    ? Boolean(hasLiveFFTArg && analyser && freqData && freqData.length >= 64)
    : (!isUsingYTPlayer && analyser && freqData && freqData.length >= 64 && bass + mid + high >= 0.01);

  for (let i = 0; i < bars; i++) {
    const theta = (i / bars) * Math.PI * 2;
    let amp;
    if (hasLiveFFT) {
      const binIdx = 1 + Math.floor((i % (bars / 2)) * 2.4);
      amp = (freqData[binIdx] || 0) / 255;
    } else {
      const t = now * 0.003;
      const wave1 = Math.abs(Math.sin(i * 0.35 + t * 1.4 + phaseShift));
      const wave2 = Math.abs(Math.cos(i * 0.65 - t * 1.9));
      amp = (wave1 * 0.55 + wave2 * 0.45) * (0.28 + smoothBass * 0.65 + smoothMid * 0.3 + beatPulse * 0.35);
    }

    const barLen = Math.min(28, (3 + amp * 16 + beatPulse * 6.5) * inten);
    const ptIn = squircle(theta, haloRadius + 1);
    const nx = ptIn.x - cx;
    const ny = ptIn.y - cy;
    const nLen = Math.hypot(nx, ny) || 1;

    ctx.beginPath();
    ctx.moveTo(ptIn.x, ptIn.y);
    ctx.lineTo(ptIn.x + (nx / nLen) * barLen, ptIn.y + (ny / nLen) * barLen);
    ctx.stroke();
  }
  ctx.restore();
}

// ================= MOBILE NAVIGATION & MUTE =================
function toggleMute() {
  if (isUsingYTPlayer && ytPlayer) {
    const isMuted = typeof ytPlayer.isMuted === "function" ? ytPlayer.isMuted() : false;
    if (isMuted) {
      if (typeof ytPlayer.unMute === "function") ytPlayer.unMute();
      const restoreVol = previousVolume || 0.85;
      volumeBar.value = String(restoreVol);
      prefs.volume = restoreVol;
      updateVolumeIcon(restoreVol);
    } else {
      previousVolume = parseFloat(volumeBar.value) || 0.85;
      if (typeof ytPlayer.mute === "function") ytPlayer.mute();
      volumeBar.value = "0";
      prefs.volume = 0;
      updateVolumeIcon(0);
    }
    savePrefs();
    syncRangeFill(volumeBar);
    applyVolumeOutput();
    return;
  }

  const currentVol = parseFloat(volumeBar.value);
  if (currentVol > 0) {
    previousVolume = currentVol;
    volumeBar.value = "0";
    prefs.volume = 0;
    updateVolumeIcon(0);
  } else {
    const restored = previousVolume || 0.85;
    volumeBar.value = String(restored);
    prefs.volume = restored;
    updateVolumeIcon(restored);
  }
  savePrefs();
  syncRangeFill(volumeBar);
  applyVolumeOutput();
}

volMuteBtn?.addEventListener("click", toggleMute);
mobileTabPlayer?.addEventListener("click", () => setMobileView("player"));
mobileTabLyrics?.addEventListener("click", () => setMobileView("lyrics"));
mobileTabDiscover?.addEventListener("click", () => setMobileView("discover"));
mobileLyricsQuickBtn?.addEventListener("click", () => setMobileView("lyrics"));
lyricsBackBtn?.addEventListener("click", () => setMobileView("player"));
sidebarCloseBtn?.addEventListener("click", () => setMobileView("player"));

mobileMiniPlayer?.addEventListener("click", () => setMobileView("player"));
miniPlayBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  playBtn.click();
});

window.addEventListener("resize", () => {
  if (window.innerWidth > 960) {
    mobileMiniPlayer?.classList.add("hidden");
  } else if (mobileView !== "player" && currentTrack) {
    mobileMiniPlayer?.classList.remove("hidden");
  }
});

// ================= ACCOUNT AUTH, GOOGLE OAUTH, HISTORY PANEL & CLOUD SYNC =================
function resetActivePlayLog(track) {
  activePlayLog = {
    videoId: track?.videoId || "",
    track: track ? { ...track } : null,
    playedAt: Date.now(),
    listenedSec: 0,
    lastTickMs: 0,
    reported: false,
  };
}

function getActiveSoundModeLabel() {
  return detectSoundPresetMatch(normalizeSoundFx(prefs.soundFx));
}

function postHistoryPlay(track, playedAt, listenSec, keepalive = false) {
  if (!authUser || !track?.videoId) return;
  fetch("/api/history", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    keepalive,
    body: JSON.stringify({
      videoId: track.videoId,
      title: track.title || "Unknown Track",
      artist: track.artist || "",
      album: track.album || "",
      thumbnail: track.thumbnail || "",
      duration: Math.round(Number(track.duration) || 0),
      listenSeconds: Math.round(Number(listenSec) || 0),
      soundMode: getActiveSoundModeLabel(),
      playedAt,
    }),
  })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => {
      if (!data?.entry || keepalive) return;
      const entry = data.entry;
      cloudHistoryItems = [entry, ...cloudHistoryItems.filter((h) => h.id !== entry.id)].slice(0, 200);
      if (cloudHistoryStats && !activePlayLog._statsCounted) {
        cloudHistoryStats.totalPlays = (cloudHistoryStats.totalPlays || 0) + 1;
        activePlayLog._statsCounted = true;
      }
      if (!historySidebarPanel?.classList.contains("hidden")) {
        renderHistoryView();
      }
    })
    .catch(() => {});
}

function trackQualifiedPlayTime(nowMs) {
  if (!currentTrack || currentTrack.videoId !== activePlayLog.videoId) return;
  if (activePlayLog.lastTickMs > 0) {
    const dt = (nowMs - activePlayLog.lastTickMs) / 1000;
    if (dt > 0 && dt < 0.6) {
      activePlayLog.listenedSec += dt;
    }
  }
  activePlayLog.lastTickMs = nowMs;

  const threshold = (currentTrack.duration > 0 && currentTrack.duration < 25)
    ? Math.max(4, currentTrack.duration * 0.4)
    : 10;

  if (!activePlayLog.reported && activePlayLog.listenedSec >= threshold) {
    activePlayLog.reported = true;
    postHistoryPlay(activePlayLog.track, activePlayLog.playedAt, activePlayLog.listenedSec, false);
  }
}

function flushActivePlayLog(keepalive = false) {
  if (!authUser || !activePlayLog.track || !activePlayLog.reported) return;
  if (activePlayLog.listenedSec < 12) return;
  postHistoryPlay(activePlayLog.track, activePlayLog.playedAt, activePlayLog.listenedSec, keepalive);
}

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    activePlayLog.lastTickMs = 0;
    flushActivePlayLog(true);
  }
});

function collectLocalLibrarySnapshot() {
  const syncOffsets = {};
  const customLyrics = {};
  const trackBpms = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith("aura_sync_offset_")) syncOffsets[k.slice("aura_sync_offset_".length)] = localStorage.getItem(k);
      else if (k?.startsWith("aura_custom_lrc_")) customLyrics[k.slice("aura_custom_lrc_".length)] = localStorage.getItem(k);
      else if (k?.startsWith("aura_track_bpm_")) trackBpms[k.slice("aura_track_bpm_".length)] = localStorage.getItem(k);
    }
  } catch {}
  return {
    playlists,
    prefs,
    syncOffsets,
    customLyrics,
    trackBpms,
    scriptMode: lyricsScriptMode,
  };
}

function applyMergedLibrarySnapshot(merged) {
  if (!merged || typeof merged !== "object") return;
  if (Array.isArray(merged.playlists) && merged.playlists.length) {
    playlists = merged.playlists;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(playlists));
  }
  if (merged.prefs && typeof merged.prefs === "object") {
    Object.assign(prefs, merged.prefs, { soundFx: normalizeSoundFx(merged.prefs.soundFx) });
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  }
  if (merged.syncOffsets && typeof merged.syncOffsets === "object") {
    Object.entries(merged.syncOffsets).forEach(([vid, v]) => {
      if (vid) localStorage.setItem("aura_sync_offset_" + vid, String(v));
    });
  }
  if (merged.customLyrics && typeof merged.customLyrics === "object") {
    Object.entries(merged.customLyrics).forEach(([vid, v]) => {
      if (vid) localStorage.setItem("aura_custom_lrc_" + vid, String(v));
    });
  }
  if (merged.trackBpms && typeof merged.trackBpms === "object") {
    Object.entries(merged.trackBpms).forEach(([vid, v]) => {
      if (vid) localStorage.setItem("aura_track_bpm_" + vid, String(v));
    });
  }
  if (["original", "roman", "dual"].includes(merged.scriptMode)) {
    lyricsScriptMode = merged.scriptMode;
    localStorage.setItem(SCRIPT_MODE_KEY, lyricsScriptMode);
  }

  volumeBar.value = String(prefs.volume ?? 0.85);
  updateVolumeIcon(volumeBar.value);
  syncRangeFill(volumeBar);
  applyVolumeOutput();
  updateTransportModeUI();
  applyVisualPreferences();
  syncAudioFxUI();
  applyAudioFxSettings();
  renderPlaylistsHome();
  updateFavoriteButton();
}

function scheduleLibrarySync() {
  if (!authUser || isSyncingLibrary) return;
  clearTimeout(librarySyncTimer);
  librarySyncTimer = setTimeout(() => {
    pushLibraryToCloud(false);
  }, 900);
}

async function pushLibraryToCloud(showFeedback = false) {
  if (!authUser) return;
  try {
    isSyncingLibrary = true;
    const state = collectLocalLibrarySnapshot();
    const res = await fetch("/api/user/library", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ state }),
    });
    if (res.ok) {
      if (profileSyncStatus) profileSyncStatus.textContent = "Synced just now";
      if (showFeedback) showToast("Cloud library synced");
    } else if (showFeedback) {
      showToast("Could not sync library right now");
    }
  } catch {
    if (showFeedback) showToast("Network error syncing library");
  } finally {
    isSyncingLibrary = false;
  }
}

async function loadCloudHistory(query = "") {
  if (!authUser) return;
  try {
    const params = new URLSearchParams({ limit: "80", offset: "0" });
    if (query) params.set("q", query);
    const res = await fetch(`/api/history?${params}`);
    if (!res.ok) return;
    const data = await res.json();
    cloudHistoryItems = Array.isArray(data.items) ? data.items : [];
    cloudHistoryStats = data.stats || null;

    if (!query && cloudHistoryItems.length) {
      const mergedPlays = mergeHistoryLists(listenHistory.plays, cloudHistoryItems, 50);
      listenHistory = { ...listenHistory, plays: mergedPlays };
      saveHistory();
      renderRecentShelf();
    }
    if (!historySidebarPanel?.classList.contains("hidden")) {
      renderHistoryView();
    }
  } catch {}
}

function renderHistoryView() {
  if (!historyListEl) return;
  const q = (historySearchInput?.value || "").trim().toLowerCase();
  const isCloud = Boolean(authUser);

  if (historySyncPill) {
    historySyncPill.textContent = isCloud ? "Cloud Synced" : "Local Browser";
    historySyncPill.classList.toggle("cloud", isCloud);
  }

  const sourceItems = isCloud
    ? cloudHistoryItems
    : (listenHistory.plays || []).map((p, i) => ({ ...p, id: p.id || `local-${i}`, playedAt: p.playedAt || p.timestamp || 0 }));

  const filtered = q
    ? sourceItems.filter((it) => `${it.title || ""} ${it.artist || ""}`.toLowerCase().includes(q))
    : sourceItems;

  const stats = isCloud && cloudHistoryStats
    ? cloudHistoryStats
    : computeLocalHistoryStats(listenHistory.plays || []);

  if (histStatPlays) histStatPlays.textContent = String(stats.totalPlays || 0);
  if (histStatTime) histStatTime.textContent = formatListenDuration(stats.totalSeconds || 0);
  if (histStatArtist) histStatArtist.textContent = stats.topArtists?.[0]?.name || "--";

  historyListEl.innerHTML = "";
  if (!filtered.length) {
    historyListEl.innerHTML = `<div class="empty-msg">${
      q
        ? "No matching songs in your history."
        : isCloud
          ? "No cloud listening history yet — play any track for 10+ seconds!"
          : "No listening history yet — play any song or Sign In for cross-device sync."
    }</div>`;
    return;
  }

  const groups = groupHistoryByDate(filtered, Date.now());
  groups.forEach((grp) => {
    const h = document.createElement("div");
    h.className = "history-group-heading";
    h.textContent = grp.label;
    historyListEl.appendChild(h);

    grp.items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "track-item";
      row.dataset.vid = item.videoId;
      if (currentTrack?.videoId === item.videoId) row.classList.add("playing");
      const thumb = item.thumbnail || `https://i.ytimg.com/vi/${item.videoId}/hqdefault.jpg`;
      const rel = formatRelativeTime(item.playedAt || item.timestamp);

      row.innerHTML = `
        <img class="track-thumb" src="${escapeHtml(thumb)}" referrerpolicy="no-referrer" alt="" loading="lazy" />
        <div class="track-info">
          <div class="track-name">${escapeHtml(item.title)}</div>
          <div class="track-artist">${escapeHtml(item.artist || "YouTube Music")}</div>
        </div>
        <span class="history-time-tag">${escapeHtml(rel)}</span>
        <button class="track-action-btn" title="Remove from history" aria-label="Remove from history">&times;</button>
      `;
      attachThumbFallback(row.querySelector("img"), item.videoId);

      row.addEventListener("click", (e) => {
        if (e.target.closest(".track-action-btn")) return;
        playTrackList([{ ...item, thumbnail: thumb }], 0);
      });
      row.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        openContextMenu(e.clientX, e.clientY, { ...item, thumbnail: thumb });
      });
      row.querySelector(".track-action-btn")?.addEventListener("click", async (e) => {
        e.stopPropagation();
        await removeHistoryItem(item);
      });

      historyListEl.appendChild(row);
    });
  });
}

async function removeHistoryItem(item) {
  if (!item) return;
  if (authUser && typeof item.id === "number") {
    const snapshot = { ...item };
    cloudHistoryItems = cloudHistoryItems.filter((x) => x.id !== item.id);
    renderHistoryView();
    try {
      const res = await fetch(`/api/history/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      if (!res.ok) throw new Error();
      loadCloudHistory(historySearchInput?.value.trim() || "");
      showToast("Removed from history", {
        actionLabel: "Undo",
        onAction: () => {
          postHistoryPlay(snapshot, snapshot.playedAt, snapshot.listenSeconds || 20, false);
          loadCloudHistory(historySearchInput?.value.trim() || "");
        },
      });
    } catch {
      cloudHistoryItems.unshift(snapshot);
      renderHistoryView();
      showToast("Could not delete history entry");
    }
    return;
  }

  const prev = { ...listenHistory, plays: [...(listenHistory.plays || [])] };
  listenHistory.plays = (listenHistory.plays || []).filter(
    (p) => !(p.videoId === item.videoId && (p.timestamp || p.playedAt) === (item.timestamp || item.playedAt))
  );
  saveHistory();
  renderRecentShelf();
  renderHistoryView();
  showToast("Removed from history", {
    actionLabel: "Undo",
    onAction: () => {
      listenHistory = prev;
      saveHistory();
      renderRecentShelf();
      renderHistoryView();
    },
  });
}

historySearchInput?.addEventListener("input", () => {
  const q = historySearchInput.value.trim();
  historySearchClear?.classList.toggle("hidden", !q);
  renderHistoryView();
  clearTimeout(historySearchTimer);
  if (authUser) {
    historySearchTimer = setTimeout(() => loadCloudHistory(q), 260);
  }
});

historySearchClear?.addEventListener("click", () => {
  if (historySearchInput) historySearchInput.value = "";
  historySearchClear.classList.add("hidden");
  renderHistoryView();
  if (authUser) loadCloudHistory("");
});

historyClearBtn?.addEventListener("click", async () => {
  if (authUser) {
    const confirmed = await openDialog({
      title: "Clear Cloud History",
      message: "Erase your synced listening history across all devices?",
      mode: "confirm",
      confirmLabel: "Clear All",
      danger: true,
    });
    if (!confirmed) return;
    try {
      const res = await fetch("/api/history", { method: "DELETE" });
      if (res.ok) {
        cloudHistoryItems = [];
        cloudHistoryStats = { totalPlays: 0, totalSeconds: 0, uniqueTracks: 0, topArtists: [] };
        listenHistory = { plays: [], artistCounts: {} };
        saveHistory();
        renderRecentShelf();
        renderHistoryView();
        showToast("Cloud history cleared");
      }
    } catch {
      showToast("Could not clear cloud history");
    }
    return;
  }

  const prev = { ...listenHistory, plays: [...(listenHistory.plays || [])], artistCounts: { ...(listenHistory.artistCounts || {}) } };
  if (!prev.plays.length) {
    showToast("History is already empty");
    return;
  }
  listenHistory = { plays: [], artistCounts: {} };
  saveHistory();
  renderRecentShelf();
  renderHistoryView();
  showToast("History cleared", {
    actionLabel: "Undo",
    onAction: () => {
      listenHistory = prev;
      saveHistory();
      renderRecentShelf();
      renderHistoryView();
    },
  });
});

function setAuthError(msg = "") {
  if (!authErrorMsg) return;
  authErrorMsg.textContent = msg;
  authErrorMsg.classList.toggle("hidden", !msg);
}

function setAuthMode(mode = "login") {
  authMode = mode;
  setAuthError("");
  authModeTabs?.querySelectorAll(".fx-tab-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.authMode === mode);
  });
  const isPair = mode === "pair";
  const isRegister = mode === "register";
  authCredentialsForm?.classList.toggle("hidden", isPair);
  authPairForm?.classList.toggle("hidden", !isPair);
  authNameGroup?.classList.toggle("hidden", !isRegister);
  if (authPasswordInput) {
    authPasswordInput.setAttribute("autocomplete", isRegister ? "new-password" : "current-password");
  }
  if (authSubmitBtn) {
    authSubmitBtn.textContent = isRegister ? "Create Account" : "Sign In";
  }
  updateGoogleVisibility();
}

function isPlainHttpLanOrigin() {
  const h = window.location.hostname.toLowerCase();
  const isLoopback = h === "localhost" || h === "127.0.0.1" || h === "::1";
  return !isLoopback && window.location.protocol !== "https:" && isLocalOrLanHostname(h);
}

function updateGoogleVisibility() {
  if (!authGoogleWrap) return;
  const showGoogle = Boolean(authProviders.google) && authMode !== "pair";
  authGoogleWrap.classList.toggle("hidden", !showGoogle);
  if (showGoogle) {
    const plainLan = isPlainHttpLanOrigin();
    authGoogleBtn?.classList.toggle("hidden", plainLan);
    authLanNote?.classList.toggle("hidden", !plainLan);
  }
}

function updateAuthUI() {
  const signedIn = Boolean(authUser);
  authGuestView?.classList.toggle("hidden", signedIn);
  authProfileView?.classList.toggle("hidden", !signedIn);
  authSyncDot?.classList.toggle("hidden", !signedIn);

  if (!signedIn) {
    authPillAvatar?.classList.add("hidden");
    authPillInitials?.classList.add("hidden");
    authPillIcon?.classList.remove("hidden");
    if (authPillLabel) authPillLabel.textContent = "Sign In";
    updateGoogleVisibility();
    if (!historySidebarPanel?.classList.contains("hidden")) renderHistoryView();
    return;
  }

  const firstName = (authUser.displayName || authUser.email || "Profile").split(/\s+/)[0];
  const initials = getInitials(authUser.displayName, authUser.email);
  if (authPillLabel) authPillLabel.textContent = firstName;
  authPillIcon?.classList.add("hidden");

  if (authUser.avatarUrl) {
    if (authPillAvatar) {
      authPillAvatar.src = authUser.avatarUrl;
      authPillAvatar.classList.remove("hidden");
    }
    authPillInitials?.classList.add("hidden");
    if (profileAvatarImg) {
      profileAvatarImg.src = authUser.avatarUrl;
      profileAvatarImg.classList.remove("hidden");
    }
    profileAvatarInitials?.classList.add("hidden");
  } else {
    authPillAvatar?.classList.add("hidden");
    if (authPillInitials) {
      authPillInitials.textContent = initials;
      authPillInitials.classList.remove("hidden");
    }
    profileAvatarImg?.classList.add("hidden");
    if (profileAvatarInitials) {
      profileAvatarInitials.textContent = initials;
      profileAvatarInitials.classList.remove("hidden");
    }
  }

  if (profileDisplayName) profileDisplayName.textContent = authUser.displayName || "Listener";
  if (profileEmail) profileEmail.textContent = authUser.email || "";
  if (profileProviderBadge) {
    profileProviderBadge.textContent = authUser.hasGoogle ? "Google Account" : "AURA Account";
  }
  if (!historySidebarPanel?.classList.contains("hidden")) renderHistoryView();
}

function openAuthModal(defaultMode = "login") {
  if (!authModal) return;
  closeHeaderPopovers();
  setAuthError("");
  if (!authUser) setAuthMode(defaultMode);
  authModal.classList.remove("hidden");
}

function closeAuthModal() {
  authModal?.classList.add("hidden");
  clearInterval(deviceCodeTimer);
}

async function handleAuthenticatedSession(user, { isFreshLogin = false } = {}) {
  authUser = user;
  updateAuthUI();

  try {
    isSyncingLibrary = true;
    const [libRes, histRes] = await Promise.all([
      fetch("/api/user/library"),
      fetch("/api/history?limit=80&offset=0"),
    ]);

    const localSnap = collectLocalLibrarySnapshot();
    let cloudState = null;
    if (libRes.ok) {
      const libData = await libRes.json();
      cloudState = libData.state || null;
    }

    const mergedLib = mergeGuestAndCloudLibrary(localSnap, cloudState);
    applyMergedLibrarySnapshot(mergedLib);

    // Upload guest plays if any exist locally, then push unified merged library
    const localPlays = listenHistory.plays || [];
    if (localPlays.length) {
      await fetch("/api/history/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: localPlays }),
      }).catch(() => {});
    }
    await pushLibraryToCloud(false);

    if (histRes.ok) {
      const histData = await histRes.json();
      cloudHistoryItems = Array.isArray(histData.items) ? histData.items : [];
      cloudHistoryStats = histData.stats || null;
      if (localPlays.length && !cloudHistoryItems.length) {
        await loadCloudHistory();
      } else {
        listenHistory = { ...listenHistory, plays: mergeHistoryLists(localPlays, cloudHistoryItems, 50) };
        saveHistory();
        renderRecentShelf();
        if (!historySidebarPanel?.classList.contains("hidden")) renderHistoryView();
      }
    }
    if (profileSyncStatus) profileSyncStatus.textContent = "Synced with cloud";
    if (isFreshLogin) {
      showToast(`Signed in as ${user.displayName || user.email}`);
    }
  } catch {
    if (profileSyncStatus) profileSyncStatus.textContent = "Connected (offline cache)";
  } finally {
    isSyncingLibrary = false;
  }
}

async function initAuthAndSync() {
  const urlParams = new URLSearchParams(window.location.search);
  const authOutcome = urlParams.get("auth");
  const authError = urlParams.get("auth_error");
  if (authOutcome || authError) {
    window.history.replaceState({}, "", window.location.pathname);
    if (authError) {
      const errMap = {
        access_denied: "Google Sign-In was cancelled.",
        invalid_state: "Login session expired. Please try again.",
        unconfigured: "Google Sign-In is not configured on this server.",
        google_failed: "Could not complete Google Sign-In.",
      };
      showToast(errMap[authError] || "Google Sign-In failed");
    }
  }

  try {
    const [provRes, meRes] = await Promise.all([
      fetch("/api/auth/providers"),
      fetch("/api/auth/me"),
    ]);
    if (provRes.ok) {
      authProviders = await provRes.json();
    }
    if (meRes.ok) {
      const meData = await meRes.json();
      if (meData.authenticated && meData.user) {
        await handleAuthenticatedSession(meData.user, { isFreshLogin: authOutcome === "google" });
        return;
      }
    }
  } catch {}
  authUser = null;
  updateAuthUI();
}

authPillBtn?.addEventListener("click", () => openAuthModal("login"));
authCloseBtn?.addEventListener("click", closeAuthModal);
authModal?.addEventListener("click", (e) => {
  if (e.target === authModal) closeAuthModal();
});
authModeTabs?.addEventListener("click", (e) => {
  const btn = e.target.closest(".fx-tab-btn");
  if (btn?.dataset.authMode) setAuthMode(btn.dataset.authMode);
});

authCredentialsForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  setAuthError("");
  const email = (authEmailInput?.value || "").trim();
  const password = authPasswordInput?.value || "";
  const displayName = (authNameInput?.value || "").trim();
  const endpoint = authMode === "register" ? "/api/auth/register" : "/api/auth/login";

  if (authSubmitBtn) authSubmitBtn.disabled = true;
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(authMode === "register" ? { email, password, displayName } : { email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAuthError(data.detail || "Authentication failed.");
      return;
    }
    closeAuthModal();
    if (authPasswordInput) authPasswordInput.value = "";
    await handleAuthenticatedSession(data.user, { isFreshLogin: true });
  } catch {
    setAuthError("Network error connecting to server.");
  } finally {
    if (authSubmitBtn) authSubmitBtn.disabled = false;
  }
});

authPairForm?.addEventListener("submit", async (e) => {
  e.preventDefault();
  setAuthError("");
  const code = (deviceClaimInput?.value || "").replace(/\D/g, "");
  if (code.length !== 6) {
    setAuthError("Enter the 6-digit pairing code.");
    return;
  }
  if (deviceClaimBtn) deviceClaimBtn.disabled = true;
  try {
    const res = await fetch("/api/auth/device-claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setAuthError(data.detail || "Invalid or expired pairing code.");
      return;
    }
    if (deviceClaimInput) deviceClaimInput.value = "";
    closeAuthModal();
    await handleAuthenticatedSession(data.user, { isFreshLogin: true });
  } catch {
    setAuthError("Network error linking device.");
  } finally {
    if (deviceClaimBtn) deviceClaimBtn.disabled = false;
  }
});

generateDeviceCodeBtn?.addEventListener("click", async () => {
  if (!authUser) return;
  generateDeviceCodeBtn.disabled = true;
  try {
    const res = await fetch("/api/auth/device-code", { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      showToast("Could not generate pairing code");
      return;
    }
    if (deviceCodeValue) deviceCodeValue.textContent = data.code;
    deviceCodeBox?.classList.remove("hidden");
    let remaining = Number(data.expiresInSec || 300);
    clearInterval(deviceCodeTimer);
    const tick = () => {
      if (!deviceCodeTtl) return;
      if (remaining <= 0) {
        clearInterval(deviceCodeTimer);
        deviceCodeTtl.textContent = "Expired";
        return;
      }
      const m = Math.floor(remaining / 60);
      const s = remaining % 60;
      deviceCodeTtl.textContent = `Expires in ${m}:${s < 10 ? "0" : ""}${s}`;
      remaining -= 1;
    };
    tick();
    deviceCodeTimer = setInterval(tick, 1000);
  } catch {
    showToast("Error generating link code");
  } finally {
    generateDeviceCodeBtn.disabled = false;
  }
});

profileSyncNowBtn?.addEventListener("click", async () => {
  await pushLibraryToCloud(true);
  await loadCloudHistory();
});

profileHistoryBtn?.addEventListener("click", () => {
  closeAuthModal();
  switchTab("history");
  if (window.innerWidth <= 960) setMobileView("discover");
});

async function performLogout(allDevices = false) {
  try {
    await fetch(allDevices ? "/api/auth/logout-all" : "/api/auth/logout", { method: "POST" });
  } catch {}
  clearTimeout(librarySyncTimer);
  authUser = null;
  cloudHistoryItems = [];
  cloudHistoryStats = null;
  deviceCodeBox?.classList.add("hidden");
  clearInterval(deviceCodeTimer);
  updateAuthUI();
  closeAuthModal();
  showToast(allDevices ? "Signed out of all devices" : "Signed out");
}

authLogoutBtn?.addEventListener("click", () => performLogout(false));
authLogoutAllBtn?.addEventListener("click", () => performLogout(true));

// ================= INIT & SERVICE WORKER =================
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

initMediaSession();
updateTransportModeUI();
syncAudioFxUI();
updateVolumeIcon(prefs.volume);
syncRangeFill(volumeBar);
syncRangeFill(seekBar);
applyVibe(VIBE_PRESETS.chill);
applyVisualPreferences();
renderMoodChips();
renderRecentShelf();
updateSleepTimerUI(true);
pipBtn?.classList.toggle("hidden", !("documentPictureInPicture" in window));
loadQueueState();
renderQueue();
updateQueueBadges();
loadDiscover();
initAuthAndSync();
requestAnimationFrame(mainLoop);
