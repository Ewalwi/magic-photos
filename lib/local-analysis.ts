/**
 * On-device fallback used when no AI key is configured or the network fails.
 * Real image analysis (edge/colour saliency + object detector), no language model.
 */
import type { Box, SceneAnalysis, Subject } from './types';
import { boxAt, center, clamp, clampBox, iou } from './geometry';
import type { Detection } from './detector';
import type { Advice } from './schema';

/** Rule of thirds: nearest vertical third, eye line slightly above centre. */
export function composeTarget(b: Box): Box {
  const c = center(b);
  const area = b.width * b.height;
  const scale = area < 0.06 ? 1.45 : area > 0.45 ? 0.8 : 1;
  const big = Math.sqrt(area) > 0.55;
  const tx = big || Math.abs(c.x - 0.5) < 0.05 ? 0.5 : c.x < 0.5 ? 0.36 : 0.64;
  const ty = b.height > 0.55 ? 0.53 : 0.45;
  return clampBox(boxAt(tx, ty, b.width * scale, b.height * scale));
}

export function salientBox(d: Uint8ClampedArray, w: number, h: number): Box {
  const G = 12, H = 16;
  const cells = new Float32Array(G * H), count = new Float32Array(G * H);
  let mr = 0, mg = 0, mb = 0;
  for (let i = 0; i < d.length; i += 4) { mr += d[i]; mg += d[i + 1]; mb += d[i + 2]; }
  const n = d.length / 4; mr /= n; mg /= n; mb /= n;
  const lum = (i: number) => (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4;
    const edge = Math.abs(lum(i + 4) - lum(i - 4)) + Math.abs(lum(i + w * 4) - lum(i - w * 4));
    const colour = Math.abs(d[i] - mr) + Math.abs(d[i + 1] - mg) + Math.abs(d[i + 2] - mb);
    const k = Math.floor((y * H) / h) * G + Math.floor((x * G) / w);
    const prior = 1 - 0.5 * Math.hypot(x / w - 0.5, y / h - 0.5);
    cells[k] += (edge * 0.6 + colour * 0.4) * prior; count[k]++;
  }
  for (let k = 0; k < cells.length; k++) cells[k] /= count[k] || 1;
  let peak = 0;
  for (let k = 1; k < cells.length; k++) if (cells[k] > cells[peak]) peak = k;
  const threshold = cells[peak] * 0.5;
  const seen = new Set([peak]), queue = [peak];
  let x0 = G, y0 = H, x1 = 0, y1 = 0;
  while (queue.length) {
    const k = queue.pop()!, x = k % G, y = Math.floor(k / G);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      const j = ny * G + nx;
      if (nx >= 0 && ny >= 0 && nx < G && ny < H && !seen.has(j) && cells[j] >= threshold) { seen.add(j); queue.push(j); }
    }
  }
  const b = { x: x0 / G, y: y0 / H, width: (x1 - x0 + 1) / G, height: (y1 - y0 + 1) / H };
  const c = center(b);
  return clampBox(boxAt(c.x, c.y, clamp(b.width, 0.16, 0.7), clamp(b.height, 0.12, 0.7)));
}

export function analyseOnDevice(data: Uint8ClampedArray, w: number, h: number, detections: Detection[]): SceneAnalysis {
  const make = (label: string, bbox: Box, confidence: number): Subject => {
    const target = composeTarget(bbox);
    const zoom = Math.sqrt((target.width * target.height) / (bbox.width * bbox.height));
    return {
      label, bbox, target_bbox: target, confidence, zoom_recommendation: clamp(zoom, 1, 2),
      composition: 'rule_of_thirds', photography_tip: 'Give your subject room to breathe on one side.',
    };
  };
  const subjects = detections
    .filter((d) => d.box.width * d.box.height > 0.01)
    .sort((a, b) => b.score * Math.sqrt(b.box.width * b.box.height) - a.score * Math.sqrt(a.box.width * a.box.height))
    .slice(0, 3)
    .map((d) => make(d.label[0].toUpperCase() + d.label.slice(1), clampBox(d.box), d.score));
  const salient = salientBox(data, w, h);
  if (!subjects.some((s) => iou(s.bbox, salient) > 0.35)) subjects.push(make('Point of interest', salient, 0.4));
  return { scene_description: 'Analysed on your phone: contrast, colour and shapes.', subjects, selected: 0, source: 'device' };
}

export function adviseOnDevice(d: Uint8ClampedArray, w: number, h: number): Advice {
  let sum = 0, dark = 0, bright = 0, lap = 0, lap2 = 0, rb = 0;
  const lum = new Float32Array(w * h);
  for (let i = 0, j = 0; j < lum.length; i += 4, j++) {
    const l = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
    lum[j] = l; sum += l; rb += d[i] - d[i + 2];
    if (l < 16) dark++; if (l > 244) bright++;
  }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const j = y * w + x;
    const v = 4 * lum[j] - lum[j - 1] - lum[j + 1] - lum[j - w] - lum[j + w];
    lap += v; lap2 += v * v;
  }
  const n = lum.length, mean = sum / n, m = (w - 2) * (h - 2);
  const sharpness = lap2 / m - (lap / m) ** 2;
  const tips: string[] = [];
  if (mean < 70) tips.push('The shot is dark. Turn slightly toward the light source.');
  else if (mean > 190) tips.push('The shot is very bright. Find softer light or lower exposure.');
  if (bright / n > 0.06) tips.push('Some highlights are blown out. Angle away from the brightest area.');
  if (dark / n > 0.25) tips.push('Deep shadows hide detail. Add light from the front.');
  if (sharpness < 60) tips.push('It looks soft. Brace your elbows and hold still as you shoot.');
  if (Math.abs(rb / n) > 35) tips.push(rb > 0 ? 'The light is very warm. Cool it in the editor if unwanted.' : 'The light is very cool. Warm it in the editor if unwanted.');
  if (!tips.length) tips.push('Exposure and sharpness look good. Try one closer composition too.');
  return { headline: tips.length === 1 && tips[0].startsWith('Exposure') ? 'A clean, well exposed frame.' : 'A few things to try next time.', tips: tips.slice(0, 3), source: 'device' };
}
