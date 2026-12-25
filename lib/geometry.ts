import type { Box } from './types';

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const center = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
export const boxAt = (cx: number, cy: number, width: number, height: number): Box => ({ x: cx - width / 2, y: cy - height / 2, width, height });
export const mirror = (b: Box): Box => ({ ...b, x: 1 - b.x - b.width });

export function iou(a: Box, b: Box) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  const i = w * h;
  return i / (a.width * a.height + b.width * b.height - i);
}

export function clampBox(b: Box): Box {
  const width = clamp(b.width, 0.04, 1);
  const height = clamp(b.height, 0.04, 1);
  return { x: clamp(b.x, 0, 1 - width), y: clamp(b.y, 0, 1 - height), width, height };
}

/**
 * Makes the target reachable: a phone can move and zoom the subject but cannot
 * change its proportions, so keep the subject's aspect and only borrow the
 * target's centre and area.
 */
export function reachableTarget(subject: Box, target: Box): Box {
  let scale = Math.sqrt((target.width * target.height) / (subject.width * subject.height));
  scale = Math.min(scale, 0.92 / subject.width, 0.92 / subject.height);
  const c = center(target);
  return clampBox(boxAt(c.x, c.y, subject.width * scale, subject.height * scale));
}

/** Maps a normalised view box through a centred digital zoom change. */
export function rezoom(b: Box, from: number, to: number): Box {
  const k = to / from;
  return { x: 0.5 + (b.x - 0.5) * k, y: 0.5 + (b.y - 0.5) * k, width: b.width * k, height: b.height * k };
}
