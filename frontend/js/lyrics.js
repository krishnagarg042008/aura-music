/**
 * AURA Lyrics Engine — word-by-word karaoke-style highlight with smooth fill,
 * interlude throttling, Dual-Script / Romanized Hinglish display,
 * lyric selection mode, and PNG quote card generation.
 */

import { detectIndicScript, hasIndicScript, transliterateLine, transliterateWords } from "./transliterate.js";
import {
  buildCollageChunks,
  buildCollageLineTokens,
  buildConstellationGroups,
  buildWordFlowSegments,
  computeAerialMotion,
  computeConstellationOffset,
  computeWarpWordScatter,
  computeWaveSlopeDeg,
  computeWaveY,
  computeWordStarOffsetY,
  formatTerminalTimestamp,
  normalizeLyricsStyle,
} from "./lyrics-fx.js";

export class LyricsEngine {
  constructor(viewportEl, containerEl, onSeek, onSelectionChange = null) {
    this.viewport = viewportEl;
    this.container = containerEl;
    this.onSeek = onSeek;
    this.onSelectionChange = onSelectionChange;

    this.lines = [];
    this.lineNodes = [];
    this.lineBodyNodes = [];
    this.wordNodes = [];
    this.wordStarNodes = [];
    this.sublineNodes = [];
    this.wordLastFill = [];
    this.synced = false;
    this.wordNative = false;
    this.activeLineIdx = -1;
    this.activeWordIdx = -1;
    this.activeInterludeAnchor = null;
    this.interludeEl = null;
    this.termCursorEl = null;
    this._lastCursorKey = "";
    this._lastTime = 0;
    this.constellationGroups = [];
    this.activeConstellationGroupIdx = -1;
    this.activeConstellationWordIdx = -1;
    this.revealedConstellationWordIdx = -1;
    this.constellationSkyEl = null;
    this.constellationWordNodes = [];
    this.constellationEpoch = 0;
    this._lastConstellationPoints = [];

    // Warp (3D Z-depth tunnel) state
    this.warpSegments = [];
    this.warpWords = [];
    this.warpStageEl = null;
    this.warpDualEl = null;
    this.warpNodeMap = new Map();
    this.activeWarpSegmentIdx = -1;
    this.activeWarpWordIdx = -1;
    this._warpActiveSegWordIdx = -1;
    this._warpZCursor = null;
    this._warpZTarget = 0;
    this.warpEpoch = 0;

    // Wave (luminous audio ribbon) state
    this.waveSegments = [];
    this.waveWords = [];
    this.waveStageEl = null;
    this.waveDualEl = null;
    this.waveNodeMap = new Map();
    this.activeWaveSegmentIdx = -1;
    this.activeWaveWordIdx = -1;
    this._waveScrollX = null;
    this._waveTargetScrollX = 0;
    this._waveSegOffsets = [];
    this._waveSegLayoutIdx = -1;

    // Collage (kinetic editorial cutout) state
    this.collageChunks = [];
    this.collageStageEl = null;
    this.collageCardEl = null;
    this.collageDualEl = null;
    this.collageWordNodes = [];
    this.activeCollageChunkIdx = -1;
    this.revealedCollageWordIdx = -1;
    this.activeCollageWordIdx = -1;

    this.offset = 0.0;
    this.userScrolling = false;
    this.scrollTimer = null;

    // Display style ("kinetic" | "terminal" | "constellation" | "aerial" | "warp" | "wave" | "collage")
    this.displayStyle = "kinetic";
    this.container?.setAttribute("data-lyrics-style", this.displayStyle);

    // Dual-Script / Romanization state ("original" | "roman" | "dual")
    this.scriptMode = "original";
    this.scriptInfo = { hasDevanagari: false, hasGurmukhi: false, hasIndic: false, label: "" };

    // Lyric card selection state
    this.selectionMode = false;
    this.selectedLineIndices = new Set();

    this.viewport.addEventListener("wheel", () => this._pauseAutoScroll(), { passive: true });
    this.viewport.addEventListener("touchstart", () => this._pauseAutoScroll(), { passive: true });
  }

  _pauseAutoScroll() {
    this.userScrolling = true;
    clearTimeout(this.scrollTimer);
    this.scrollTimer = setTimeout(() => {
      this.userScrolling = false;
    }, 3500);
  }

  setOffset(delta) {
    this.offset = Math.round((this.offset + delta) * 100) / 100;
    return this.offset;
  }

  resetOffset() {
    this.offset = 0.0;
  }

  setSelectionMode(enabled) {
    const next = Boolean(enabled);
    const prev = this.selectionMode;
    this.selectionMode = next;
    if (!this.selectionMode) {
      this.selectedLineIndices.clear();
      this.lineNodes.forEach((n) => n.classList.remove("selected-for-card"));
    } else {
      this._hideInterlude();
      this._detachTerminalCursor();
    }
    this.container.classList.toggle("selection-mode", this.selectionMode);
    if (
      prev !== next &&
      ["constellation", "warp", "wave", "collage"].includes(this.displayStyle) &&
      this.synced &&
      this.lines.length
    ) {
      this._renderLines();
      if (!next) {
        this.activeLineIdx = -1;
        this.update(this._lastTime || 0);
      }
    }
    this.onSelectionChange?.(this.getSelectedLines());
  }

  isConstellationSkyActive() {
    return (
      this.displayStyle === "constellation" &&
      this.synced &&
      !this.selectionMode &&
      this.constellationGroups.length > 0
    );
  }

  isWarpStageActive() {
    return (
      this.displayStyle === "warp" &&
      this.synced &&
      !this.selectionMode &&
      this.warpWords.length > 0
    );
  }

  isWaveStageActive() {
    return (
      this.displayStyle === "wave" &&
      this.synced &&
      !this.selectionMode &&
      this.waveWords.length > 0
    );
  }

  isCollageStageActive() {
    return (
      this.displayStyle === "collage" &&
      this.synced &&
      !this.selectionMode &&
      this.collageChunks.length > 0
    );
  }

  setDisplayStyle(style, currentTime = 0) {
    const nextStyle = normalizeLyricsStyle(style);
    if (this.displayStyle === nextStyle) return this.displayStyle;
    this.displayStyle = nextStyle;
    this.container?.setAttribute("data-lyrics-style", nextStyle);
    if (!this.lines.length) return this.displayStyle;

    const prevScrollRatio = this.viewport.scrollTop;
    this._lastTime = currentTime;
    this._renderLines();

    this.activeLineIdx = -1;
    this.activeWordIdx = -1;
    if (this.synced) {
      this.update(currentTime);
    } else {
      this.viewport.scrollTop = prevScrollRatio;
    }

    if (this.selectionMode) {
      this.selectedLineIndices.forEach((idx) => {
        this.lineNodes[idx]?.classList.add("selected-for-card");
      });
      this.onSelectionChange?.(this.getSelectedLines());
    }
    return this.displayStyle;
  }

  getSelectedLines() {
    return Array.from(this.selectedLineIndices)
      .sort((a, b) => a - b)
      .map((i) => {
        const ln = this.lines[i];
        if (!ln) return "";
        if (!this.scriptInfo.hasIndic || this.scriptMode === "original") return ln.text;
        if (this.scriptMode === "roman") return ln.romanText || ln.text;
        if (this.scriptMode === "dual" && ln.romanText && ln.romanText !== ln.text) {
          return `${ln.text}\n${ln.romanText}`;
        }
        return ln.text;
      })
      .filter(Boolean);
  }

  _toggleLineSelection(idx) {
    const node = this.lineNodes[idx];
    if (!node) return;

    if (this.selectedLineIndices.has(idx)) {
      this.selectedLineIndices.delete(idx);
      node.classList.remove("selected-for-card");
    } else {
      if (this.selectedLineIndices.size >= 4) {
        const first = this.selectedLineIndices.values().next().value;
        this.selectedLineIndices.delete(first);
        this.lineNodes[first]?.classList.remove("selected-for-card");
      }
      this.selectedLineIndices.add(idx);
      node.classList.add("selected-for-card");
    }

    this.onSelectionChange?.(this.getSelectedLines());
  }

  setScriptMode(mode, currentTime = 0) {
    const valid = ["original", "roman", "dual"].includes(mode) ? mode : "original";
    this.scriptMode = this.scriptInfo.hasIndic ? valid : "original";
    if (!this.lines.length) return this.scriptInfo;

    const prevScrollRatio = this.viewport.scrollTop;
    this._lastTime = currentTime;
    this._renderLines();

    // Restore current playback highlight immediately if synced
    this.activeLineIdx = -1;
    this.activeWordIdx = -1;
    if (this.synced) {
      this.update(currentTime);
    } else {
      this.viewport.scrollTop = prevScrollRatio;
    }

    // Re-apply active selection highlights cleanly
    if (this.selectionMode) {
      this.selectedLineIndices.forEach((idx) => {
        this.lineNodes[idx]?.classList.add("selected-for-card");
      });
      this.onSelectionChange?.(this.getSelectedLines());
    }
    return this.scriptInfo;
  }

  _resetStageState() {
    this.constellationGroups = [];
    this.activeConstellationGroupIdx = -1;
    this.activeConstellationWordIdx = -1;
    this.revealedConstellationWordIdx = -1;
    this.constellationSkyEl = null;
    this.constellationWordNodes = [];
    this.constellationEpoch += 1;
    this._lastConstellationPoints = [];

    this.warpSegments = [];
    this.warpWords = [];
    this.warpStageEl = null;
    this.warpDualEl = null;
    this.warpNodeMap.clear();
    this.activeWarpSegmentIdx = -1;
    this.activeWarpWordIdx = -1;
    this._warpActiveSegWordIdx = -1;
    this._warpZCursor = null;
    this._warpZTarget = 0;
    this.warpEpoch += 1;

    this.waveSegments = [];
    this.waveWords = [];
    this.waveStageEl = null;
    this.waveDualEl = null;
    this.waveNodeMap.clear();
    this.activeWaveSegmentIdx = -1;
    this.activeWaveWordIdx = -1;
    this._waveScrollX = null;
    this._waveTargetScrollX = 0;
    this._waveSegOffsets = [];
    this._waveSegLayoutIdx = -1;

    this.collageChunks = [];
    this.collageStageEl = null;
    this.collageCardEl = null;
    this.collageDualEl = null;
    this.collageWordNodes = [];
    this.activeCollageChunkIdx = -1;
    this.revealedCollageWordIdx = -1;
    this.activeCollageWordIdx = -1;

    this.viewport?.classList.remove("constellation-sky-viewport", "lyrics-stage-viewport");
    this.container?.classList.remove("constellation-sky-container", "lyrics-stage-container");
  }

  clear(message = "") {
    this.lines = [];
    this.lineNodes = [];
    this.lineBodyNodes = [];
    this.wordNodes = [];
    this.wordStarNodes = [];
    this.sublineNodes = [];
    this.wordLastFill = [];
    this.synced = false;
    this.wordNative = false;
    this.activeLineIdx = -1;
    this.activeWordIdx = -1;
    this.activeInterludeAnchor = null;
    this.interludeEl = null;
    this.termCursorEl = null;
    this._lastCursorKey = "";
    this._lastTime = 0;
    this._resetStageState();
    this.userScrolling = false;
    this.scriptInfo = { hasDevanagari: false, hasGurmukhi: false, hasIndic: false, label: "" };
    this.selectedLineIndices.clear();
    this.onSelectionChange?.([]);
    this.container?.classList.remove("lyrics-unsynced");
    this.container.setAttribute("data-lyrics-style", this.displayStyle);
    this.container.innerHTML = "";
    if (message) {
      const p = document.createElement("p");
      p.className = "lyrics-empty";
      p.textContent = message;
      this.container.appendChild(p);
    }
    this.viewport.scrollTop = 0;
  }

  load(lyricsData, preferredScriptMode = this.scriptMode) {
    const rawLines = lyricsData?.lines || [];
    this.synced = Boolean(lyricsData?.synced);
    this.wordNative = Boolean(lyricsData?.word_native);
    this.scriptInfo = detectIndicScript(rawLines);
    const validPref = ["original", "roman", "dual"].includes(preferredScriptMode) ? preferredScriptMode : "original";
    this.scriptMode = this.scriptInfo.hasIndic ? validPref : "original";

    const mapped = rawLines.map((line) => {
      const text = String(line?.text || "");
      const words = Array.isArray(line?.words) ? line.words : [];
      const lineHasIndic = this.scriptInfo.hasIndic && hasIndicScript(text);
      return {
        ...line,
        hasIndic: lineHasIndic,
        romanText: lineHasIndic ? transliterateLine(text) : text,
        romanWords: lineHasIndic
          ? (words.length ? transliterateWords(words) : [])
          : words,
      };
    });
    if (this.synced && mapped.length > 1) {
      mapped.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));
    }
    this.lines = mapped;

    this.activeLineIdx = -1;
    this.activeWordIdx = -1;
    this.activeInterludeAnchor = null;
    this._lastTime = 0;
    this.userScrolling = false;
    this.selectedLineIndices.clear();
    this.onSelectionChange?.([]);
    this._renderLines();
    this.viewport.scrollTop = 0;
    return this.scriptInfo;
  }

  _detachTerminalCursor() {
    if (this.termCursorEl && this.termCursorEl.parentNode) {
      this.termCursorEl.remove();
    }
    this._lastCursorKey = "";
  }

  _placeTerminalCursor(lineIdx, position = "after", wordIdx = 0) {
    if (this.displayStyle !== "terminal" || !this.termCursorEl || this.selectionMode) return;
    const key = `${lineIdx}:${position}:${wordIdx}`;
    if (this._lastCursorKey === key) return;
    this._lastCursorKey = key;

    const bodyEl = this.lineBodyNodes[lineIdx];
    const spans = this.wordNodes[lineIdx] || [];
    if (!bodyEl) return;

    if (position === "before") {
      if (spans[0]) spans[0].before(this.termCursorEl);
      else bodyEl.prepend(this.termCursorEl);
      return;
    }

    const targetSpan = spans[wordIdx] || spans[spans.length - 1];
    if (targetSpan) {
      targetSpan.after(this.termCursorEl);
    } else {
      bodyEl.appendChild(this.termCursorEl);
    }
  }

  _renderConstellationGroup(groupIdx) {
    if (!this.constellationSkyEl) return;
    this.constellationSkyEl.innerHTML = "";
    this.constellationWordNodes = [];
    this._lastConstellationPoints = [];
    this.activeConstellationGroupIdx = groupIdx;
    this.constellationEpoch += 1;

    const group = groupIdx >= 0 ? this.constellationGroups[groupIdx] : null;
    if (!group || !group.words?.length) return;

    const useRomanPrimary = this.scriptInfo.hasIndic && this.scriptMode === "roman";
    const frag = document.createDocumentFragment();

    group.words.forEach((w) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "constellation-sky-word";
      const label = document.createElement("span");
      label.className = "constellation-sky-label";
      label.textContent = useRomanPrimary ? (w.romanText || w.text) : w.text;
      btn.appendChild(label);
      btn.addEventListener("click", () => {
        if (w.start >= 0) {
          this.onSeek(Math.max(0, w.start - this.offset));
        }
      });
      frag.appendChild(btn);
      this.constellationWordNodes.push(btn);
    });

    this.constellationSkyEl.appendChild(frag);
  }

  applyConstellationLayout(points, width, height) {
    if (!Array.isArray(points) || !this.constellationWordNodes.length) return;
    this._lastConstellationPoints = points;
    const w = Math.max(260, Number(width) || 640);
    const h = Math.max(240, Number(height) || 520);
    this.constellationWordNodes.forEach((node, idx) => {
      const pt = points[idx];
      if (!pt || !node) return;
      node.style.left = `${pt.x.toFixed(1)}px`;
      node.style.top = `${pt.y.toFixed(1)}px`;
      node.classList.toggle("near-bottom", pt.y > h * 0.72);
      const edgeShift = pt.x < 96 ? 16 : pt.x > w - 96 ? -16 : 0;
      node.style.setProperty("--sky-shift-x", `${edgeShift}px`);
    });
  }

  _updateConstellationSky(t, nextLineIdx) {
    const groups = this.constellationGroups;
    if (!groups.length || !this.constellationSkyEl) return;
    this.activeLineIdx = nextLineIdx;

    const firstGroup = groups[0];
    if (nextLineIdx === -1) {
      const hasIntro = firstGroup && firstGroup.start > 1.8 && t >= 0 && t < firstGroup.start - 0.28;
      if (hasIntro) {
        if (this.activeConstellationGroupIdx !== -1) {
          this._renderConstellationGroup(-1);
        }
        this.revealedConstellationWordIdx = -1;
        this.activeConstellationWordIdx = -1;
        this.activeWordIdx = -1;
        this._showInterlude("sky-intro", null, "inside");
        return;
      }
      this._hideInterlude();
      if (this.activeConstellationGroupIdx !== 0) {
        this._renderConstellationGroup(0);
      }
      this.revealedConstellationWordIdx = 0;
      this.activeConstellationWordIdx = 0;
      this.activeWordIdx = 0;
      this._syncSkyWordClasses(0, 0);
      return;
    }

    let groupIdx = 0;
    for (let i = groups.length - 1; i >= 0; i--) {
      if (t >= groups[i].start - 0.12) {
        groupIdx = i;
        break;
      }
    }

    const curGroup = groups[groupIdx];
    const nextGroup = groupIdx + 1 < groups.length ? groups[groupIdx + 1] : null;
    const gapLongEnough = !nextGroup || (nextGroup.start - curGroup.end) >= 2.1;
    if (gapLongEnough && t > curGroup.end + 0.45 && (!nextGroup || t < nextGroup.start - 0.2)) {
      if (this.activeConstellationGroupIdx !== -1) {
        this._renderConstellationGroup(-1);
      }
      this.revealedConstellationWordIdx = -1;
      this.activeConstellationWordIdx = -1;
      this.activeWordIdx = -1;
      this._showInterlude(`sky-after-${groupIdx}`, null, "inside");
      return;
    }

    this._hideInterlude();
    if (groupIdx !== this.activeConstellationGroupIdx) {
      this._renderConstellationGroup(groupIdx);
    }

    const words = curGroup.words || [];
    let revealedIdx = 0;
    let activeW = -1;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (t >= w.start - 0.08) {
        revealedIdx = i;
      }
      if (t >= w.start - 0.06 && t < w.end) {
        activeW = i;
      }
    }
    if (activeW === -1) activeW = revealedIdx;

    this.revealedConstellationWordIdx = revealedIdx;
    this.activeConstellationWordIdx = activeW;
    this.activeWordIdx = words[activeW]?.wordIdx ?? -1;
    this._syncSkyWordClasses(revealedIdx, activeW);
  }

  _syncSkyWordClasses(revealedIdx, activeW) {
    this.constellationWordNodes.forEach((node, idx) => {
      const revealed = idx <= revealedIdx;
      const isActive = idx === activeW && revealed;
      const isPast = revealed && idx < activeW;
      node.classList.toggle("is-revealed", revealed);
      node.classList.toggle("is-active", isActive);
      node.classList.toggle("is-past", isPast);
    });
  }

  _findFlowPosition(segments, t) {
    if (!segments?.length) return { mode: "empty" };
    const firstSeg = segments[0];
    if (firstSeg.start > 1.8 && t >= 0 && t < firstSeg.start - 0.28) {
      return { mode: "intro", key: "intro" };
    }
    if (t < firstSeg.start - 0.14) {
      return { mode: "word", segIdx: 0, segWordIdx: 0 };
    }

    let segIdx = 0;
    for (let i = segments.length - 1; i >= 0; i--) {
      if (t >= segments[i].start - 0.14) {
        segIdx = i;
        break;
      }
    }

    const curSeg = segments[segIdx];
    const nextSeg = segIdx + 1 < segments.length ? segments[segIdx + 1] : null;
    const gapLongEnough = !nextSeg || nextSeg.start - curSeg.end >= 2.1;
    if (gapLongEnough && t > curSeg.end + 0.45 && (!nextSeg || t < nextSeg.start - 0.2)) {
      return { mode: "interlude", key: `after-${segIdx}` };
    }

    const words = curSeg.words || [];
    let segWordIdx = 0;
    for (let i = 0; i < words.length; i++) {
      if (t >= words[i].start - 0.06) {
        segWordIdx = i;
      } else {
        break;
      }
    }
    return { mode: "word", segIdx, segWordIdx };
  }

  _mountStage(stageClass, interludeText = "") {
    this.viewport?.classList.add("lyrics-stage-viewport");
    this.container?.classList.add("lyrics-stage-container");

    const stage = document.createElement("div");
    stage.className = stageClass;
    this.container.appendChild(stage);

    const dots = document.createElement("div");
    dots.className = "lyric-interlude";
    dots.setAttribute("aria-hidden", "true");
    dots.innerHTML = "<span></span><span></span><span></span>";
    if (interludeText) dots.dataset.label = interludeText;
    this.interludeEl = dots;
    return stage;
  }

  _buildWarpWordNode(w, depth) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "warp-word";
    btn.setAttribute("data-depth", String(depth));
    btn.setAttribute("data-flat-idx", String(w.flatIdx));

    const useRomanPrimary = this.scriptInfo.hasIndic && this.scriptMode === "roman";
    btn.textContent = useRomanPrimary ? (w.romanText || w.text) : w.text;

    btn.addEventListener("click", () => {
      if (w.start >= 0) {
        this.userScrolling = false;
        this.onSeek(Math.max(0, w.start - this.offset));
      }
    });
    return btn;
  }

  _clearWarpNodes() {
    this.warpNodeMap.clear();
    if (this.warpStageEl) this.warpStageEl.innerHTML = "";
    this._warpZCursor = null;
    this._warpActiveSegWordIdx = -1;
  }

  _updateWarpDualCaption(lineIdx) {
    if (!this.warpDualEl) return;
    const useDual = this.scriptInfo.hasIndic && this.scriptMode === "dual";
    const line = lineIdx >= 0 ? this.lines[lineIdx] : null;
    const roman = useDual && line?.hasIndic && line.romanText && line.romanText !== line.text
      ? line.romanText
      : "";
    this.warpDualEl.textContent = roman;
    this.warpDualEl.classList.toggle("hidden", !roman);
  }

  _updateWarpStage(t, nextLineIdx) {
    if (!this.warpStageEl || !this.warpSegments.length) return;
    this.activeLineIdx = nextLineIdx;

    const pos = this._findFlowPosition(this.warpSegments, t);
    if (pos.mode === "intro" || pos.mode === "interlude") {
      this._clearWarpNodes();
      this.activeWarpWordIdx = -1;
      this.activeWarpSegmentIdx = -1;
      this.activeLineIdx = -1;
      this.activeWordIdx = -1;
      this._updateWarpDualCaption(-1);
      this._showInterlude(`warp-${pos.key}`, null, "inside");
      return;
    }
    if (pos.mode !== "word") return;

    this._hideInterlude();
    const seg = this.warpSegments[pos.segIdx];
    const segWords = seg.words || [];
    const activeW = segWords[pos.segWordIdx];
    if (!activeW) return;

    const prevSegIdx = this.activeWarpSegmentIdx;
    const prevFlatIdx = this.activeWarpWordIdx;
    const segChanged = prevSegIdx !== pos.segIdx;
    const bigJump = prevFlatIdx >= 0 && Math.abs(activeW.flatIdx - prevFlatIdx) > 2;

    this.activeWarpSegmentIdx = pos.segIdx;
    this.activeWarpWordIdx = activeW.flatIdx;
    this._warpActiveSegWordIdx = pos.segWordIdx;
    this.activeLineIdx = activeW.lineIdx;
    this.activeWordIdx = activeW.wordIdx;
    this._updateWarpDualCaption(activeW.lineIdx);

    if (activeW.flatIdx !== prevFlatIdx || segChanged) {
      this.warpEpoch += 1;
    }

    if (segChanged || bigJump) {
      this._clearWarpNodes();
      this._warpActiveSegWordIdx = pos.segWordIdx;
    }

    const winStart = Math.max(0, pos.segWordIdx - 1);
    const winEnd = Math.min(segWords.length - 1, pos.segWordIdx + 4);
    const wanted = new Set();
    for (let i = winStart; i <= winEnd; i++) {
      wanted.add(segWords[i].flatIdx);
    }

    for (const [flatKey, rec] of this.warpNodeMap.entries()) {
      if (!wanted.has(flatKey) && rec.item.segWordIdx >= pos.segWordIdx) {
        rec.el.remove();
        this.warpNodeMap.delete(flatKey);
      } else if (flatKey < activeW.flatIdx - 2) {
        rec.el.remove();
        this.warpNodeMap.delete(flatKey);
      }
    }

    for (let i = winStart; i <= winEnd; i++) {
      const item = segWords[i];
      const depth = i - pos.segWordIdx;
      let rec = this.warpNodeMap.get(item.flatIdx);
      if (!rec) {
        // Don't spawn already-exiting words on cold entry unless stepping sequentially
        if (i < pos.segWordIdx && (segChanged || bigJump || prevFlatIdx < 0)) continue;
        const btn = this._buildWarpWordNode(item, depth);
        this.warpStageEl.appendChild(btn);
        rec = { el: btn, item, scatter: computeWarpWordScatter(item.flatIdx) };
        this.warpNodeMap.set(item.flatIdx, rec);
      }
      rec.el.setAttribute("data-depth", String(depth));
      rec.el.classList.toggle("is-active", depth === 0);
      rec.el.classList.toggle("is-exiting", depth < 0);
    }

    const dur = Math.max(0.08, activeW.end - activeW.start);
    const p = Math.min(1, Math.max(0, (t - activeW.start) / dur));
    this._warpZTarget = pos.segWordIdx + p * 0.14;

    if (this._warpZCursor === null || segChanged || bigJump) {
      this._warpZCursor = this._warpZTarget;
      const vpW = Math.max(240, Number(this.viewport?.clientWidth) || 640);
      const vpH = Math.max(200, Number(this.viewport?.clientHeight) || 480);
      this.applyWarpFrame(vpW, vpH, 1, 0);
    }
  }

  applyWarpFrame(width, height, dt = 0.016, beat = 0) {
    if (!this.isWarpStageActive() || !this.warpNodeMap.size) return;
    const w = Math.max(240, Number(width) || 640);
    const h = Math.max(200, Number(height) || 480);

    if (this._warpZCursor === null) {
      this._warpZCursor = this._warpZTarget;
    } else {
      const follow = 1 - Math.exp(-Math.max(0.001, dt) * 10.5);
      this._warpZCursor += (this._warpZTarget - this._warpZCursor) * follow;
    }

    const cx = w * 0.5;
    const vanishY = h * 0.21;
    const heroY = h * 0.55;

    for (const [flatKey, rec] of this.warpNodeMap.entries()) {
      const { el, item, scatter } = rec;
      const d = item.segWordIdx - this._warpZCursor;

      if (d < -1.12 && item.segWordIdx < this._warpActiveSegWordIdx) {
        el.remove();
        this.warpNodeMap.delete(flatKey);
        continue;
      }

      let screenX = cx;
      let screenY = heroY;
      let scale = 1;
      let stretchY = 1;
      let tiltDeg = 0;
      let blurPx = 0;
      let opacity = 1;
      let zIndex = 4;
      let isHero = false;
      let isExiting = false;

      if (d < -0.14) {
        isExiting = true;
        isHero = true;
        const exitP = Math.min(1, Math.max(0, (-d - 0.14) / 0.88));
        const easeExit = Math.pow(exitP, 1.24);
        scale = 1.0 + easeExit * 1.42;
        stretchY = 1.0 + easeExit * 0.28;
        screenX = cx + scatter.xNorm * w * 0.34 + scatter.exitDirX * w * easeExit * 0.54;
        screenY = heroY + scatter.yNorm * h * 0.06 + easeExit * h * 0.42;
        tiltDeg = scatter.exitTiltDeg * easeExit;
        blurPx = easeExit * 13.5;
        opacity = Math.max(0, 1 - Math.pow(exitP, 1.32));
        zIndex = 8;
      } else if (d <= 0.38) {
        const clampedPos = Math.max(0, d);
        const heroT = Math.min(1, Math.max(0, 1 - clampedPos / 0.38));
        isHero = d <= 0.32;
        scale = (1.0 - clampedPos * 0.62) * (1 + beat * 0.045 * heroT);
        screenX = cx + scatter.xNorm * w * (0.28 + clampedPos * 0.22);
        screenY = heroY - clampedPos * h * 0.23 + scatter.yNorm * h * 0.05;
        blurPx = clampedPos * 0.85;
        opacity = 1 - clampedPos * 0.16;
        zIndex = 6;
      } else {
        const z = 1.0 + (d - 0.22) * 0.68;
        const persp = 1 / z;
        scale = Math.min(0.76, Math.max(0.2, persp * 0.84));
        screenX = cx + scatter.xNorm * w * (0.56 * persp + 0.14);
        screenY = vanishY + (heroY - vanishY) * Math.pow(persp, 1.08) + scatter.yNorm * h * 0.08 * persp;
        blurPx = Math.min(3.0, Math.max(0.2, (d - 0.38) * 0.9));
        opacity = Math.min(0.86, Math.max(0.14, 0.88 - (d - 0.38) * 0.21));
        zIndex = Math.max(1, Math.round(5 - d));
      }

      el.classList.toggle("is-hero", isHero);
      el.classList.toggle("is-exiting", isExiting);
      el.style.transform = `translate3d(${screenX.toFixed(1)}px, ${screenY.toFixed(1)}px, 0) translate(-50%, -50%) rotate(${tiltDeg.toFixed(2)}deg) scale(${scale.toFixed(3)}, ${(scale * stretchY).toFixed(3)})`;
      el.style.opacity = opacity.toFixed(3);
      el.style.filter = blurPx > 0.1 ? `blur(${blurPx.toFixed(2)}px)` : "none";
      el.style.zIndex = String(zIndex);
      el.style.pointerEvents = !isExiting && opacity > 0.12 ? "auto" : "none";
    }
  }

  _clearWaveNodes() {
    this.waveNodeMap.clear();
    if (this.waveStageEl) this.waveStageEl.innerHTML = "";
    this._waveSegOffsets = [];
    this._waveSegLayoutIdx = -1;
    this._waveScrollX = null;
  }

  _ensureWaveSegmentMetrics(segIdx) {
    const seg = this.waveSegments[segIdx];
    if (!seg || !seg.words?.length) return [];
    if (this._waveSegLayoutIdx === segIdx && this._waveSegOffsets.length === seg.words.length) {
      // Update any newly measured widths cleanly while preserving spacing
      let cursor = 0;
      const gap = 28;
      for (let i = 0; i < seg.words.length; i++) {
        const rec = this.waveNodeMap.get(seg.words[i].flatIdx);
        const measured = rec?.el?.offsetWidth;
        const w = measured && measured > 4 ? measured : this._waveSegOffsets[i].width;
        const centerX = cursor + w * 0.5;
        this._waveSegOffsets[i] = { width: w, centerX };
        if (rec) rec.centerX = centerX;
        cursor += w + gap;
      }
      return this._waveSegOffsets;
    }

    const useRomanPrimary = this.scriptInfo.hasIndic && this.scriptMode === "roman";
    const gap = 28;
    let cursor = 0;
    const offsets = [];
    for (let i = 0; i < seg.words.length; i++) {
      const wObj = seg.words[i];
      const text = useRomanPrimary ? (wObj.romanText || wObj.text) : wObj.text;
      const rec = this.waveNodeMap.get(wObj.flatIdx);
      const measured = rec?.el?.offsetWidth;
      const estW = measured && measured > 4 ? measured : Math.max(24, text.length * 10.5 + 14);
      const centerX = cursor + estW * 0.5;
      offsets.push({ width: estW, centerX });
      if (rec) rec.centerX = centerX;
      cursor += estW + gap;
    }
    this._waveSegOffsets = offsets;
    this._waveSegLayoutIdx = segIdx;
    return offsets;
  }

  _updateWaveDualCaption(lineIdx) {
    if (!this.waveDualEl) return;
    const useDual = this.scriptInfo.hasIndic && this.scriptMode === "dual";
    const line = lineIdx >= 0 ? this.lines[lineIdx] : null;
    const roman = useDual && line?.hasIndic && line.romanText && line.romanText !== line.text
      ? line.romanText
      : "";
    this.waveDualEl.textContent = roman;
    this.waveDualEl.classList.toggle("hidden", !roman);
  }

  _updateWaveStage(t, nextLineIdx) {
    if (!this.waveStageEl || !this.waveSegments.length) return;
    this.activeLineIdx = nextLineIdx;

    const pos = this._findFlowPosition(this.waveSegments, t);
    if (pos.mode === "intro" || pos.mode === "interlude") {
      this._clearWaveNodes();
      this.activeWaveSegmentIdx = -1;
      this.activeWaveWordIdx = -1;
      this.activeLineIdx = -1;
      this.activeWordIdx = -1;
      this._updateWaveDualCaption(-1);
      this._showInterlude(`wave-${pos.key}`, null, "inside");
      return;
    }
    if (pos.mode !== "word") return;

    this._hideInterlude();
    const seg = this.waveSegments[pos.segIdx];
    const segWords = seg.words || [];
    const activeW = segWords[pos.segWordIdx];
    if (!activeW) return;

    const prevSegIdx = this.activeWaveSegmentIdx;
    const prevFlatIdx = this.activeWaveWordIdx;
    const segChanged = prevSegIdx !== pos.segIdx;
    const bigJump = Math.abs(activeW.flatIdx - prevFlatIdx) > 4;

    this.activeWaveSegmentIdx = pos.segIdx;
    this.activeWaveWordIdx = activeW.flatIdx;
    this.activeLineIdx = activeW.lineIdx;
    this.activeWordIdx = activeW.wordIdx;
    this._updateWaveDualCaption(activeW.lineIdx);

    if (segChanged) {
      this._clearWaveNodes();
    }

    const winStart = Math.max(0, pos.segWordIdx - 8);
    const winEnd = Math.min(segWords.length - 1, pos.segWordIdx + 10);
    const wanted = new Set();
    for (let i = winStart; i <= winEnd; i++) {
      wanted.add(segWords[i].flatIdx);
    }

    for (const [flatKey, rec] of this.waveNodeMap.entries()) {
      if (!wanted.has(flatKey)) {
        rec.el.remove();
        this.waveNodeMap.delete(flatKey);
      }
    }

    const useRomanPrimary = this.scriptInfo.hasIndic && this.scriptMode === "roman";
    for (let i = winStart; i <= winEnd; i++) {
      const item = segWords[i];
      let rec = this.waveNodeMap.get(item.flatIdx);
      if (!rec) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "wave-word";
        btn.textContent = useRomanPrimary ? (item.romanText || item.text) : item.text;
        btn.addEventListener("click", () => {
          if (item.start >= 0) {
            this.userScrolling = false;
            this.onSeek(Math.max(0, item.start - this.offset));
          }
        });
        this.waveStageEl.appendChild(btn);
        rec = { el: btn, item, centerX: 0 };
        this.waveNodeMap.set(item.flatIdx, rec);
      }
      rec.el.classList.toggle("is-active", i === pos.segWordIdx);
      rec.el.classList.toggle("is-past", i < pos.segWordIdx);
      rec.el.classList.toggle("is-upcoming", i > pos.segWordIdx);
    }

    const offsets = this._ensureWaveSegmentMetrics(pos.segIdx);
    const curCenter = offsets[pos.segWordIdx]?.centerX ?? 0;
    const nextCenter = pos.segWordIdx + 1 < offsets.length ? offsets[pos.segWordIdx + 1].centerX : curCenter;
    const dur = Math.max(0.08, activeW.end - activeW.start);
    const p = Math.min(1, Math.max(0, (t - activeW.start) / dur));
    const glide = p > 0.72 && pos.segWordIdx + 1 < offsets.length
      ? Math.pow((p - 0.72) / 0.28, 2) * 0.36
      : 0;
    this._waveTargetScrollX = curCenter + glide * (nextCenter - curCenter);

    if (this._waveScrollX === null || segChanged || bigJump) {
      this._waveScrollX = this._waveTargetScrollX;
      const vpW = Math.max(240, Number(this.viewport?.clientWidth) || 640);
      const vpH = Math.max(200, Number(this.viewport?.clientHeight) || 480);
      this.applyWaveFrame(vpW, vpH, 1, 0, 0, 1);
    }
  }

  applyWaveFrame(width, height, dt = 0.016, elapsed = 0, beat = 0, ampScale = 1) {
    if (!this.isWaveStageActive() || !this.waveNodeMap.size) return;
    const w = Math.max(240, Number(width) || 640);
    const h = Math.max(200, Number(height) || 480);
    const waveCenterY = h * 0.57;

    if (this._waveScrollX === null) {
      this._waveScrollX = this._waveTargetScrollX;
    } else {
      const follow = 1 - Math.exp(-Math.max(0.001, dt) * 11.5);
      this._waveScrollX += (this._waveTargetScrollX - this._waveScrollX) * follow;
    }

    const spotRadius = Math.max(92, Math.min(148, w * 0.21));
    const edgePad = Math.max(48, w * 0.14);

    for (const rec of this.waveNodeMap.values()) {
      const rawDx = rec.centerX - this._waveScrollX;
      const normDist = Math.min(1, Math.abs(rawDx) / spotRadius);
      const focus = 1 - normDist * normDist * (3 - 2 * normDist);
      const push = rawDx === 0 ? 0 : Math.sign(rawDx) * (1 - focus) * focus * 32;
      const screenX = w * 0.5 + rawDx + push;

      const edgeNorm = Math.min(
        1,
        Math.max(0, Math.min(screenX / edgePad, (w - screenX) / edgePad))
      );
      const curveY = computeWaveY(screenX, w, waveCenterY, elapsed, beat, ampScale);
      const lift = 15 + focus * (24 + beat * 4);
      const screenY = curveY - lift;
      const slope = computeWaveSlopeDeg(screenX, w, waveCenterY, elapsed, beat, ampScale);
      const tiltDeg = Math.max(-14, Math.min(14, slope * 0.72)) * (1 - focus * 0.96);
      const scale = 0.92 + focus * (0.84 + beat * 0.08);
      const opacity = edgeNorm * (0.4 + focus * 0.6);
      const blurPx = (1 - focus) * 0.6;

      const el = rec.el;
      el.style.transform = `translate3d(${screenX.toFixed(1)}px, ${screenY.toFixed(1)}px, 0) translate(-50%, -50%) rotate(${tiltDeg.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
      el.style.opacity = opacity.toFixed(3);
      el.style.filter = blurPx > 0.08 ? `blur(${blurPx.toFixed(2)}px)` : "none";
      el.style.zIndex = String(Math.round(10 + focus * 20));
      el.style.pointerEvents = opacity > 0.08 ? "auto" : "none";
    }
  }

  _renderCollageChunk(chunkIdx) {
    if (!this.collageCardEl) return;
    this.collageCardEl.innerHTML = "";
    this.collageWordNodes = [];
    this.activeCollageChunkIdx = chunkIdx;
    this.revealedCollageWordIdx = -1;
    this.activeCollageWordIdx = -1;

    const chunk = chunkIdx >= 0 ? this.collageChunks[chunkIdx] : null;
    if (!chunk || !chunk.words?.length) {
      if (this.collageDualEl) {
        this.collageDualEl.textContent = "";
        this.collageDualEl.classList.add("hidden");
      }
      return;
    }

    const useRomanPrimary = this.scriptInfo.hasIndic && this.scriptMode === "roman";
    const tokens = buildCollageLineTokens(chunk.words, chunkIdx, useRomanPrimary);
    const frag = document.createDocumentFragment();

    tokens.forEach((tok) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `collage-word collage-word--${tok.variant}`;
      btn.textContent = tok.displayText;
      btn.style.setProperty("--collage-tilt", `${tok.tiltDeg}deg`);
      btn.style.setProperty("--collage-y", `${tok.offsetY}px`);
      btn.addEventListener("click", () => {
        if (tok.start >= 0) {
          this.userScrolling = false;
          this.onSeek(Math.max(0, tok.start - this.offset));
        }
      });
      frag.appendChild(btn);
      this.collageWordNodes.push(btn);
    });

    this.collageCardEl.appendChild(frag);
    if (this.collageDualEl) {
      const useDual = this.scriptInfo.hasIndic && this.scriptMode === "dual" && Boolean(chunk.romanLineText);
      this.collageDualEl.textContent = useDual ? chunk.romanLineText : "";
      this.collageDualEl.classList.toggle("hidden", !useDual);
    }
  }

  _updateCollageStage(t, nextLineIdx) {
    if (!this.collageStageEl || !this.collageChunks.length) return;
    this.activeLineIdx = nextLineIdx;

    const firstChunk = this.collageChunks[0];
    if (nextLineIdx === -1) {
      const hasIntro = firstChunk && firstChunk.start > 1.8 && t >= 0 && t < firstChunk.start - 0.28;
      if (hasIntro) {
        if (this.activeCollageChunkIdx !== -1) this._renderCollageChunk(-1);
        this.activeLineIdx = -1;
        this.activeWordIdx = -1;
        this._showInterlude("collage-intro", null, "inside");
        return;
      }
      this._hideInterlude();
      if (this.activeCollageChunkIdx !== 0) this._renderCollageChunk(0);
      this.revealedCollageWordIdx = 0;
      this.activeCollageWordIdx = 0;
      this.activeLineIdx = firstChunk ? firstChunk.lineIdx : 0;
      this.activeWordIdx = 0;
      this._syncCollageWordClasses(0, 0);
      return;
    }

    let chunkIdx = 0;
    for (let i = this.collageChunks.length - 1; i >= 0; i--) {
      if (t >= this.collageChunks[i].start - 0.12) {
        chunkIdx = i;
        break;
      }
    }

    const curChunk = this.collageChunks[chunkIdx];
    const nextChunk = chunkIdx + 1 < this.collageChunks.length ? this.collageChunks[chunkIdx + 1] : null;
    const gapLongEnough = !nextChunk || nextChunk.start - curChunk.end >= 2.1;
    if (gapLongEnough && t > curChunk.end + 0.45 && (!nextChunk || t < nextChunk.start - 0.2)) {
      if (this.activeCollageChunkIdx !== -1) this._renderCollageChunk(-1);
      this.activeLineIdx = -1;
      this.activeWordIdx = -1;
      this._showInterlude(`collage-after-${chunkIdx}`, null, "inside");
      return;
    }

    this._hideInterlude();
    if (chunkIdx !== this.activeCollageChunkIdx) {
      this._renderCollageChunk(chunkIdx);
    }

    const words = curChunk.words || [];
    let revealedIdx = 0;
    let activeW = -1;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      if (t >= w.start - 0.05) {
        revealedIdx = i;
      }
      if (t >= w.start - 0.05 && t < w.end) {
        activeW = i;
      }
    }
    if (activeW === -1) activeW = revealedIdx;

    this.revealedCollageWordIdx = revealedIdx;
    this.activeCollageWordIdx = activeW;
    this.activeLineIdx = curChunk.lineIdx;
    this.activeWordIdx = words[activeW]?.wordIdx ?? -1;
    this._syncCollageWordClasses(revealedIdx, activeW);
  }

  _syncCollageWordClasses(revealedIdx, activeW) {
    this.collageWordNodes.forEach((node, idx) => {
      const revealed = idx <= revealedIdx;
      const isActive = idx === activeW && revealed;
      const isPast = revealed && idx < activeW;
      node.classList.toggle("is-revealed", revealed);
      node.classList.toggle("is-active", isActive);
      node.classList.toggle("is-past", isPast);
    });
  }

  _renderLines() {
    this.lineNodes = [];
    this.lineBodyNodes = [];
    this.wordNodes = [];
    this.wordStarNodes = [];
    this.sublineNodes = [];
    this.wordLastFill = [];
    this.activeInterludeAnchor = null;
    this.interludeEl = null;
    this.termCursorEl = null;
    this._lastCursorKey = "";
    this.activeWordIdx = -1;
    this._resetStageState();
    this.container.setAttribute("data-lyrics-style", this.displayStyle);
    this.container.classList.toggle("lyrics-unsynced", Boolean(this.lines.length && !this.synced));
    this.container.innerHTML = "";

    if (!this.lines.length) {
      this.container.innerHTML = `<p class="lyrics-empty">No lyrics found for this track — paste custom LRC or enjoy the spatial visualizer.</p>`;
      return;
    }

    const style = this.displayStyle;
    if (style === "constellation" && this.synced && !this.selectionMode) {
      this.constellationGroups = buildConstellationGroups(this.lines);
      if (this.constellationGroups.length) {
        this.viewport?.classList.add("constellation-sky-viewport");
        this.container?.classList.add("constellation-sky-container");

        const sky = document.createElement("div");
        sky.className = "constellation-sky-stage";
        this.container.appendChild(sky);
        this.constellationSkyEl = sky;

        const dots = document.createElement("div");
        dots.className = "lyric-interlude";
        dots.setAttribute("aria-hidden", "true");
        dots.innerHTML = "<span></span><span></span><span></span>";
        this.interludeEl = dots;

        this._renderConstellationGroup(0);
        this.revealedConstellationWordIdx = 0;
        this.activeConstellationWordIdx = 0;
        this._syncSkyWordClasses(0, 0);
        return;
      }
    }

    if (style === "warp" && this.synced && !this.selectionMode) {
      const flow = buildWordFlowSegments(this.lines);
      if (flow.words.length) {
        this.warpSegments = flow.segments;
        this.warpWords = flow.words;
        this.warpStageEl = this._mountStage("warp-stage");
        const dual = document.createElement("div");
        dual.className = "stage-dual-caption warp-dual-caption hidden";
        this.container.appendChild(dual);
        this.warpDualEl = dual;
        this._updateWarpStage(this._lastTime || 0, -1);
        return;
      }
    }

    if (style === "wave" && this.synced && !this.selectionMode) {
      const flow = buildWordFlowSegments(this.lines);
      if (flow.words.length) {
        this.waveSegments = flow.segments;
        this.waveWords = flow.words;
        this.waveStageEl = this._mountStage("wave-stage");
        const dual = document.createElement("div");
        dual.className = "stage-dual-caption wave-dual-caption hidden";
        this.container.appendChild(dual);
        this.waveDualEl = dual;
        this._updateWaveStage(this._lastTime || 0, -1);
        return;
      }
    }

    if (style === "collage" && this.synced && !this.selectionMode) {
      this.collageChunks = buildCollageChunks(this.lines);
      if (this.collageChunks.length) {
        this.collageStageEl = this._mountStage("collage-stage");
        const card = document.createElement("div");
        card.className = "collage-card";
        this.collageStageEl.appendChild(card);
        this.collageCardEl = card;

        const dual = document.createElement("div");
        dual.className = "stage-dual-caption collage-dual-caption hidden";
        this.collageStageEl.appendChild(dual);
        this.collageDualEl = dual;

        this._renderCollageChunk(0);
        this.revealedCollageWordIdx = 0;
        this.activeCollageWordIdx = 0;
        this._syncCollageWordClasses(0, 0);
        return;
      }
    }

    if (style === "terminal") {
      const cursor = document.createElement("span");
      cursor.className = "lyric-term-cursor";
      cursor.setAttribute("aria-hidden", "true");
      cursor.textContent = "▌";
      this.termCursorEl = cursor;
    }

    const useRomanPrimary = this.scriptInfo.hasIndic && this.scriptMode === "roman";
    const useDualSubline = this.scriptInfo.hasIndic && this.scriptMode === "dual";
    const frag = document.createDocumentFragment();

    this.lines.forEach((line, idx) => {
      const p = document.createElement("div");
      p.className = `lyric-line lyric-line--${style}`;
      if (!this.synced) {
        p.classList.add("active");
        p.style.opacity = "0.85";
      }

      let wordHost = p;
      if (style === "terminal") {
        const prefix = document.createElement("span");
        prefix.className = "lyric-term-prefix";
        prefix.setAttribute("aria-hidden", "true");

        const ts = document.createElement("span");
        ts.className = "lyric-term-ts";
        ts.textContent = this.synced && line.start >= 0
          ? formatTerminalTimestamp(line.start)
          : String(idx + 1).padStart(2, "0");

        const prompt = document.createElement("span");
        prompt.className = "lyric-term-prompt";

        prefix.appendChild(ts);
        prefix.appendChild(prompt);

        const body = document.createElement("span");
        body.className = "lyric-term-body";
        p.appendChild(prefix);
        p.appendChild(body);
        wordHost = body;
      } else if (style === "constellation") {
        p.style.setProperty("--constellation-x", `${computeConstellationOffset(idx)}px`);

        const body = document.createElement("span");
        body.className = "lyric-constellation-body";
        p.appendChild(body);
        wordHost = body;
      } else if (style === "aerial") {
        const motion = computeAerialMotion(idx);
        p.style.setProperty("--aerial-x", `${motion.laneOffsetPct}%`);
        p.style.setProperty("--aerial-amp", `${motion.bobAmpPx}px`);
        p.style.setProperty("--aerial-dur", `${motion.durationSec}s`);
        p.style.setProperty("--aerial-delay", `${motion.delaySec}s`);
        p.style.setProperty("--aerial-tilt", `${motion.tiltDeg}deg`);

        const inner = document.createElement("span");
        inner.className = "lyric-aerial-inner";
        p.appendChild(inner);
        wordHost = inner;
      }

      const rawActiveWords = useRomanPrimary ? (line.romanWords || line.words || []) : (line.words || []);
      const activeWords = rawActiveWords.length
        ? rawActiveWords
        : String(useRomanPrimary ? (line.romanText || line.text) : line.text)
            .trim()
            .split(/\s+/)
            .filter(Boolean)
            .map((t) => ({ text: t, start: -1, end: -1 }));
      const wNodes = [];
      const wStarNodes = [];
      const wFills = [];

      activeWords.forEach((w, wIdx) => {
        const span = document.createElement("span");
        span.className = "lyric-word";
        span.textContent = w.text;
        if (!this.synced) {
          span.style.setProperty("--fill", "100%");
          wFills.push(100);
        } else {
          wFills.push(0);
        }

        if (style === "constellation") {
          const wrap = document.createElement("span");
          wrap.className = "lyric-constellation-word";
          wrap.style.setProperty("--word-star-y", `${computeWordStarOffsetY(idx, wIdx)}px`);

          const wordStar = document.createElement("span");
          wordStar.className = "lyric-word-star";
          wordStar.setAttribute("aria-hidden", "true");
          const core = document.createElement("span");
          core.className = "lyric-star-core";
          wordStar.appendChild(core);

          wrap.appendChild(wordStar);
          wrap.appendChild(span);
          wordHost.appendChild(wrap);
          wStarNodes.push(wordStar);
        } else {
          wordHost.appendChild(span);
        }
        wNodes.push(span);
      });

      let subEl = null;
      if (useDualSubline && line.hasIndic && line.romanText && line.romanText !== line.text) {
        subEl = document.createElement("div");
        subEl.className = "lyric-subline";
        subEl.textContent = line.romanText;
        wordHost.appendChild(subEl);
      }

      p.addEventListener("click", () => {
        if (this.selectionMode) {
          this._toggleLineSelection(idx);
          return;
        }
        if (this.synced && line.start >= 0) {
          this.userScrolling = false;
          this.onSeek(Math.max(0, line.start - this.offset));
        }
      });

      frag.appendChild(p);
      this.lineNodes.push(p);
      this.lineBodyNodes.push(wordHost);
      this.wordNodes.push(wNodes);
      this.wordStarNodes.push(wStarNodes);
      this.sublineNodes.push(subEl);
      this.wordLastFill.push(wFills);
    });

    this.container.appendChild(frag);
    if (this.synced && this.lines.length) {
      const dots = document.createElement("div");
      dots.className = "lyric-interlude";
      dots.setAttribute("aria-hidden", "true");
      dots.innerHTML = "<span></span><span></span><span></span>";
      this.interludeEl = dots;
    }
  }

  _showInterlude(anchorKey, targetEl, position = "after") {
    if (!this.interludeEl || this.selectionMode) return;
    if (this.activeInterludeAnchor === anchorKey && this.interludeEl.classList.contains("visible")) return;
    this.activeInterludeAnchor = anchorKey;
    if (position === "inside") {
      this.container.appendChild(this.interludeEl);
    } else if (targetEl) {
      if (position === "before") targetEl.before(this.interludeEl);
      else targetEl.after(this.interludeEl);
    }
    this.interludeEl.classList.add("visible");
    if (position !== "inside" && !this.userScrolling) {
      this._scrollToLine(this.interludeEl);
    }
  }

  _hideInterlude() {
    this.activeInterludeAnchor = null;
    if (this.interludeEl) {
      this.interludeEl.classList.remove("visible");
    }
  }

  _setWordFill(lineIdx, wordIdx, pct) {
    const span = this.wordNodes[lineIdx]?.[wordIdx];
    if (!span) return;
    const prev = this.wordLastFill[lineIdx]?.[wordIdx];
    const rounded = Math.round(pct * 10) / 10;
    if (prev !== undefined && Math.abs(rounded - prev) < 0.5 && rounded !== 0 && rounded !== 100) {
      return;
    }
    if (prev === rounded) return;
    this.wordLastFill[lineIdx][wordIdx] = rounded;
    span.style.setProperty("--fill", `${rounded.toFixed(1)}%`);
  }

  _scrollToLine(lineEl) {
    if (document.hidden || !lineEl) return;
    const vpHeight = this.viewport.clientHeight;
    const targetTop = lineEl.offsetTop - vpHeight * 0.36;
    this.viewport.scrollTo({
      top: Math.max(0, targetTop),
      behavior: "smooth",
    });
  }

  update(rawTime) {
    if (!this.synced || !this.lines.length) return;
    this._lastTime = rawTime;
    const t = rawTime + this.offset;

    let nextActive = -1;
    for (let i = this.lines.length - 1; i >= 0; i--) {
      if (t >= this.lines[i].start - 0.12) {
        nextActive = i;
        break;
      }
    }

    if (this.isConstellationSkyActive()) {
      this._updateConstellationSky(t, nextActive);
      return;
    }
    if (this.isWarpStageActive()) {
      this._updateWarpStage(t, nextActive);
      return;
    }
    if (this.isWaveStageActive()) {
      this._updateWaveStage(t, nextActive);
      return;
    }
    if (this.isCollageStageActive()) {
      this._updateCollageStage(t, nextActive);
      return;
    }

    // Instrumental intro check
    if (nextActive === -1) {
      const firstLine = this.lines[0];
      const hasIntro = firstLine && firstLine.start > 1.8 && t >= 0 && t < firstLine.start - 0.28;
      if (this.activeLineIdx !== -1) {
        this.lineNodes.forEach((node) => {
          node.classList.remove("active", "past");
        });
        this.wordNodes.forEach((wNodes, idx) => {
          wNodes.forEach((wn, wIdx) => {
            this._setWordFill(idx, wIdx, 0);
            wn.classList.remove("word-active");
            this.wordStarNodes[idx]?.[wIdx]?.classList.remove("star-active", "star-sung");
          });
        });
        this.activeLineIdx = -1;
      }
      this.activeWordIdx = -1;
      this._detachTerminalCursor();
      if (hasIntro) {
        this._showInterlude("intro", this.lineNodes[0], "before");
      } else {
        this._hideInterlude();
      }
      return;
    }

    // Instrumental break check: only update DOM once upon entering the interlude
    if (nextActive >= 0) {
      const curLine = this.lines[nextActive];
      const nextLine = nextActive + 1 < this.lines.length ? this.lines[nextActive + 1] : null;
      const gapLongEnough = !nextLine || (nextLine.start - curLine.end) >= 2.1;
      if (gapLongEnough && t > curLine.end + 0.4 && (!nextLine || t < nextLine.start - 0.2)) {
        if (this.activeLineIdx !== -1) {
          this.lineNodes.forEach((node, idx) => {
            node.classList.remove("active");
            node.classList.toggle("past", idx <= nextActive);
            if (idx <= nextActive) {
              this.wordNodes[idx].forEach((wn, wIdx) => {
                this._setWordFill(idx, wIdx, 100);
                wn.classList.remove("word-active");
                this.wordStarNodes[idx]?.[wIdx]?.classList.remove("star-active");
                this.wordStarNodes[idx]?.[wIdx]?.classList.add("star-sung");
              });
            }
          });
          this.activeLineIdx = -1;
        }
        this.activeWordIdx = -1;
        this._detachTerminalCursor();
        this._showInterlude(`after-${nextActive}`, this.lineNodes[nextActive], "after");
        return;
      }
    }

    this._hideInterlude();

    if (nextActive !== this.activeLineIdx) {
      this.activeLineIdx = nextActive;

      this.lineNodes.forEach((node, idx) => {
        node.classList.toggle("active", idx === nextActive);
        node.classList.toggle("past", idx < nextActive);

        if (idx < nextActive) {
          this.wordNodes[idx].forEach((wn, wIdx) => {
            this._setWordFill(idx, wIdx, 100);
            wn.classList.remove("word-active");
            this.wordStarNodes[idx]?.[wIdx]?.classList.remove("star-active");
            this.wordStarNodes[idx]?.[wIdx]?.classList.add("star-sung");
          });
        } else if (idx > nextActive) {
          this.wordNodes[idx].forEach((wn, wIdx) => {
            this._setWordFill(idx, wIdx, 0);
            wn.classList.remove("word-active");
            this.wordStarNodes[idx]?.[wIdx]?.classList.remove("star-active", "star-sung");
          });
        }
      });

      if (nextActive >= 0 && !this.userScrolling) {
        this._scrollToLine(this.lineNodes[nextActive]);
      }
    }

    // Word-level fill within the active line.
    if (nextActive >= 0) {
      const words = this.lines[nextActive].words || [];
      const spans = this.wordNodes[nextActive];
      const stars = this.wordStarNodes[nextActive] || [];
      let singingWordIdx = -1;
      let lastStartedIdx = -1;

      for (let i = 0; i < words.length; i++) {
        const w = words[i];
        const span = spans[i];
        const star = stars[i];
        if (!span) continue;

        if (t < w.start) {
          this._setWordFill(nextActive, i, 0);
          span.classList.remove("word-active");
          star?.classList.remove("star-active", "star-sung");
        } else if (t >= w.end) {
          this._setWordFill(nextActive, i, 100);
          span.classList.remove("word-active");
          star?.classList.remove("star-active");
          star?.classList.add("star-sung");
          lastStartedIdx = i;
        } else {
          const progress = (t - w.start) / Math.max(0.05, w.end - w.start);
          const pct = Math.min(100, Math.max(0, progress * 100));
          this._setWordFill(nextActive, i, pct);
          span.classList.add("word-active");
          star?.classList.add("star-active");
          star?.classList.remove("star-sung");
          singingWordIdx = i;
          lastStartedIdx = i;
        }
      }

      this.activeWordIdx = singingWordIdx;
      if (this.displayStyle === "terminal") {
        if (lastStartedIdx >= 0) {
          this._placeTerminalCursor(nextActive, "after", lastStartedIdx);
        } else {
          this._placeTerminalCursor(nextActive, "before", 0);
        }
      }
    }
  }
}

/**
 * Render a stylized 1080x1350 Lyric Quote Card PNG blob for downloading or sharing.
 * Supports style presets: "obsidian" | "cream" | "cover".
 */
export async function renderLyricCardBlob({
  lines,
  title,
  artist,
  thumbUrl,
  colors,
  style = "obsidian",
  soundModeLabel = "",
}) {
  const width = 1080;
  const height = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");

  if (typeof document !== "undefined" && document.fonts?.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 350)),
      ]);
    } catch {
      // Ignore font loading errors in headless environments
    }
  }

  const [bgBase, accent1, accent2] = colors && colors.length >= 3
    ? colors
    : ["#0a0c16", "#94a3b8", "#38bdf8"];

  let artImg = null;
  if (thumbUrl) {
    try {
      artImg = await new Promise((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = "anonymous";
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = thumbUrl;
      });
    } catch {
      artImg = null;
    }
  }

  const isCream = style === "cream";
  const isCover = style === "cover";

  if (isCream) {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, "#f8f4ec");
    grad.addColorStop(1, "#ece4d5");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const orb1 = ctx.createRadialGradient(210, 220, 20, 210, 220, 560);
    orb1.addColorStop(0, `${accent1}22`);
    orb1.addColorStop(1, "transparent");
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, width, height);
  } else if (isCover && artImg) {
    ctx.save();
    ctx.filter = "blur(46px) saturate(1.35) brightness(0.56)";
    ctx.drawImage(artImg, -80, -80, width + 160, height + 160);
    ctx.restore();
    const scrim = ctx.createLinearGradient(0, 0, 0, height);
    scrim.addColorStop(0, "rgba(8, 10, 18, 0.42)");
    scrim.addColorStop(0.5, "rgba(8, 10, 18, 0.56)");
    scrim.addColorStop(1, "rgba(8, 10, 18, 0.72)");
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, width, height);
  } else {
    // Obsidian Glass (default)
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, bgBase);
    grad.addColorStop(0.55, "#0b0d17");
    grad.addColorStop(1, bgBase);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    const orb1 = ctx.createRadialGradient(220, 260, 10, 220, 260, 520);
    orb1.addColorStop(0, `${accent1}66`);
    orb1.addColorStop(1, "transparent");
    ctx.fillStyle = orb1;
    ctx.fillRect(0, 0, width, height);

    const orb2 = ctx.createRadialGradient(880, 1050, 10, 880, 1050, 560);
    orb2.addColorStop(0, `${accent2}55`);
    orb2.addColorStop(1, "transparent");
    ctx.fillStyle = orb2;
    ctx.fillRect(0, 0, width, height);
  }

  // Card panel
  const pad = 76;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(pad, pad, cardW, cardH, 46);
  ctx.fillStyle = isCream
    ? "rgba(255, 253, 248, 0.86)"
    : isCover
      ? "rgba(10, 12, 22, 0.48)"
      : "rgba(14, 17, 29, 0.72)";
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = isCream ? "rgba(35, 26, 20, 0.12)" : "rgba(255, 255, 255, 0.18)";
  ctx.stroke();
  ctx.restore();

  // Header: Album Art + Track Meta
  const headerX = pad + 60;
  const headerY = pad + 64;
  const artSize = 132;

  if (artImg) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(headerX, headerY, artSize, artSize, 24);
    ctx.clip();
    ctx.drawImage(artImg, headerX, headerY, artSize, artSize);
    ctx.restore();
  } else {
    ctx.fillStyle = accent1;
    ctx.beginPath();
    ctx.roundRect(headerX, headerY, artSize, artSize, 24);
    ctx.fill();
  }

  const primaryText = isCream ? "#1d1815" : "#ffffff";
  const secondaryText = isCream ? "rgba(29, 24, 21, 0.62)" : "rgba(255,255,255,0.68)";
  const footerText = isCream ? accent1 : accent2;
  const dividerColor = isCream ? "rgba(29, 24, 21, 0.12)" : "rgba(255, 255, 255, 0.14)";

  ctx.fillStyle = primaryText;
  ctx.font = '700 36px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
  const maxMetaW = cardW - 120 - artSize - 32;
  ctx.fillText(truncateText(ctx, title || "Unknown Track", maxMetaW), headerX + artSize + 30, headerY + 56);

  ctx.fillStyle = secondaryText;
  ctx.font = '500 26px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
  ctx.fillText(truncateText(ctx, artist || "", maxMetaW), headerX + artSize + 30, headerY + 100);

  // Subtle editorial hairline rule under track header
  ctx.strokeStyle = dividerColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(headerX, headerY + artSize + 34);
  ctx.lineTo(headerX + cardW - 120, headerY + artSize + 34);
  ctx.stroke();

  // Lyric lines wrapped nicely (supports dual-script lines separated by \n)
  ctx.fillStyle = primaryText;
  const quoteLines = [];
  const quoteFontSize = lines.length <= 2 ? 54 : 42;
  ctx.font = isCream
    ? `italic 400 ${quoteFontSize}px "Instrument Serif", Georgia, serif`
    : `600 ${quoteFontSize}px "Space Grotesk", "Plus Jakarta Sans", sans-serif`;
  const textMaxW = cardW - 128;

  for (const raw of lines) {
    const subParts = String(raw || "").split("\n");
    for (const part of subParts) {
      const wrapped = wrapCanvasText(ctx, part, textMaxW);
      quoteLines.push(...wrapped);
    }
    quoteLines.push("");
  }
  if (quoteLines[quoteLines.length - 1] === "") quoteLines.pop();

  const lineH = quoteFontSize * 1.38;
  const totalTextH = quoteLines.length * lineH;
  let y = Math.max(headerY + artSize + 108, (height - totalTextH) / 2 + 24);

  for (const ql of quoteLines) {
    if (ql === "") {
      y += lineH * 0.45;
      continue;
    }
    ctx.fillText(ql, headerX, y);
    y += lineH;
  }

  // Footer hairline + branding (+ optional active Sound Mode stamp)
  ctx.strokeStyle = dividerColor;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(headerX, pad + cardH - 104);
  ctx.lineTo(headerX + cardW - 120, pad + cardH - 104);
  ctx.stroke();

  ctx.fillStyle = footerText;
  ctx.font = '700 22px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
  const footerBrand = soundModeLabel
    ? `AURA SPATIAL · ${soundModeLabel.toUpperCase()}`
    : "AURA SPATIAL MUSIC";
  ctx.fillText(footerBrand, headerX, pad + cardH - 54);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

function truncateText(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(`${out}…`).width > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function wrapCanvasText(ctx, text, maxW) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let current = "";
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width > maxW && current) {
      lines.push(current);
      current = w;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);
  return lines;
}
