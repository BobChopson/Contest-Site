/* =====================================================================
   VISION FUNCTION  —  netlify/functions/vision.js
   =====================================================================
   Reads a photo of a parking citation.

   Two jobs:
     1. Transcribe the printed fields so the form auto-fills.
     2. Audit the citation against CVC 40202(a), which lists what a
        citation is legally REQUIRED to contain. Material omissions
        can support dismissal.

   Uses Gemini, because it can see images. (Groq's free text models
   cannot, so there is no fallback here — if Gemini is down, the user
   types the fields in by hand, which still works.)

   The key comes from Netlify's environment variables. Never in code.
   ===================================================================== */

import { checkRateLimit, friendlyWait } from './ratelimit.js';

export default async (request) => {
  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  // Photo reading burns quota too, so it counts against the same limit.
  const limit = await checkRateLimit(request);
  if (!limit.allowed) {
    return json({
      error: `You've used your free reads. More available in about ${friendlyWait(limit.retryAfterMs)}, or type the ticket details in by hand.`,
      outOfQuota: true
    }, 429);
  }

  let prompt, image, mime;
  try {
    const body = await request.json();
    prompt = body.prompt;
    image  = body.image;   // base64, no data: prefix
    mime   = body.mime || 'image/jpeg';
  } catch {
    return json({ error: 'Bad request' }, 400);
  }

  if (!prompt || !image) {
    return json({ error: 'Missing prompt or image' }, 400);
  }

  // Cap image size so nobody can burn the quota with a huge upload.
  // base64 is ~4/3 the size of the raw bytes, so this is roughly 6MB.
  if (image.length > 8_000_000) {
    return json({ error: 'Image too large' }, 400);
  }

  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  if (!GEMINI_KEY) {
    return json({ error: 'Photo reading is unavailable.', outOfQuota: true }, 429);
  }

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=' + encodeURIComponent(GEMINI_KEY),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [
                { inline_data: { mime_type: mime, data: image } },
                { text: prompt }
              ]
            }],
            generationConfig: {
              temperature: 0.1,                      // low: we want accurate reading, not creativity
              responseMimeType: 'application/json'
            }
          })
        }
      );

      if (res.ok) {
        const data = await res.json();
        const text = data.candidates[0].content.parts[0].text;
        const result = JSON.parse(String(text).replace(/```json|```/g, '').trim());
        return json({ result }, 200);
      }

      // transient — overloaded or rate limited
      if (res.status === 503 || res.status === 429) {
        if (attempt < 3) {
          await sleep(600 * attempt);
          continue;
        }
        return json({ error: 'Free usage is used up or the model is busy.', outOfQuota: true }, 429);
      }

      return json({ error: 'Vision provider error (' + res.status + ')' }, 502);

    } catch (err) {
      if (attempt === 3) {
        return json({ error: 'Could not read the image.' }, 502);
      }
      await sleep(600 * attempt);
    }
  }

  return json({ error: 'Could not read the image.' }, 502);
};

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
