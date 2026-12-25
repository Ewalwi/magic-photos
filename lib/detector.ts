/** Optional MediaPipe object detector. The app works without it. */
import type { ObjectDetector } from '@mediapipe/tasks-vision';
import type { Box } from './types';

export interface Detection { label: string; score: number; box: Box }

let pending: Promise<ObjectDetector | null> | null = null;
const CDN = 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite';

export function loadDetector() {
  pending ??= (async () => {
    try {
      const { FilesetResolver, ObjectDetector } = await import('@mediapipe/tasks-vision');
      const files = await FilesetResolver.forVisionTasks('/mediapipe');
      const local = '/models/efficientdet_lite0.tflite';
      const model = process.env.NEXT_PUBLIC_DETECTOR_MODEL_URL || ((await fetch(local, { method: 'HEAD' })).ok ? local : CDN);
      return await ObjectDetector.createFromOptions(files, { baseOptions: { modelAssetPath: model }, runningMode: 'IMAGE', scoreThreshold: 0.4, maxResults: 6 });
    } catch (e) {
      console.warn('Object detector unavailable, using visual tracking only.', e);
      return null;
    }
  })();
  return pending;
}

export function detect(detector: ObjectDetector, canvas: HTMLCanvasElement): Detection[] {
  return detector.detect(canvas).detections.flatMap((d) => {
    const b = d.boundingBox, c = d.categories[0];
    if (!b || !c) return [];
    return [{ label: c.categoryName, score: c.score, box: { x: b.originX / canvas.width, y: b.originY / canvas.height, width: b.width / canvas.width, height: b.height / canvas.height } }];
  });
}
