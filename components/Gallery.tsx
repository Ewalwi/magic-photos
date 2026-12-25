'use client';
import { ChevronLeft } from 'lucide-react';
import type { Photo } from '@/lib/db';
import { useUrl } from '@/lib/useUrl';

export function Thumb({ photo, onOpen, className }: { photo: Photo; onOpen: () => void; className: string }) {
  const url = useUrl(photo.edited ?? photo.original);
  const date = new Date(photo.createdAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <button onClick={onOpen} aria-label={`Open photo from ${date}`} className={`relative overflow-hidden bg-graphite ${className}`}>
      {url && <img src={url} alt="" className="h-full w-full object-cover" />}
      {photo.edited && <span className="absolute bottom-1.5 right-1.5 h-2 w-2 rounded-full bg-imprint" title="Edited" />}
    </button>
  );
}

export function Gallery({ photos, onOpen, onBack, onShoot }: { photos: Photo[]; onOpen: (p: Photo) => void; onBack: () => void; onShoot: () => void }) {
  return (
    <main className="fixed inset-0 z-40 overflow-y-auto bg-ink">
      <header className="safe-top safe-x sticky top-0 flex items-center gap-3 bg-ink/90 pb-3 backdrop-blur">
        <button aria-label="Back" onClick={onBack} className="round bg-graphite"><ChevronLeft /></button>
        <h1 className="text-2xl font-semibold">Gallery</h1>
      </header>
      {photos.length ? (
        <div className="safe-bottom grid grid-cols-3 gap-0.5 sm:grid-cols-4 lg:grid-cols-6">
          {photos.map((p) => <Thumb key={p.id} photo={p} onOpen={() => onOpen(p)} className="aspect-[3/4]" />)}
        </div>
      ) : (
        <div className="px-8 pt-24 text-center">
          <p className="text-paper/70">Your photos stay here, on this device.</p>
          <button onClick={onShoot} className="pill mt-6 bg-paper text-ink">Take your first photo</button>
        </div>
      )}
    </main>
  );
}
