/**
 * Lightweight visual tracker: normalised cross-correlation template matching on a
 * small greyscale frame. Works for any subject (not just known object classes),
 * follows scale changes, and searches the whole frame again after losing it.
 */
import type { Box } from './types';
import { boxAt, center } from './geometry';

export interface Gray { data: Uint8Array; width: number; height: number }

const N = 22; // samples per template side

export function toGray(rgba: Uint8ClampedArray, width: number, height: number): Gray {
  const data = new Uint8Array(width * height);
  for (let i = 0, j = 0; j < data.length; i += 4, j++) data[j] = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
  return { data, width, height };
}

/** Zero-mean, unit-norm samples of a box given in pixels; null when off-frame or flat. */
function sample(g: Gray, cx: number, cy: number, w: number, h: number, out: Float32Array): number {
  let sum = 0, count = 0;
  for (let j = 0; j < N; j++) {
    const y = Math.round(cy - h / 2 + ((j + 0.5) * h) / N);
    for (let i = 0; i < N; i++) {
      const x = Math.round(cx - w / 2 + ((i + 0.5) * w) / N);
      const k = j * N + i;
      if (x < 0 || y < 0 || x >= g.width || y >= g.height) { out[k] = -1; continue; }
      const v = g.data[y * g.width + x];
      out[k] = v; sum += v; count++;
    }
  }
  if (count < N * N * 0.6) return 0;
  const mean = sum / count;
  let norm = 0;
  for (let k = 0; k < out.length; k++) {
    out[k] = out[k] < 0 ? 0 : out[k] - mean;
    norm += out[k] * out[k];
  }
  const std = Math.sqrt(norm / count);
  if (std < 4) return 0;
  const inv = 1 / Math.sqrt(norm);
  for (let k = 0; k < out.length; k++) out[k] *= inv;
  return std;
}

const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

export interface TrackResult { box: Box; score: number; lost: boolean }

export class Tracker {
  private original = new Float32Array(N * N);
  private adaptive = new Float32Array(N * N);
  private scratch = new Float32Array(N * N);
  private cx = 0; private cy = 0; private w = 0; private h = 0;
  private vx = 0; private vy = 0;
  private misses = 0;
  private frames = 0;
  lost = false;
  /** false when the region is too uniform to follow reliably */
  readonly usable: boolean;

  constructor(frame: Gray, box: Box) {
    const c = center(box);
    this.cx = c.x * frame.width; this.cy = c.y * frame.height;
    this.w = box.width * frame.width; this.h = box.height * frame.height;
    this.usable = sample(frame, this.cx, this.cy, this.w, this.h, this.original) > 6;
    this.adaptive.set(this.original);
  }

  private score(g: Gray, cx: number, cy: number, w: number, h: number) {
    if (!sample(g, cx, cy, w, h, this.scratch)) return -1;
    const a = dot(this.scratch, this.adaptive);
    const o = dot(this.scratch, this.original);
    return Math.max(a * 0.97, o);
  }

  private search(g: Gray, cx: number, cy: number, rx: number, ry: number, step: number, scales: number[], penalty: number) {
    let best = { score: -1, raw: -1, cx, cy, w: this.w, h: this.h };
    for (const s of scales) {
      const w = this.w * s, h = this.h * s;
      if (w < 8 || h < 8 || w > g.width * 1.1 || h > g.height * 1.1) continue;
      for (let dy = -ry; dy <= ry; dy += step) {
        for (let dx = -rx; dx <= rx; dx += step) {
          const raw = this.score(g, cx + dx, cy + dy, w, h);
          // Mild preference for small motion and stable scale.
          const score = raw - penalty * (Math.hypot(dx / (rx || 1), dy / (ry || 1)) + Math.abs(s - 1) * 2);
          if (score > best.score) best = { score, raw, cx: cx + dx, cy: cy + dy, w, h };
        }
      }
    }
    return best;
  }

  private normalised(g: Gray): Box {
    return boxAt(this.cx / g.width, this.cy / g.height, this.w / g.width, this.h / g.height);
  }

  /** Search the whole frame with the original template. */
  reacquire(g: Gray): boolean {
    const step = Math.max(3, Math.round(Math.min(this.w, this.h) / 9));
    const coarse = this.search(g, g.width / 2, g.height / 2, g.width / 2, g.height / 2, step, [0.65, 0.8, 1, 1.25, 1.55], 0);
    if (coarse.raw < 0.3) return false;
    const keep = [this.w, this.h];
    this.w = coarse.w; this.h = coarse.h;
    const fine = this.search(g, coarse.cx, coarse.cy, step, step, 1, [0.9, 0.95, 1, 1.05, 1.1], 0);
    if (fine.raw < 0.62) { [this.w, this.h] = keep; return false; }
    Object.assign(this, { cx: fine.cx, cy: fine.cy, w: fine.w, h: fine.h, vx: 0, vy: 0, misses: 0, lost: false });
    this.adaptive.set(this.original);
    return true;
  }

  update(g: Gray): TrackResult {
    if (this.lost) {
      // Full search is heavier, so only every third frame.
      if (++this.frames % 3 === 0 && this.reacquire(g)) return { box: this.normalised(g), score: 0.7, lost: false };
      return { box: this.normalised(g), score: 0, lost: true };
    }
    const r = Math.round(Math.max(14, Math.min(32, Math.min(this.w, this.h) * 0.3)));
    const coarse = this.search(g, this.cx + this.vx, this.cy + this.vy, r, r, 3, [0.95, 1, 1.05], 0.02);
    const keep = [this.w, this.h];
    this.w = coarse.w; this.h = coarse.h;
    const best = this.search(g, coarse.cx, coarse.cy, 2, 2, 1, [0.98, 1, 1.02], 0.005);
    if (best.raw < 0.45) {
      [this.w, this.h] = keep;
      this.vx = this.vy = 0;
      if (++this.misses >= 5) this.lost = true;
      return { box: this.normalised(g), score: Math.max(0, best.raw), lost: this.lost };
    }
    this.misses = 0;
    this.vx = (best.cx - this.cx) * 0.5; this.vy = (best.cy - this.cy) * 0.5;
    this.cx = best.cx; this.cy = best.cy; this.w = best.w; this.h = best.h;
    if (best.raw > 0.8 && sample(g, this.cx, this.cy, this.w, this.h, this.scratch)) {
      let norm = 0;
      for (let k = 0; k < this.scratch.length; k++) {
        const v = this.adaptive[k] * 0.9 + this.scratch[k] * 0.1;
        this.adaptive[k] = v; norm += v * v;
      }
      const inv = 1 / Math.sqrt(norm);
      for (let k = 0; k < this.adaptive.length; k++) this.adaptive[k] *= inv;
    }
    return { box: this.normalised(g), score: best.raw, lost: false };
  }

  /** The view itself changed (digital zoom): move the box, keep the templates. */
  setBox(g: Gray, box: Box) {
    const c = center(box);
    this.cx = c.x * g.width; this.cy = c.y * g.height;
    this.w = box.width * g.width; this.h = box.height * g.height;
    this.vx = this.vy = 0;
  }

  /** Correct drift using an external detection (normalised). */
  nudge(g: Gray, box: Box, weight = 0.35) {
    const c = center(box);
    this.cx += (c.x * g.width - this.cx) * weight;
    this.cy += (c.y * g.height - this.cy) * weight;
    this.w += (box.width * g.width - this.w) * weight;
    this.h += (box.height * g.height - this.h) * weight;
  }
}
