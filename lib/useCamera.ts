'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraState = 'starting' | 'ready' | 'denied' | 'unsupported' | 'error';
export type Facing = 'environment' | 'user';

export function useCamera() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [state, setState] = useState<CameraState>('starting');
  const [facing, setFacing] = useState<Facing>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torch, setTorch] = useState(false);
  const [canSwitch, setCanSwitch] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    const stop = () => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; };
    async function start() {
      stop();
      setState('starting'); setTorch(false); setTorchSupported(false);
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) return setState('unsupported');
      try {
        const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } } });
        if (cancelled) return s.getTracks().forEach((t) => t.stop());
        stream.current = s;
        const video = videoRef.current!;
        video.srcObject = s;
        await video.play();
        const track = s.getVideoTracks()[0];
        track.onended = () => setState('error');
        setTorchSupported(Boolean((track.getCapabilities?.() as { torch?: boolean } | undefined)?.torch));
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        setCanSwitch(devices.filter((d) => d.kind === 'videoinput').length > 1);
        setState('ready');
      } catch (e) {
        if (cancelled) return;
        const n = (e as Error).name;
        setState(n === 'NotAllowedError' || n === 'SecurityError' ? 'denied' : 'error');
      }
    }
    start();
    // iOS kills the stream in the background; restart when we come back.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const t = stream.current?.getVideoTracks()[0];
      if (!t || t.readyState === 'ended' || t.muted) retry();
      else videoRef.current?.play().catch(() => {});
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVisible); stop(); };
  }, [facing, attempt, retry]);

  const toggleTorch = useCallback(async () => {
    const track = stream.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch { setTorchSupported(false); }
  }, [torch]);

  return {
    videoRef, state, facing, torch, torchSupported, canSwitch, retry, toggleTorch,
    switchCamera: () => setFacing((f) => (f === 'user' ? 'environment' : 'user')),
  };
}
