export const toBlob = (c: HTMLCanvasElement, quality = 0.95) =>
  new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Could not encode the photo'))), 'image/jpeg', quality));

const name = (t: number) => `magic-photos-${new Date(t).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.jpg`;

export function download(blob: Blob, takenAt: number) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name(takenAt) });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Native share sheet where available (lets iPhone users "Save Image" to Photos). */
export async function share(blob: Blob, takenAt: number): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([blob], name(takenAt), { type: 'image/jpeg' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return 'shared'; }
    catch (e) { if ((e as Error).name === 'AbortError') return 'cancelled'; }
  }
  download(blob, takenAt);
  return 'downloaded';
}
