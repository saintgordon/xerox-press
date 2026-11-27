/**
 * Xerox Press — Main Studio Controller
 * Saint Gordon Collective (TOOL / 003)
 * 100% client-side vanilla ES module with zero external runtime dependencies.
 */

import {
  XEROX_PRESETS,
  DEFAULT_XEROX_OPTIONS,
  computeExportGeometry,
  computePreviewDimensions,
  processXeroxImageData,
  processXeroxRows,
  measureBandLuma,
  buildExportFilename,
  formatAspectRatio,
  formatFileSize,
  clamp,
} from "./xerox-engine.js";

import {
  DEFAULT_TYPOGRAPHY,
  ensureCoverFontsLoaded,
  renderCoverTypography,
} from "./typography.js";

import { generateSamplePhotoBlob } from "./sample-image.js";

/* ==========================================================================
   STATE
   ========================================================================== */

const state = {
  source: null, // { img, name, sizeBytes, width, height, objectUrl }
  dimMode: "original", // "original" | "square3000"
  cropAnchor: "center",
  zoom: 1.0,
  panX: 0,
  panY: 0,
  exportFormat: "image/png", // "image/png" | "image/jpeg"

  xerox: { ...DEFAULT_XEROX_OPTIONS },
  typography: { ...DEFAULT_TYPOGRAPHY },

  splitActive: false,
  splitRatio: 0.5,
  peekingOriginal: false,
  isExporting: false,
};

// Offscreen preview pipeline canvases (standard HTMLCanvasElement for 100% Safari/Firefox/Chrome safety)
const srcFrameCanvas = document.createElement("canvas");
const srcFrameCtx = srcFrameCanvas.getContext("2d", { willReadFrequently: true });

const xeroxCanvas = document.createElement("canvas");
const xeroxCtx = xeroxCanvas.getContext("2d", { willReadFrequently: true });

let cachedSrcImageData = null;
let cachedXeroxImageData = null;
let previewWidth = 800;
let previewHeight = 800;

// Dirty flags for minimal-work rAF rendering
let dirtySource = false;
let dirtyXerox = false;
let dirtyCompose = false;
let rafId = 0;

/* ==========================================================================
   DOM REFERENCES
   ========================================================================== */

const els = {
  globalDropCurtain: document.getElementById("global-drop-curtain"),
  fileInput: document.getElementById("file-upload-input"),
  heroBand: document.getElementById("hero-band"),
  uploadSection: document.getElementById("upload-section"),
  dropzoneTarget: document.getElementById("dropzone-click-target"),
  btnSelectFile: document.getElementById("btn-select-file"),
  btnLoadSample: document.getElementById("btn-load-sample"),
  btnHeaderReplace: document.getElementById("btn-header-replace"),
  btnReplaceImage: document.getElementById("btn-replace-image"),

  studioWorkspace: document.getElementById("studio-workspace"),
  studioDeck: document.getElementById("studio-deck"),
  deckDimReadout: document.getElementById("deck-dim-readout"),
  deckStatePill: document.getElementById("deck-state-pill"),
  proofStageFrame: document.getElementById("proof-stage-frame"),
  previewCanvas: document.getElementById("preview-canvas"),
  peekBadge: document.getElementById("peek-badge"),
  compareOverlay: document.getElementById("compare-overlay"),
  compareTagRight: document.getElementById("compare-tag-right"),
  compareDivider: document.getElementById("compare-divider"),
  stageInteractionHint: document.getElementById("stage-interaction-hint"),
  deckSeedReadout: document.getElementById("deck-seed-readout"),

  btnHoldCompare: document.getElementById("btn-hold-compare"),
  btnToggleSplit: document.getElementById("btn-toggle-split"),
  btnDeckReroll: document.getElementById("btn-deck-reroll"),

  metaFilename: document.getElementById("meta-filename"),
  metaDimensions: document.getElementById("meta-dimensions"),
  metaAspect: document.getElementById("meta-aspect"),
  metaFilesize: document.getElementById("meta-filesize"),

  // Dimensions & framing
  badgeOutputDims: document.getElementById("badge-output-dims"),
  dimModeSelector: document.getElementById("dim-mode-selector"),
  dimOriginalLabel: document.getElementById("dim-original-label"),
  framingPanel: document.getElementById("framing-controls-panel"),
  orientationHint: document.getElementById("orientation-hint"),
  cropAnchorGroup: document.getElementById("crop-anchor-group"),
  sliderZoom: document.getElementById("slider-zoom"),
  readoutZoom: document.getElementById("readout-zoom"),
  btnResetFraming: document.getElementById("btn-reset-framing"),

  // Xerox engine
  toggleXeroxEnabled: document.getElementById("toggle-xerox-enabled"),
  xeroxToggleLabel: document.getElementById("xerox-toggle-label"),
  xeroxControlsBody: document.getElementById("xerox-controls-body"),
  presetGroup: document.getElementById("xerox-preset-group"),
  presetDescription: document.getElementById("preset-description"),
  renderModeGroup: document.getElementById("render-mode-group"),
  sliderThreshold: document.getElementById("slider-threshold"),
  readoutThreshold: document.getElementById("readout-threshold"),
  sliderGrain: document.getElementById("slider-grain"),
  readoutGrain: document.getElementById("readout-grain"),
  sliderExposure: document.getElementById("slider-exposure"),
  readoutExposure: document.getElementById("readout-exposure"),
  sliderContrast: document.getElementById("slider-contrast"),
  readoutContrast: document.getElementById("readout-contrast"),
  paletteGroup: document.getElementById("palette-group"),
  toggleRollerStreak: document.getElementById("toggle-roller-streak"),
  toggleEdgeVignette: document.getElementById("toggle-edge-vignette"),
  btnRerollGrain: document.getElementById("btn-reroll-grain"),
  btnResetXerox: document.getElementById("btn-reset-xerox"),

  // Typography drawer
  toggleCoverText: document.getElementById("toggle-cover-text"),
  coverTextToggleLabel: document.getElementById("cover-text-toggle-label"),
  typographyDrawer: document.getElementById("typography-drawer"),
  inputCoverTitle: document.getElementById("input-cover-title"),
  inputCoverArtist: document.getElementById("input-cover-artist"),
  toggleCoverUppercase: document.getElementById("toggle-cover-uppercase"),
  btnAutoContrastStyle: document.getElementById("btn-auto-contrast-style"),
  coverFontGroup: document.getElementById("cover-font-group"),
  coverStyleGroup: document.getElementById("cover-style-group"),
  outlineWeightWrap: document.getElementById("outline-weight-group-wrap"),
  outlineWeightGroup: document.getElementById("outline-weight-group"),

  // Export
  exportFormatGroup: document.getElementById("export-format-group"),
  exportSummaryReadout: document.getElementById("export-summary-readout"),
  exportProgressWrap: document.getElementById("export-progress-wrap"),
  exportProgressText: document.getElementById("export-progress-text"),
  exportProgressPct: document.getElementById("export-progress-pct"),
  exportProgressBar: document.getElementById("export-progress-bar"),
  btnExportPrimary: document.getElementById("btn-export-primary"),
  btnExportLabel: document.getElementById("btn-export-label"),
  btnExportClean: document.getElementById("btn-export-clean"),

  footerYear: document.getElementById("footer-year"),
  toastContainer: document.getElementById("toast-container"),
};

const previewCtx = els.previewCanvas.getContext("2d");

/* ==========================================================================
   UTILITIES & TOASTS
   ========================================================================== */

function showToast(message, isError = false) {
  const toast = document.createElement("div");
  toast.className = isError ? "toast toast-error" : "toast";
  toast.textContent = message;
  els.toastContainer.appendChild(toast);

  window.setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(4px)";
    window.setTimeout(() => toast.remove(), 240);
  }, 3200);
}

function nextMacrotask() {
  return new Promise((resolve) => window.setTimeout(resolve, 0));
}

function getPreviewMaxEdge() {
  return window.innerWidth <= 640 ? 720 : 1000;
}

function isSupportedImageFile(file) {
  if (!file) return false;
  if (file.type && file.type.startsWith("image/")) return true;
  return /\.(png|jpe?g|webp|gif|bmp|avif|ico|svg)$/i.test(file.name || "");
}

/**
 * Cross-browser safe image decoding via URL.createObjectURL + HTMLImageElement.
 * Uses onload + optional img.decode() without failing on Safari/Firefox edge cases.
 */
function decodeImageUrl(objectUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    let settled = false;

    const succeed = () => {
      if (settled) return;
      settled = true;
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        reject(new Error("The image decoded with zero dimensions."));
      }
    };

    const fail = () => {
      if (settled) return;
      settled = true;
      reject(new Error("Could not decode image. Please try PNG, JPEG, WebP, GIF, BMP, or AVIF."));
    };

    img.onload = () => {
      if (typeof img.decode === "function") {
        img.decode().then(succeed, succeed);
      } else {
        succeed();
      }
    };
    img.onerror = fail;
    img.src = objectUrl;
  });
}

/**
 * Safe cross-browser Canvas-to-Blob conversion with dataURL fallback.
 */
function canvasToBlobSafe(canvas, mimeType, quality) {
  return new Promise((resolve, reject) => {
    const fallbackFromDataUrl = () => {
      try {
        const dataUrl = canvas.toDataURL(mimeType, quality);
        const commaIdx = dataUrl.indexOf(",");
        const binary = atob(dataUrl.slice(commaIdx + 1));
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        resolve(new Blob([bytes], { type: mimeType }));
      } catch (err) {
        reject(err);
      }
    };

    if (typeof canvas.toBlob === "function") {
      try {
        canvas.toBlob(
          (blob) => {
            if (blob) resolve(blob);
            else fallbackFromDataUrl();
          },
          mimeType,
          quality
        );
      } catch {
        fallbackFromDataUrl();
      }
    } else {
      fallbackFromDataUrl();
    }
  });
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  // Delay revoke slightly so Safari finishes initiating download
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/* ==========================================================================
   GEOMETRY & UI SYNCHRONIZATION
   ========================================================================== */

function getCurrentGeometry() {
  if (!state.source) return null;
  return computeExportGeometry({
    srcWidth: state.source.width,
    srcHeight: state.source.height,
    mode: state.dimMode,
    targetSize: 3000,
    cropAnchor: state.cropAnchor,
    zoom: state.zoom,
    panX: state.panX,
    panY: state.panY,
  });
}

function updateDimensionAndExportUI() {
  const geom = getCurrentGeometry();
  if (!geom || !state.source) return;

  const origLabel = `${state.source.width} × ${state.source.height} px`;
  const outLabel = `${geom.outWidth} × ${geom.outHeight}`;
  const fmtExt = state.exportFormat === "image/jpeg" ? "JPEG" : "PNG";

  els.dimOriginalLabel.textContent = `${origLabel.toUpperCase()} · ZERO CROP`;
  els.badgeOutputDims.textContent = `${outLabel} PX`;

  // Update deck header readout
  const modeTag = geom.mode === "square3000" ? "1:1 COVER" : "ORIGINAL";
  els.deckDimReadout.textContent = `${outLabel} PX · ${modeTag}`;

  // Show/hide 3000x3000 framing controls
  const isSquare = state.dimMode === "square3000";
  els.framingPanel.classList.toggle("hidden", !isSquare);

  // Highlight relevant crop anchors based on photo orientation + zoom
  const orientText =
    geom.orientation === "portrait"
      ? "PORTRAIT · VERTICAL FRAMING RECOMMENDED"
      : geom.orientation === "landscape"
        ? "LANDSCAPE · HORIZONTAL FRAMING RECOMMENDED"
        : "SQUARE · ZOOM TO PAN";
  els.orientationHint.textContent = orientText;

  els.cropAnchorGroup.querySelectorAll(".anchor-btn").forEach((btn) => {
    const anchor = btn.dataset.anchor;
    btn.classList.toggle("active", anchor === state.cropAnchor);
    const isRecommended = geom.recommendedAnchors.includes(anchor);
    const hasSlack =
      anchor === "center" ||
      ((anchor === "left" || anchor === "right") && geom.canPanX) ||
      ((anchor === "top" || anchor === "upper" || anchor === "bottom") && geom.canPanY);
    btn.classList.toggle("recommended", isRecommended && anchor !== "center");
    btn.classList.toggle("muted-axis", !hasSlack);
  });

  // Panning affordance on preview stage
  const canPan = isSquare && (geom.canPanX || geom.canPanY);
  els.proofStageFrame.classList.toggle("can-pan", canPan);

  if (canPan) {
    els.stageInteractionHint.textContent =
      "DRAG PREVIEW TO PAN 3000×3000 CROP · HOLD SPACE TO COMPARE ORIGINAL";
  } else if (isSquare) {
    els.stageInteractionHint.textContent =
      "INCREASE ZOOM ABOVE 1.00× TO PAN · HOLD SPACE TO COMPARE ORIGINAL";
  } else {
    els.stageInteractionHint.textContent =
      "ORIGINAL DIMENSIONS LOCKED (ZERO CROP) · HOLD SPACE TO COMPARE ORIGINAL";
  }

  // Export CTA dynamic label & summary
  els.btnExportLabel.textContent = `Export ${outLabel} ${fmtExt}`;
  const xeroxTag = state.xerox.enabled
    ? `XEROX (${state.xerox.mode.toUpperCase()} · T${state.xerox.threshold} · G${state.xerox.grain})`
    : "ORIGINAL TONES (XEROX OFF)";
  const textTag = state.typography.enabled ? " · + OLD ENGLISH TEXT" : "";
  els.exportSummaryReadout.textContent = `${outLabel} PX · ${fmtExt} · ${xeroxTag}${textTag}`;

  // Clean copy button visible whenever optional cover text is enabled
  els.btnExportClean.classList.toggle("hidden", !state.typography.enabled);
}

function updateXeroxControlsUI() {
  const x = state.xerox;
  els.toggleXeroxEnabled.checked = x.enabled;
  els.xeroxToggleLabel.textContent = x.enabled ? "ON" : "OFF";
  els.xeroxControlsBody.classList.toggle("is-disabled", !x.enabled);

  // Deck state pill
  if (!state.isExporting) {
    els.studioDeck.dataset.state = x.enabled ? "active" : "bypass";
    els.deckStatePill.textContent = x.enabled ? "XEROX ON" : "BYPASS";
  }
  if (els.compareTagRight) {
    els.compareTagRight.textContent = x.enabled ? "XEROX" : "OUTPUT";
  }

  // Preset buttons
  els.presetGroup.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.preset === x.preset);
  });
  const activePreset = XEROX_PRESETS[x.preset];
  els.presetDescription.textContent = activePreset
    ? activePreset.description
    : `Custom photocopy calibration (T ${x.threshold} · G ${x.grain} · Exp ${x.exposure >= 0 ? "+" : ""}${x.exposure.toFixed(2)} · Con ${x.contrast.toFixed(2)}×).`;

  // Render mode buttons
  els.renderModeGroup.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.renderMode === x.mode);
  });

  // Sliders & readouts
  els.sliderThreshold.value = String(x.threshold);
  els.readoutThreshold.textContent = `${x.threshold} / 255`;

  els.sliderGrain.value = String(x.grain);
  els.readoutGrain.textContent = String(x.grain);

  els.sliderExposure.value = String(x.exposure);
  els.readoutExposure.textContent = `${x.exposure >= 0 ? "+" : ""}${x.exposure.toFixed(2)}`;

  els.sliderContrast.value = String(x.contrast);
  els.readoutContrast.textContent = `${x.contrast.toFixed(2)}×`;

  // Palettes
  els.paletteGroup.querySelectorAll(".palette-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.palette === x.palette);
  });

  // Artifacts & Seed
  els.toggleRollerStreak.checked = x.rollerStreak;
  els.toggleEdgeVignette.checked = x.edgeVignette;
  els.deckSeedReadout.textContent = `SEED #${x.seed}`;

  updateDimensionAndExportUI();
}

function updateTypographyUI() {
  const t = state.typography;
  els.toggleCoverText.checked = t.enabled;
  els.coverTextToggleLabel.textContent = t.enabled ? "ON" : "OFF";
  els.typographyDrawer.classList.toggle("hidden", !t.enabled);
  els.toggleCoverUppercase.checked = t.uppercase;

  els.coverFontGroup.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.font === t.font);
  });

  els.coverStyleGroup.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.textStyle === t.style);
  });

  const isSolid = t.style === "solid-white" || t.style === "solid-black";
  els.outlineWeightWrap.classList.toggle("is-dimmed", isSolid);

  els.outlineWeightGroup.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.outline === t.outlineWeight);
  });

  updateDimensionAndExportUI();
}

function updateCompareUI() {
  els.btnToggleSplit.setAttribute("aria-pressed", String(state.splitActive));
  els.btnToggleSplit.classList.toggle("active", state.splitActive);
  els.compareOverlay.classList.toggle("hidden", !state.splitActive || state.peekingOriginal);
  els.peekBadge.classList.toggle("hidden", !state.peekingOriginal);
  els.btnHoldCompare.classList.toggle("active", state.peekingOriginal);

  const pct = Math.round(state.splitRatio * 100);
  els.compareDivider.style.left = `${state.splitRatio * 100}%`;
  els.compareDivider.setAttribute("aria-valuenow", String(pct));
}

/* ==========================================================================
   FAST DEBOUNCED rAF PREVIEW PIPELINE
   ========================================================================== */

function scheduleRender({ source = false, xerox = false, compose = true } = {}) {
  if (source) dirtySource = true;
  if (source || xerox) dirtyXerox = true;
  if (source || xerox || compose) dirtyCompose = true;

  if (!rafId && state.source) {
    rafId = window.requestAnimationFrame(runPreviewRender);
  }
}

function runPreviewRender() {
  rafId = 0;
  if (!state.source) return;

  const geom = getCurrentGeometry();
  if (!geom) return;

  // Keep state pan cleanly clamped to current geometry bounds
  state.panX = geom.clampedPanX;
  state.panY = geom.clampedPanY;

  const dims = computePreviewDimensions(geom.outWidth, geom.outHeight, getPreviewMaxEdge());

  // 1. Re-sample cropped source frame only when framing/source changed
  if (dirtySource || dims.width !== previewWidth || dims.height !== previewHeight || !cachedSrcImageData) {
    previewWidth = dims.width;
    previewHeight = dims.height;

    srcFrameCanvas.width = previewWidth;
    srcFrameCanvas.height = previewHeight;
    xeroxCanvas.width = previewWidth;
    xeroxCanvas.height = previewHeight;
    els.previewCanvas.width = previewWidth;
    els.previewCanvas.height = previewHeight;

    srcFrameCtx.clearRect(0, 0, previewWidth, previewHeight);
    srcFrameCtx.imageSmoothingEnabled = true;
    srcFrameCtx.imageSmoothingQuality = "high";
    srcFrameCtx.drawImage(
      state.source.img,
      geom.sx,
      geom.sy,
      geom.sw,
      geom.sh,
      0,
      0,
      previewWidth,
      previewHeight
    );

    cachedSrcImageData = srcFrameCtx.getImageData(0, 0, previewWidth, previewHeight);
    dirtySource = false;
    dirtyXerox = true;
  }

  // 2. Run Xerox pixel DSP only when source frame or Xerox parameters changed
  if (dirtyXerox || !cachedXeroxImageData) {
    const outData = new ImageData(
      new Uint8ClampedArray(cachedSrcImageData.data),
      previewWidth,
      previewHeight
    );
    if (state.xerox.enabled) {
      processXeroxImageData(outData.data, previewWidth, previewHeight, state.xerox);
    }
    xeroxCtx.putImageData(outData, 0, 0);
    cachedXeroxImageData = outData;
    dirtyXerox = false;
    dirtyCompose = true;
  }

  // 3. Composite final preview (with optional Old English text, peek, or split wipe)
  if (dirtyCompose) {
    previewCtx.clearRect(0, 0, previewWidth, previewHeight);

    if (state.peekingOriginal) {
      previewCtx.drawImage(srcFrameCanvas, 0, 0);
    } else if (state.splitActive) {
      // Right side: Xeroxed (+ optional typography)
      previewCtx.drawImage(xeroxCanvas, 0, 0);
      if (state.typography.enabled) {
        renderCoverTypography(previewCtx, previewWidth, previewHeight, state.typography);
      }

      // Left side: Clean framed original source
      const splitPx = Math.round(previewWidth * state.splitRatio);
      if (splitPx > 0) {
        previewCtx.save();
        previewCtx.beginPath();
        previewCtx.rect(0, 0, splitPx, previewHeight);
        previewCtx.clip();
        previewCtx.drawImage(srcFrameCanvas, 0, 0);
        previewCtx.restore();
      }
    } else {
      previewCtx.drawImage(xeroxCanvas, 0, 0);
      if (state.typography.enabled) {
        renderCoverTypography(previewCtx, previewWidth, previewHeight, state.typography);
      }
    }

    dirtyCompose = false;
  }
}

/* ==========================================================================
   IMAGE LOADING (FILE PICKER, DRAG & DROP, CLIPBOARD PASTE, SAMPLE)
   ========================================================================== */

async function loadImageFile(file, overrideName = null) {
  if (!isSupportedImageFile(file)) {
    showToast("Unsupported file. Please choose PNG, JPEG, WebP, GIF, BMP, or AVIF.", true);
    return;
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await decodeImageUrl(objectUrl);

    // Revoke previous object URL safely
    if (state.source && state.source.objectUrl) {
      URL.revokeObjectURL(state.source.objectUrl);
    }

    const name = overrideName || file.name || "pasted-image.png";
    state.source = {
      img,
      name,
      sizeBytes: file.size || 0,
      width: img.naturalWidth,
      height: img.naturalHeight,
      objectUrl,
    };

    // Reset framing for newly loaded photograph
    state.cropAnchor = "center";
    state.zoom = 1.0;
    state.panX = 0;
    state.panY = 0;
    els.sliderZoom.value = "1";
    els.readoutZoom.textContent = "1.00×";

    // Update source metadata strip
    els.metaFilename.textContent = name;
    els.metaFilename.title = name;
    els.metaDimensions.textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
    els.metaAspect.textContent = formatAspectRatio(img.naturalWidth, img.naturalHeight);
    els.metaFilesize.textContent = formatFileSize(file.size);

    // Reveal active studio workbench
    els.uploadSection.classList.add("hidden");
    els.studioWorkspace.classList.remove("hidden");
    els.btnHeaderReplace.classList.remove("hidden");
    els.heroBand.classList.add("compact");

    cachedSrcImageData = null;
    cachedXeroxImageData = null;

    updateXeroxControlsUI();
    updateTypographyUI();
    updateCompareUI();
    scheduleRender({ source: true, xerox: true, compose: true });

    showToast(`Loaded ${name} (${img.naturalWidth} × ${img.naturalHeight} px)`);
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    showToast(err.message || "Could not decode image.", true);
  }
}

/* ==========================================================================
   NON-BLOCKING CHUNKED FULL-RESOLUTION EXPORT PIPELINE
   ========================================================================== */

async function runFullResolutionExport({ cleanCopy = false } = {}) {
  if (!state.source || state.isExporting) return;

  const geom = getCurrentGeometry();
  if (!geom) return;

  const outW = geom.outWidth;
  const outH = geom.outHeight;
  const mimeType = state.exportFormat;
  const quality = mimeType === "image/jpeg" ? 0.95 : undefined;
  const fmtLabel = mimeType === "image/jpeg" ? "JPEG" : "PNG";
  const includeText = !cleanCopy && state.typography.enabled;

  state.isExporting = true;
  els.btnExportPrimary.disabled = true;
  els.btnExportClean.disabled = true;
  els.deckStatePill.textContent = "EXPORTING";
  els.exportProgressWrap.classList.remove("hidden");
  setExportProgress(4, `Preparing ${outW} × ${outH} canvas...`);

  const exportCanvas = document.createElement("canvas");
  exportCanvas.width = outW;
  exportCanvas.height = outH;
  const exportCtx = exportCanvas.getContext("2d", { willReadFrequently: true });

  try {
    await nextMacrotask();

    // Fill solid background when exporting JPEG so transparent PNGs flatten cleanly
    if (mimeType === "image/jpeg") {
      exportCtx.fillStyle = "#ffffff";
      exportCtx.fillRect(0, 0, outW, outH);
    }

    exportCtx.imageSmoothingEnabled = true;
    exportCtx.imageSmoothingQuality = "high";
    exportCtx.drawImage(
      state.source.img,
      geom.sx,
      geom.sy,
      geom.sw,
      geom.sh,
      0,
      0,
      outW,
      outH
    );

    if (state.xerox.enabled) {
      setExportProgress(12, `Applying Xerox DSP (${outW} × ${outH})...`);
      await nextMacrotask();

      const imgData = exportCtx.getImageData(0, 0, outW, outH);
      const chunkRows = 256;

      for (let y = 0; y < outH; y += chunkRows) {
        const yEnd = Math.min(outH, y + chunkRows);
        processXeroxRows(imgData.data, outW, outH, y, yEnd, state.xerox);
        const pct = 12 + Math.round((yEnd / outH) * 74);
        setExportProgress(pct, `Processing toner rows ${yEnd} / ${outH}...`);
        await nextMacrotask();
      }

      exportCtx.putImageData(imgData, 0, 0);
    } else {
      setExportProgress(82, "Framing full-resolution master...");
      await nextMacrotask();
    }

    if (includeText) {
      setExportProgress(88, "Pressing Old English cover typography...");
      await ensureCoverFontsLoaded();
      renderCoverTypography(exportCtx, outW, outH, state.typography);
      await nextMacrotask();
    }

    setExportProgress(94, `Encoding ${fmtLabel} master...`);
    await nextMacrotask();

    const blob = await canvasToBlobSafe(exportCanvas, mimeType, quality);
    const filename = buildExportFilename(state.source.name, outW, outH, {
      xeroxEnabled: state.xerox.enabled,
      cleanCopy,
      mimeType,
    });

    setExportProgress(100, `Saved ${filename}`);
    triggerBlobDownload(blob, filename);

    showToast(`Exported ${outW} × ${outH} ${fmtLabel} (${formatFileSize(blob.size)})`);
  } catch (err) {
    console.error("Xerox Press export error:", err);
    showToast(err.message || "Export failed. Try JPEG or smaller dimensions if browser memory is low.", true);
  } finally {
    // Release large full-res backing store promptly (important on iOS Safari)
    exportCanvas.width = 1;
    exportCanvas.height = 1;

    state.isExporting = false;
    els.btnExportPrimary.disabled = false;
    els.btnExportClean.disabled = false;
    updateXeroxControlsUI();

    window.setTimeout(() => {
      if (!state.isExporting) {
        els.exportProgressWrap.classList.add("hidden");
        setExportProgress(0, "Pressing full-resolution master...");
      }
    }, 1400);
  }
}

function setExportProgress(pct, label) {
  const clamped = clamp(Math.round(pct), 0, 100);
  els.exportProgressPct.textContent = `${clamped}%`;
  els.exportProgressBar.style.width = `${clamped}%`;
  if (label) {
    els.exportProgressText.textContent = label;
  }
}

/* ==========================================================================
   EVENT BINDINGS
   ========================================================================== */

function bindUploadEvents() {
  const openFilePicker = () => {
    els.fileInput.value = "";
    els.fileInput.click();
  };

  els.btnSelectFile.addEventListener("click", (e) => {
    e.stopPropagation();
    openFilePicker();
  });

  els.dropzoneTarget.addEventListener("click", (e) => {
    if (e.target.closest("button")) return;
    openFilePicker();
  });

  els.dropzoneTarget.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openFilePicker();
    }
  });

  els.btnHeaderReplace.addEventListener("click", openFilePicker);
  els.btnReplaceImage.addEventListener("click", openFilePicker);

  els.fileInput.addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) {
      loadImageFile(file);
    }
  });

  els.btnLoadSample.addEventListener("click", async (e) => {
    e.stopPropagation();
    els.btnLoadSample.disabled = true;
    els.btnLoadSample.textContent = "Generating Sample...";
    try {
      const blob = await generateSamplePhotoBlob();
      const sampleFile = new File([blob], "saint-gordon-studio-sample.jpg", {
        type: "image/jpeg",
      });
      await loadImageFile(sampleFile, "saint-gordon-studio-sample.jpg");
    } catch {
      // Fallback if File constructor is unavailable in very old engines
      const blob = await generateSamplePhotoBlob();
      await loadImageFile(blob, "saint-gordon-studio-sample.jpg");
    } finally {
      els.btnLoadSample.disabled = false;
      els.btnLoadSample.textContent = "Load Studio Sample";
    }
  });

  // Global & dropzone drag-and-drop
  let dragDepth = 0;

  const hasFileDrag = (e) => {
    const dt = e.dataTransfer;
    if (!dt) return false;
    if (dt.types && Array.from(dt.types).includes("Files")) return true;
    return Boolean(dt.files && dt.files.length > 0);
  };

  window.addEventListener("dragenter", (e) => {
    if (!hasFileDrag(e)) return;
    e.preventDefault();
    dragDepth++;
    if (state.source) {
      els.globalDropCurtain.classList.remove("hidden");
    } else {
      els.uploadSection.classList.add("drag-over");
    }
  });

  window.addEventListener("dragover", (e) => {
    if (!hasFileDrag(e)) return;
    e.preventDefault();
    if (e.dataTransfer) {
      e.dataTransfer.dropEffect = "copy";
    }
  });

  window.addEventListener("dragleave", (e) => {
    if (!hasFileDrag(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      els.globalDropCurtain.classList.add("hidden");
      els.uploadSection.classList.remove("drag-over");
    }
  });

  window.addEventListener("drop", (e) => {
    if (!hasFileDrag(e)) return;
    e.preventDefault();
    dragDepth = 0;
    els.globalDropCurtain.classList.add("hidden");
    els.uploadSection.classList.remove("drag-over");

    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) {
      loadImageFile(file);
    }
  });

  // Global clipboard paste (Cmd+V / Ctrl+V)
  window.addEventListener("paste", (e) => {
    const dt = e.clipboardData;
    if (!dt) return;

    let imageFile = null;
    if (dt.items) {
      for (const item of dt.items) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          imageFile = item.getAsFile();
          break;
        }
      }
    }
    if (!imageFile && dt.files && dt.files.length > 0) {
      for (const f of dt.files) {
        if (isSupportedImageFile(f)) {
          imageFile = f;
          break;
        }
      }
    }

    if (imageFile) {
      e.preventDefault();
      const ext = (imageFile.type && imageFile.type.split("/")[1]) || "png";
      const safeName = imageFile.name && imageFile.name !== "image.png"
        ? imageFile.name
        : `clipboard-paste.${ext.replace("jpeg", "jpg")}`;
      loadImageFile(imageFile, safeName);
    }
  });
}

function bindDimensionAndFramingEvents() {
  els.dimModeSelector.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-dim-mode]");
    if (!btn) return;
    const mode = btn.dataset.dimMode;
    if (mode === state.dimMode) return;

    state.dimMode = mode;
    els.dimModeSelector.querySelectorAll("[data-dim-mode]").forEach((el) => {
      const active = el.dataset.dimMode === mode;
      el.classList.toggle("active", active);
      el.setAttribute("aria-checked", String(active));
    });

    updateDimensionAndExportUI();
    scheduleRender({ source: true });
  });

  els.cropAnchorGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-anchor]");
    if (!btn) return;
    state.cropAnchor = btn.dataset.anchor;
    state.panX = 0;
    state.panY = 0;
    updateDimensionAndExportUI();
    scheduleRender({ source: true });
  });

  els.sliderZoom.addEventListener("input", () => {
    state.zoom = clamp(parseFloat(els.sliderZoom.value) || 1.0, 1.0, 2.5);
    els.readoutZoom.textContent = `${state.zoom.toFixed(2)}×`;
    updateDimensionAndExportUI();
    scheduleRender({ source: true });
  });

  els.btnResetFraming.addEventListener("click", () => {
    state.cropAnchor = "center";
    state.zoom = 1.0;
    state.panX = 0;
    state.panY = 0;
    els.sliderZoom.value = "1";
    els.readoutZoom.textContent = "1.00×";
    updateDimensionAndExportUI();
    scheduleRender({ source: true });
  });

  // Interactive Click-and-Drag Pan directly on preview canvas in 3000x3000 mode
  let panning = false;
  let panPointerId = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragStartPanX = 0;
  let dragStartPanY = 0;

  els.proofStageFrame.addEventListener("pointerdown", (e) => {
    if (e.target.closest("#compare-divider")) return;
    if (state.dimMode !== "square3000") return;
    const geom = getCurrentGeometry();
    if (!geom || (!geom.canPanX && !geom.canPanY)) return;

    panning = true;
    panPointerId = e.pointerId;
    dragStartX = e.clientX;
    dragStartY = e.clientY;
    dragStartPanX = state.panX;
    dragStartPanY = state.panY;
    els.proofStageFrame.classList.add("is-panning");

    try {
      els.proofStageFrame.setPointerCapture(e.pointerId);
    } catch {
      // Ignore on browsers that decline capture
    }
    e.preventDefault();
  });

  els.proofStageFrame.addEventListener("pointermove", (e) => {
    if (!panning || e.pointerId !== panPointerId) return;
    const rect = els.previewCanvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const dx = e.clientX - dragStartX;
    const dy = e.clientY - dragStartY;

    state.panX = dragStartPanX - dx / rect.width;
    state.panY = dragStartPanY - dy / rect.height;

    scheduleRender({ source: true });
  });

  const endPan = (e) => {
    if (!panning || (panPointerId !== null && e.pointerId !== panPointerId)) return;
    panning = false;
    panPointerId = null;
    els.proofStageFrame.classList.remove("is-panning");
  };

  els.proofStageFrame.addEventListener("pointerup", endPan);
  els.proofStageFrame.addEventListener("pointercancel", endPan);
}

function bindXeroxControlsEvents() {
  els.toggleXeroxEnabled.addEventListener("change", () => {
    state.xerox.enabled = els.toggleXeroxEnabled.checked;
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  });

  els.presetGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-preset]");
    if (!btn) return;
    const preset = XEROX_PRESETS[btn.dataset.preset];
    if (!preset) return;

    state.xerox.enabled = true;
    state.xerox.preset = preset.id;
    state.xerox.threshold = preset.threshold;
    state.xerox.grain = preset.grain;
    state.xerox.exposure = preset.exposure;
    state.xerox.contrast = preset.contrast;

    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  });

  els.renderModeGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-render-mode]");
    if (!btn) return;
    state.xerox.mode = btn.dataset.renderMode;
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  });

  els.sliderThreshold.addEventListener("input", () => {
    state.xerox.threshold = parseInt(els.sliderThreshold.value, 10);
    state.xerox.preset = "custom";
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  });

  els.sliderGrain.addEventListener("input", () => {
    state.xerox.grain = parseInt(els.sliderGrain.value, 10);
    state.xerox.preset = "custom";
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  });

  els.sliderExposure.addEventListener("input", () => {
    state.xerox.exposure = parseFloat(els.sliderExposure.value);
    state.xerox.preset = "custom";
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  });

  els.sliderContrast.addEventListener("input", () => {
    state.xerox.contrast = parseFloat(els.sliderContrast.value);
    state.xerox.preset = "custom";
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  });

  els.paletteGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-palette]");
    if (!btn) return;
    state.xerox.palette = btn.dataset.palette;
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  });

  els.toggleRollerStreak.addEventListener("change", () => {
    state.xerox.rollerStreak = els.toggleRollerStreak.checked;
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  });

  els.toggleEdgeVignette.addEventListener("change", () => {
    state.xerox.edgeVignette = els.toggleEdgeVignette.checked;
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  });

  const rerollGrain = () => {
    // Generate a fresh non-repeating integer seed
    let nextSeed = Math.floor(Math.random() * 899999) + 100000;
    if (nextSeed === state.xerox.seed) nextSeed += 1;
    state.xerox.seed = nextSeed;
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
  };

  els.btnRerollGrain.addEventListener("click", rerollGrain);
  els.btnDeckReroll.addEventListener("click", rerollGrain);

  els.btnResetXerox.addEventListener("click", () => {
    state.xerox = { ...DEFAULT_XEROX_OPTIONS };
    updateXeroxControlsUI();
    scheduleRender({ xerox: true });
    showToast("Reset Xerox engine to Standard (T 105 · G 60)");
  });
}

function bindCompareEvents() {
  const startPeek = (e) => {
    if (e) e.preventDefault();
    if (!state.source || state.peekingOriginal) return;
    state.peekingOriginal = true;
    updateCompareUI();
    scheduleRender({ compose: true });
  };

  const stopPeek = () => {
    if (!state.peekingOriginal) return;
    state.peekingOriginal = false;
    updateCompareUI();
    scheduleRender({ compose: true });
  };

  els.btnHoldCompare.addEventListener("pointerdown", startPeek);
  window.addEventListener("pointerup", stopPeek);
  window.addEventListener("pointercancel", stopPeek);
  els.btnHoldCompare.addEventListener("blur", stopPeek);

  els.btnToggleSplit.addEventListener("click", () => {
    state.splitActive = !state.splitActive;
    updateCompareUI();
    scheduleRender({ compose: true });
  });

  // Drag vertical split wipe divider
  let wiping = false;
  let wipePointerId = null;

  const updateSplitFromClientX = (clientX) => {
    const rect = els.previewCanvas.getBoundingClientRect();
    if (rect.width <= 0) return;
    state.splitRatio = clamp((clientX - rect.left) / rect.width, 0.02, 0.98);
    updateCompareUI();
    scheduleRender({ compose: true });
  };

  els.compareDivider.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    e.preventDefault();
    wiping = true;
    wipePointerId = e.pointerId;
    try {
      els.compareDivider.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    updateSplitFromClientX(e.clientX);
  });

  els.compareDivider.addEventListener("pointermove", (e) => {
    if (!wiping || e.pointerId !== wipePointerId) return;
    updateSplitFromClientX(e.clientX);
  });

  const endWipe = (e) => {
    if (!wiping || (wipePointerId !== null && e.pointerId !== wipePointerId)) return;
    wiping = false;
    wipePointerId = null;
  };

  els.compareDivider.addEventListener("pointerup", endWipe);
  els.compareDivider.addEventListener("pointercancel", endWipe);

  els.compareDivider.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      state.splitRatio = clamp(state.splitRatio - 0.03, 0.02, 0.98);
      updateCompareUI();
      scheduleRender({ compose: true });
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      state.splitRatio = clamp(state.splitRatio + 0.03, 0.02, 0.98);
      updateCompareUI();
      scheduleRender({ compose: true });
    } else if (e.key === "Home") {
      e.preventDefault();
      state.splitRatio = 0.05;
      updateCompareUI();
      scheduleRender({ compose: true });
    } else if (e.key === "End") {
      e.preventDefault();
      state.splitRatio = 0.95;
      updateCompareUI();
      scheduleRender({ compose: true });
    }
  });

  // Keyboard shortcuts (ignored while typing inside inputs/textareas)
  const isTypingField = (el) => {
    if (!el) return false;
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
  };

  window.addEventListener("keydown", (e) => {
    if (!state.source || isTypingField(document.activeElement)) return;

    if (e.code === "Space") {
      e.preventDefault();
      if (!e.repeat) startPeek();
    } else if (e.key === "c" || e.key === "C") {
      state.splitActive = !state.splitActive;
      updateCompareUI();
      scheduleRender({ compose: true });
    } else if (e.key === "r" || e.key === "R") {
      els.btnDeckReroll.click();
    } else if (e.key === "x" || e.key === "X") {
      state.xerox.enabled = !state.xerox.enabled;
      updateXeroxControlsUI();
      scheduleRender({ xerox: true });
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space" && state.peekingOriginal) {
      stopPeek();
    }
  });
}

function bindTypographyEvents() {
  els.toggleCoverText.addEventListener("change", async () => {
    state.typography.enabled = els.toggleCoverText.checked;
    updateTypographyUI();
    if (state.typography.enabled) {
      await ensureCoverFontsLoaded();
    }
    scheduleRender({ compose: true });
  });

  els.inputCoverTitle.addEventListener("input", () => {
    state.typography.title = els.inputCoverTitle.value;
    scheduleRender({ compose: true });
  });

  els.inputCoverArtist.addEventListener("input", () => {
    state.typography.artist = els.inputCoverArtist.value;
    scheduleRender({ compose: true });
  });

  els.toggleCoverUppercase.addEventListener("change", () => {
    state.typography.uppercase = els.toggleCoverUppercase.checked;
    scheduleRender({ compose: true });
  });

  els.coverFontGroup.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-font]");
    if (!btn) return;
    state.typography.font = btn.dataset.font;
    updateTypographyUI();
    await ensureCoverFontsLoaded();
    scheduleRender({ compose: true });
  });

  els.coverStyleGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-text-style]");
    if (!btn) return;
    state.typography.style = btn.dataset.textStyle;
    updateTypographyUI();
    scheduleRender({ compose: true });
  });

  els.outlineWeightGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-outline]");
    if (!btn) return;
    state.typography.outlineWeight = btn.dataset.outline;
    updateTypographyUI();
    scheduleRender({ compose: true });
  });

  els.btnAutoContrastStyle.addEventListener("click", () => {
    if (!cachedXeroxImageData) return;
    const { recommendedStyle } = measureBandLuma(
      cachedXeroxImageData.data,
      previewWidth,
      previewHeight
    );
    state.typography.style = recommendedStyle;
    updateTypographyUI();
    scheduleRender({ compose: true });
    showToast(
      recommendedStyle === "white-outline"
        ? "Auto-selected White + Black Outline for dark margins"
        : "Auto-selected Black + White Outline for light margins"
    );
  });
}

function bindExportEvents() {
  els.exportFormatGroup.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-format]");
    if (!btn) return;
    state.exportFormat = btn.dataset.format;
    els.exportFormatGroup.querySelectorAll("[data-format]").forEach((el) => {
      el.classList.toggle("active", el.dataset.format === state.exportFormat);
    });
    updateDimensionAndExportUI();
  });

  els.btnExportPrimary.addEventListener("click", () => {
    runFullResolutionExport({ cleanCopy: false });
  });

  els.btnExportClean.addEventListener("click", () => {
    runFullResolutionExport({ cleanCopy: true });
  });
}

/* ==========================================================================
   INITIALIZATION
   ========================================================================== */

function init() {
  if (els.footerYear) {
    els.footerYear.textContent = String(new Date().getFullYear());
  }

  bindUploadEvents();
  bindDimensionAndFramingEvents();
  bindXeroxControlsEvents();
  bindCompareEvents();
  bindTypographyEvents();
  bindExportEvents();

  updateXeroxControlsUI();
  updateTypographyUI();
  updateCompareUI();

  // Sync any browser-restored text values and pre-warm Old English webfonts
  if (els.inputCoverTitle) {
    state.typography.title = els.inputCoverTitle.value;
  }
  if (els.inputCoverArtist) {
    state.typography.artist = els.inputCoverArtist.value;
  }
  ensureCoverFontsLoaded().then(() => {
    if (state.source && state.typography.enabled) {
      scheduleRender({ compose: true });
    }
  });

  // Recompute preview resolution if viewport crosses mobile/desktop threshold
  let resizeTimer = 0;
  window.addEventListener("resize", () => {
    if (!state.source) return;
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      scheduleRender({ source: true });
    }, 180);
  });
}

init();
