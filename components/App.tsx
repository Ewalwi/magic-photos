'use client';
import { useCallback, useEffect, useState } from 'react';
import { listPhotos, savePhoto, type Photo } from '@/lib/db';
import { Home } from './Home';
import { CameraScreen } from './CameraScreen';
import { Result } from './Result';
import { Editor } from './Editor';
import { Gallery } from './Gallery';

type Screen = 'home' | 'camera' | 'result' | 'editor' | 'gallery';

export function App() {
  const [screen, setScreen] = useState<Screen>('home');
  const [from, setFrom] = useState<'camera' | 'gallery' | 'home'>('camera');
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [ai, setAi] = useState(false);
  const refresh = useCallback(() => listPhotos().then(setPhotos).catch(() => {}), []);

  useEffect(() => {
    refresh();
    fetch('/api/status').then((r) => r.json()).then((s) => setAi(Boolean(s.ai))).catch(() => {});
    if (process.env.NODE_ENV === 'production') navigator.serviceWorker?.register('/sw.js').catch(() => {});
  }, [refresh]);

  const go = (next: Screen) => { refresh(); setScreen(next); };
  const open = (p: Photo, origin: 'gallery' | 'home') => { setPhoto(p); setFrom(origin); setScreen('result'); };
  const capture = async (blob: Blob, subject?: string) => {
    const next: Photo = { id: crypto.randomUUID(), createdAt: Date.now(), original: blob, subject };
    await savePhoto(next);
    navigator.storage?.persist?.().catch(() => {});
    setPhoto(next); setFrom('camera'); setScreen('result'); refresh();
  };
  // The camera stays mounted behind the result and editor so returning is instant.
  const cameraAlive = screen === 'camera' || (from === 'camera' && (screen === 'result' || screen === 'editor'));

  return (
    <>
      {cameraAlive && <div inert={screen !== 'camera'}><CameraScreen active={screen === 'camera'} ai={ai} onBack={() => go('home')} onGallery={() => go('gallery')} onCapture={capture} /></div>}
      {screen === 'home' && <Home photos={photos} onStart={() => { setFrom('camera'); go('camera'); }} onGallery={() => go('gallery')} onOpen={(p) => open(p, 'home')} />}
      {screen === 'gallery' && <Gallery photos={photos} onBack={() => go('home')} onShoot={() => go('camera')} onOpen={(p) => open(p, 'gallery')} />}
      {screen === 'result' && photo && <Result key={photo.id} photo={photo} ai={ai} fromGallery={from === 'gallery'} onUpdate={(p) => { setPhoto(p); refresh(); }} onEdit={() => setScreen('editor')} onClose={() => go(from)} />}
      {screen === 'editor' && photo && <Editor photo={photo} onDone={(p) => { setPhoto(p); go('result'); }} />}
    </>
  );
}
