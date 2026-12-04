/**
 * AURA Winter Snow Engine — depth-layered, music-reactive snowfall overlay
 * with cached offscreen snowflake sprites, pointer breeze & swirl physics,
 * and automatic dark/pastel-sky contrast adaptation.
 */

export const SNOW_MODES = {
  off: {
    id: "off",
    label: "Off",
    densityFactor: 0,
    speedScale: 0,
    windBase: 0,
    swayScale: 0,
    opacityScale: 0,
  },
  gentle: {
    id: "gentle",
    label: "Gentle",
    densityFactor: 1.0,
    speedScale: 0.9,
    windBase: 9,
    swayScale: 1.0,
    opacityScale: 0.88,
  },
  cozy: {
    id: "cozy",
    label: "Cozy",
    densityFactor: 1.85,
    speedScale: 1.08,
    windBase: 16,
    swayScale: 1.15,
    opacityScale: 1.0,
  },
  blizzard: {
    id: "blizzard",
    label: "Flurry",
    densityFactor: 3.1,
    speedScale: 1.65,
    windBase: 58,
    swayScale: 1.45,
    opacityScale: 1.12,
  },
};

const INTENSITY_SCALE = {
  minimal: 0.55,
  balanced: 1.0,
  vivid: 1.28,
};

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

export function normalizeSnowMode(mode, fallback = "gentle") {
  const key = typeof mode === "string" ? mode.trim().toLowerCase() : "";
  if (Object.prototype.hasOwnProperty.call(SNOW_MODES, key)) {
    return key;
  }
  return Object.prototype.hasOwnProperty.call(SNOW_MODES, fallback) ? fallback : "gentle";
}

export function computeSnowFlakeCount(width, height, mode = "gentle", intensity = "balanced") {
  const safeMode = normalizeSnowMode(mode);
  const cfg = SNOW_MODES[safeMode];
  if (!cfg || cfg.densityFactor <= 0) return 0;

  const w = Math.max(240, Number(width) || 1280);
  const h = Math.max(240, Number(height) || 720);
  const area = w * h;
  const isMobile = w < 768;
  const intensityScale = INTENSITY_SCALE[intensity] ?? 1.0;

  const baseCount = Math.sqrt(area) * 0.056;
  const raw = Math.round(baseCount * cfg.densityFactor * intensityScale);
  const minCount = isMobile ? 16 : 24;
  const maxCount = isMobile ? 120 : 230;
  return clamp(raw, minCount, maxCount);
}

export function createSnowFlake(width, height, random = Math.random, spawnAtTop = false) {
  const w = Math.max(240, Number(width) || 1280);
  const h = Math.max(240, Number(height) || 720);
  const layerRoll = random();

  let depth;
  let kind;
  let radius;
  let alpha;

  if (layerRoll < 0.45) {
    // Distant fine ice dust
    depth = random() * 0.35;
    kind = "orb";
    radius = 1.1 + random() * 1.25;
    alpha = 0.24 + random() * 0.24;
  } else if (layerRoll < 0.88) {
    // Mid-ground snow & rotating 6-fold crystals
    depth = 0.35 + random() * 0.45;
    kind = random() < 0.34 ? "crystal" : "orb";
    radius = kind === "crystal" ? 4.4 + random() * 4.4 : 2.1 + random() * 2.1;
    alpha = kind === "crystal" ? 0.34 + random() * 0.32 : 0.4 + random() * 0.34;
  } else {
    // Soft out-of-focus foreground bokeh
    depth = 0.82 + random() * 0.18;
    kind = "bokeh";
    radius = 7.5 + random() * 8.0;
    alpha = 0.08 + random() * 0.1;
  }

  const margin = 24;
  return {
    x: random() * (w + margin * 2) - margin,
    y: spawnAtTop ? -margin - random() * 36 : random() * (h + margin * 2) - margin,
    depth,
    kind,
    radius,
    alpha,
    vy: 20 + depth * 56 + random() * 14,
    swayAmp: (8 + depth * 18) * (0.65 + random() * 0.7),
    swayFreq: 0.45 + random() * 0.95,
    phase: random() * Math.PI * 2,
    angle: random() * Math.PI * 2,
    spin: (random() - 0.5) * (kind === "crystal" ? 0.95 : 0.25),
    twinklePhase: random() * Math.PI * 2,
    twinkleFreq: 1.4 + random() * 2.4,
    gustVx: 0,
    gustVy: 0,
  };
}

export function stepSnowFlake(flake, dt, state) {
  const {
    width,
    height,
    elapsed = 0,
    speedScale = 1,
    wind = 0,
    swayScale = 1,
    motionScale = 1,
  } = state;

  const stepDt = Math.max(0, Number(dt) || 0) * motionScale;
  if (stepDt <= 0) return flake;

  const sway = Math.sin(elapsed * flake.swayFreq + flake.phase) * flake.swayAmp * swayScale;
  const depthWind = wind * (0.45 + flake.depth * 0.85);

  flake.x += (depthWind + sway + flake.gustVx) * stepDt;
  flake.y += (flake.vy * speedScale + flake.gustVy) * stepDt;
  flake.angle += flake.spin * stepDt;

  // Exponential decay for localized click/tap gusts
  const gustDecay = Math.exp(-3.4 * stepDt);
  flake.gustVx *= gustDecay;
  flake.gustVy *= gustDecay;

  const margin = Math.max(24, flake.radius * 2 + 10);
  if (flake.y > height + margin) {
    flake.y = -margin;
    flake.x = Math.random() * (width + margin * 2) - margin;
  } else if (flake.y < -margin * 2.5) {
    flake.y = height + margin * 0.5;
  }

  if (flake.x > width + margin) {
    flake.x = -margin;
  } else if (flake.x < -margin) {
    flake.x = width + margin;
  }

  return flake;
}

function drawRadialSprite(size, stops) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  const half = size / 2;
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  for (const [offset, color] of stops) {
    grad.addColorStop(offset, color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return c;
}

function drawCrystalSprite(size, brightMode) {
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  const half = size / 2;
  const armLen = size * 0.39;

  ctx.save();
  ctx.translate(half, half);
  ctx.lineCap = "round";

  if (brightMode) {
    ctx.shadowColor = "rgba(71, 85, 135, 0.42)";
    ctx.shadowBlur = size * 0.08;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.96)";
  } else {
    ctx.shadowColor = "rgba(186, 230, 253, 0.65)";
    ctx.shadowBlur = size * 0.1;
    ctx.strokeStyle = "rgba(248, 252, 255, 0.95)";
  }

  ctx.lineWidth = Math.max(1.5, size * 0.036);
  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -armLen);

    // Upper chevron branch
    const y1 = -armLen * 0.56;
    const b1 = armLen * 0.25;
    ctx.moveTo(0, y1);
    ctx.lineTo(-b1 * 0.72, y1 - b1 * 0.72);
    ctx.moveTo(0, y1);
    ctx.lineTo(b1 * 0.72, y1 - b1 * 0.72);

    // Outer tip branch
    const y2 = -armLen * 0.8;
    const b2 = armLen * 0.14;
    ctx.moveTo(0, y2);
    ctx.lineTo(-b2 * 0.72, y2 - b2 * 0.72);
    ctx.moveTo(0, y2);
    ctx.lineTo(b2 * 0.72, y2 - b2 * 0.72);
    ctx.stroke();
    ctx.restore();
  }

  // Luminous core crystal dot
  ctx.shadowBlur = 0;
  ctx.fillStyle = brightMode ? "rgba(255, 255, 255, 0.98)" : "#ffffff";
  ctx.beginPath();
  ctx.arc(0, 0, size * 0.055, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  return c;
}

export class WinterSnowOverlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas ? canvas.getContext("2d") : null;
    this.mode = "gentle";
    this.intensity = "balanced";
    this.brightMode = false;

    this.width = typeof window !== "undefined" ? window.innerWidth : 1280;
    this.height = typeof window !== "undefined" ? window.innerHeight : 720;
    this.dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;

    this.flakes = [];
    this.atlas = null;
    this.rafId = null;
    this.lastFrameMs = 0;
    this.elapsed = 0;
    this.isDisposed = false;
    this.isHidden = typeof document !== "undefined" ? document.hidden : false;

    this.pointerNormX = 0;
    this.smoothWindOffset = 0;
    this.audio = { bass: 0, high: 0, beat: 0 };

    this._reducedMotionQuery =
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)")
        : null;

    if (this.canvas && this.ctx) {
      this.atlas = this._buildSpriteAtlas();
      this._resizeCanvas();
      this._syncFlakePool();
      this._bindEvents();
      this._syncLoopState();
    }
  }

  _buildSpriteAtlas() {
    return {
      orbDark: drawRadialSprite(64, [
        [0, "rgba(255, 255, 255, 1)"],
        [0.42, "rgba(239, 246, 255, 0.78)"],
        [0.75, "rgba(186, 230, 253, 0.24)"],
        [1, "rgba(186, 230, 253, 0)"],
      ]),
      orbBright: drawRadialSprite(64, [
        [0, "rgba(255, 255, 255, 0.98)"],
        [0.48, "rgba(224, 242, 254, 0.84)"],
        [0.78, "rgba(125, 155, 210, 0.28)"],
        [1, "rgba(125, 155, 210, 0)"],
      ]),
      bokehDark: drawRadialSprite(96, [
        [0, "rgba(255, 255, 255, 0.7)"],
        [0.45, "rgba(224, 242, 254, 0.34)"],
        [0.82, "rgba(186, 230, 253, 0.08)"],
        [1, "rgba(186, 230, 253, 0)"],
      ]),
      bokehBright: drawRadialSprite(96, [
        [0, "rgba(255, 255, 255, 0.65)"],
        [0.52, "rgba(191, 219, 254, 0.28)"],
        [0.85, "rgba(129, 140, 208, 0.09)"],
        [1, "rgba(129, 140, 208, 0)"],
      ]),
      crystalDark: drawCrystalSprite(72, false),
      crystalBright: drawCrystalSprite(72, true),
    };
  }

  _resizeCanvas() {
    if (!this.canvas || !this.ctx || typeof window === "undefined") return;
    const prevW = this.width || 1;
    const prevH = this.height || 1;
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);

    if (this.flakes.length && (prevW !== this.width || prevH !== this.height)) {
      const sx = this.width / prevW;
      const sy = this.height / prevH;
      for (const f of this.flakes) {
        f.x *= sx;
        f.y *= sy;
      }
    }
  }

  _syncFlakePool() {
    const target = computeSnowFlakeCount(this.width, this.height, this.mode, this.intensity);
    while (this.flakes.length < target) {
      this.flakes.push(createSnowFlake(this.width, this.height, Math.random, false));
    }
    if (this.flakes.length > target) {
      this.flakes.length = target;
    }
  }

  _clearCanvas() {
    if (!this.ctx || !this.canvas) return;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  _syncLoopState() {
    if (!this.canvas || !this.ctx) return;
    const active = this.mode !== "off" && !this.isHidden && !this.isDisposed;
    this.canvas.classList.toggle("hidden", this.mode === "off");

    if (!active) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      if (this.mode === "off") {
        this._clearCanvas();
      }
      return;
    }

    if (this.rafId === null) {
      this.lastFrameMs = performance.now();
      this.rafId = requestAnimationFrame((now) => this._animate(now));
    }
  }

  setOptions({ mode, intensity, brightMode } = {}) {
    if (mode !== undefined) {
      this.mode = normalizeSnowMode(mode, this.mode);
    }
    if (intensity !== undefined) {
      this.intensity = INTENSITY_SCALE[intensity] ? intensity : "balanced";
    }
    if (brightMode !== undefined) {
      this.brightMode = Boolean(brightMode);
    }
    this._syncFlakePool();
    this._syncLoopState();
  }

  updateAudio(bass = 0, high = 0, beat = 0) {
    this.audio.bass += (clamp(Number(bass) || 0, 0, 1.5) - this.audio.bass) * 0.14;
    this.audio.high += (clamp(Number(high) || 0, 0, 1.5) - this.audio.high) * 0.16;
    const beatTarget = clamp(Number(beat) || 0, 0, 1.5);
    const beatLerp = beatTarget > this.audio.beat ? 0.35 : 0.12;
    this.audio.beat += (beatTarget - this.audio.beat) * beatLerp;
  }

  _bindEvents() {
    this._onMouseMove = (e) => {
      if (this.width <= 0) return;
      this.pointerNormX = clamp((e.clientX / this.width) * 2 - 1, -1, 1);
    };

    this._onTouchMove = (e) => {
      if (e.touches && e.touches[0] && this.width > 0) {
        this.pointerNormX = clamp((e.touches[0].clientX / this.width) * 2 - 1, -1, 1);
      }
    };

    this._onPointerDown = (e) => {
      if (this.mode === "off" || !this.flakes.length) return;
      const px = e.clientX;
      const py = e.clientY;
      const radiusSq = 150 * 150;
      for (let i = 0; i < this.flakes.length; i++) {
        const f = this.flakes[i];
        const dx = f.x - px;
        const dy = f.y - py;
        const distSq = dx * dx + dy * dy;
        if (distSq > 4 && distSq < radiusSq) {
          const dist = Math.sqrt(distSq);
          const push = (1 - dist / 150) * (72 + f.depth * 60);
          f.gustVx += (dx / dist) * push;
          f.gustVy += (dy / dist) * push * 0.7 - 18;
        }
      }
    };

    this._onResize = () => {
      this._resizeCanvas();
      this._syncFlakePool();
    };

    this._onVisibilityChange = () => {
      this.isHidden = document.hidden;
      this._syncLoopState();
    };

    window.addEventListener("mousemove", this._onMouseMove, { passive: true });
    window.addEventListener("touchmove", this._onTouchMove, { passive: true });
    window.addEventListener("pointerdown", this._onPointerDown, { passive: true });
    window.addEventListener("resize", this._onResize, { passive: true });
    document.addEventListener("visibilitychange", this._onVisibilityChange);
  }

  _animate(nowMs) {
    if (this.isDisposed || this.isHidden || this.mode === "off") {
      this.rafId = null;
      return;
    }

    this.rafId = requestAnimationFrame((nextMs) => this._animate(nextMs));

    const rawDt = (nowMs - (this.lastFrameMs || nowMs)) / 1000;
    this.lastFrameMs = nowMs;
    const dt = clamp(rawDt, 0.001, 0.05);
    const motionScale = this._reducedMotionQuery?.matches ? 0.35 : 1.0;
    this.elapsed += dt * motionScale;

    const cfg = SNOW_MODES[this.mode] || SNOW_MODES.gentle;
    const intensityOpacity =
      this.intensity === "minimal" ? 0.72 : this.intensity === "vivid" ? 1.14 : 1.0;

    // Gentle breeze combining seasonal drift, pointer tilt, and bass/beat breath
    const pointerWind = this.pointerNormX * (this.mode === "blizzard" ? 36 : 20);
    this.smoothWindOffset += (pointerWind - this.smoothWindOffset) * 0.05;
    const audioGust = (this.audio.bass * 18 + this.audio.beat * 14) * (this.mode === "blizzard" ? 1.35 : 0.85);
    const ambientGust = Math.sin(this.elapsed * 0.36) * (cfg.windBase * 0.45 + 6);
    const wind = cfg.windBase + this.smoothWindOffset + ambientGust + audioGust;

    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);

    const atlas = this.atlas;
    const orbSprite = this.brightMode ? atlas.orbBright : atlas.orbDark;
    const bokehSprite = this.brightMode ? atlas.bokehBright : atlas.bokehDark;
    const crystalSprite = this.brightMode ? atlas.crystalBright : atlas.crystalDark;

    const stepState = {
      width: this.width,
      height: this.height,
      elapsed: this.elapsed,
      speedScale: cfg.speedScale,
      wind,
      swayScale: cfg.swayScale,
      motionScale,
    };

    const shimmerGain = 0.08 + this.audio.high * 0.22 + this.audio.beat * 0.1;

    for (let i = 0; i < this.flakes.length; i++) {
      const f = stepSnowFlake(this.flakes[i], dt, stepState);
      const twinkle = 0.88 + 0.16 * Math.sin(this.elapsed * f.twinkleFreq + f.twinklePhase);
      const alpha = clamp(
        f.alpha * cfg.opacityScale * intensityOpacity * twinkle * (f.kind === "crystal" ? 1 + shimmerGain : 1),
        0.04,
        0.9
      );

      ctx.globalAlpha = alpha;

      if (f.kind === "crystal") {
        const size = f.radius * 2.3;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.rotate(f.angle);
        ctx.drawImage(crystalSprite, -size * 0.5, -size * 0.5, size, size);
        ctx.restore();
      } else if (f.kind === "bokeh") {
        const size = f.radius * 2.2;
        ctx.drawImage(bokehSprite, f.x - size * 0.5, f.y - size * 0.5, size, size);
      } else {
        const size = f.radius * 2.4;
        ctx.drawImage(orbSprite, f.x - size * 0.5, f.y - size * 0.5, size, size);
      }
    }

    ctx.globalAlpha = 1;
  }

  destroy() {
    this.isDisposed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("mousemove", this._onMouseMove);
      window.removeEventListener("touchmove", this._onTouchMove);
      window.removeEventListener("pointerdown", this._onPointerDown);
      window.removeEventListener("resize", this._onResize);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this._onVisibilityChange);
    }
    this._clearCanvas();
    this.flakes = [];
  }
}
