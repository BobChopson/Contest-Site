/* =====================================================================
   THE SERVER FUNCTION  —  netlify/functions/generate.js
   =====================================================================
   Runs on Netlify's servers, not in the browser. Two jobs:

     1. Hold the API keys (invisible to visitors)
     2. ASSEMBLE THE PROMPT from the statute corpus

   Job 2 is new and important. The browser now sends only the FACTS.
   The server pulls the relevant statutes out of corpus.js and builds
   the full prompt around them. That means:
     - the legal knowledge lives in one place, versioned, on the server
     - the browser cannot tamper with the law
     - updating a statute updates every future contest instantly
   ===================================================================== */

import { statutesFor } from './corpus.js';
import { checkRateLimit, friendlyWait } from './ratelimit.js';

export default async (request) => {
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  // Rate limit BEFORE doing any work. No point building a prompt or
  // burning an API call for someone who's over their limit.
  const limit = await checkRateLimit(request);
  if (!limit.allowed) {
    console.log('[RATELIMIT] blocked, retry in', limit.retryAfterMs, 'ms');
    return json({
      error: `You've used your 5 free contests. More available in about ${friendlyWait(limit.retryAfterMs)}, or add your own free key below to keep going now.`,
      outOfQuota: true
    }, 429);
  }

  let f;
  try {
    f = await request.json();
  } catch {
    return json({ error: 'Bad request' }, 400);
  }

  if (!f || !f.cite) return json({ error: 'Missing citation number' }, 400);

  const prompt = buildPrompt(f);

  const GEMINI_KEY = process.env.GEMINI_API_KEY;
  const GROQ_KEY   = process.env.GROQ_API_KEY;

  if (!GEMINI_KEY && !GROQ_KEY) {
    return json({ error: 'No server keys configured.', outOfQuota: true }, 429);
  }

  if (GEMINI_KEY) {
    const r = await tryGemini(GEMINI_KEY, prompt);
    if (r.ok) {
      console.log('[MODEL] Gemini OK');
      return json({ result: r.result, model: 'Gemini' }, 200);
    }
    // Do NOT swallow this. A silent fallback hides the failure it papers over.
    console.warn('[MODEL] Gemini FAILED -> falling back to Groq. reason:', r.reason);
  }

  if (GROQ_KEY) {
    const r = await tryGroq(GROQ_KEY, prompt);
    if (r.ok) {
      console.log('[MODEL] Groq OK (fallback)');
      return json({ result: r.result, model: 'Groq' }, 200);
    }
    console.error('[MODEL] Groq ALSO FAILED. reason:', r.reason);
  }

  console.error('[MODEL] All providers exhausted.');
  return json({
    error: 'Free usage is used up or the AI providers are busy right now.',
    outOfQuota: true
  }, 429);
};

/* =================== PROMPT ASSEMBLY =================== */

const PLAYBOOK = {
  'Expired meter':
    "LA observes a meter grace period: a citation for a meter expired by only a few minutes may be dismissed on that basis alone. If the meter was broken, jammed, blank-screened, rejected payment, or displayed an error, that is a strong affirmative ground: the city cannot cite for failure to pay a meter that could not accept payment. Reporting the malfunction to 311 creates an official record. Even without that, DEMAND the city's meter maintenance and outage log for that meter on that date, which the city maintains.",
  'Street sweeping / cleaning':
    "TIMING IS THE STRONGEST ANGLE. A street-sweeping citation written even minutes outside the posted hours is invalid. LADOT's own published example: sweeping hours 7-9am Tuesday, citation written at 9:04am, citation found INVALID. Always test the citation time against the posted hours. SECOND: signage must be visible to a reasonable driver. THIRD: demand the sweeper's route or GPS log for that date, which the city maintains. If the sweeper never came, or had already swept the block, the restriction's purpose was not frustrated. FOURTH: active loading or unloading may be an applicable exception.",
  'No parking permit / permit zone':
    "If the user held a valid permit at the time, the violation did not occur. A permit valid but not visible, fallen from the mirror, or overlooked by the officer should be dismissed on proof of the permit. Provide the permit number and issuance date. Check whether the citation time even falls within the permit-restriction hours.",
  'Red zone / loading zone':
    "Active loading or unloading is a recognized exception in many loading zones: assert it directly as the primary ground. Faded, chipped, or ambiguous curb paint, or a zone with no posted sign, undercuts the notice a driver is entitled to. Demand the officer's photos showing the curb condition at the time.",
  'Time limit exceeded':
    "The city bears the burden of proving the vehicle exceeded the limit. Chalk marks are easily disturbed; a timestamped photo is the only reliable proof. Demand the officer's timing notes and BOTH photos (initial marking and citation). If the vehicle was moved and returned, it was not continuously parked and the violation did not occur.",
  'Expired registration':
    "If registration was valid at citation time (renewal processed, payment made, tags in the mail, or DMV records showing current registration), the violation did not occur, and DMV documentation is usually dispositive. If renewal payment preceded the citation but DMV processing lagged, that good-faith renewal plus processing delay is an extenuating circumstance.",
  'Other':
    "Systematically probe: (1) signage, was the restriction clearly posted and visible? (2) timing, does the citation time fall within the restricted hours at all? (3) factual accuracy of the citation itself. (4) any applicable exception. Demand the officer's notes and photographic evidence."
};

function buildPrompt(f) {
  const type     = f.type || 'Other';
  const defects  = Array.isArray(f.defects) ? f.defects : [];
  const statutes = statutesFor(type, defects.length > 0);
  const angles   = PLAYBOOK[type] || PLAYBOOK['Other'];

  const defectBlock = defects.length
    ? `CITATION DEFECTS DETECTED FROM THE TICKET PHOTO. CVC 40202(a) requires a citation to contain specific elements. These appear MISSING or DEFECTIVE on this ticket:
${defects.map(d => '- ' + d).join('\n')}

Raise these forcefully. Quote the relevant requirement from 40202(a) verbatim. Argue the citation is facially defective. Remember that 40202(a) makes the citation prima facie evidence of the facts contained therein, so the city's case RESTS on this document and its defects go to the heart of the city's only proof. Treat this as a STRONG independent ground and STACK it with the user's factual defense.`
    : '';

  const sweepBlock = type === 'Street sweeping / cleaning'
    ? `MANDATORY FOR THIS STREET-SWEEPING TICKET. The citation time is ${f.time || '(unknown)'}. You MUST include a sentence that explicitly raises the posted sweeping hours and asserts that if this time falls outside them, the citation is invalid per LADOT's own standard. Do not omit this. Do not soften it.`
    : '';

  return `You are an expert on Los Angeles parking citation contests. You are helping a person write their Initial Review statement. This is legitimate self-advocacy: everyone has the right to contest a citation.

Build the STRONGEST case that is fully supported by the facts they gave. Do NOT invent facts, signs, defects, or events they did not report.

${statutes}

WINNING ANGLES FOR THIS VIOLATION TYPE (${type}):
${angles}

${defectBlock}

${sweepBlock}

HOW TO PRIORITIZE:
1. If the user gave an AFFIRMATIVE fact that is itself a defense (actively loading or unloading, a valid permit, a broken meter, a wrong plate), LEAD with it, plainly and confidently.
2. STACK a second independent ground where one exists. The reviewer only has to agree with ONE. Citation defects under 40202(a) and signage failures under 21351 make excellent second grounds.
3. Frame every argument to land on one of 40215(a)'s three grounds: the violation did not occur, the owner was not responsible, or extenuating circumstances warrant dismissal in the interest of justice.
4. DEMAND SPECIFIC RECORDS the city actually maintains (meter outage logs, sweeper route logs, the officer's photos and notes). A specific demand is far stronger than a vague request for evidence.
5. If the user gave NO affirmative facts, hold the city to its burden of proof and attack the citation's accuracy and the adequacy of notice.

QUOTING THE LAW — THIS IS MANDATORY, NOT OPTIONAL: you have been given VERBATIM statutory text above. You MUST quote at least one verbatim passage from it, in quotation marks, inside the statement. Cite the section by number when you do. A statement that names a section without quoting its language wastes the strongest tool you have. NEVER invent statutory language or section numbers. NEVER quote anything marked SUMMARY.

TONE: respectful, confident, direct. An assertion that the citation was improper, not a plea for a favor.

BANNED PHRASES — do not use any of these:
- "I believe" / "I feel" / "it seems" / "it appears" — you are stating FACTS, not opinions. Write "I was actively unloading", never "I believe I was not responsible".
- "I would appreciate" / "it is difficult for me to understand" / "I request that you consider"
- Soft qualifiers on your own defense: "typically", "generally", "usually", "may be", "might be"
- "not this but that" constructions
- em dashes

ASSERT, DO NOT ASK. Weak: "I request that the city verify the posted hours and cancel if it falls outside them." Strong: "The citation was issued at 09:20. If the posted sweeping hours ended before that time, the violation did not occur and the citation is invalid. I request the posted hours for this block be confirmed and the citation cancelled." State the consequence, then make the demand.

THE FACTS:
- Citation #: ${f.cite}
- Plate: ${f.plate || '(not given)'}
- Date/time issued: ${f.date || '(not given)'} ${f.time || ''}
- Location: ${f.loc || '(not given)'}
- Violation: ${f.viol || '(not given)'} / type: ${type}
- Signage or meter issue reported: ${f.sign || '(none reported)'}
- Factual error reported: ${f.error || '(none reported)'}
- Special circumstances reported: ${f.circ || '(none reported)'}

Identify the strongest available ground, then write the statement leading with it.

Return ONLY valid JSON:
{"angle":"short phrase naming the strongest ground argued","strength":"exactly one of: Strong, Moderate, Thin","assessment":"one honest sentence on how strong this case actually is and why. Do not flatter. Be straight.","statement":"the contest statement, first person, respectful, confident, specific, 160-240 words, ready to paste into the city's reason box","documents":["specific document or city record that would strengthen THIS argument"],"strengthen":["a specific action the user can still take to make this case stronger"],"authorities":["section number of each statute you actually relied on"]}`;
}

/* =================== PROVIDERS =================== */

async function tryGemini(key, prompt) {
  let lastReason = 'unknown';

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
        return { ok: true, result: parseResult(data.candidates[0].content.parts[0].text) };
      }

      // Capture the ACTUAL error body. This is the information that was
      // being thrown away before, and it is exactly what we need to know:
      // 429 = quota exhausted, 503 = overloaded, 400/403 = key problem.
      const body = await res.text().catch(() => '');
      lastReason = `HTTP ${res.status} ${body.slice(0, 300)}`;

      if ((res.status === 503 || res.status === 429) && attempt < 3) {
        await sleep(600 * attempt);
        continue;
      }
      return { ok: false, reason: lastReason };

    } catch (err) {
      lastReason = 'threw: ' + (err && err.message ? err.message : String(err));
      return { ok: false, reason: lastReason };
    }
  }
  return { ok: false, reason: lastReason };
}

async function tryGroq(key, prompt) {
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
      body: JSON.stringify({
        model: 'llama-3.3-70b-versatile',
        messages: [
          { role: 'system', content: 'You are a careful legal self-help assistant. Reply with ONLY valid JSON. No markdown, no code fences, no prose outside the JSON.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.4
      })
    });

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      return { ok: false, reason: `HTTP ${res.status} ${body.slice(0, 300)}` };
    }

    const data = await res.json();
    return { ok: true, result: parseResult(data.choices[0].message.content) };

  } catch (err) {
    return { ok: false, reason: 'threw: ' + (err && err.message ? err.message : String(err)) };
  }
}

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
