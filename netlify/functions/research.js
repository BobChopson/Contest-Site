/* =====================================================================
   SEARCH FUNCTION  —  netlify/functions/research.js
   =====================================================================
   Surfaces SUPPLEMENTAL INFORMATION. It does NOT write the argument.

   THE DESIGN PRINCIPLE THAT MATTERS:
   Anything found on the open web is a LEAD, not evidence. A wrong
   street-sweeping schedule asserted confidently in a legal filing is
   worse than no schedule at all — the user signs that statement.

   So findings are surfaced in a separate box, with sources, for the
   USER to evaluate and decide about. Nothing here is auto-inserted
   into the contest statement. The human makes the representation.

   Runs SEPARATELY from generate.js, after the statement is already on
   screen. If search is slow, fails, or finds nothing, the app is
   unaffected — the statement already rendered.

   Uses Gemini's built-in Google Search grounding.
   ===================================================================== */

export default async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  let f;
  try {
    f = await request.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }

  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  if (!GEMINI_KEY) return json({ findings: [] }, 200);   // fail quiet: no search, no harm

  const prompt = buildResearchPrompt(f);

  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=' + encodeURIComponent(GEMINI_KEY),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          tools: [{ google_search: {} }],
          generationConfig: { temperature: 0.2 }
        })
      }
    );

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.warn('[RESEARCH] failed:', res.status, body.slice(0, 200));
      return json({ findings: [] }, 200);   // never break the app over search
    }

    const data = await res.json();
    const cand = data.candidates && data.candidates[0];
    if (!cand) return json({ findings: [] }, 200);

    const text = (cand.content.parts || []).map(p => p.text || '').join('');
    const findings = parseFindings(text);

    // Pull the real source URLs Gemini used for grounding, so the user
    // can judge each finding for themselves rather than trusting us.
    const sources = extractSources(cand);

    console.log('[RESEARCH] findings:', findings.length, 'sources:', sources.length);
    return json({ findings, sources }, 200);

  } catch (err) {
    console.warn('[RESEARCH] threw:', err && err.message);
    return json({ findings: [] }, 200);
  }
};

function buildResearchPrompt(f) {
  return `Research supplemental information for a person contesting a City of Los Angeles parking citation. Use Google Search.

THEIR TICKET:
- Violation type: ${f.type || 'unspecified'}
- Violation as written: ${f.viol || '(not given)'}
- Location: ${f.loc || '(not given)'}
- Date issued: ${f.date || '(not given)'}
- Time issued: ${f.time || '(not given)'}
- Fine amount on ticket: ${f.fine || '(not given)'}

Search for and report anything genuinely useful to THIS person contesting THIS ticket. Prioritize:
1. Posted street sweeping or parking restriction schedules for that street or immediate area, if findable.
2. The current standard LA fine for this violation type, and whether the amount on their ticket looks consistent with it.
3. Any current LADOT process notes, deadlines, forms, or requirements relevant to contesting this type of citation.
4. Known successful approaches or common grounds that have worked for this specific violation type in Los Angeles.
5. Anything else specific and materially useful. Skip generic advice.

CRITICAL RULES:
- Report ONLY what you actually found via search. If you did not find something, say so. Do NOT fill gaps from memory.
- Everything you report is a LEAD for the user to verify, NOT an established fact. This person is signing a legal statement, and a confidently reported wrong schedule is worse than no schedule.
- For any street sweeping or restriction schedule: mark confidence honestly and state plainly that it must be verified against the posted sign at the location. Signs are the authority, not websites.
- Prefer official sources (ladot.lacity.gov, ladotparking.org, lacity.org, streetsla.lacity.org). Say when a source is unofficial.
- If you find nothing useful, return an empty findings array. An empty result is far better than a padded one.

Return ONLY valid JSON, no markdown:
{"findings":[{"label":"short title","detail":"what you found and why it matters to their contest, 1-3 sentences","confidence":"High, Medium, or Low","verify":"what the user should do to confirm this, or empty string if nothing to verify"}]}`;
}

function parseFindings(text) {
  try {
    const clean = String(text).replace(/```json|```/g, '').trim();
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start === -1 || end === -1) return [];
    const obj = JSON.parse(clean.slice(start, end + 1));
    const list = Array.isArray(obj.findings) ? obj.findings : [];
    return list.filter(x => x && x.label).slice(0, 6);
  } catch {
    return [];
  }
}

/* Gemini returns which pages it actually grounded on. Surface them so the
   user can check the source instead of taking the app's word for it. */
function extractSources(cand) {
  try {
    const gm = cand.groundingMetadata;
    if (!gm) return [];
    const chunks = gm.groundingChunks || [];
    const out = [];
    for (const c of chunks) {
      const w = c.web;
      if (w && w.uri) out.push({ title: w.title || w.uri, uri: w.uri });
    }
    // dedupe by uri
    const seen = new Set();
    return out.filter(s => !seen.has(s.uri) && seen.add(s.uri)).slice(0, 8);
  } catch {
    return [];
  }
}

function json(obj, status) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}
