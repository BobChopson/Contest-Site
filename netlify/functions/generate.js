/* =====================================================================
   THE SERVER FUNCTION  —  netlify/functions/generate.js
   =====================================================================
   This code does NOT run in the visitor's browser. It runs on Netlify's
   servers. That is the whole point: your API keys live here, where no
   visitor can see them.

   The flow:
     browser  ->  this function  ->  Gemini (or Groq)  ->  back to browser

   Your keys are NOT written in this file. They come from Netlify's
   environment variables (set in the Netlify dashboard). Never paste a
   real key into code you push to GitHub — it would be public.

   It returns HTTP 429 when your free quota is exhausted, which is the
   signal the front-end uses to say "add your own key to keep going."
   ===================================================================== */

export default async (request) => {
  // only accept POST
  if (request.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405);
  }

  let prompt;
  try {
    const body = await request.json();
    prompt = body.prompt;
  } catch {
    return json({ error: 'Bad request' }, 400);
  }

  if (!prompt || typeof prompt !== 'string') {
    return json({ error: 'Missing prompt' }, 400);
  }

  // Guard against abuse: cap prompt size so nobody can send a novel
  // and burn your quota in one call.
  if (prompt.length > 8000) {
    return json({ error: 'Prompt too long' }, 400);
  }

  // Keys come from Netlify environment variables, never from the code.
  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  const GROQ_KEY   = process.env.GROQ_API_KEY;

  if (!GEMINI_KEY && !GROQ_KEY) {
    return json({ error: 'No server keys configured.', outOfQuota: true }, 429);
  }

  // ---- try Gemini first ----
  if (GEMINI_KEY) {
    const r = await tryGemini(GEMINI_KEY, prompt);
    if (r.ok) return json({ result: r.result, model: 'Gemini' }, 200);
    // if it's a hard failure (bad key etc), fall through to Groq anyway
  }

  // ---- fall back to Groq ----
  if (GROQ_KEY) {
    const r = await tryGroq(GROQ_KEY, prompt);
    if (r.ok) return json({ result: r.result, model: 'Groq' }, 200);
  }

  // Everything is exhausted or down. Tell the browser to offer BYOK.
  return json({
    error: 'Free usage is used up or the AI providers are busy right now.',
    outOfQuota: true
  }, 429);
};

/* ---------- Gemini ---------- */
async function tryGemini(key, prompt) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=' + encodeURIComponent(key),
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.4, responseMimeType: 'application/json' }
          })
        }
      );

      if (res.ok) {
        const data = await res.json();
        const text = data.candidates[0].content.parts[0].text;
        return { ok: true, result: parseResult(text) };
      }

      // transient: overloaded or rate limited -> wait and retry
      if (res.status === 503 || res.status === 429) {
        if (attempt < 3) { await sleep(600 * attempt); continue; }
      }
      return { ok: false };
    } catch {
      return { ok: false };
    }
  }
  return { ok: false };
}

/* ---------- Groq ---------- */
async function tryGroq(key, prompt) {
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + key
      },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: 'You are a careful legal self-help assistant. Reply with ONLY valid JSON. No markdown, no code fences, no prose outside the JSON.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.4
      })
    });

    if (!res.ok) return { ok: false };

    const data = await res.json();
    return { ok: true, result: parseResult(data.choices[0].message.content) };
  } catch {
    return { ok: false };
  }
}

/* ---------- helpers ---------- */
function parseResult(text) {
  return JSON.parse(String(text).replace(/```json|```/g, '').trim());
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
