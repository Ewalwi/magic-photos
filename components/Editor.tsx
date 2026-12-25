'use client';
import { useEffect, useRef, useState } from 'react';
import { Eye, WandSparkles } from 'lucide-react';
import { applyPreset, autoAdjust, DEFAULT_EDITS, PRESETS, render, type Edits } from '@/lib/edit';
import { savePhoto, type Photo } from '@/lib/db';
import { toBlob } from '@/lib/files';

const SLIDERS = [
  ['exposure', 'Exposure', -100], ['contrast', 'Contrast', -100], ['saturation', 'Saturation', -100], ['temperature', 'Temperature', -100],
  ['grain', 'Grain', 0], ['vignette', 'Vignette', 0], ['sharpness', 'Sharpness', 0],
] as const;

export function Editor({ photo, onDone }: { photo: Photo; onDone: (p: Photo) => void }) {
  const [edits, setEdits] = useState<Edits>(photo.edits ?? DEFAULT_EDITS);
  const [tool, setTool] = useState<(typeof SLIDERS)[number][0]>('exposure');
  const [comparing, setComparing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [source, setSource] = useState<ImageBitmap | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let bitmap: ImageBitmap | null = null;
    createImageBitmap(photo.original).then((b) => { bitmap = b; setSource(b); }).catch(() => setError('This photo could not be opened.'));
    return () => bitmap?.close();
  }, [photo.original]);

  useEffect(() => {
    if (!source) return;
    const frame = requestAnimationFrame(() => { render(source, comparing ? DEFAULT_EDITS : edits, 1080, photo.createdAt, canvas.current!); });
    return () => cancelAnimationFrame(frame);
  }, [source, edits, comparing, photo.createdAt]);

  function autoEnhance() {
    if (!source) return;
    try {
      const scale = Math.min(1, 720 / Math.max(source.width, source.height));
      const width = Math.max(1, Math.round(source.width * scale));
      const height = Math.max(1, Math.round(source.height * scale));
      const sample = document.createElement('canvas');
      sample.width = width; sample.height = height;
      const context = sample.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Canvas is unavailable.');
      context.drawImage(source, 0, 0, width, height);
      setEdits(autoAdjust(context.getImageData(0, 0, width, height).data, width, height, edits.dateStamp));
      setError('');
    } catch {
      setError('Auto enhance is unavailable for this photo. You can still adjust it manually.');
    }
  }

  async function save() {
    if (!source) return;
    setSaving(true); setError('');
    try {
      const untouched = JSON.stringify(edits) === JSON.stringify(DEFAULT_EDITS);
      const next: Photo = { ...photo, edits, edited: untouched ? undefined : await toBlob(await render(source, edits, 4096, photo.createdAt)) };
      await savePhoto(next);
      onDone(next);
    } catch { setError('Saving failed. Check your free storage.'); setSaving(false); }
  }

  const [, label, min] = SLIDERS.find((s) => s[0] === tool)!;
  const hold = { onPointerDown: () => setComparing(true), onPointerUp: () => setComparing(false), onPointerLeave: () => setComparing(false), onPointerCancel: () => setComparing(false) };

  return (
    <main className="fixed inset-0 z-50 flex flex-col bg-ink landscape:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="safe-top safe-x flex items-center justify-between pb-2">
          <button onClick={() => onDone(photo)} className="min-h-11 font-medium text-paper/70">Cancel</button>
          <button onClick={save} disabled={saving || !source} className="pill bg-paper text-ink">{saving ? 'Saving…' : 'Done'}</button>
        </header>
        <div className="relative min-h-0 flex-1">
          <canvas ref={canvas} aria-label="Photo preview" className="absolute inset-0 h-full w-full object-contain" />
          <button aria-label="Hold to see the original" {...hold} className="round glass absolute bottom-3 right-4 touch-none"><Eye size={20} /></button>
          {comparing && <p className="glass absolute left-4 top-2 rounded-full px-3 py-1.5 text-sm">Original</p>}
          {error && <p role="alert" className="glass absolute inset-x-4 top-2 rounded-2xl p-3 text-center text-sm">{error}</p>}
        </div>
      </div>
      <section className="safe-bottom safe-x pt-3 landscape:w-80 landscape:overflow-y-auto">
        <button onClick={autoEnhance} disabled={!source} className="pill w-full bg-imprint text-ink"><WandSparkles size={18} />Auto enhance</button>
        <p className="mt-2 text-center text-xs text-paper/55">Balanced on this device. Fine-tune any setting below.</p>
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Film looks">
          {PRESETS.map((p) => (
            <button key={p.name} aria-pressed={edits.preset === p.name} onClick={() => setEdits(applyPreset(p.name, edits))} className={`shrink-0 rounded-full px-4 py-2 text-sm font-medium ${edits.preset === p.name ? 'bg-imprint text-ink' : 'bg-graphite'}`}>{p.name}</button>
          ))}
        </div>
        <label className="mt-4 block text-sm">
          <span className="flex justify-between"><span>{label}</span><span className="tabular-nums text-paper/60">{edits[tool]}</span></span>
          <input type="range" min={min} max={100} value={edits[tool]} onChange={(e) => setEdits({ ...edits, [tool]: Number(e.target.value) })} onDoubleClick={() => setEdits({ ...edits, [tool]: 0 })} />
        </label>
        <div className="flex gap-1 overflow-x-auto" role="group" aria-label="Adjustments">
          {SLIDERS.map(([key, name]) => (
            <button key={key} aria-pressed={tool === key} onClick={() => setTool(key)} className={`shrink-0 rounded-full px-3 py-2 text-sm ${tool === key ? 'bg-paper text-ink' : 'text-paper/70'}`}>{name}{edits[key] !== 0 && ' •'}</button>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between">
          <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 accent-[var(--color-imprint)]" checked={edits.dateStamp} onChange={(e) => setEdits({ ...edits, dateStamp: e.target.checked })} />Date stamp</label>
          <button onClick={() => setEdits(DEFAULT_EDITS)} className="min-h-11 text-sm text-paper/70">Reset all</button>
        </div>
      </section>
    </main>
  );
}
