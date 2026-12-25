/** Non-destructive edits: the original is never touched; this renders from it. */
import { clamp } from './geometry';

export interface Edits {
  preset: string;
  exposure: number; contrast: number; saturation: number; temperature: number;
  grain: number; vignette: number; sharpness: number;
  dateStamp: boolean;
}

interface Tone { lift: number; shadow: [number, number, number]; highlight: [number, number, number]; mono?: boolean }
interface Preset { name: string; values: Partial<Edits>; tone: Tone }

const flat: Tone = { lift: 0, shadow: [0, 0, 0], highlight: [0, 0, 0] };

export const PRESETS: Preset[] = [
  { name: 'Original', values: {}, tone: flat },
  { name: 'Harbor 400', values: { contrast: 8, saturation: -10, temperature: -8, grain: 22 }, tone: { lift: 12, shadow: [-6, 4, 14], highlight: [6, 2, -4] } },
  { name: 'Paper Sun', values: { exposure: 8, contrast: -10, saturation: -6, temperature: 18, grain: 14 }, tone: { lift: 22, shadow: [10, 2, -2], highlight: [10, 6, -8] } },
  { name: 'Orchard', values: { contrast: 12, saturation: 14, temperature: 6, vignette: 18 }, tone: { lift: 4, shadow: [-4, 8, -2], highlight: [6, 4, -6] } },
  { name: 'Night Kiosk', values: { contrast: 18, saturation: 8, temperature: -18, grain: 32, vignette: 30 }, tone: { lift: 8, shadow: [-8, 2, 18], highlight: [16, 0, -6] } },
  { name: 'Salt Silver', values: { contrast: 22, grain: 34, vignette: 22, sharpness: 20 }, tone: { lift: 10, shadow: [0, 0, 0], highlight: [6, 3, -3], mono: true } },
];

export const DEFAULT_EDITS: Edits = { preset: 'Original', exposure: 0, contrast: 0, saturation: 0, temperature: 0, grain: 0, vignette: 0, sharpness: 0, dateStamp: false };

export const applyPreset = (name: string, keep: Edits): Edits => ({ ...DEFAULT_EDITS, dateStamp: keep.dateStamp, ...PRESETS.find((p) => p.name === name)?.values, preset: name });

/** Conservative, deterministic corrections estimated from image pixels on-device. */
export function autoAdjust(data: Uint8ClampedArray, w: number, h: number, dateStamp = false): Edits {
  const histogram = new Uint32Array(256);
  let red = 0, blue = 0, saturation = 0;
  const count = w * h;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const l = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    histogram[l]++;
    red += r; blue += b;
    const high = Math.max(r, g, b), low = Math.min(r, g, b);
    saturation += high ? (high - low) / high : 0;
  }
  const percentile = (p: number) => {
    const threshold = count * p;
    let total = 0;
    for (let i = 0; i < histogram.length; i++) {
      total += histogram[i];
      if (total >= threshold) return i;
    }
    return 255;
  };
  const median = percentile(0.5);
  const range = percentile(0.9) - percentile(0.1);
  const temperatureBias = (red - blue) / count;
  const exposure = clamp(Math.round(100 * Math.log2(112 / Math.max(median, 1))), -30, 30);
  const contrast = clamp(Math.round((155 - range) * 0.22), -12, 16);
  const color = clamp(Math.round((0.32 - saturation / count) * 45), -12, 12);
  const temperature = Math.abs(temperatureBias) > 28 ? clamp(Math.round(-temperatureBias * 0.18), -10, 10) : 0;
  return {
    ...DEFAULT_EDITS,
    exposure,
    contrast,
    saturation: color,
    temperature,
    dateStamp,
  };
}

export function processPixels(d: Uint8ClampedArray, w: number, h: number, e: Edits) {
  const tone = PRESETS.find((p) => p.name === e.preset)?.tone ?? flat;
  const gain = Math.pow(2, e.exposure / 100);
  const k = 1 + e.contrast / 100;
  const temp = e.temperature * 0.4;
  const lut = [0, 1, 2].map((ch) => {
    const t = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      let v = (i * gain - 128) * k + 128;
      v += ch === 0 ? temp : ch === 2 ? -temp : 0;
      const n = Math.min(1, Math.max(0, v / 255));
      v = tone.lift + v * (1 - tone.lift / 255);
      v += tone.shadow[ch] * (1 - n) * (1 - n) + tone.highlight[ch] * n * n;
      t[i] = v;
    }
    return t;
  });
  const sat = 1 + e.saturation / 100;
  const sharp = (e.sharpness / 100) * 1.2;
  const src = sharp > 0 ? new Uint8ClampedArray(d) : null;
  const vig = e.vignette / 100;
  const grain = (e.grain / 100) * 48;
  // Grain cells scale with resolution so preview and export look alike.
  const cell = Math.max(1, Math.round(Math.max(w, h) / 1100));
  const hw = w / 2, hh = h / 2;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      let r = d[i], g = d[i + 1], b = d[i + 2];
      if (src && x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        const up = i - w * 4, dn = i + w * 4;
        r += sharp * (r - (src[i - 4] + src[i + 4] + src[up] + src[dn]) / 4);
        g += sharp * (g - (src[i - 3] + src[i + 5] + src[up + 1] + src[dn + 1]) / 4);
        b += sharp * (b - (src[i - 2] + src[i + 6] + src[up + 2] + src[dn + 2]) / 4);
      }
      r = lut[0][r < 0 ? 0 : r > 255 ? 255 : r | 0];
      g = lut[1][g < 0 ? 0 : g > 255 ? 255 : g | 0];
      b = lut[2][b < 0 ? 0 : b > 255 ? 255 : b | 0];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (tone.mono) {
        r = l + tone.highlight[0] * (l / 255); g = l + tone.highlight[1] * (l / 255); b = l + tone.highlight[2] * (l / 255);
      } else if (sat !== 1) {
        r = l + (r - l) * sat; g = l + (g - l) * sat; b = l + (b - l) * sat;
      }
      if (vig) {
        const dist = ((x - hw) / hw) ** 2 + ((y - hh) / hh) ** 2;
        const f = 1 - vig * Math.max(0, dist - 0.35) * 0.55;
        r *= f; g *= f; b *= f;
      }
      if (grain) {
        let n = (Math.imul((x / cell) | 0, 374761393) + Math.imul((y / cell) | 0, 668265263)) | 0;
        n = Math.imul(n ^ (n >>> 13), 1274126177);
        const noise = (((n ^ (n >>> 16)) >>> 0) / 4294967295 - 0.5) * grain * (1 - Math.abs(l - 128) / 200);
        r += noise; g += noise; b += noise;
      }
      d[i] = r; d[i + 1] = g; d[i + 2] = b;
    }
  }
}

export async function render(source: ImageBitmap | HTMLImageElement, e: Edits, maxSide: number, takenAt: number, canvas = document.createElement('canvas')) {
  const k = Math.min(1, maxSide / Math.max(source.width, source.height));
  const w = Math.round(source.width * k), h = Math.round(source.height * k);
  if (e.dateStamp) await document.fonts.load('900 40px "Doto Variable"');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h);
  processPixels(img.data, w, h, e);
  ctx.putImageData(img, 0, 0);
  if (e.dateStamp) {
    const d = new Date(takenAt), size = Math.round(Math.min(w, h) * 0.055);
    ctx.font = `900 ${size}px "Doto Variable", monospace`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ffa033'; ctx.shadowColor = 'rgba(255,90,0,.8)'; ctx.shadowBlur = size * 0.25;
    ctx.fillText(`'${String(d.getFullYear()).slice(2)} ${d.getMonth() + 1} ${d.getDate()}`, w - size, h - size);
  }
  return canvas;
}
