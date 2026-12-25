# Magic Photos

A mobile-first camera coach: press **Magic**, pick a subject, follow the instructions until the frame locks, shoot, edit, save.

## Run

```bash
npm install
npm run build && npm start   # AI credentials are optional
```

The camera needs **HTTPS or localhost**. To try it on a phone, deploy it (e.g. `npx vercel`) and set the variables below in the project settings, or run `npm run dev:https` and open `https://<your-computer-ip>:3000`.

| Variable | Meaning |
|---|---|
| `AI_PROVIDER` | `anthropic` (default) or `openai` (any OpenAI-compatible vision API) |
| `AI_API_KEY` | Server-side only |
| `AI_MODEL` | Default `claude-sonnet-5-6` for Anthropic; required for `openai` |
| `AI_BASE_URL` | Optional custom endpoint |
| `NEXT_PUBLIC_DETECTOR_MODEL_URL` | Optional detector model URL |

The app works without credentials: scene analysis, subject tracking, framing guidance, zoom recommendations, photo advice, and automatic editor adjustments run on-device. An optional AI provider can add scene descriptions and feedback, but no LLM or external AI API is required for the camera or editor to work. The object detector runs locally when its model is available; otherwise, visual saliency and tracking provide the fallback.

## How coaching works

1. The analysed frame yields a subject box and a target box. The target keeps the subject's proportions.
2. `lib/tracker.ts` follows the subject on a 320 px greyscale frame (template matching, several scales, full-frame search when lost). MediaPipe's detector assists for known object classes.
3. `lib/smoothing.ts` (One Euro filter) removes jitter.
4. `lib/guidance.ts` compares both boxes, picks one instruction, holds it long enough to read, and locks after 800 ms stable.
5. On-device analysis recommends a zoom for the selected subject and applies it as coaching starts. You can tap a subject box or its label to change the selection.
6. **Auto enhance** in the editor estimates restrained exposure, contrast, saturation, and white-balance corrections from image pixels locally. The original remains untouched, and every suggested setting can be adjusted.

No model is called during coaching. Tune `TOLERANCE` in `lib/guidance.ts`.

## Layout

`app/api/*` AI routes · `lib/server/ai.ts` provider · `lib/` camera, view geometry, tracking, guidance, editing, storage · `components/` screens.

## Tests

```bash
npm test && npm run typecheck
npm run build && python3 e2e/run.py && python3 e2e/fallback.py   # needs Chrome + Playwright
```

The end-to-end tests use a steerable synthetic camera and a stand-in AI provider. Those doubles exist only in `e2e/`.

## Browser limits

- Photos are taken from the video stream, so resolution is lower than the native camera app. No HDR, night mode or RAW.
- Zoom is digital (a crop).
- Torch appears only where the browser exposes it (mainly Android Chrome). Safari has none.
- Saving to the iPhone photo library goes through **Share → Save Image**.
- A plain, textureless subject (blank wall, clear sky) cannot be tracked; the app asks for another one.
- The tracker follows 2D position and size. It does not measure perspective or roll.
- The rate limit on the API routes is per server instance. Add real access control before a public launch.
