/**
 * Xerox Press — Old English Cover Typography Renderer
 * Ported faithfully from Saint Gordon `covermaker` & `STYLE.md`.
 *
 * Uses two-pass crisp outline rendering (round-joined stroke before solid fill)
 * and exact percentage margins (top 7.2%, bottom 5.2%, stacked artist gap 3.2%).
 */

import { wrapTwoLines } from "./xerox-engine.js";

export const COVER_FONTS = Object.freeze({
  engravers: Object.freeze({
    id: "engravers",
    label: "Engravers Old English",
    cssFamily: '"Engravers Old English", Relic, Georgia, serif',
    loadName: '"Engravers Old English"',
  }),
  unifraktur: Object.freeze({
    id: "unifraktur",
    label: "Unifraktur Maguntia",
    cssFamily: 'Relic, "Engravers Old English", Georgia, serif',
    loadName: "Relic",
  }),
});

export const COVER_TEXT_STYLES = Object.freeze({
  "white-outline": Object.freeze({
    id: "white-outline",
    label: "White + Black Outline",
    fill: "#FFFFFF",
    stroke: "#000000",
  }),
  "black-outline": Object.freeze({
    id: "black-outline",
    label: "Black + White Outline",
    fill: "#000000",
    stroke: "#FFFFFF",
  }),
  "solid-white": Object.freeze({
    id: "solid-white",
    label: "Solid White",
    fill: "#FFFFFF",
    stroke: null,
  }),
  "solid-black": Object.freeze({
    id: "solid-black",
    label: "Solid Black",
    fill: "#000000",
    stroke: null,
  }),
});

export const OUTLINE_WEIGHTS = Object.freeze({
  thin: Object.freeze({ id: "thin", label: "Thin", ratio: 0.036 }),
  normal: Object.freeze({ id: "normal", label: "Normal", ratio: 0.052 }),
  thick: Object.freeze({ id: "thick", label: "Thick", ratio: 0.072 }),
});

export const DEFAULT_TYPOGRAPHY = Object.freeze({
  enabled: false,
  title: "",
  artist: "SAINT GORDON",
  uppercase: true,
  font: "engravers",
  style: "white-outline",
  outlineWeight: "normal",
});

let fontsPreloadPromise = null;

/**
 * Ensure both Old English webfonts are loaded before Canvas 2D draws text.
 * Cross-browser safe for Chrome, Safari/iOS Safari, Firefox, and Edge.
 */
export async function ensureCoverFontsLoaded() {
  if (typeof document === "undefined" || !document.fonts) {
    return;
  }
  if (!fontsPreloadPromise) {
    fontsPreloadPromise = (async () => {
      try {
        await Promise.allSettled([
          document.fonts.load('400 48px "Engravers Old English"'),
          document.fonts.load("400 48px Relic"),
          document.fonts.ready,
        ]);
      } catch {
        // Ignore font-loading errors on exotic browsers; fallback font will still draw.
      }
    })();
  }
  await fontsPreloadPromise;
}

function setFont(ctx, fontSize, cssFamily) {
  ctx.font = `400 ${fontSize}px ${cssFamily}`;
}

/**
 * Measure exact visual width & inked vertical box of a line of text.
 * Uses centered textAlign so actualBoundingBoxLeft/Right are symmetric around
 * the center anchor (never left-origin offsets).
 */
function measureLineBox(ctx, text, fontSize, cssFamily, strokePx) {
  ctx.save();
  setFont(ctx, fontSize, cssFamily);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  const m = ctx.measureText(text);
  ctx.restore();

  const hasBoxX =
    Number.isFinite(m.actualBoundingBoxLeft) &&
    Number.isFinite(m.actualBoundingBoxRight) &&
    m.actualBoundingBoxLeft + m.actualBoundingBoxRight > 0;
  const hasBoxY =
    Number.isFinite(m.actualBoundingBoxAscent) &&
    Number.isFinite(m.actualBoundingBoxDescent) &&
    m.actualBoundingBoxAscent + m.actualBoundingBoxDescent > 0;

  const left = hasBoxX ? m.actualBoundingBoxLeft : m.width * 0.5;
  const right = hasBoxX ? m.actualBoundingBoxRight : m.width * 0.5;
  const ascent = hasBoxY ? m.actualBoundingBoxAscent : fontSize * 0.74;
  const descent = hasBoxY ? m.actualBoundingBoxDescent : fontSize * 0.18;

  const extra = strokePx;
  return {
    width: left + right + extra * 2,
    height: ascent + descent + extra * 2,
    ascent: ascent + extra,
    descent: descent + extra,
    left,
    right,
  };
}

/**
 * Auto-fit font size so the rendered line (including outline) fits inside maxWidth.
 */
function fitFontSize(ctx, text, cssFamily, maxWidth, startPt, minPt, outlineRatio, hasStroke) {
  let pt = startPt;
  while (pt > minPt) {
    const strokePx = hasStroke ? Math.max(2, Math.round(pt * outlineRatio)) : 0;
    const box = measureLineBox(ctx, text, pt, cssFamily, strokePx);
    if (box.width <= maxWidth) {
      return { pt, strokePx, box };
    }
    const ratio = maxWidth / Math.max(1, box.width);
    let nextPt = Math.max(minPt, Math.floor(pt * ratio * 0.96));
    if (nextPt >= pt) {
      nextPt = pt - 2;
    }
    pt = Math.max(minPt, nextPt);
  }
  const strokePx = hasStroke ? Math.max(2, Math.round(minPt * outlineRatio)) : 0;
  const box = measureLineBox(ctx, text, minPt, cssFamily, strokePx);
  return { pt: minPt, strokePx, box };
}

/**
 * Draw one centered line at exact visual top yTop with crisp two-pass outline.
 */
function drawCenteredLine(ctx, text, fontSize, cssFamily, fillHex, strokeHex, strokePx, canvasW, yTop, box) {
  ctx.save();
  setFont(ctx, fontSize, cssFamily);
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  // Visually center using actual left/right glyph overhang asymmetry
  const asymOffset = (box.left - box.right) * 0.5;
  const centerX = canvasW * 0.5 + asymOffset;
  const baselineY = yTop + box.ascent;

  if (strokeHex && strokePx > 0) {
    // Two-pass rendering: full outer stroke first, solid inner fill second
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.miterLimit = 2;
    ctx.strokeStyle = strokeHex;
    ctx.lineWidth = strokePx * 2;
    ctx.strokeText(text, centerX, baselineY);
  }

  ctx.fillStyle = fillHex;
  ctx.fillText(text, centerX, baselineY);
  ctx.restore();
}

/**
 * Render optional Old English cover typography onto any Canvas 2D context.
 */
export function renderCoverTypography(ctx, width, height, rawConfig = {}) {
  const cfg = { ...DEFAULT_TYPOGRAPHY, ...rawConfig };
  if (!cfg.enabled) {
    return;
  }

  const fontDef = COVER_FONTS[cfg.font] || COVER_FONTS.engravers;
  const styleDef = COVER_TEXT_STYLES[cfg.style] || COVER_TEXT_STYLES["white-outline"];
  const weightDef = OUTLINE_WEIGHTS[cfg.outlineWeight] || OUTLINE_WEIGHTS.normal;

  const formatCase = (str) => (cfg.uppercase ? str.toUpperCase() : str);

  const titleRaw = String(cfg.title || "").trim();
  const titleText = titleRaw ? formatCase(titleRaw) : "";

  const artistLines = String(cfg.artist || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map(formatCase);

  if (!titleText && artistLines.length === 0) {
    return;
  }

  const refSize = Math.min(width, height);
  const maxWidth = Math.round(width * 0.88);
  const hasStroke = Boolean(styleDef.stroke);
  const outlineRatio = weightDef.ratio;

  // --- TOP TITLE ---
  if (titleText) {
    const startPt = Math.max(16, Math.round(refSize * 0.084));
    const minSinglePt = Math.max(12, Math.round(refSize * 0.056));
    const hardMinPt = Math.max(8, Math.round(refSize * 0.014));

    let singleFit = fitFontSize(
      ctx,
      titleText,
      fontDef.cssFamily,
      maxWidth,
      startPt,
      minSinglePt,
      outlineRatio,
      hasStroke
    );

    const words = titleText.split(/\s+/).filter(Boolean);
    if (singleFit.box.width <= maxWidth || words.length < 2) {
      if (singleFit.box.width > maxWidth) {
        singleFit = fitFontSize(
          ctx,
          titleText,
          fontDef.cssFamily,
          maxWidth,
          singleFit.pt,
          hardMinPt,
          outlineRatio,
          hasStroke
        );
      }
      const topMargin = Math.round(height * 0.072); // exact 7.2% covermaker margin
      drawCenteredLine(
        ctx,
        titleText,
        singleFit.pt,
        fontDef.cssFamily,
        styleDef.fill,
        styleDef.stroke,
        singleFit.strokePx,
        width,
        topMargin,
        singleFit.box
      );
    } else {
      const [line1, line2] = wrapTwoLines(titleText);
      const twoStart = Math.max(14, Math.round(refSize * 0.072));
      const fit1 = fitFontSize(
        ctx,
        line1,
        fontDef.cssFamily,
        maxWidth,
        twoStart,
        hardMinPt,
        outlineRatio,
        hasStroke
      );
      const fit2 = fitFontSize(
        ctx,
        line2,
        fontDef.cssFamily,
        maxWidth,
        twoStart,
        hardMinPt,
        outlineRatio,
        hasStroke
      );
      const sharedPt = Math.min(fit1.pt, fit2.pt);
      const sharedStroke = hasStroke ? Math.max(2, Math.round(sharedPt * outlineRatio)) : 0;
      const box1 = measureLineBox(ctx, line1, sharedPt, fontDef.cssFamily, sharedStroke);
      const box2 = measureLineBox(ctx, line2, sharedPt, fontDef.cssFamily, sharedStroke);

      const topMargin = Math.round(height * 0.06); // exact 6.0% covermaker two-line margin
      const lineGap = Math.round(refSize * 0.028);

      drawCenteredLine(
        ctx,
        line1,
        sharedPt,
        fontDef.cssFamily,
        styleDef.fill,
        styleDef.stroke,
        sharedStroke,
        width,
        topMargin,
        box1
      );
      drawCenteredLine(
        ctx,
        line2,
        sharedPt,
        fontDef.cssFamily,
        styleDef.fill,
        styleDef.stroke,
        sharedStroke,
        width,
        topMargin + box1.height + lineGap,
        box2
      );
    }
  }

  // --- BOTTOM ARTIST STACK ---
  if (artistLines.length > 0) {
    const bottomMargin = Math.round(height * 0.052); // exact 5.2% covermaker margin
    const lineGap = Math.round(refSize * 0.032); // exact 3.2% clean inked gap
    const hardMinPt = Math.max(8, Math.round(refSize * 0.014));

    const fitted = artistLines.map((line, idx) => {
      const isSingle = artistLines.length === 1;
      const isLast = idx === artistLines.length - 1;
      const startRatio = isSingle ? 0.068 : isLast ? 0.062 : 0.074;
      const startPt = Math.max(14, Math.round(refSize * startRatio));
      const res = fitFontSize(
        ctx,
        line,
        fontDef.cssFamily,
        maxWidth,
        startPt,
        hardMinPt,
        outlineRatio,
        hasStroke
      );
      return { line, ...res };
    });

    // Anchor cleanly from bottom edge upwards
    let cursorBottom = height - bottomMargin;
    const placements = [];
    for (let i = fitted.length - 1; i >= 0; i--) {
      const item = fitted[i];
      const yTop = cursorBottom - item.box.height;
      placements.push({ ...item, yTop });
      cursorBottom = yTop - lineGap;
    }
    placements.reverse();

    for (const item of placements) {
      drawCenteredLine(
        ctx,
        item.line,
        item.pt,
        fontDef.cssFamily,
        styleDef.fill,
        styleDef.stroke,
        item.strokePx,
        width,
        item.yTop,
        item.box
      );
    }
  }
}
