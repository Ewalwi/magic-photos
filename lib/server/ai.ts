/** Server-only: talks to the configured vision model. The key never reaches the client. */
import type { ZodType } from 'zod';
import { parseJson } from '../schema';

export class AiError extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

export function config() {
  const provider = process.env.AI_PROVIDER === 'openai' ? 'openai' : 'anthropic';
  const key = process.env.AI_API_KEY || '';
  const model = process.env.AI_MODEL || (provider === 'anthropic' ? 'claude-sonnet-5-6' : '');
  const base = (process.env.AI_BASE_URL || (provider === 'anthropic' ? 'https://api.anthropic.com/v1' : 'https://api.openai.com/v1')).replace(/\/$/, '');
  return { provider, key, model, base, ready: Boolean(key && model) };
}

async function call(prompt: string, imageBase64: string): Promise<string> {
  const { provider, key, model, base, ready } = config();
  if (!ready) throw new AiError('AI is not configured', 503);
  const anthropic = provider === 'anthropic';
  const res = await fetch(`${base}/${anthropic ? 'messages' : 'chat/completions'}`, {
    method: 'POST',
    signal: AbortSignal.timeout(40_000),
    headers: anthropic
      ? { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' }
      : { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model,
      ...(anthropic ? { max_tokens: 4000 } : { max_completion_tokens: 4000 }),
      messages: [{
        role: 'user',
        content: [
          anthropic
            ? { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: imageBase64 } }
            : { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${imageBase64}` } },
          { type: 'text', text: prompt },
        ],
      }],
    }),
  });
  if (!res.ok) {
    console.error('AI provider error', res.status, (await res.text()).slice(0, 500));
    throw new AiError(res.status === 429 ? 'The AI is busy. Try again in a moment.' : 'The AI provider rejected the request.');
  }
  const data = await res.json();
  return anthropic
    ? (data.content ?? []).filter((c: { type: string }) => c.type === 'text').map((c: { text: string }) => c.text).join('')
    : data.choices?.[0]?.message?.content ?? '';
}

export async function askVision<T>(prompt: string, image: string, schema: ZodType<T>): Promise<T> {
  let problem = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await call(problem ? `${prompt}\n\nYour previous reply was invalid (${problem}). Reply with valid JSON only.` : prompt, image);
    try {
      return schema.parse(parseJson(text));
    } catch (e) {
      problem = e instanceof Error ? e.message.slice(0, 200) : 'invalid';
    }
  }
  throw new AiError('The AI returned an unreadable answer. Try again.');
}

const hits = new Map<string, number[]>();
/** Best-effort per-instance rate limit, to protect the API key's budget. */
export function guardRequest(req: Request) {
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== req.headers.get('host')) throw new AiError('Forbidden', 403);
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0] ?? 'local';
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 15) throw new AiError('Too many requests. Wait a minute.', 429);
  if (hits.size > 5000) hits.clear();
  hits.set(ip, [...recent, now]);
}

export async function readImage(req: Request): Promise<{ image: string; context: string }> {
  const raw = await req.text();
  if (raw.length > 3_000_000) throw new AiError('Image too large', 413);
  let body: { image?: unknown; context?: unknown };
  try { body = JSON.parse(raw); } catch { throw new AiError('Invalid request', 400); }
  if (typeof body.image !== 'string' || !/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(body.image)) throw new AiError('Expected a JPEG data URL', 400);
  return { image: body.image.split(',')[1], context: typeof body.context === 'string' ? body.context.slice(0, 200) : '' };
}

export function fail(e: unknown) {
  if (e instanceof AiError) return Response.json({ error: e.message }, { status: e.status });
  console.error(e);
  return Response.json({ error: 'The AI could not be reached.' }, { status: 502 });
}
