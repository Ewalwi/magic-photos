import { adviceSchema } from '@/lib/schema';
import { askVision, fail, guardRequest, readImage } from '@/lib/server/ai';

export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    guardRequest(req);
    const { image, context } = await readImage(req);
    const prompt = `You are a kind, precise photography coach reviewing a photo just taken.${context ? ` The photographer aimed for: ${JSON.stringify(context)}.` : ''}
Judge only what is visible: light, background, timing, angle, framing. Reply with JSON only:
{"headline":"one honest sentence about this photo","tips":["up to 3 short, actionable tips for the next shot"]}`;
    const advice = await askVision(prompt, image, adviceSchema);
    return Response.json({ ...advice, source: 'ai' });
  } catch (e) {
    return fail(e);
  }
}
