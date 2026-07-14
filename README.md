# TicketFight

A free self-help tool for contesting City of Los Angeles parking citations.
Live at https://ticketfight.netlify.app

## What it does
- Reads a photo of your citation and audits it against CVC §40202(a),
  which enumerates what a citation is legally required to contain
- Tracks the 21-day Initial Review deadline
- Builds a contest statement grounded in the actual statutes
- Hands you off to LADOT's contest form with everything ready to paste

## How it's built
- Claude vibecode to roll the ball
- Static front-end, no framework
- Netlify Functions hold the API keys server-side
- A small statute corpus (lookup by violation type, not vector RAG —
  the corpus is small enough that retrieval isn't the bottleneck)
- Gemini primary, Groq failover, User keys optional when free keys run out
- Google Search grounding surfaces supplemental leads separately, for the user
  to evaluate rather than baked into the statement

## What it deliberately doesn't do
Auto-submit. The user is making a factual representation to a government body,
and should read and own what they file.

Not legal advice.
