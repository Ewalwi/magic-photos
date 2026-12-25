// Self-hosts the MediaPipe runtime and (when reachable) the detector model.
import { cp, mkdir, access, writeFile } from 'node:fs/promises';

await mkdir('public/mediapipe', { recursive: true });
await mkdir('public/models', { recursive: true });
await cp('node_modules/@mediapipe/tasks-vision/wasm', 'public/mediapipe', { recursive: true });

const model = 'public/models/efficientdet_lite0.tflite';
const url = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';
try {
  await access(model);
} catch {
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(String(res.status));
    await writeFile(model, Buffer.from(await res.arrayBuffer()));
    console.log('Detector model downloaded.');
  } catch {
    console.warn('Detector model not downloaded; the browser will fetch it from the Google CDN at runtime.');
  }
}
