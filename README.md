# Xerox Press (`TOOL / 003`)

**Authentic Saint Gordon Photocopy Filter, 3000 × 3000 Album Cover Framer & Old English Release Press — 100% In-Browser.**

Live App: **https://firewallaby.github.io/xerox-press/**  
Part of the [Saint Gordon Collective](https://saintgordon.vercel.app)

---

## Features

- **100% Client-Side, Zero Dependencies** — Pure vanilla HTML, CSS, Canvas 2D, and ES Modules. No build step, no npm packages, no server uploads, and no tracking.
- **Universal Image Input** — Drag & drop anywhere in the window, select via file picker, paste directly from clipboard (`⌘V` / `Ctrl+V`), or load the built-in studio sample photograph. Supports `PNG`, `JPEG`, `WebP`, `GIF`, `BMP`, and `AVIF`.
- **Two Exact Export Dimension Modes**:
  - **Match Original Dimensions** — Preserves the exact pixel dimensions (`W × H px`) and aspect ratio of your input image with zero cropping.
  - **3000 × 3000 px (Album Cover)** — Distribution-ready 1:1 square master with `covermaker`-matched crop anchors (`Center`, `Upper` 30%, `Top`, `Bottom`, `Left`, `Right`), interactive zoom (`1.00×`–`2.50×`), and direct click-and-drag pan on the preview stage.
- **Authentic Saint Gordon Xerox DSP Engine** (`js/xerox-engine.js`):
  - Exact port of the `covermaker` photocopy algorithm: Rec.709 Luma (`0.2126R + 0.7152G + 0.0722B`), optional pre-exposure and contrast curve, midtone-gated toner grain subtraction (`0.196 < u < 0.941`, leaving deep blacks and pure whites crisp), and binary thresholding.
  - **Deterministic Seeded PRNG** with one-click **Re-Roll Grain** (`R`).
  - **Render Modes**: `1-Bit Xerox` (default), `Soft 2-Tone Gray` (3-level copy), and `Bayer Halftone` (4×4 ordered halftone).
  - **Palettes**: `Pure Monochrome` (`#000000` / `#FFFFFF`), `Relic Paper` (`#101010` / `#F2F2F2`), and `Inverted Negative` (`#FFFFFF` / `#000000`).
  - **Optional Copier Artifacts**: `Roller Streak` and `Paper Edge Vignette` (both OFF by default).
  - **Bypass Toggle (`X`)**: Disable the Xerox filter to use Xerox Press purely for 3000 × 3000 framing and Old English cover prep.
- **Live Interactive Proof Deck**:
  - Fast `requestAnimationFrame`-debounced preview with cached source & DSP layers.
  - **Before / After Split Compare Wipe (`C`)** — draggable vertical divider across the preview canvas.
  - **Hold to Compare Original (`Space`)** — instant zero-latency original peek.
- **Optional Old English Cover Typography Drawer**:
  - OFF by default; enable to press top release titles (`7.2%` margin) and bottom stacked artist lines (`5.2%` margin, `3.2%` gap) in **Engravers Old English** or **Unifraktur Maguntia**.
  - Includes all four matched `covermaker` styles (`White + Black Outline`, `Black + White Outline`, `Solid White`, `Solid Black`), `Thin` / `Normal` / `Thick` two-pass round-joined outlines, auto-contrast detection, and a one-click **Save Clean (No Text) Copy** button.
- **Non-Blocking Full-Resolution Export**:
  - Processes full-resolution pixels (`3000 × 3000` or exact `W × H`) in row chunks so the UI remains responsive across desktop and mobile browsers.
  - Exports **Lossless PNG** (default) or **High-Quality JPEG (95%)**.

---

## Xerox Presets

| Preset | Threshold | Toner Grain | Pre-Exposure | Pre-Contrast | Character |
| --- | :---: | :---: | :---: | :---: | --- |
| **Standard** *(Default)* | `105` | `60` | `0.00` | `1.00×` | Exact Saint Gordon `covermaker` photocopy balance |
| **Lighter** | `85` | `55` | `0.00` | `1.00×` | Open highlights and cleaner midtones |
| **Darker** | `128` | `65` | `0.00` | `1.00×` | Deeper shadows and heavier midtone grit |
| **Heavy Toner** | `148` | `95` | `-0.04` | `1.18×` | Over-inked copier drum texture and dense ink |
| **High-Key Zine** | `72` | `45` | `+0.06` | `1.12×` | Bleached high-key punk zine photocopy |

---

## Cross-Browser Architecture & Running Locally

Xerox Press avoids Chrome-only APIs (`OffscreenCanvas`, `createImageBitmap`) and decodes images via `URL.createObjectURL` + `HTMLImageElement` with `canvas.toBlob` / `toDataURL` fallback, ensuring compatibility across **Chrome, Safari, iOS Safari, Firefox, and Edge**.

### Serve Locally

```bash
python3 -m http.server 8080
# Open http://localhost:8080
```

### Run Automated Engine Tests

Requires Node.js 18+ (uses built-in `node:test`, zero dependencies):

```bash
node --test tests/xerox-engine.test.mjs
```

---

## License

MIT License — see [LICENSE](LICENSE). Font licenses are documented in `assets/fonts/`.
