import { z } from 'zod';
import { clampBox } from './geometry';

const num = z.coerce.number().finite();
const box = z
  .object({ x: num, y: num, width: num.positive(), height: num.positive() })
  .refine((b) => b.x >= -0.05 && b.y >= -0.05 && b.x + b.width <= 1.1 && b.y + b.height <= 1.1, 'box must be normalised 0-1')
  .transform(clampBox);

const subject = z.object({
  label: z.string().min(1).max(60),
  bbox: box,
  target_bbox: box,
  composition: z.string().max(60).default('balanced'),
  photography_tip: z.string().max(200).default(''),
  zoom_recommendation: num.min(0.5).max(5).catch(1),
  confidence: num.min(0).max(1).catch(0.5),
});

export const analysisSchema = z.object({
  scene_description: z.string().max(400).default(''),
  subjects: z.array(subject).min(1).max(8).transform((s) => s.slice(0, 4)),
  selected: z.coerce.number().int().min(0).catch(0),
}).transform((a) => ({ ...a, selected: a.selected < a.subjects.length ? a.selected : 0 }));

export const adviceSchema = z.object({
  headline: z.string().min(1).max(120),
  tips: z.array(z.string().min(1).max(160)).min(1).max(6).transform((t) => t.slice(0, 3)),
});
export type Advice = z.infer<typeof adviceSchema> & { source: 'ai' | 'device' };

export function parseJson(text: string): unknown {
  const a = text.indexOf('{'), b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('No JSON object in model reply');
  return JSON.parse(text.slice(a, b + 1));
}
