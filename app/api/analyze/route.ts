import { analysisSchema } from '@/lib/schema';
import { askVision, fail, guardRequest, readImage } from '@/lib/server/ai';

export const maxDuration = 60;

const PROMPT = `You are an experienced photographer coaching someone who is holding their phone.
This image is exactly what their viewfinder shows. Weigh subject importance and position, background, light, balance, leading lines, negative space, distractions, rule of thirds and overall potential.

Pick up to 4 subjects worth photographing and set "selected" to the best one. For each, give:
- bbox: a TIGHT box around the subject as it is now
- target_bbox: where that same subject should sit in the frame for the best shot, reachable only by moving/tilting the phone, stepping closer or back. Keep the same proportions as bbox. Do not ask for more than 1.8x or less than 0.55x the current size.
- composition (snake_case), photography_tip (max 90 characters, concrete), zoom_recommendation (1 to 3), confidence (0 to 1)
All coordinates are normalised 0-1, origin top-left, x/y is the top-left corner. Prefer subjects with visible texture or edges, so they can be tracked.

Reply with JSON only:
{"scene_description":"","selected":0,"subjects":[{"label":"","bbox":{"x":0,"y":0,"width":0,"height":0},"target_bbox":{"x":0,"y":0,"width":0,"height":0},"composition":"","photography_tip":"","zoom_recommendation":1,"confidence":0}]}`;

export async function POST(req: Request) {
  try {
    guardRequest(req);
    const { image } = await readImage(req);
    const analysis = await askVision(PROMPT, image, analysisSchema);
    return Response.json({ ...analysis, source: 'ai' });
  } catch (e) {
    return fail(e);
  }
}
