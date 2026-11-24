/**
 * Xerox Press — Pure Client-Side Photocopy DSP & Geometry Engine
 * Saint Gordon Collective (TOOL / 003)
 *
 * Zero DOM dependencies so both browser Canvas 2D and Node.js test suites
 * execute the exact same pixel and crop math.
 */

export const MIDTONE_MIN = 0.196;
export const MIDTONE_MAX = 0.941;

export const XEROX_PRESETS = Object.freeze({
  standard: Object.freeze({
    id: "standard",
    label: "Standard",
    threshold: 105,
    grain: 60,
    exposure: 0,
    contrast: 1.0,
    description: "Exact Saint Gordon covermaker photocopy balance (T 105 · G 60).",
  }),
  lighter: Object.freeze({
    id: "lighter",
    label: "Lighter",
    threshold: 85,
    grain: 55,
    exposure: 0,
    contrast: 1.0,
    description: "Open highlights and airy midtones (T 85 · G 55).",
  }),
  darker: Object.freeze({
    id: "darker",
    label: "Darker",
    threshold: 128,
    grain: 65,
    exposure: 0,
    contrast: 1.0,
    description: "Deeper black shadows with heavier midtone bite (T 128 · G 65).",
  }),
  "heavy-toner": Object.freeze({
    id: "heavy-toner",
    label: "Heavy Toner",
    threshold: 148,
    grain: 95,
    exposure: -0.04,
    contrast: 1.18,
    description: "Over-inked xerox drum grit and dense dark shadows (T 148 · G 95).",
  }),
  "high-key-zine": Object.freeze({
    id: "high-key-zine",
    label: "High-Key Zine",
    threshold: 72,
    grain: 45,
    exposure: 0.06,
    contrast: 1.12,
    description: "Bleached high-key photocopier zine print (T 72 · G 45).",
  }),
});

export const PALETTES = Object.freeze({
  pure: Object.freeze({
    id: "pure",
    label: "Pure Monochrome",
    ink: Object.freeze([0, 0, 0]),
    mid: Object.freeze([128, 128, 128]),
    paper: Object.freeze([255, 255, 255]),
  }),
  relic: Object.freeze({
    id: "relic",
    label: "Relic Paper",
    ink: Object.freeze([16, 16, 16]),
    mid: Object.freeze([132, 132, 132]),
    paper: Object.freeze([242, 242, 242]),
  }),
  inverted: Object.freeze({
    id: "inverted",
    label: "Inverted Negative",
    ink: Object.freeze([255, 255, 255]),
    mid: Object.freeze([124, 124, 124]),
    paper: Object.freeze([0, 0, 0]),
  }),
});

export const RENDER_MODES = Object.freeze(["binary", "tritone", "halftone"]);

export const CROP_ANCHORS = Object.freeze([
  "center",
  "upper",
  "top",
  "bottom",
  "left",
  "right",
]);

export const DEFAULT_XEROX_OPTIONS = Object.freeze({
  enabled: true,
  preset: "standard",
  mode: "binary",
  threshold: 105,
  grain: 60,
  exposure: 0,
  contrast: 1.0,
  palette: "pure",
  seed: 1337,
  rollerStreak: false,
  edgeVignette: false,
});

// Normalized 4x4 Bayer ordered dithering thresholds in [-0.5, +0.5)
const BAYER_4X4 = new Float32Array([
  0 / 16 - 0.5,
  8 / 16 - 0.5,
  2 / 16 - 0.5,
  10 / 16 - 0.5,
  12 / 16 - 0.5,
  4 / 16 - 0.5,
  14 / 16 - 0.5,
  6 / 16 - 0.5,
  3 / 16 - 0.5,
  11 / 16 - 0.5,
  1 / 16 - 0.5,
  9 / 16 - 0.5,
  15 / 16 - 0.5,
  7 / 16 - 0.5,
  13 / 16 - 0.5,
  5 / 16 - 0.5,
]);

/**
 * Clamp a number into [min, max].
 */
export function clamp(value, min, max) {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * MurmurHash3-style 32-bit avalanche mixer returning a non-zero uint32 seed.
 * Ensures adjacent rows produce uncorrelated xorshift32 sequences.
 */
export function mixSeed(seed, row) {
  let h = ((seed | 0) ^ Math.imul((row | 0) + 0x9e3779b9, 0x85ebca6b)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h = (h ^ (h >>> 16)) >>> 0;
  return h === 0 ? 0x6d2b79f5 : h;
}

/**
 * Rec.709 Luma in [0, 1] — matches ImageMagick `-intensity Rec709Luma -colorspace Gray`.
 * Exact rational path for neutral grayscale pixels avoids IEEE-754 0.9999999999999999 on white.
 */
export function rec709Luma(r, g, b) {
  if (r === g && g === b) {
    return r / 255;
  }
  const u = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return u > 1 ? 1 : u < 0 ? 0 : u;
}

/**
 * Pre-threshold exposure and contrast tone curve.
 * Identity pass-through when exposure === 0 and contrast === 1.
 */
export function applyToneCurve(u, exposure = 0, contrast = 1.0) {
  if (exposure === 0 && contrast === 1.0) {
    return u;
  }
  const adjusted = (u - 0.5) * contrast + 0.5 + exposure;
  return adjusted < 0 ? 0 : adjusted > 1 ? 1 : adjusted;
}

/**
 * Build a 1D horizontal copier roller streak profile (length = width).
 * Uses normalized x coordinates so streaks match between preview and full-res export.
 */
export function buildRollerStreakProfile(width, seed) {
  const profile = new Float32Array(width);
  const s = (seed | 0) * 1.37;
  const invW = width > 1 ? 1 / (width - 1) : 0;

  // Deterministic band centers for subtle scanner streaks
  const bandA = ((mixSeed(seed, 101) >>> 0) / 4294967296) * 0.7 + 0.15;
  const bandB = ((mixSeed(seed, 202) >>> 0) / 4294967296) * 0.7 + 0.15;
  const bandC = ((mixSeed(seed, 303) >>> 0) / 4294967296) * 0.8 + 0.1;

  for (let x = 0; x < width; x++) {
    const nx = x * invW;
    // Fine harmonic scanner lines
    const fine =
      Math.sin(nx * 190 + s * 0.7) * 0.014 +
      Math.sin(nx * 470 + s * 1.9) * 0.01 +
      Math.sin(nx * 83 + s * 0.3) * 0.012;

    // 3 narrow vertical copier drum streaks
    const dA = (nx - bandA) / 0.008;
    const dB = (nx - bandB) / 0.005;
    const dC = (nx - bandC) / 0.014;
    const streaks =
      Math.exp(-(dA * dA)) * 0.085 +
      Math.exp(-(dB * dB)) * 0.065 +
      Math.exp(-(dC * dC)) * 0.045;

    profile[x] = Math.max(0, fine + streaks);
  }
  return profile;
}

/**
 * Compute subtle photocopy paper edge falloff at (x, y) in [0, ~0.26].
 */
export function computeEdgeVignette(nx, ny) {
  // Distance from nearest edge in [0, 0.5]
  const ex = Math.min(nx, 1 - nx);
  const ey = Math.min(ny, 1 - ny);
  const edgeDist = Math.min(ex, ey);

  // Corner radial darkening + subtle rectangular platen shadow
  const dx = nx - 0.5;
  const dy = ny - 0.5;
  const r2 = dx * dx + dy * dy; // 0 at center, 0.5 at corners
  const corner = Math.max(0, (r2 - 0.16) * 0.52);

  let border = 0;
  if (edgeDist < 0.055) {
    const t = 1 - edgeDist / 0.055;
    border = t * t * 0.16;
  }
  return corner + border;
}

/**
 * Process a range of rows [startRow, endRow) of an RGBA pixel buffer in-place.
 *
 * Because each row y seeds its xorshift32 generator strictly from (seed, y),
 * chunked asynchronous export produces bit-for-bit identical pixels to single-pass processing.
 */
export function processXeroxRows(
  data,
  width,
  height,
  startRow,
  endRow,
  rawOptions = {}
) {
  const opts = { ...DEFAULT_XEROX_OPTIONS, ...rawOptions };
  if (!opts.enabled) {
    return data;
  }

  const mode = RENDER_MODES.includes(opts.mode) ? opts.mode : "binary";
  const threshold = clamp(Number(opts.threshold) || 0, 0, 255);
  const grain = clamp(Number(opts.grain) || 0, 0, 255);
  const exposure = clamp(Number(opts.exposure) || 0, -0.5, 0.5);
  const contrast = clamp(Number(opts.contrast) || 1.0, 0.25, 3.0);
  const seed = opts.seed | 0;
  const useStreak = Boolean(opts.rollerStreak);
  const useVignette = Boolean(opts.edgeVignette);
  const hasToneCurve = exposure !== 0 || contrast !== 1.0;

  const palette = PALETTES[opts.palette] || PALETTES.pure;
  const inkR = palette.ink[0];
  const inkG = palette.ink[1];
  const inkB = palette.ink[2];
  const midR = palette.mid[0];
  const midG = palette.mid[1];
  const midB = palette.mid[2];
  const papR = palette.paper[0];
  const papG = palette.paper[1];
  const papB = palette.paper[2];

  const threshNorm = threshold / 255.0;
  const noiseAmp = grain / 255.0;
  const inv255 = 1 / 255.0;
  const invUint32 = 1 / 4294967296;

  // Tritone thresholds centered around threshNorm
  const triLow = clamp(threshNorm - 0.1, 0.02, 0.96);
  const triHigh = clamp(threshNorm + 0.1, 0.04, 0.98);

  const streakProfile = useStreak ? buildRollerStreakProfile(width, seed) : null;
  const invW = width > 1 ? 1 / (width - 1) : 0;
  const invH = height > 1 ? 1 / (height - 1) : 0;

  const y0 = Math.max(0, startRow | 0);
  const y1 = Math.min(height, endRow | 0);

  for (let y = y0; y < y1; y++) {
    let rng = mixSeed(seed, y);
    // Warm up xorshift32 by 2 iterations to eliminate any low-bit correlation
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;
    rng ^= rng << 13;
    rng ^= rng >>> 17;
    rng ^= rng << 5;

    const rowOffset = y * width * 4;
    const ny = y * invH;
    const bayerRowOffset = (y & 3) << 2;

    for (let x = 0; x < width; x++) {
      // Advance xorshift32 unconditionally so grain coordinates remain spatially locked
      rng ^= rng << 13;
      rng ^= rng >>> 17;
      rng ^= rng << 5;
      const rnd = (rng >>> 0) * invUint32;

      const idx = rowOffset + (x << 2);
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];

      // Rec.709 Luma (exact neutral shortcut guarantees pure white === 1.0)
      let u =
        r === g && g === b
          ? r * inv255
          : (0.2126 * r + 0.7152 * g + 0.0722 * b) * inv255;

      // Optional pre-threshold exposure & contrast curve
      if (hasToneCurve) {
        u = (u - 0.5) * contrast + 0.5 + exposure;
        if (u < 0) u = 0;
        else if (u > 1) u = 1;
      }

      // Optional analog photocopy artifacts
      if (useStreak) {
        u -= streakProfile[x];
        if (u < 0) u = 0;
      }
      if (useVignette) {
        u -= computeEdgeVignette(x * invW, ny);
        if (u < 0) u = 0;
      }

      // Midtone-gated toner grain subtraction (exact covermaker gate: 0.196 < u < 0.941)
      let val = u;
      if (u > MIDTONE_MIN && u < MIDTONE_MAX) {
        if (mode === "halftone") {
          const bayer = BAYER_4X4[bayerRowOffset + (x & 3)] * 0.24;
          val = u + bayer - rnd * noiseAmp * 0.65;
        } else {
          val = u - rnd * noiseAmp;
        }
        if (val < 0) val = 0;
      }

      if (mode === "tritone") {
        if (val < triLow) {
          data[idx] = inkR;
          data[idx + 1] = inkG;
          data[idx + 2] = inkB;
        } else if (val < triHigh) {
          data[idx] = midR;
          data[idx + 1] = midG;
          data[idx + 2] = midB;
        } else {
          data[idx] = papR;
          data[idx + 1] = papG;
          data[idx + 2] = papB;
        }
      } else {
        // Binary 1-bit Xerox (default) or Bayer Halftone
        if (val >= threshNorm) {
          data[idx] = papR;
          data[idx + 1] = papG;
          data[idx + 2] = papB;
        } else {
          data[idx] = inkR;
          data[idx + 1] = inkG;
          data[idx + 2] = inkB;
        }
      }
      // Alpha channel data[idx + 3] is intentionally preserved untouched.
    }
  }

  return data;
}

/**
 * Convenience single-pass Xerox processor for full RGBA pixel buffers.
 */
export function processXeroxImageData(data, width, height, options = {}) {
  return processXeroxRows(data, width, height, 0, height, options);
}

/**
 * Compute exact source crop rectangle and output canvas dimensions for both
 * "original" (zero-crop exact source W x H) and "square3000" (3000 x 3000 cover-fill crop).
 */
export function computeExportGeometry({
  srcWidth,
  srcHeight,
  mode = "original",
  targetSize = 3000,
  cropAnchor = "center",
  zoom = 1.0,
  panX = 0,
  panY = 0,
}) {
  const sw0 = Math.max(1, Math.round(srcWidth));
  const sh0 = Math.max(1, Math.round(srcHeight));

  let orientation = "square";
  let recommendedAnchors = ["center"];
  if (sh0 > sw0) {
    orientation = "portrait";
    recommendedAnchors = ["center", "upper", "top", "bottom"];
  } else if (sw0 > sh0) {
    orientation = "landscape";
    recommendedAnchors = ["center", "left", "right"];
  }

  if (mode === "original") {
    return {
      mode: "original",
      orientation,
      recommendedAnchors,
      outWidth: sw0,
      outHeight: sh0,
      sx: 0,
      sy: 0,
      sw: sw0,
      sh: sh0,
      dx: 0,
      dy: 0,
      dw: sw0,
      dh: sh0,
      slackX: 0,
      slackY: 0,
      effectiveZoom: 1.0,
      clampedPanX: 0,
      clampedPanY: 0,
      canPanX: false,
      canPanY: false,
    };
  }

  const size = Math.max(1, Math.round(targetSize));
  const effectiveZoom = clamp(Number(zoom) || 1.0, 1.0, 2.5);
  const baseCoverScale = Math.max(size / sw0, size / sh0);
  const totalScale = baseCoverScale * effectiveZoom;

  const sw = Math.min(sw0, size / totalScale);
  const sh = Math.min(sh0, size / totalScale);

  const slackX = Math.max(0, sw0 - sw);
  const slackY = Math.max(0, sh0 - sh);

  const anchor = CROP_ANCHORS.includes(cropAnchor) ? cropAnchor : "center";

  // Exact match to covermaker prepare_square_canvas anchor math:
  let baseX;
  if (anchor === "left") {
    baseX = 0;
  } else if (anchor === "right") {
    baseX = slackX;
  } else {
    baseX = slackX * 0.5;
  }

  let baseY;
  if (anchor === "upper") {
    baseY = slackY * 0.3;
  } else if (anchor === "top") {
    baseY = 0;
  } else if (anchor === "bottom") {
    baseY = slackY;
  } else {
    baseY = slackY * 0.5;
  }

  const safePanX = Number.isFinite(panX) ? panX : 0;
  const safePanY = Number.isFinite(panY) ? panY : 0;

  const sx = clamp(baseX + safePanX * sw, 0, slackX);
  const sy = clamp(baseY + safePanY * sh, 0, slackY);

  const clampedPanX = sw > 0 ? (sx - baseX) / sw : 0;
  const clampedPanY = sh > 0 ? (sy - baseY) / sh : 0;

  return {
    mode: "square3000",
    orientation,
    recommendedAnchors,
    outWidth: size,
    outHeight: size,
    sx,
    sy,
    sw,
    sh,
    dx: 0,
    dy: 0,
    dw: size,
    dh: size,
    slackX,
    slackY,
    effectiveZoom,
    clampedPanX,
    clampedPanY,
    canPanX: slackX > 0.5,
    canPanY: slackY > 0.5,
  };
}

/**
 * Compute fast preview canvas dimensions while preserving exact output aspect ratio.
 */
export function computePreviewDimensions(outWidth, outHeight, maxEdge = 1000) {
  const w = Math.max(1, Math.round(outWidth));
  const h = Math.max(1, Math.round(outHeight));
  const limit = Math.max(64, Math.round(maxEdge));
  const longest = Math.max(w, h);
  if (longest <= limit) {
    return { width: w, height: h, scale: 1 };
  }
  const scale = limit / longest;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
    scale,
  };
}

/**
 * Measure average luma in top title zone (top 18%) and bottom artist zone (bottom 25%)
 * to recommend an optimal contrast text style — ported directly from covermaker.
 */
export function measureBandLuma(data, width, height) {
  const topH = Math.max(1, Math.floor(height * 0.18));
  const botY = Math.max(0, Math.floor(height * 0.75));
  const botH = Math.max(1, height - botY);

  let topSum = 0;
  let topCount = 0;
  for (let y = 0; y < topH; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = rowOff + (x << 2);
      topSum += rec709Luma(data[i], data[i + 1], data[i + 2]);
      topCount++;
    }
  }

  let botSum = 0;
  let botCount = 0;
  for (let y = botY; y < botY + botH; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = rowOff + (x << 2);
      botSum += rec709Luma(data[i], data[i + 1], data[i + 2]);
      botCount++;
    }
  }

  const topLuma = topCount > 0 ? topSum / topCount : 0.5;
  const bottomLuma = botCount > 0 ? botSum / botCount : 0.5;
  const avg = (topLuma + bottomLuma) * 0.5;
  const recommendedStyle = avg < 0.52 ? "white-outline" : "black-outline";

  return { topLuma, bottomLuma, recommendedStyle };
}

/**
 * Balanced two-line wrapper for long cover titles — ported directly from covermaker.
 */
export function wrapTwoLines(text) {
  const words = String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length < 2) {
    return words.length ? [words[0]] : [];
  }
  let bestSplit = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(" ");
    const b = words.slice(i).join(" ");
    const diff = Math.abs(a.length - b.length);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestSplit = i;
    }
  }
  return [words.slice(0, bestSplit).join(" "), words.slice(bestSplit).join(" ")];
}

/**
 * Build a clean, deterministic export filename.
 */
export function buildExportFilename(
  originalName,
  outWidth,
  outHeight,
  { xeroxEnabled = true, cleanCopy = false, mimeType = "image/png" } = {}
) {
  const raw = String(originalName || "image").trim();
  const baseNoExt = raw.replace(/\.[^.]+$/, "");
  const slug =
    baseNoExt
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase() || "image";

  const ext = mimeType === "image/jpeg" ? "jpg" : "png";
  const tag = xeroxEnabled ? "xerox" : "press";
  const cleanPart = cleanCopy ? "-clean" : "";
  return `${slug}-${tag}${cleanPart}-${Math.round(outWidth)}x${Math.round(outHeight)}.${ext}`;
}

/**
 * Format an aspect ratio cleanly (e.g. "1:1", "4:5", "16:9", or "1.42:1").
 */
export function formatAspectRatio(width, height) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (w === h) return "1:1";

  const gcd = (a, b) => {
    let x = a;
    let y = b;
    while (y !== 0) {
      const t = x % y;
      x = y;
      y = t;
    }
    return x;
  };

  const d = gcd(w, h);
  const rw = w / d;
  const rh = h / d;
  if (rw <= 21 && rh <= 21) {
    return `${rw}:${rh}`;
  }
  const ratio = w / h;
  if (ratio > 1) {
    return `${ratio.toFixed(2)}:1`;
  }
  return `1:${(h / w).toFixed(2)}`;
}

/**
 * Human-readable file size formatter.
 */
export function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return "—";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
