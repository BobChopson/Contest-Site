/* =====================================================================
   RATE LIMITER  —  netlify/functions/ratelimit.js
   =====================================================================
   Protects your free API quota from being drained by one heavy user
   or a bot. 5 uses per 5 hours, per IP address.

   WHY THIS NEEDS STORAGE:
   Serverless functions are STATELESS. Each invocation starts fresh and
   remembers nothing. So "this person has used 3 of 5" has to be written
   down somewhere that survives between calls. That's what Netlify Blobs
   is — a simple key-value store that persists.

   Counting in the BROWSER instead would be trivially bypassed (clear
   storage, counter resets). Server-side is the only real protection.

   THE WINDOW IS A ROLLING ONE. We store the timestamps of recent uses
   and discard any older than 5 hours. So a user who burns 5 at noon
   gets one back at 5pm, not all five at once at some arbitrary reset.
   ===================================================================== */

import { getStore } from '@netlify/blobs';

const MAX_USES    = 5;
const WINDOW_MS   = 5 * 60 * 60 * 1000;   // 5 hours

/* Returns { allowed, remaining, retryAfterMs } */
export async function checkRateLimit(request) {
  try {
    const ip = clientIp(request);
    const store = getStore('ratelimit');
    const key = 'ip:' + ip;

    const now = Date.now();

    // Read this IP's recent use timestamps
    let uses = [];
    try {
      const raw = await store.get(key, { type: 'json' });
      if (Array.isArray(raw)) uses = raw;
    } catch {
      uses = [];   // no record yet
    }

    // Drop anything outside the rolling window
    uses = uses.filter(t => typeof t === 'number' && (now - t) < WINDOW_MS);

    if (uses.length >= MAX_USES) {
      const oldest = Math.min(...uses);
      const retryAfterMs = WINDOW_MS - (now - oldest);
      return { allowed: false, remaining: 0, retryAfterMs };
    }

    // Record this use
    uses.push(now);
    await store.setJSON(key, uses);

    return { allowed: true, remaining: MAX_USES - uses.length, retryAfterMs: 0 };

  } catch (err) {
    // FAIL OPEN. If the rate limiter itself breaks, do NOT lock users out
    // of the app. A broken limiter should degrade to "no limiting", never
    // to "nobody can use the site".
    console.warn('[RATELIMIT] failed open:', err && err.message);
    return { allowed: true, remaining: MAX_USES, retryAfterMs: 0 };
  }
}

function clientIp(request) {
  const h = request.headers;
  return (
    h.get('x-nf-client-connection-ip') ||
    (h.get('x-forwarded-for') || '').split(',')[0].trim() ||
    'unknown'
  );
}

export function friendlyWait(ms) {
  const mins = Math.ceil(ms / 60000);
  if (mins < 60) return mins + (mins === 1 ? ' minute' : ' minutes');
  const hrs = Math.round(mins / 60);
  return hrs + (hrs === 1 ? ' hour' : ' hours');
}
