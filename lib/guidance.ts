import type { Box } from './types';
import { center, clamp } from './geometry';

export type Move = 'left' | 'right' | 'up' | 'down' | 'closer' | 'back' | 'perfect' | 'lost';

export interface Guidance {
  move: Move;
  text: string;
  /** 0–1 composition alignment */
  score: number;
  aligned: boolean;
}

export const TOLERANCE = { position: 0.05, size: 0.13 };

const TEXT: Record<Move, [string, string]> = {
  left: ['Move slightly to the left', 'Move to the left'],
  right: ['Move slightly to the right', 'Move to the right'],
  up: ['Tilt your phone up a little', 'Tilt your phone upward'],
  down: ['Tilt your phone down a little', 'Move your phone down'],
  closer: ['Move a little closer', 'Move closer to your subject'],
  back: ['Step back a little', 'Step back'],
  perfect: ['Hold this position', 'Hold this position'],
  lost: ['Subject lost. Point back at it', 'Subject lost. Point back at it'],
};

export const say = (move: Move, big = false) => TEXT[move][big ? 1 : 0];

/**
 * Coordinates are *display* coordinates (already mirrored for the selfie camera).
 * Moving the phone one way slides the scene the other way on screen, so a subject
 * sitting left of its target needs the phone to move LEFT. This also holds for a
 * mirrored selfie preview.
 */
export function guide(subject: Box, target: Box, loosen = 1): Guidance {
  const s = center(subject);
  const t = center(target);
  const dx = t.x - s.x; // + : subject must travel right on screen
  const dy = t.y - s.y; // + : subject must travel down on screen
  const ratio = Math.sqrt((subject.width * subject.height) / (target.width * target.height));
  const sizeError = Math.abs(Math.log(ratio));

  const ex = Math.abs(dx) / (TOLERANCE.position * loosen);
  const ey = Math.abs(dy) / (TOLERANCE.position * loosen);
  const es = sizeError / (TOLERANCE.size * loosen);

  const score = clamp(1 - (Math.hypot(dx, dy) / 0.4) * 0.7 - (sizeError / 0.7) * 0.3, 0, 1);
  const aligned = ex <= 1 && ey <= 1 && es <= 1;
  if (aligned) return { move: 'perfect', text: say('perfect'), score: Math.max(score, 0.95), aligned };

  let move: Move;
  let big: boolean;
  // Grossly wrong distance comes first: it moves everything else.
  if (es > 3.5 || (es > 1 && ex <= 1 && ey <= 1)) {
    move = ratio < 1 ? 'closer' : 'back';
    big = sizeError > 0.35;
  } else if (ex >= ey) {
    // subject must travel right => phone moves left
    move = dx > 0 ? 'left' : 'right';
    big = Math.abs(dx) > 0.18;
  } else {
    // subject must travel down => phone aims up
    move = dy > 0 ? 'up' : 'down';
    big = Math.abs(dy) > 0.18;
  }
  return { move, text: say(move, big), score: Math.min(score, 0.94), aligned };
}

/** Keeps the instruction from flickering and decides when the composition is locked. */
export class Coach {
  private shown: Guidance | null = null;
  private shownAt = 0;
  private candidate: Move | null = null;
  private candidateAt = 0;
  private alignedSince: number | null = null;
  private brokenSince: number | null = null;
  private last: { x: number; y: number } | null = null;
  locked = false;

  update(subject: Box | null, target: Box, now: number): Guidance & { locked: boolean; hold: number } {
    if (!subject) {
      this.locked = false;
      this.alignedSince = null;
      this.last = null;
      this.shown = { move: 'lost', text: say('lost'), score: 0, aligned: false };
      this.shownAt = now;
      return { ...this.shown, locked: false, hold: 0 };
    }
    const c = center(subject);
    const speed = this.last ? Math.hypot(c.x - this.last.x, c.y - this.last.y) : 0;
    this.last = c;

    // Once aligned, tolerances widen (hysteresis) so hand tremor doesn't break it.
    const raw = guide(subject, target, this.alignedSince !== null || this.locked ? 1.45 : 1);

    if (raw.aligned && speed < 0.025) {
      this.brokenSince = null;
      this.alignedSince ??= now;
      if (now - this.alignedSince >= 800) this.locked = true;
    } else {
      this.brokenSince ??= now;
      if (!this.locked || now - this.brokenSince > 300) {
        this.locked = false;
        this.alignedSince = null;
      }
    }

    const next = this.locked ? { ...raw, move: 'perfect' as Move, text: say('perfect'), aligned: true } : raw;
    if (!this.shown || this.shown.move === 'lost' || next.move === this.shown.move || next.move === 'perfect') {
      if (!this.shown || next.move !== this.shown.move) this.shownAt = now;
      this.shown = next;
      this.candidate = null;
    } else {
      if (this.candidate !== next.move) { this.candidate = next.move; this.candidateAt = now; }
      if (now - this.candidateAt >= 300 && now - this.shownAt >= 700) {
        this.shown = next;
        this.shownAt = now;
        this.candidate = null;
      }
    }
    const hold = this.locked ? 1 : this.alignedSince === null ? 0 : clamp((now - this.alignedSince) / 800, 0, 1);
    return { ...this.shown, score: next.score, locked: this.locked, hold };
  }
}
