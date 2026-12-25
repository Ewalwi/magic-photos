'use client';
import { motion } from 'framer-motion';
import type { Box } from '@/lib/types';
import { center } from '@/lib/geometry';

export const pct = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%` });

/** Four viewfinder corners. */
export function Corners({ box, className, weight = 2, testId }: { box: Box; className: string; weight?: number; testId?: string }) {
  return (
    <div data-testid={testId} className={`pointer-events-none absolute ${className}`} style={pct(box)}>
      {['left-0 top-0 rounded-tl-lg border-l border-t', 'right-0 top-0 rounded-tr-lg border-r border-t', 'left-0 bottom-0 rounded-bl-lg border-l border-b', 'right-0 bottom-0 rounded-br-lg border-r border-b'].map((c) => (
        <span key={c} className={`absolute h-[22%] max-h-7 w-[22%] max-w-7 border-current ${c}`} style={{ borderLeftWidth: c.includes('border-l') ? weight : 0, borderRightWidth: c.includes('border-r') ? weight : 0, borderTopWidth: c.includes('border-t') ? weight : 0, borderBottomWidth: c.includes('border-b') ? weight : 0 }} />
      ))}
    </div>
  );
}

/**
 * Rangefinder idea: the white frame is where the subject should be, the amber
 * one is where it is. Coaching ends when the two coincide.
 */
export function CoachOverlay({ target, subject, locked, hold }: { target: Box; subject: Box | null; locked: boolean; hold: number }) {
  const t = center(target);
  const s = subject && center(subject);
  return (
    <div className="pointer-events-none absolute inset-0 drop-shadow-[0_0_3px_rgb(0_0_0/0.6)]">
      {s && !locked && (
        <svg className="absolute inset-0 h-full w-full text-imprint">
          <line x1={`${s.x * 100}%`} y1={`${s.y * 100}%`} x2={`${t.x * 100}%`} y2={`${t.y * 100}%`} stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 6" />
          <circle cx={`${s.x * 100}%`} cy={`${s.y * 100}%`} r="4" fill="currentColor" />
          <circle cx={`${t.x * 100}%`} cy={`${t.y * 100}%`} r="7" fill="none" stroke="var(--color-paper)" strokeWidth="1.5" />
        </svg>
      )}
      <Corners testId="target-frame" box={target} weight={locked ? 4 : 2} className={locked ? 'text-lock' : 'text-paper'} />
      {subject && !locked && <Corners testId="subject-frame" box={subject} weight={3} className="text-imprint" />}
      {locked && (
        <motion.div initial={{ scale: 1.18, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 22 }} className="absolute rounded-lg border border-lock/70" style={pct(target)} />
      )}
      {!locked && hold > 0 && (
        <div className="absolute h-1 overflow-hidden rounded-full bg-paper/30" style={{ left: `${target.x * 100}%`, width: `${target.width * 100}%`, top: `calc(${(target.y + target.height) * 100}% + 8px)` }}>
          <div className="h-full bg-lock" style={{ width: `${hold * 100}%` }} />
        </div>
      )}
    </div>
  );
}

/** A light-meter needle for alignment. */
export function Meter({ score, locked }: { score: number; locked: boolean }) {
  return (
    <div role="meter" aria-label="Composition alignment" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(score * 100)} className="relative mx-auto h-5 w-44">
      <div className="absolute inset-x-0 top-1/2 flex -translate-y-1/2 justify-between">
        {Array.from({ length: 21 }, (_, i) => <span key={i} className={`w-px ${i % 5 ? 'h-2' : 'h-3.5'} ${i / 20 <= score ? (locked ? 'bg-lock' : 'bg-paper') : 'bg-paper/30'}`} />)}
      </div>
      <span className={`absolute top-0 h-5 w-[3px] -translate-x-1/2 rounded-full transition-[left] duration-150 ${locked ? 'bg-lock' : 'bg-imprint'}`} style={{ left: `${score * 100}%` }} />
    </div>
  );
}
