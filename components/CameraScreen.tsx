'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ChevronLeft, Images, Maximize2, Minus, RotateCcw, Search, SwitchCamera, WandSparkles, X, Zap, ZapOff } from 'lucide-react';
import { useCamera } from '@/lib/useCamera';
import { drawView } from '@/lib/view';
import { toGray, Tracker } from '@/lib/tracker';
import { BoxSmoother } from '@/lib/smoothing';
import { Coach, type Move } from '@/lib/guidance';
import { clampBox, iou, reachableTarget, rezoom } from '@/lib/geometry';
import { detect, loadDetector } from '@/lib/detector';
import { analyseOnDevice } from '@/lib/local-analysis';
import { analysisSchema } from '@/lib/schema';
import { toBlob } from '@/lib/files';
import type { Box, SceneAnalysis } from '@/lib/types';
import { CoachOverlay, Corners, Meter, pct } from './Overlay';

const TRACK_SIDE = 320;
const ZOOMS = [1, 1.5, 2];
const ARROWS: Record<Move, typeof ArrowUp> = { left: ArrowLeft, right: ArrowRight, up: ArrowUp, down: ArrowDown, closer: Maximize2, back: Minus, perfect: Check, lost: Search };

interface Snapshot { url: string; gray: ReturnType<typeof toGray> }
type Phase =
  | { name: 'live' }
  | { name: 'analysing'; shot: Snapshot }
  | { name: 'choose'; shot: Snapshot; analysis: SceneAnalysis; selected: number }
  | { name: 'coach'; shot: Snapshot; analysis: SceneAnalysis; selected: number };

interface Live { subject: Box | null; move: Move; text: string; score: number; locked: boolean; hold: number }

export function CameraScreen({ active, ai, onBack, onGallery, onCapture }: {
  active: boolean; ai: boolean; onBack: () => void; onGallery: () => void; onCapture: (blob: Blob, subject?: string) => Promise<void>;
}) {
  const camera = useCamera();
  const { videoRef } = camera;
  const viewRef = useRef<HTMLDivElement>(null);
  const trackCanvas = useRef<HTMLCanvasElement | null>(null);
  const tracker = useRef<Tracker | null>(null);
  const [aspect, setAspect] = useState(9 / 16);
  const [zoom, setZoom] = useState(1);
  const [phase, setPhase] = useState<Phase>({ name: 'live' });
  const [live, setLive] = useState<Live | null>(null);
  const [notice, setNotice] = useState('');
  const [flash, setFlash] = useState(false);
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const mirrored = camera.facing === 'user';
  const view = useRef({ aspect, zoom, mirrored });
  view.current = { aspect, zoom, mirrored };

  const reset = useCallback(() => {
    request.current?.abort();
    tracker.current = null;
    setLive(null);
    setPhase({ name: 'live' });
  }, []);

  useEffect(() => {
    const el = viewRef.current!;
    let previous = 0;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (!width || !height) return;
      const next = width / height;
      // Rotating the phone invalidates the planned composition.
      if (previous && (previous > 1) !== (next > 1)) { reset(); setNotice('Orientation changed. Press Magic again.'); }
      previous = next;
      setAspect(next);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [reset]);

  useEffect(() => { reset(); setZoom(1); }, [camera.facing, reset]);
  useEffect(() => { if (camera.state === 'ready') loadDetector(); }, [camera.state]);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 5000); return () => clearTimeout(t); }, [notice]);

  const grab = useCallback((maxSide: number, canvas = document.createElement('canvas')) => {
    const v = view.current;
    drawView(videoRef.current!, canvas, v.aspect, v.zoom, maxSide, v.mirrored);
    return canvas;
  }, [videoRef]);

  const grabGray = useCallback(() => {
    const c = (trackCanvas.current ??= document.createElement('canvas'));
    grab(TRACK_SIDE, c);
    return toGray(c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
  }, [grab]);

  async function analyse() {
    const big = grab(1024);
    const shot: Snapshot = { url: big.toDataURL('image/jpeg', 0.82), gray: grabGray() };
    const small = grab(TRACK_SIDE);
    tracker.current = null; setLive(null); setNotice('');
    setPhase({ name: 'analysing', shot });
    const controller = new AbortController();
    request.current?.abort();
    request.current = controller;

    let analysis: SceneAnalysis | null = null;
    if (ai && navigator.onLine) {
      try {
        const res = await fetch('/api/analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: shot.url }), signal: controller.signal });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error);
        analysis = { ...analysisSchema.parse(body), source: 'ai' };
      } catch (e) {
        if (controller.signal.aborted) return;
        setNotice(`${e instanceof Error && e.message ? e.message.slice(0, 80) : 'AI unavailable.'} Using on-device analysis.`);
      }
    }
    if (!analysis) {
      const detector = await Promise.race([loadDetector(), new Promise<null>((r) => setTimeout(() => r(null), 3000))]);
      const pixels = small.getContext('2d')!.getImageData(0, 0, small.width, small.height).data;
      analysis = analyseOnDevice(pixels, small.width, small.height, detector ? detect(detector, small) : []);
      await new Promise((r) => setTimeout(r, 500));
    }
    if (controller.signal.aborted) return;
    setPhase({ name: 'choose', shot, analysis, selected: analysis.selected });
  }

  function startCoach(p: Extract<Phase, { name: 'choose' | 'coach' }>, selected: number) {
    const subject = p.analysis.subjects[selected];
    // The template comes from the analysed frame; the phone may have moved since.
    const t = new Tracker(p.shot.gray, subject.bbox);
    if (!t.usable) { setNotice('That area is too plain to follow. Choose another subject.'); return; }
    const nextZoom = Math.min(2, Math.max(1, zoom * subject.zoom_recommendation));
    const nextBox = clampBox(rezoom(subject.bbox, zoom, nextZoom));
    if (nextZoom !== zoom) {
      view.current = { ...view.current, zoom: nextZoom };
      setZoom(nextZoom);
      t.setBox(grabGray(), nextBox);
    } else {
      const now = grabGray();
      if (!t.reacquire(now)) t.lost = true;
    }
    tracker.current = t;
    setLive(null);
    setPhase({ ...p, name: 'coach', selected });
  }

  const coachKey = phase.name === 'coach' ? `${phase.shot.url.length}:${phase.selected}` : '';
  const planned = phase.name === 'coach' || phase.name === 'choose' ? phase.analysis.subjects[phase.selected] : null;
  const target = planned ? reachableTarget(planned.bbox, planned.target_bbox) : null;
  const targetRef = useRef(target);
  targetRef.current = target;

  // The coaching loop: frame → tracking → comparison → instruction.
  useEffect(() => {
    if (!coachKey || !active || camera.state !== 'ready') return;
    const coach = new Coach();
    let smoother = new BoxSmoother();
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false, wasLocked = false, lastDetection = 0;
    const label = planned!.label.toLowerCase();
    const detectorCanvas = document.createElement('canvas');

    const tick = async () => {
      const started = performance.now();
      const t = tracker.current;
      if (t && videoRef.current!.readyState >= 2) {
        const gray = grabGray();
        const result = t.update(gray);
        if (started - lastDetection > 700) {
          lastDetection = started;
          loadDetector().then((d) => {
            if (!d || stopped) return;
            const same = detect(d, grab(TRACK_SIDE, detectorCanvas)).filter((x) => new RegExp(`\\b${x.label}\\b`).test(label));
            if (t.lost) {
              const found = same[0];
              if (found) { t.setBox(gray, found.box); t.lost = false; }
            } else {
              const match = same.find((x) => iou(x.box, result.box) > 0.4);
              if (match) t.nudge(gray, match.box, 0.25);
            }
          });
        }
        if (result.lost) smoother = new BoxSmoother();
        const box = result.lost ? null : smoother.next(result.box, started);
        const g = coach.update(box, targetRef.current!, started);
        if (g.locked && !wasLocked) navigator.vibrate?.(35);
        wasLocked = g.locked;
        setLive({ subject: box, move: g.move, text: g.text, score: g.score, locked: g.locked, hold: g.hold });
      }
      if (!stopped) timer = setTimeout(tick, Math.max(16, 55 - (performance.now() - started)));
    };
    tick();
    return () => { stopped = true; clearTimeout(timer); };
  }, [coachKey, active, camera.state]); // eslint-disable-line react-hooks/exhaustive-deps

  function changeZoom(next: number) {
    const t = tracker.current;
    if (t && live?.subject) {
      const gray = grabGray();
      t.setBox(gray, clampBox(rezoom(live.subject, zoom, next)));
    }
    setZoom(next);
  }

  async function shoot() {
    if (busy) return;
    setBusy(true); setFlash(true); setTimeout(() => setFlash(false), 140);
    try {
      const blob = await toBlob(grab(4096));
      const label = phase.name === 'coach' ? planned?.label : undefined;
      reset();
      await onCapture(blob, label);
    } catch {
      setNotice('The photo could not be saved. Check your free storage.');
    } finally { setBusy(false); }
  }

  const frozen = phase.name === 'analysing' || phase.name === 'choose';
  const ready = camera.state === 'ready';
  const Arrow = live ? ARROWS[live.move] : ArrowUp;
  return (
    <main className="fixed inset-0 overflow-hidden bg-ink">
      <div ref={viewRef} className="absolute inset-0 overflow-hidden">
        <video ref={videoRef} playsInline muted autoPlay aria-label="Live camera preview" className="h-full w-full object-cover" style={{ transform: `scale(${mirrored ? -zoom : zoom}, ${zoom})` }} />
        {frozen && <img src={phase.shot.url} alt="The frame being analysed" className="absolute inset-0 h-full w-full object-cover" />}
        {phase.name === 'analysing' && (
          <div className="absolute inset-0 bg-ink/30">
            <div className="scan absolute inset-x-6 h-px bg-imprint shadow-[0_0_24px_4px_rgb(255_178_62/0.7)]" />
            <p role="status" className="glass absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap rounded-full px-5 py-3 text-sm font-medium">Reading the scene…</p>
          </div>
        )}
        {phase.name === 'choose' && target && (
          <>
            <div className="absolute inset-0 bg-ink/25" />
            {phase.analysis.subjects.map((s, i) => (
              <button key={i} aria-label={`Choose ${s.label}`} aria-pressed={i === phase.selected} onClick={() => setPhase({ ...phase, selected: i })}
                className={`absolute rounded-lg border-2 ${i === phase.selected ? 'z-10 border-imprint' : 'border-paper/50 border-dashed'}`} style={pct(s.bbox)} />
            ))}
            <Corners box={target} className="text-paper" />
          </>
        )}
        {phase.name === 'coach' && target && <CoachOverlay target={target} subject={live?.subject ?? null} locked={live?.locked ?? false} hold={live?.hold ?? 0} />}
      </div>

      {flash && <div className="absolute inset-0 z-50 bg-paper" />}

      {!ready && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-ink px-8 text-center">
          <div className="max-w-xs">
            {camera.state === 'starting' ? <p role="status" className="text-paper/70">Starting the camera…</p> : (
              <>
                <h2 className="text-2xl font-semibold">{camera.state === 'denied' ? 'Camera access is off' : camera.state === 'unsupported' ? 'No camera access here' : 'The camera didn’t start'}</h2>
                <p className="mt-3 text-paper/70">
                  {camera.state === 'denied' ? 'Allow the camera for this site. On iPhone: the “aA” menu in the address bar, then Website Settings. On Android: the icon left of the address, then Permissions.'
                    : camera.state === 'unsupported' ? 'Open Magic Photos over HTTPS in Safari or Chrome. In-app browsers often block the camera.'
                    : 'Close other apps using the camera, then try again.'}
                </p>
                <button onClick={camera.retry} className="pill mt-6 bg-paper text-ink"><RotateCcw size={18} />Try again</button>
              </>
            )}
          </div>
        </div>
      )}

      <header className="safe-top safe-x absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-3">
        <button aria-label={phase.name === 'live' ? 'Back to home' : 'Leave coaching'} onClick={phase.name === 'live' ? onBack : reset} className="round glass">
          {phase.name === 'live' ? <ChevronLeft /> : <X />}
        </button>
        <div className="flex min-h-12 flex-col items-center gap-2 text-center" aria-live="polite">
          {phase.name === 'coach' && live && (
            <motion.p key={live.text} data-testid="instruction" data-move={live.move} initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className={`rounded-full px-5 py-3 text-[17px] font-semibold leading-tight ${live.locked ? 'bg-lock text-ink' : 'glass'}`}>
              {live.locked ? 'Perfect framing' : live.text}
            </motion.p>
          )}
          {phase.name === 'coach' && live && <div className="glass rounded-full px-3 py-1"><Meter score={live.score} locked={live.locked} /></div>}
          {notice && <p role="alert" className="glass max-w-[16rem] rounded-2xl px-4 py-2 text-sm">{notice}</p>}
        </div>
        {camera.torchSupported ? (
          <button aria-label="Torch" aria-pressed={camera.torch} onClick={camera.toggleTorch} className={`round ${camera.torch ? 'bg-paper text-ink' : 'glass'}`}>{camera.torch ? <Zap /> : <ZapOff />}</button>
        ) : <span className="w-12" />}
      </header>

      <AnimatePresence>
        {phase.name === 'coach' && live && !live.locked && (
          <motion.div key={live.move} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} aria-hidden
            className={`pointer-events-none absolute z-20 grid h-16 w-16 place-items-center rounded-full bg-imprint text-ink ${
              live.move === 'left' ? 'left-4 top-1/2 -mt-8' : live.move === 'right' ? 'right-4 top-1/2 -mt-8' : live.move === 'up' ? 'left-1/2 top-40 -ml-8' : live.move === 'down' ? 'bottom-64 left-1/2 -ml-8' : 'bottom-64 left-1/2 -ml-8'}`}>
            <Arrow size={32} strokeWidth={2.5} />
          </motion.div>
        )}
      </AnimatePresence>

      <footer className="safe-bottom safe-x absolute inset-x-0 bottom-0 z-30 flex flex-col items-center gap-4 bg-gradient-to-t from-ink/80 to-transparent pt-10 landscape:left-auto landscape:top-0 landscape:justify-center landscape:bg-gradient-to-l landscape:pt-4">
        {phase.name === 'choose' && (
          <div className="glass w-full max-w-md rounded-3xl p-4 landscape:max-h-full landscape:w-60 landscape:overflow-y-auto">
            <p className="text-sm text-paper/70">{phase.analysis.scene_description}</p>
            <p className="mt-2 text-xs text-paper/55">Tap a subject in the photo or choose its name. Zoom adjusts automatically when coaching starts.</p>
            <div className="mt-3 flex gap-2 overflow-x-auto">
              {phase.analysis.subjects.map((s, i) => (
                <button key={i} onClick={() => setPhase({ ...phase, selected: i })} className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium ${i === phase.selected ? 'bg-imprint text-ink' : 'bg-paper/10'}`}>{s.label}</button>
              ))}
            </div>
            <p className="mt-3 text-sm">{planned?.photography_tip}</p>
            <button onClick={() => startCoach(phase, phase.selected)} className="pill mt-4 w-full bg-paper text-ink">Coach me</button>
          </div>
        )}
        {phase.name === 'coach' && phase.analysis.subjects.length > 1 && (
          <div className="flex max-w-full gap-2 overflow-x-auto">
            {phase.analysis.subjects.map((s, i) => (
              <button key={i} onClick={() => startCoach(phase, i)} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${i === phase.selected ? 'bg-paper text-ink' : 'glass'}`}>{s.label}</button>
            ))}
          </div>
        )}
        {(phase.name === 'live' || phase.name === 'coach') && ready && (
          <>
            <div className="glass flex rounded-full p-1" role="group" aria-label="Digital zoom">
              {ZOOMS.map((z) => <button key={z} aria-pressed={zoom === z} onClick={() => changeZoom(z)} className={`h-9 w-11 rounded-full text-xs font-semibold ${zoom === z ? 'bg-paper text-ink' : ''}`}>{z}×</button>)}
            </div>
            <div className="grid w-full max-w-sm grid-cols-3 items-center justify-items-center landscape:w-auto landscape:grid-cols-1 landscape:gap-4">
              <button aria-label="Open gallery" onClick={onGallery} className="round glass"><Images size={20} /></button>
              {phase.name === 'live' ? (
                <button aria-label="Magic: analyse the scene" onClick={analyse} className="grid h-22 w-22 place-items-center rounded-full border-[3px] border-imprint p-1">
                  <span className="grid h-full w-full place-items-center rounded-full bg-paper text-ink"><WandSparkles size={28} /><span className="-mt-3 text-xs font-bold">Magic</span></span>
                </button>
              ) : (
                <button aria-label="Take photo" onClick={shoot} disabled={busy} className={`h-22 w-22 rounded-full border-[3px] p-1 ${live?.locked ? 'border-lock' : 'border-paper'}`}><span className={`block h-full w-full rounded-full ${live?.locked ? 'bg-lock' : 'bg-paper'}`} /></button>
              )}
              {camera.canSwitch ? <button aria-label="Switch camera" onClick={camera.switchCamera} className="round glass"><SwitchCamera size={20} /></button> : <span className="w-12" />}
            </div>
            {phase.name === 'live' && <button onClick={shoot} disabled={busy} className="text-sm font-medium text-paper/80 underline-offset-4 hover:underline">Shoot without coaching</button>}
          </>
        )}
      </footer>
    </main>
  );
}
