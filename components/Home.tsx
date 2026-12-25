'use client';
import { motion, useReducedMotion } from 'framer-motion';
import type { Photo } from '@/lib/db';
import { Corners } from './Overlay';
import { Thumb } from './Gallery';

/** The product's one idea, acted out once: two frames drifting into coincidence. */
function Coincidence() {
  const still = useReducedMotion();
  const box = { x: 0, y: 0, width: 1, height: 1 };
  return (
    <div aria-hidden className="relative mx-auto h-[min(38vh,20rem)] w-[min(62vw,15rem)]">
      <Corners box={box} weight={2} className="text-paper" />
      <motion.div className="absolute inset-0" initial={still ? false : { x: -46, y: 58, scale: 0.72 }} animate={{ x: 0, y: 0, scale: 1 }} transition={{ delay: 0.5, duration: 2.2, ease: [0.65, 0, 0.2, 1] }}>
        <motion.div className="absolute inset-0" initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ delay: still ? 0 : 2.8 }}><Corners box={box} weight={3} className="text-imprint" /></motion.div>
      </motion.div>
      <motion.div className="absolute inset-0" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: still ? 0 : 2.8 }}>
        <Corners box={box} weight={4} className="text-lock" />
        <p className="absolute inset-x-0 top-1/2 -mt-3 text-center text-sm font-semibold text-lock">Perfect framing</p>
      </motion.div>
    </div>
  );
}

export function Home({ photos, onStart, onGallery, onOpen }: { photos: Photo[]; onStart: () => void; onGallery: () => void; onOpen: (p: Photo) => void }) {
  return (
    <main className="safe-top safe-bottom safe-x fixed inset-0 flex flex-col overflow-y-auto bg-ink">
      <p className="font-dot text-xl font-black tracking-tight">Magic Photos</p>
      <div className="grid min-h-0 flex-1 place-items-center py-6"><Coincidence /></div>
      <div className="mx-auto w-full max-w-md">
        <h1 className="text-[2.1rem] font-semibold leading-[1.08] tracking-tight">Your personal AI photography coach.</h1>
        <p className="mt-3 text-paper/65">Point your phone, press Magic, and follow the frame until it clicks into place.</p>
        <button onClick={onStart} className="pill mt-6 w-full bg-paper text-ink">Start shooting</button>
        {photos.length > 0 && (
          <section className="mt-6" aria-label="Recent photos">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold">Recent</h2>
              <button onClick={onGallery} className="min-h-11 text-sm text-paper/70">See all</button>
            </div>
            <div className="flex gap-2 overflow-x-auto">{photos.slice(0, 8).map((p) => <Thumb key={p.id} photo={p} onOpen={() => onOpen(p)} className="h-24 w-18 shrink-0 rounded-xl" />)}</div>
          </section>
        )}
      </div>
    </main>
  );
}
