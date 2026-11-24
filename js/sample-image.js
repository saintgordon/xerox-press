/**
 * Xerox Press — Procedural Editorial Sample Photo Generator
 * Creates a rich, high-contrast tonal portrait/still-life photograph (1600 x 2000)
 * entirely in-browser so users can immediately test Xerox presets, 3000x3000 framing,
 * and Original Dimensions export without uploading a file first.
 */

export async function generateSamplePhotoBlob() {
  const w = 1200;
  const h = 1500;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");

  // 1. Atmospheric overcast dusk sky & concrete studio backdrop gradient
  const bg = ctx.createLinearGradient(0, 0, w * 0.25, h);
  bg.addColorStop(0.0, "#dcdad5");
  bg.addColorStop(0.28, "#b7b4ad");
  bg.addColorStop(0.55, "#6b6965");
  bg.addColorStop(0.82, "#2f2e2c");
  bg.addColorStop(1.0, "#121211");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2. Soft tungsten streetlamp halo in upper-left quadrant
  const lamp = ctx.createRadialGradient(w * 0.24, h * 0.23, 8, w * 0.24, h * 0.23, w * 0.52);
  lamp.addColorStop(0.0, "rgba(255, 252, 244, 0.96)");
  lamp.addColorStop(0.18, "rgba(235, 232, 224, 0.62)");
  lamp.addColorStop(0.52, "rgba(165, 162, 155, 0.22)");
  lamp.addColorStop(1.0, "rgba(60, 60, 60, 0)");
  ctx.fillStyle = lamp;
  ctx.fillRect(0, 0, w, h);

  // 3. Brutalist architectural concrete columns & diagonal sunlight shaft
  ctx.save();
  ctx.fillStyle = "rgba(22, 22, 22, 0.58)";
  ctx.beginPath();
  ctx.moveTo(w * 0.66, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, h * 0.92);
  ctx.lineTo(w * 0.72, h * 0.78);
  ctx.closePath();
  ctx.fill();

  // Window mullions on right building facade
  ctx.fillStyle = "rgba(218, 216, 210, 0.34)";
  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 2; col++) {
      ctx.fillRect(w * 0.75 + col * 110, 120 + row * 170, 74, 118);
    }
  }

  // Diagonal volumetric light beam across midtones
  const beam = ctx.createLinearGradient(w * 0.1, h * 0.15, w * 0.85, h * 0.75);
  beam.addColorStop(0, "rgba(248, 246, 240, 0.34)");
  beam.addColorStop(0.55, "rgba(205, 202, 196, 0.16)");
  beam.addColorStop(1, "rgba(20, 20, 20, 0)");
  ctx.fillStyle = beam;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.08);
  ctx.lineTo(w * 0.55, 0);
  ctx.lineTo(w, h * 0.68);
  ctx.lineTo(w * 0.3, h * 0.92);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 4. Midground iron streetlight pole & overhead wires
  ctx.strokeStyle = "rgba(18, 18, 18, 0.82)";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(w * 0.13, h);
  ctx.lineTo(w * 0.15, h * 0.18);
  ctx.quadraticCurveTo(w * 0.16, h * 0.14, w * 0.25, h * 0.17);
  ctx.stroke();

  ctx.lineWidth = 2.5;
  ctx.strokeStyle = "rgba(20, 20, 20, 0.55)";
  ctx.beginPath();
  ctx.moveTo(0, h * 0.15);
  ctx.quadraticCurveTo(w * 0.45, h * 0.28, w, h * 0.11);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(0, h * 0.21);
  ctx.quadraticCurveTo(w * 0.52, h * 0.34, w, h * 0.19);
  ctx.stroke();

  // 5. Sculptural hooded portrait silhouette in center with directional rim lighting
  ctx.save();
  // Coat / shoulders
  const coatGrad = ctx.createLinearGradient(w * 0.24, h * 0.52, w * 0.78, h * 0.96);
  coatGrad.addColorStop(0, "#7f7d78");
  coatGrad.addColorStop(0.22, "#393836");
  coatGrad.addColorStop(0.55, "#191918");
  coatGrad.addColorStop(1, "#0b0b0b");
  ctx.fillStyle = coatGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.16, h);
  ctx.quadraticCurveTo(w * 0.21, h * 0.63, w * 0.36, h * 0.55);
  ctx.lineTo(w * 0.63, h * 0.55);
  ctx.quadraticCurveTo(w * 0.78, h * 0.63, w * 0.83, h);
  ctx.closePath();
  ctx.fill();

  // Sculpted head & collar with rim-lit face contour
  const headGrad = ctx.createRadialGradient(
    w * 0.43,
    h * 0.41,
    18,
    w * 0.51,
    h * 0.44,
    w * 0.21
  );
  headGrad.addColorStop(0.0, "#dad7d0");
  headGrad.addColorStop(0.35, "#8e8c87");
  headGrad.addColorStop(0.68, "#343331");
  headGrad.addColorStop(1.0, "#121211");
  ctx.fillStyle = headGrad;
  ctx.beginPath();
  ctx.ellipse(w * 0.49, h * 0.43, w * 0.135, h * 0.138, -0.05, 0, Math.PI * 2);
  ctx.fill();

  // Soft dramatic coat fold highlights
  const foldGrad = ctx.createLinearGradient(w * 0.26, h * 0.58, w * 0.56, h * 0.94);
  foldGrad.addColorStop(0, "rgba(225, 222, 215, 0.34)");
  foldGrad.addColorStop(0.45, "rgba(130, 128, 122, 0.12)");
  foldGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = foldGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.36, h * 0.55);
  ctx.quadraticCurveTo(w * 0.26, h * 0.72, w * 0.32, h);
  ctx.lineTo(w * 0.48, h);
  ctx.quadraticCurveTo(w * 0.43, h * 0.74, w * 0.47, h * 0.56);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // 6. Subtle wet-asphalt reflection bands along bottom foreground
  const fog = ctx.createLinearGradient(0, h * 0.72, 0, h);
  fog.addColorStop(0, "rgba(180, 178, 174, 0)");
  fog.addColorStop(0.55, "rgba(120, 118, 114, 0.14)");
  fog.addColorStop(1, "rgba(16, 16, 16, 0.55)");
  ctx.fillStyle = fog;
  ctx.fillRect(0, h * 0.72, w, h * 0.28);

  // 7. Fine analog 35mm film grain over the photograph
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  let state = 0x51a7f321;
  for (let i = 0; i < d.length; i += 4) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    const g = (((state >>> 0) / 4294967296) - 0.5) * 18;
    d[i] = Math.max(0, Math.min(255, d[i] + g));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + g));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + g));
  }
  ctx.putImageData(imgData, 0, 0);

  return new Promise((resolve, reject) => {
    if (canvas.toBlob) {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Could not generate sample image blob."));
        },
        "image/jpeg",
        0.92
      );
    } else {
      try {
        const dataUrl = canvas.toDataURL("image/jpeg", 0.92);
        const parts = dataUrl.split(",");
        const bin = atob(parts[1]);
        const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        resolve(new Blob([arr], { type: "image/jpeg" }));
      } catch (err) {
        reject(err);
      }
    }
  });
}
