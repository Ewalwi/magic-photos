'use client';
import { useEffect, useState } from 'react';
import { ChevronLeft, Download, Share, SlidersHorizontal, Trash2 } from 'lucide-react';
import { deletePhoto, savePhoto, type Photo } from '@/lib/db';
import { adviceSchema, type Advice } from '@/lib/schema';
import { adviseOnDevice } from '@/lib/local-analysis';
import { download, share } from '@/lib/files';
import { useUrl } from '@/lib/useUrl';

async function advise(photo: Photo, ai: boolean): Promise<Advice> {
  const bitmap = await createImageBitmap(photo.original);
  const k = Math.min(1, 900 / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bitmap.width * k); c.height = Math.round(bitmap.height * k);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  if (ai && navigator.onLine) {
    try {
      const res = await fetch('/api/advice', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ image: c.toDataURL('image/jpeg', 0.8), context: photo.subject }), signal: AbortSignal.timeout(45_000) });
      if (res.ok) return { ...adviceSchema.parse(await res.json()), source: 'ai' };
    } catch { /* fall through to the on-device check */ }
  }
  return adviseOnDevice(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
}

export function Result({ photo, ai, fromGallery, onUpdate, onEdit, onClose }: {
  photo: Photo; ai: boolean; fromGallery: boolean; onUpdate: (p: Photo) => void; onEdit: () => void; onClose: () => void;
}) {
  const [showOriginal, setShowOriginal] = useState(false);
  const blob = showOriginal || !photo.edited ? photo.original : photo.edited;
  const url = useUrl(blob);

  useEffect(() => {
    if (photo.advice) return;
    let alive = true;
    advise(photo, ai).then(async (advice) => {
      if (!alive) return;
      const next = { ...photo, advice };
      await savePhoto(next);
      onUpdate(next);
    }).catch(() => {});
    return () => { alive = false; };
  }, [photo.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main className="fixed inset-0 z-40 flex flex-col bg-ink landscape:flex-row">
      <div className="safe-top relative min-h-0 flex-1">
        {url && <img src={url} alt="Your photo" className="h-full w-full object-contain" />}
        <button aria-label={fromGallery ? 'Back to gallery' : 'Back to camera'} onClick={onClose} className="round glass absolute left-4 top-[max(env(safe-area-inset-top),14px)]"><ChevronLeft /></button>
        {photo.edited && (
          <button onClick={() => setShowOriginal(!showOriginal)} className="glass absolute bottom-3 right-4 rounded-full px-4 py-2 text-sm font-medium">{showOriginal ? 'Showing original' : 'Showing edit'}</button>
        )}
      </div>
      <section className="safe-bottom safe-x max-h-[45%] overflow-y-auto pt-4 landscape:max-h-none landscape:w-80">
        {photo.advice ? (
          <div>
            <h2 className="text-xl font-semibold leading-snug">{photo.advice.headline}</h2>
            <ul className="mt-2 space-y-1.5 text-[15px] text-paper/75">{photo.advice.tips.map((t) => <li key={t}>{t}</li>)}</ul>
            <p className="mt-2 text-xs text-paper/45">{photo.advice.source === 'ai' ? 'AI feedback' : 'Basic exposure and sharpness check, done on your phone'}</p>
          </div>
        ) : <p role="status" className="text-paper/60">Looking at your shot…</p>}
        <div className="mt-4 flex gap-2">
          <button onClick={onEdit} className="pill flex-1 bg-paper text-ink"><SlidersHorizontal size={18} />Edit photo</button>
          <button onClick={onClose} className="pill flex-1 bg-graphite">{fromGallery ? 'Gallery' : 'Retake'}</button>
        </div>
        <div className="mt-2 flex gap-2">
          <button onClick={() => download(blob, photo.createdAt)} className="pill flex-1 bg-graphite"><Download size={18} />Save</button>
          <button onClick={() => share(blob, photo.createdAt)} className="pill flex-1 bg-graphite"><Share size={18} />Share</button>
          <button aria-label="Delete photo" onClick={async () => { if (confirm('Delete this photo from your gallery?')) { await deletePhoto(photo.id); onClose(); } }} className="round bg-graphite"><Trash2 size={18} /></button>
        </div>
      </section>
    </main>
  );
}
