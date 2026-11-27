import test from "node:test";
import assert from "node:assert/strict";

import {
  MIDTONE_MIN,
  MIDTONE_MAX,
  XEROX_PRESETS,
  PALETTES,
  DEFAULT_XEROX_OPTIONS,
  rec709Luma,
  applyToneCurve,
  mixSeed,
  processXeroxImageData,
  processXeroxRows,
  computeExportGeometry,
  computePreviewDimensions,
  measureBandLuma,
  wrapTwoLines,
  buildExportFilename,
  formatAspectRatio,
  formatFileSize,
} from "../js/xerox-engine.js";
import { renderCoverTypography } from "../js/typography.js";

function makeSolidRgba(width, height, r, g, b, a = 255) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = a;
  }
  return data;
}

function makeHorizontalGradientRgba(width, height) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = Math.round((x / Math.max(1, width - 1)) * 255);
      const idx = (y * width + x) * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }
  return data;
}

function countLightPixels(data, lightR = 255) {
  let count = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i] === lightR) count++;
  }
  return count;
}

/* ==========================================================================
   1. REC.709 LUMA & TONE CURVE
   ========================================================================== */

test("rec709Luma matches ITU-R BT.709 coefficients exactly", () => {
  assert.equal(rec709Luma(0, 0, 0), 0);
  assert.equal(rec709Luma(255, 255, 255), 1);
  assert.ok(Math.abs(rec709Luma(255, 0, 0) - 0.2126) < 1e-6);
  assert.ok(Math.abs(rec709Luma(0, 255, 0) - 0.7152) < 1e-6);
  assert.ok(Math.abs(rec709Luma(0, 0, 255) - 0.0722) < 1e-6);
  assert.ok(Math.abs(rec709Luma(128, 128, 128) - 128 / 255) < 1e-6);
});

test("applyToneCurve is an exact identity at default exposure=0, contrast=1", () => {
  for (const u of [0, 0.123, 0.5, 0.876, 1]) {
    assert.equal(applyToneCurve(u, 0, 1.0), u);
  }
  assert.equal(applyToneCurve(0.5, 0.2, 1.0), 0.7);
  assert.equal(applyToneCurve(0.9, 0.3, 1.0), 1.0);
  assert.equal(applyToneCurve(0.1, -0.3, 1.0), 0.0);
});

/* ==========================================================================
   2. MIDTONE-GATED XEROX THRESHOLDING ACCURACY
   ========================================================================== */

test("deep blacks (u <= 0.196) and pure whites (u >= 0.941) are strictly unaffected by grain", () => {
  // Deep black near upper bound of dark gate: 49 / 255 = 0.19215 < 0.196
  // Even with threshold = 48 and extreme grain = 250, grain MUST NOT subtract from u <= 0.196
  const darkBuf = makeSolidRgba(32, 32, 49, 49, 49, 200);
  processXeroxImageData(darkBuf, 32, 32, {
    threshold: 48,
    grain: 250,
    seed: 42,
    palette: "pure",
  });
  // Because u = 49/255 >= 48/255 and grain is NOT applied below 0.196, every pixel must stay light (255)
  assert.equal(countLightPixels(darkBuf, 255), 32 * 32);
  // Alpha channel preserved
  assert.equal(darkBuf[3], 200);

  // Pure black (0, 0, 0) stays pure ink at Standard threshold
  const pureBlack = makeSolidRgba(16, 16, 0, 0, 0);
  processXeroxImageData(pureBlack, 16, 16, { threshold: 105, grain: 255, seed: 99 });
  assert.equal(countLightPixels(pureBlack, 255), 0);

  // Bright white above high gate: 241 / 255 = 0.9451 > 0.941
  // Even with threshold = 240 and extreme grain = 255, grain MUST NOT subtract from u >= 0.941
  const brightBuf = makeSolidRgba(32, 32, 241, 241, 241, 180);
  processXeroxImageData(brightBuf, 32, 32, {
    threshold: 240,
    grain: 255,
    seed: 777,
    palette: "pure",
  });
  assert.equal(countLightPixels(brightBuf, 255), 32 * 32);
  assert.equal(brightBuf[3], 180);

  // Verify constants match covermaker exact gate values
  assert.equal(MIDTONE_MIN, 0.196);
  assert.equal(MIDTONE_MAX, 0.941);
});

test("midtones (0.196 < u < 0.941) are grain-modulated around the threshold", () => {
  // Gray 130/255 (~0.51) is strictly above threshold 105/255 (~0.41)
  // Without grain: 100% white. With grain 60 (~0.235 subtraction range), ~42% should drop below 105!
  const noGrain = makeSolidRgba(64, 64, 130, 130, 130);
  processXeroxImageData(noGrain, 64, 64, { threshold: 105, grain: 0, seed: 1337 });
  assert.equal(countLightPixels(noGrain, 255), 64 * 64);

  const withGrain = makeSolidRgba(64, 64, 130, 130, 130);
  processXeroxImageData(withGrain, 64, 64, { threshold: 105, grain: 60, seed: 1337 });
  const lightCount = countLightPixels(withGrain, 255);
  const ratio = lightCount / (64 * 64);
  // Expected probability that 130 - rand * 60 >= 105 => rand <= 25/60 = 0.4167
  assert.ok(
    ratio > 0.36 && ratio < 0.48,
    `Expected light ratio ~0.417 on grain-modulated midtone, got ${ratio.toFixed(4)}`
  );
});

test("Rec.709 green luminance outweighs blue luminance identically to covermaker", () => {
  // Pure green has luma 0.7152 >> threshold 0.4118 -> paper (255) even with max grain 60 (0.235)
  const green = makeSolidRgba(16, 16, 0, 255, 0);
  processXeroxImageData(green, 16, 16, { threshold: 105, grain: 60, seed: 1337 });
  assert.equal(countLightPixels(green, 255), 16 * 16);

  // Pure blue has luma 0.0722 << threshold 0.4118 -> ink (0)
  const blue = makeSolidRgba(16, 16, 0, 0, 255);
  processXeroxImageData(blue, 16, 16, { threshold: 105, grain: 60, seed: 1337 });
  assert.equal(countLightPixels(blue, 255), 0);
});

test("enabled: false leaves pixels completely untouched", () => {
  const original = makeHorizontalGradientRgba(32, 8);
  const copy = new Uint8ClampedArray(original);
  processXeroxImageData(copy, 32, 8, { enabled: false, threshold: 105, grain: 60 });
  assert.deepEqual(copy, original);
});

/* ==========================================================================
   3. DETERMINISTIC PRNG REPRODUCIBILITY & CHUNKED ROW EQUIVALENCE
   ========================================================================== */

test("deterministic PRNG produces identical output for same seed and distinct output for different seeds", () => {
  const a = makeSolidRgba(48, 48, 128, 128, 128);
  const b = makeSolidRgba(48, 48, 128, 128, 128);
  const c = makeSolidRgba(48, 48, 128, 128, 128);

  processXeroxImageData(a, 48, 48, { threshold: 105, grain: 60, seed: 2026 });
  processXeroxImageData(b, 48, 48, { threshold: 105, grain: 60, seed: 2026 });
  processXeroxImageData(c, 48, 48, { threshold: 105, grain: 60, seed: 9001 });

  assert.deepEqual(a, b);

  let diffPixels = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] !== c[i]) diffPixels++;
  }
  assert.ok(diffPixels > 500, `Expected substantial pixel differences across seeds, got ${diffPixels}`);
});

test("chunked row processing matches single-pass processing bit-for-bit", () => {
  const w = 64;
  const h = 75;
  const full = makeHorizontalGradientRgba(w, h);
  const chunked = new Uint8ClampedArray(full);

  const opts = {
    threshold: 112,
    grain: 75,
    exposure: -0.03,
    contrast: 1.15,
    seed: 55123,
    palette: "relic",
    rollerStreak: true,
    edgeVignette: true,
  };

  processXeroxImageData(full, w, h, opts);
  for (let y = 0; y < h; y += 13) {
    processXeroxRows(chunked, w, h, y, Math.min(h, y + 13), opts);
  }

  assert.deepEqual(chunked, full);
});

test("mixSeed never returns 0 and produces distinct row seeds", () => {
  const seen = new Set();
  for (let y = 0; y < 500; y++) {
    const s = mixSeed(1337, y);
    assert.notEqual(s, 0);
    seen.add(s);
  }
  assert.equal(seen.size, 500);
});

/* ==========================================================================
   4. PALETTES, PRESETS, RENDER MODES & ARTIFACTS
   ========================================================================== */

test("Pure Monochrome, Relic Paper, and Inverted Negative palettes output exact RGB triplets", () => {
  const gradPure = makeHorizontalGradientRgba(64, 16);
  const gradRelic = new Uint8ClampedArray(gradPure);
  const gradInv = new Uint8ClampedArray(gradPure);

  processXeroxImageData(gradPure, 64, 16, { threshold: 105, grain: 60, seed: 42, palette: "pure" });
  processXeroxImageData(gradRelic, 64, 16, { threshold: 105, grain: 60, seed: 42, palette: "relic" });
  processXeroxImageData(gradInv, 64, 16, { threshold: 105, grain: 60, seed: 42, palette: "inverted" });

  for (let i = 0; i < gradPure.length; i += 4) {
    const isLight = gradPure[i] === 255;
    if (isLight) {
      assert.deepEqual([gradPure[i], gradPure[i + 1], gradPure[i + 2]], PALETTES.pure.paper);
      assert.deepEqual([gradRelic[i], gradRelic[i + 1], gradRelic[i + 2]], PALETTES.relic.paper);
      assert.deepEqual([gradInv[i], gradInv[i + 1], gradInv[i + 2]], PALETTES.inverted.paper);
    } else {
      assert.deepEqual([gradPure[i], gradPure[i + 1], gradPure[i + 2]], PALETTES.pure.ink);
      assert.deepEqual([gradRelic[i], gradRelic[i + 1], gradRelic[i + 2]], PALETTES.relic.ink);
      assert.deepEqual([gradInv[i], gradInv[i + 1], gradInv[i + 2]], PALETTES.inverted.ink);
    }
  }
});

test("presets match Saint Gordon covermaker defaults and order brightness monotonically", () => {
  assert.equal(XEROX_PRESETS.standard.threshold, 105);
  assert.equal(XEROX_PRESETS.standard.grain, 60);
  assert.equal(DEFAULT_XEROX_OPTIONS.threshold, 105);
  assert.equal(DEFAULT_XEROX_OPTIONS.grain, 60);

  const lightBuf = makeHorizontalGradientRgba(128, 32);
  const stdBuf = new Uint8ClampedArray(lightBuf);
  const darkBuf = new Uint8ClampedArray(lightBuf);
  const heavyBuf = new Uint8ClampedArray(lightBuf);

  processXeroxImageData(lightBuf, 128, 32, { ...XEROX_PRESETS.lighter, seed: 1337 });
  processXeroxImageData(stdBuf, 128, 32, { ...XEROX_PRESETS.standard, seed: 1337 });
  processXeroxImageData(darkBuf, 128, 32, { ...XEROX_PRESETS.darker, seed: 1337 });
  processXeroxImageData(heavyBuf, 128, 32, { ...XEROX_PRESETS["heavy-toner"], seed: 1337 });

  const cLight = countLightPixels(lightBuf);
  const cStd = countLightPixels(stdBuf);
  const cDark = countLightPixels(darkBuf);
  const cHeavy = countLightPixels(heavyBuf);

  assert.ok(cLight > cStd, `Lighter (${cLight}) should have more white pixels than Standard (${cStd})`);
  assert.ok(cStd > cDark, `Standard (${cStd}) should have more white pixels than Darker (${cDark})`);
  assert.ok(cDark > cHeavy, `Darker (${cDark}) should have more white pixels than Heavy Toner (${cHeavy})`);
});

test("tritone and halftone render modes produce valid expected tones", () => {
  const triBuf = makeHorizontalGradientRgba(128, 16);
  processXeroxImageData(triBuf, 128, 16, { mode: "tritone", threshold: 120, grain: 40, seed: 10 });
  const uniqueTri = new Set();
  for (let i = 0; i < triBuf.length; i += 4) uniqueTri.add(triBuf[i]);
  assert.ok(uniqueTri.has(0) && uniqueTri.has(128) && uniqueTri.has(255));

  const halfBuf = makeHorizontalGradientRgba(128, 16);
  processXeroxImageData(halfBuf, 128, 16, { mode: "halftone", threshold: 105, grain: 40, seed: 10 });
  const uniqueHalf = new Set();
  for (let i = 0; i < halfBuf.length; i += 4) uniqueHalf.add(halfBuf[i]);
  assert.deepEqual([...uniqueHalf].sort((a, b) => a - b), [0, 255]);
});

test("optional edgeVignette darkens corner pixels relative to center", () => {
  const clean = makeSolidRgba(64, 64, 140, 140, 140);
  const vig = new Uint8ClampedArray(clean);
  processXeroxImageData(clean, 64, 64, { threshold: 115, grain: 0, edgeVignette: false });
  processXeroxImageData(vig, 64, 64, { threshold: 115, grain: 0, edgeVignette: true });

  // Center remains white, corner (0,0) gets darkened below threshold to black
  assert.equal(clean[0], 255);
  assert.equal(vig[0], 0);
  const centerIdx = (32 * 64 + 32) * 4;
  assert.equal(vig[centerIdx], 255);
});

test("optional rollerStreak creates deterministic vertical streaks and pure white holds at threshold 255", () => {
  const buf1 = makeSolidRgba(128, 16, 128, 128, 128);
  const buf2 = new Uint8ClampedArray(buf1);
  processXeroxImageData(buf1, 128, 16, { threshold: 120, grain: 0, seed: 42, rollerStreak: true });
  processXeroxImageData(buf2, 128, 16, { threshold: 120, grain: 0, seed: 42, rollerStreak: true });
  assert.deepEqual(buf1, buf2);

  // With grain=0, vertical streaks make every row identical vertically
  for (let y = 1; y < 16; y++) {
    for (let x = 0; x < 128; x++) {
      assert.equal(buf1[(y * 128 + x) * 4], buf1[x * 4]);
    }
  }
  const lightCount = countLightPixels(buf1);
  assert.ok(lightCount < 128 * 16 && lightCount > 0, "Roller streak should darken streak bands");

  // Pure white remains white even at maximum threshold 255
  const white = makeSolidRgba(8, 8, 255, 255, 255);
  processXeroxImageData(white, 8, 8, { threshold: 255, grain: 150, seed: 7 });
  assert.equal(countLightPixels(white, 255), 64);
});

/* ==========================================================================
   5. CROP GEOMETRY CALCULATION (ORIGINAL & 3000x3000 MODES)
   ========================================================================== */

test("computeExportGeometry in original mode preserves exact WxH with zero cropping", () => {
  const cases = [
    [1920, 1080, "landscape"],
    [1080, 1920, "portrait"],
    [2048, 2048, "square"],
    [4032, 3024, "landscape"],
  ];

  for (const [w, h, orient] of cases) {
    const g = computeExportGeometry({
      srcWidth: w,
      srcHeight: h,
      mode: "original",
      cropAnchor: "top",
      zoom: 2.0,
      panX: 0.4,
      panY: -0.3,
    });
    assert.equal(g.outWidth, w);
    assert.equal(g.outHeight, h);
    assert.equal(g.sx, 0);
    assert.equal(g.sy, 0);
    assert.equal(g.sw, w);
    assert.equal(g.sh, h);
    assert.equal(g.orientation, orient);
    assert.equal(g.effectiveZoom, 1.0);
  }
});

test("computeExportGeometry in 3000x3000 portrait mode matches covermaker anchors exactly", () => {
  // Portrait 1500 x 3000 -> square crop window is 1500 x 1500, slackY = 1500, slackX = 0
  const center = computeExportGeometry({ srcWidth: 1500, srcHeight: 3000, mode: "square3000", cropAnchor: "center" });
  assert.equal(center.outWidth, 3000);
  assert.equal(center.outHeight, 3000);
  assert.equal(center.sw, 1500);
  assert.equal(center.sh, 1500);
  assert.equal(center.sx, 0);
  assert.equal(center.sy, 750);
  assert.equal(center.canPanX, false);
  assert.equal(center.canPanY, true);

  // Upper = 30% of slackY (exact covermaker line 373: round((scaled_h - size) * 0.30))
  const upper = computeExportGeometry({ srcWidth: 1500, srcHeight: 3000, mode: "square3000", cropAnchor: "upper" });
  assert.equal(upper.sy, 450);

  const top = computeExportGeometry({ srcWidth: 1500, srcHeight: 3000, mode: "square3000", cropAnchor: "top" });
  assert.equal(top.sy, 0);

  const bottom = computeExportGeometry({ srcWidth: 1500, srcHeight: 3000, mode: "square3000", cropAnchor: "bottom" });
  assert.equal(bottom.sy, 1500);
});

test("computeExportGeometry in 3000x3000 landscape mode matches left/center/right anchors", () => {
  // Landscape 4000 x 2000 -> square crop window is 2000 x 2000, slackX = 2000, slackY = 0
  const left = computeExportGeometry({ srcWidth: 4000, srcHeight: 2000, mode: "square3000", cropAnchor: "left" });
  assert.equal(left.sx, 0);
  assert.equal(left.sy, 0);
  assert.equal(left.sw, 2000);
  assert.equal(left.sh, 2000);

  const center = computeExportGeometry({ srcWidth: 4000, srcHeight: 2000, mode: "square3000", cropAnchor: "center" });
  assert.equal(center.sx, 1000);
  assert.equal(center.sy, 0);

  const right = computeExportGeometry({ srcWidth: 4000, srcHeight: 2000, mode: "square3000", cropAnchor: "right" });
  assert.equal(right.sx, 2000);
  assert.equal(right.sy, 0);
  assert.equal(right.canPanX, true);
  assert.equal(right.canPanY, false);
});

test("computeExportGeometry handles square zoom and strictly clamps pan within source bounds", () => {
  // Square 2000 x 2000 at 1.0x -> no slack
  const sq1 = computeExportGeometry({ srcWidth: 2000, srcHeight: 2000, mode: "square3000", zoom: 1.0, panX: 5, panY: -5 });
  assert.equal(sq1.sw, 2000);
  assert.equal(sq1.sh, 2000);
  assert.equal(sq1.sx, 0);
  assert.equal(sq1.sy, 0);
  assert.equal(sq1.canPanX, false);
  assert.equal(sq1.canPanY, false);

  // Square 2000 x 2000 at 2.0x zoom -> sw = 1000, sh = 1000, slackX = 1000, slackY = 1000
  const sq2 = computeExportGeometry({ srcWidth: 2000, srcHeight: 2000, mode: "square3000", zoom: 2.0, panX: 99, panY: -99 });
  assert.equal(sq2.sw, 1000);
  assert.equal(sq2.sh, 1000);
  assert.equal(sq2.sx, 1000); // clamped to slackX
  assert.equal(sq2.sy, 0); // clamped to 0
  assert.equal(sq2.canPanX, true);
  assert.equal(sq2.canPanY, true);

  // Zoom above 2.5 or below 1.0 is strictly clamped
  const overZoom = computeExportGeometry({ srcWidth: 2000, srcHeight: 2000, mode: "square3000", zoom: 10 });
  assert.equal(overZoom.effectiveZoom, 2.5);
  assert.equal(overZoom.sw, 800);

  const underZoom = computeExportGeometry({ srcWidth: 2000, srcHeight: 2000, mode: "square3000", zoom: 0.2 });
  assert.equal(underZoom.effectiveZoom, 1.0);
  assert.equal(underZoom.sw, 2000);
});

/* ==========================================================================
   6. UTILITIES (PREVIEW DIMS, BAND LUMA, WRAPPING, FILENAMES)
   ========================================================================== */

test("computePreviewDimensions preserves aspect ratio and caps longest edge", () => {
  assert.deepEqual(computePreviewDimensions(3000, 3000, 1000), { width: 1000, height: 1000, scale: 1 / 3 });
  const wide = computePreviewDimensions(4000, 2000, 1000);
  assert.equal(wide.width, 1000);
  assert.equal(wide.height, 500);

  const small = computePreviewDimensions(640, 480, 1000);
  assert.equal(small.width, 640);
  assert.equal(small.height, 480);
});

test("measureBandLuma recommends white-outline on dark covers and black-outline on bright covers", () => {
  const dark = makeSolidRgba(32, 32, 20, 20, 20);
  const bright = makeSolidRgba(32, 32, 235, 235, 235);
  assert.equal(measureBandLuma(dark, 32, 32).recommendedStyle, "white-outline");
  assert.equal(measureBandLuma(bright, 32, 32).recommendedStyle, "black-outline");
});

test("wrapTwoLines splits multi-word titles evenly", () => {
  assert.deepEqual(wrapTwoLines("WHERE DID YOU GO"), ["WHERE DID", "YOU GO"]);
  assert.deepEqual(wrapTwoLines("ALONE"), ["ALONE"]);
});

test("buildExportFilename formats clean deterministic names for original and 3000x3000 exports", () => {
  assert.equal(
    buildExportFilename("Street Lights (Final).JPG", 3000, 3000, { xeroxEnabled: true, mimeType: "image/png" }),
    "street-lights-final-xerox-3000x3000.png"
  );
  assert.equal(
    buildExportFilename("portrait_01.png", 1920, 1080, { xeroxEnabled: true, cleanCopy: true, mimeType: "image/jpeg" }),
    "portrait_01-xerox-clean-1920x1080.jpg"
  );
  assert.equal(
    buildExportFilename("cover.webp", 3000, 3000, { xeroxEnabled: false, mimeType: "image/png" }),
    "cover-press-3000x3000.png"
  );
});

test("formatAspectRatio and formatFileSize format readable editorial strings", () => {
  assert.equal(formatAspectRatio(3000, 3000), "1:1");
  assert.equal(formatAspectRatio(1920, 1080), "16:9");
  assert.equal(formatAspectRatio(1200, 1500), "4:5");
  assert.equal(formatFileSize(512), "512 B");
  assert.equal(formatFileSize(1536), "1.5 KB");
  assert.equal(formatFileSize(2 * 1024 * 1024), "2.00 MB");
});

/* ==========================================================================
   7. COVER TYPOGRAPHY TRUE-CENTER ALIGNMENT
   ========================================================================== */

function createMockCanvas2dContext() {
  const stack = [];
  const state = {
    font: "10px sans-serif",
    textAlign: "start",
    textBaseline: "alphabetic",
    lineWidth: 1,
    fillStyle: "#000",
    strokeStyle: "#000",
    lineJoin: "miter",
    lineCap: "butt",
    miterLimit: 10,
  };
  const drawn = [];

  const getFontPx = () => {
    const m = /(\d+(?:\.\d+)?)px/.exec(state.font);
    return m ? Number(m[1]) : 16;
  };

  const computeGlyphExtent = (text) => {
    const px = getFontPx();
    const width = String(text).length * px * 0.62;
    // Slight intentional glyph asymmetry (+1.5 left, -1.5 right from geometric center)
    const half = width * 0.5;
    return { width, leftFromCenter: half + 1.5, rightFromCenter: Math.max(1, half - 1.5) };
  };

  return {
    drawn,
    set font(v) { state.font = v; },
    get font() { return state.font; },
    set textAlign(v) { state.textAlign = v; },
    get textAlign() { return state.textAlign; },
    set textBaseline(v) { state.textBaseline = v; },
    get textBaseline() { return state.textBaseline; },
    set lineWidth(v) { state.lineWidth = v; },
    get lineWidth() { return state.lineWidth; },
    set fillStyle(v) { state.fillStyle = v; },
    get fillStyle() { return state.fillStyle; },
    set strokeStyle(v) { state.strokeStyle = v; },
    get strokeStyle() { return state.strokeStyle; },
    set lineJoin(v) { state.lineJoin = v; },
    get lineJoin() { return state.lineJoin; },
    set lineCap(v) { state.lineCap = v; },
    get lineCap() { return state.lineCap; },
    set miterLimit(v) { state.miterLimit = v; },
    get miterLimit() { return state.miterLimit; },
    save() {
      stack.push({ ...state });
    },
    restore() {
      const prev = stack.pop();
      if (prev) Object.assign(state, prev);
    },
    measureText(text) {
      const { width, leftFromCenter, rightFromCenter } = computeGlyphExtent(text);
      const px = getFontPx();
      // Accurate HTML5 Canvas TextMetrics behavior depending on textAlign!
      let actualBoundingBoxLeft;
      let actualBoundingBoxRight;
      if (state.textAlign === "center") {
        actualBoundingBoxLeft = leftFromCenter;
        actualBoundingBoxRight = rightFromCenter;
      } else if (state.textAlign === "right" || state.textAlign === "end") {
        actualBoundingBoxLeft = width - 1;
        actualBoundingBoxRight = 1;
      } else {
        // start / left default
        actualBoundingBoxLeft = 1;
        actualBoundingBoxRight = width - 1;
      }
      return {
        width,
        actualBoundingBoxLeft,
        actualBoundingBoxRight,
        actualBoundingBoxAscent: px * 0.72,
        actualBoundingBoxDescent: px * 0.16,
      };
    },
    strokeText() {},
    fillText(text, x, y) {
      const { leftFromCenter, rightFromCenter } = computeGlyphExtent(text);
      const leftEdge =
        state.textAlign === "center"
          ? x - leftFromCenter
          : state.textAlign === "right" || state.textAlign === "end"
            ? x - (leftFromCenter + rightFromCenter)
            : x;
      const rightEdge = leftEdge + leftFromCenter + rightFromCenter;
      drawn.push({
        text,
        x,
        y,
        textAlign: state.textAlign,
        leftEdge,
        rightEdge,
        visualCenterX: (leftEdge + rightEdge) * 0.5,
      });
    },
  };
}

test("renderCoverTypography centers both top title and bottom artist in the exact visual middle for any length", () => {
  const width = 1200;
  const height = 1500;
  const titles = [
    "A",
    "STREET LIGHTS",
    "NIGHT WALKING DOWN THE LONG DARK STREET AT MIDNIGHT",
  ];
  const artists = [
    "SAINT GORDON",
    "SAINT GORDON AND FRIENDS LIVE AT THE WAREHOUSE\nFEATURING GUESTS",
  ];

  for (const title of titles) {
    for (const artist of artists) {
      const ctx = createMockCanvas2dContext();
      assert.equal(ctx.textAlign, "start");
      renderCoverTypography(ctx, width, height, {
        enabled: true,
        title,
        artist,
      });
      assert.ok(ctx.drawn.length >= 2, "Expected both title and artist lines rendered");
      for (const item of ctx.drawn) {
        assert.equal(item.textAlign, "center");
        assert.ok(
          Math.abs(item.visualCenterX - width * 0.5) < 0.01,
          `Expected "${item.text}" visualCenterX=${item.visualCenterX} to equal ${width * 0.5}`
        );
        assert.ok(item.leftEdge >= width * 0.04, `Line "${item.text}" clipped left (${item.leftEdge})`);
        assert.ok(item.rightEdge <= width * 0.96, `Line "${item.text}" clipped right (${item.rightEdge})`);
      }
      // Also ctx.textAlign was cleanly restored
      assert.equal(ctx.textAlign, "start");
    }
  }
});
