import { describe, expect, it } from 'vitest';
import { Coach, guide } from '../lib/guidance';
import { Tracker, type Gray } from '../lib/tracker';
import { center, mirror, reachableTarget, rezoom, boxAt } from '../lib/geometry';
import { analysisSchema, parseJson } from '../lib/schema';
import { analyseOnDevice } from '../lib/local-analysis';
import { autoAdjust } from '../lib/edit';
import type { Box } from '../lib/types';

// A tiny pinhole world: the camera has a position; the frame is what it sees.
const W = 180, H = 320;
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const noise = Array.from({ length: 64 * 64 }, rnd);
const tex = (u: number, v: number) => {
  const x = Math.floor(u) & 63, y = Math.floor(v) & 63, fx = u - Math.floor(u), fy = v - Math.floor(v);
  const at = (i: number, j: number) => noise[(j & 63) * 64 + (i & 63)];
  return (at(x, y) * (1 - fx) + at(x + 1, y) * fx) * (1 - fy) + (at(x, y + 1) * (1 - fx) + at(x + 1, y + 1) * fx) * fy;
};
/** camX/camY: camera position (right/down positive); zoom > 1 means closer. Object centred at world (0,0). */
function render(camX: number, camY: number, zoom = 1, visible = true): Gray {
  const data = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const wx = (x - W / 2) / zoom + camX, wy = (y - H / 2) / zoom + camY;
    const inside = visible && Math.abs(wx) < 25 && Math.abs(wy) < 35;
    data[y * W + x] = inside ? 255 * tex(wx / 6 + 30, wy / 6 + 30) : 60 + 80 * tex(wx / 14, wy / 14);
  }
  return { data, width: W, height: H };
}
const start: Box = boxAt(0.5, 0.5, 50 / W, 70 / H);

describe('guidance geometry', () => {
  const target = boxAt(0.5, 0.5, 0.3, 0.4);
  // Simulate the physical move and check the instruction reduces the error.
  const cases: [number, number, string][] = [[-45, 0, 'right'], [45, 0, 'left'], [0, 70, 'up'], [0, -70, 'down']];
  it.each(cases)('camera offset (%i,%i): subject tracked, instruction %s', (x, y) => {
    // camera offset from ideal by (x,y) -> the right instruction moves it back
    const t = new Tracker(render(0, 0), start);
    let box = start;
    for (let i = 1; i <= 8; i++) box = t.update(render((x * i) / 8, (y * i) / 8)).box;
    const g = guide(box, start);
    const expected = x < 0 ? 'right' : x > 0 ? 'left' : y > 0 ? 'up' : 'down';
    expect(g.move).toBe(expected);
  });
  it('subject left of target on screen means move left', () => {
    expect(guide(boxAt(0.25, 0.5, 0.3, 0.4), target).move).toBe('left');
    expect(guide(mirror(boxAt(0.25, 0.5, 0.3, 0.4)), target).move).toBe('right');
  });
  it('size errors', () => {
    expect(guide(boxAt(0.5, 0.5, 0.15, 0.2), target).move).toBe('closer');
    expect(guide(boxAt(0.5, 0.5, 0.45, 0.6), target).move).toBe('back');
  });
});

describe('tracker', () => {
  it('follows translation and scale', () => {
    const t = new Tracker(render(0, 0), start);
    let r = t.update(render(0, 0));
    for (let i = 1; i <= 20; i++) r = t.update(render(-i * 2.5, i * 1.5, 1 + i * 0.012));
    const z = 1.24;
    expect(r.lost).toBe(false);
    expect(Math.abs(center(r.box).x - (W / 2 + 50 * z) / W)).toBeLessThan(0.04);
    expect(Math.abs(center(r.box).y - (H / 2 - 30 * z) / H)).toBeLessThan(0.04);
    expect(Math.abs(r.box.width - (50 * z) / W)).toBeLessThan(0.04);
  });
  it('reports loss and recovers elsewhere', () => {
    const t = new Tracker(render(0, 0), start);
    let r = t.update(render(0, 0));
    for (let i = 0; i < 8; i++) r = t.update(render(0, 0, 1, false));
    expect(r.lost).toBe(true);
    for (let i = 0; i < 6; i++) r = t.update(render(50, -80));
    expect(r.lost).toBe(false);
    expect(Math.abs(center(r.box).x - (W / 2 - 50) / W)).toBeLessThan(0.04);
  });
  it('flags a featureless region', () => {
    expect(new Tracker({ data: new Uint8Array(W * H).fill(128), width: W, height: H }, start).usable).toBe(false);
  });
});

describe('coach', () => {
  const target = boxAt(0.5, 0.5, 0.3, 0.4);
  it('locks only after a stable hold and survives tremor', () => {
    const c = new Coach();
    expect(c.update(target, target, 0).locked).toBe(false);
    expect(c.update(target, target, 500).locked).toBe(false);
    expect(c.update(target, target, 850).locked).toBe(true);
    expect(c.update(boxAt(0.565, 0.5, 0.3, 0.4), target, 900).locked).toBe(true);
    c.update(boxAt(0.8, 0.5, 0.3, 0.4), target, 950);
    expect(c.update(boxAt(0.8, 0.5, 0.3, 0.4), target, 1400).locked).toBe(false);
  });
  it('does not flicker between instructions', () => {
    const c = new Coach();
    expect(c.update(boxAt(0.2, 0.5, 0.3, 0.4), target, 0).move).toBe('left');
    expect(c.update(boxAt(0.8, 0.5, 0.3, 0.4), target, 100).move).toBe('left');
    expect(c.update(boxAt(0.8, 0.5, 0.3, 0.4), target, 800).move).toBe('right');
  });
});

describe('helpers', () => {
  it('reachable target keeps subject proportions', () => {
    const s = boxAt(0.3, 0.3, 0.2, 0.5);
    const t = reachableTarget(s, boxAt(0.6, 0.5, 0.4, 0.4));
    expect(t.width / t.height).toBeCloseTo(0.4);
  });
  it('rezoom is reversible', () => {
    const b = boxAt(0.3, 0.7, 0.2, 0.1);
    expect(rezoom(rezoom(b, 1, 2), 2, 1).x).toBeCloseTo(b.x);
  });
  it('recommends a tighter local zoom for small subjects', () => {
    const pixels = new Uint8ClampedArray(100 * 100 * 4);
    const small = analyseOnDevice(pixels, 100, 100, [{ label: 'person', score: 0.9, box: boxAt(0.5, 0.5, 0.1, 0.1) }]);
    const large = analyseOnDevice(pixels, 100, 100, [{ label: 'person', score: 0.9, box: boxAt(0.5, 0.5, 0.8, 0.8) }]);
    expect(small.subjects.find((s) => s.label === 'Person')?.zoom_recommendation).toBeGreaterThan(1);
    expect(large.subjects.find((s) => s.label === 'Person')?.zoom_recommendation).toBe(1);
  });
  it('suggests a local exposure and white-balance correction', () => {
    const pixels = new Uint8ClampedArray(20 * 20 * 4);
    for (let i = 0; i < pixels.length; i += 4) {
      pixels[i] = 65; pixels[i + 1] = 50; pixels[i + 2] = 35; pixels[i + 3] = 255;
    }
    const edits = autoAdjust(pixels, 20, 20, true);
    expect(edits.exposure).toBeGreaterThan(0);
    expect(edits.temperature).toBeLessThan(0);
    expect(edits.dateStamp).toBe(true);
  });
  it('validates AI replies', () => {
    const b = { x: 0.1, y: 0.1, width: 0.2, height: 0.2 };
    const ok = analysisSchema.parse(parseJson('```json\n' + JSON.stringify({ selected: 9, subjects: [{ label: 'Cat', bbox: b, target_bbox: b }] }) + '\n```'));
    expect(ok.selected).toBe(0);
    expect(() => analysisSchema.parse({ subjects: [{ label: 'Cat', bbox: { x: 100, y: 1, width: 50, height: 5 }, target_bbox: b }] })).toThrow();
  });
});
