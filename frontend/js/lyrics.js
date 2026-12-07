/**
 * AURA Lyrics Engine — word-by-word karaoke-style highlight with smooth fill,
 * interlude throttling, Dual-Script / Romanized Hinglish display,
 * lyric selection mode, and PNG quote card generation.
 */

import { detectIndicScript, hasIndicScript, transliterateLine, transliterateWords } from "./transliterate.js";
import {
  buildConstellationGroups,
  computeAerialMotion,
  computeConstellationOffset,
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
    this.offset = 0.0;
    this.userScrolling = false;
    this.scrollTimer = null;

    // Display style ("kinetic" | "terminal" | "constellation" | "aerial")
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
    if (prev !== next && this.displayStyle === "constellation" && this.synced && this.lines.length) {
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

  setDisplayStyle(style, currentTime = 0) {
    const nextStyle = normalizeLyricsStyle(style);
    if (this.displayStyle === nextStyle) return this.displayStyle;
    this.displayStyle = nextStyle;
    this.container?.setAttribute("data-lyrics-style", nextStyle);
    if (!this.lines.length) return this.displayStyle;

    const prevScrollRatio = this.viewport.scrollTop;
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
    this.constellationGroups = [];
    this.activeConstellationGroupIdx = -1;
    this.activeConstellationWordIdx = -1;
    this.revealedConstellationWordIdx = -1;
    this.constellationSkyEl = null;
    this.constellationWordNodes = [];
    this.constellationEpoch += 1;
    this._lastConstellationPoints = [];
    this.userScrolling = false;
    this.scriptInfo = { hasDevanagari: false, hasGurmukhi: false, hasIndic: false, label: "" };
    this.selectedLineIndices.clear();
    this.onSelectionChange?.([]);
    this.viewport?.classList.remove("constellation-sky-viewport");
    this.container?.classList.remove("constellation-sky-container", "lyrics-unsynced");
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
    this.constellationGroups = [];
    this.activeConstellationGroupIdx = -1;
    this.activeConstellationWordIdx = -1;
    this.revealedConstellationWordIdx = -1;
    this.constellationSkyEl = null;
    this.constellationWordNodes = [];
    this.constellationEpoch += 1;
    this._lastConstellationPoints = [];
    this.viewport?.classList.remove("constellation-sky-viewport");
    this.container?.classList.remove("constellation-sky-container");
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

  const [bgBase, accent1, accent2] = colors && colors.length >= 3
    ? colors
    : ["#0f0728", "#ec4899", "#06b6d4"];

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

  ctx.fillStyle = primaryText;
  ctx.font = "700 36px Inter, system-ui, sans-serif";
  const maxMetaW = cardW - 120 - artSize - 32;
  ctx.fillText(truncateText(ctx, title || "Unknown Track", maxMetaW), headerX + artSize + 30, headerY + 56);

  ctx.fillStyle = secondaryText;
  ctx.font = "500 28px Inter, system-ui, sans-serif";
  ctx.fillText(truncateText(ctx, artist || "", maxMetaW), headerX + artSize + 30, headerY + 100);

  // Lyric lines wrapped nicely (supports dual-script lines separated by \n)
  ctx.fillStyle = primaryText;
  const quoteLines = [];
  const quoteFontSize = lines.length <= 2 ? 52 : 42;
  ctx.font = isCream
    ? `700 ${quoteFontSize}px "Instrument Serif", Georgia, serif`
    : `700 ${quoteFontSize}px "Space Grotesk", Inter, sans-serif`;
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
  let y = Math.max(headerY + artSize + 95, (height - totalTextH) / 2 + 20);

  for (const ql of quoteLines) {
    if (ql === "") {
      y += lineH * 0.45;
      continue;
    }
    ctx.fillText(ql, headerX, y);
    y += lineH;
  }

  // Footer branding (+ optional active Sound Mode stamp)
  ctx.fillStyle = footerText;
  ctx.font = "700 24px Inter, system-ui, sans-serif";
  const footerBrand = soundModeLabel
    ? `✦ AURA SPATIAL · ${soundModeLabel.toUpperCase()}`
    : "✦ AURA SPATIAL MUSIC";
  ctx.fillText(footerBrand, headerX, pad + cardH - 56);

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
