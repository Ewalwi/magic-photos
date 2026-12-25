import type { Box } from './types';
import { boxAt, center } from './geometry';

/** One Euro filter: heavy smoothing when still, little lag when moving. */
class OneEuro {
  private x: number | null = null;
  private dx = 0;
  private t = 0;
  constructor(private minCutoff: number, private beta: number) {}
  next(v: number, t: number) {
    if (this.x === null) { this.x = v; this.t = t; return v; }
    const dt = Math.max((t - this.t) / 1000, 1 / 120);
    const alpha = (cut: number) => 1 / (1 + 1 / (2 * Math.PI * cut * dt));
    this.dx += alpha(1) * ((v - this.x) / dt - this.dx);
    this.x += alpha(this.minCutoff + this.beta * Math.abs(this.dx)) * (v - this.x);
    this.t = t;
    return this.x;
  }
}

export class BoxSmoother {
  private f = [new OneEuro(1.4, 6), new OneEuro(1.4, 6), new OneEuro(0.8, 2), new OneEuro(0.8, 2)];
  next(b: Box, t: number): Box {
    const c = center(b);
    const [x, y, w, h] = [c.x, c.y, b.width, b.height].map((v, i) => this.f[i].next(v, t));
    return boxAt(x, y, w, h);
  }
}
