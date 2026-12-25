/** Maps "what the user sees" (cover crop + digital zoom) onto video pixels. */
export interface Crop { sx: number; sy: number; sw: number; sh: number }

export function viewCrop(vw: number, vh: number, aspect: number, zoom = 1): Crop {
  let sw = vw, sh = vw / aspect;
  if (sh > vh) { sh = vh; sw = vh * aspect; }
  sw /= zoom; sh /= zoom;
  return { sx: (vw - sw) / 2, sy: (vh - sh) / 2, sw, sh };
}

export function drawView(video: HTMLVideoElement, canvas: HTMLCanvasElement, aspect: number, zoom: number, maxSide: number, mirrored: boolean) {
  const c = viewCrop(video.videoWidth, video.videoHeight, aspect, zoom);
  const k = Math.min(1, maxSide / Math.max(c.sw, c.sh));
  const w = Math.max(1, Math.round(c.sw * k)), h = Math.max(1, Math.round(c.sh * k));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: maxSide <= 320 })!;
  ctx.save();
  if (mirrored) { ctx.translate(w, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, c.sx, c.sy, c.sw, c.sh, 0, 0, w, h);
  ctx.restore();
  return ctx;
}
