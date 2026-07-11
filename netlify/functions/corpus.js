/* =====================================================================
   STATUTE CORPUS  —  netlify/functions/corpus.js
   =====================================================================
   Verbatim statutory text, not summaries. This is what makes the app's
   arguments citable rather than merely plausible.

   WHY VERBATIM MATTERS: a contest statement that quotes the actual
   language of a statute is far stronger than one that paraphrases it,
   and it cannot be accused of misstating the law.

   ---------------------------------------------------------------
   MAINTENANCE WARNING — READ THIS BEFORE TRUSTING IT
   ---------------------------------------------------------------
   Statutes change. AB 1299 amended CVC 40215 (chaptered Oct 6, 2025,
   Chapter 346, Statutes of 2025). Anything here can go stale.

   Text below sourced Jul 2026, current as of Jan 1, 2026.
   Verify against leginfo.legislature.ca.gov before relying on it.
   Each entry carries a `verifiedAsOf` date. Re-check periodically.
   A confidently quoted repealed statute is worse than no citation.
   ---------------------------------------------------------------
   ===================================================================== */

export const STATUTES = {

  cvc40202: {
    cite: 'California Vehicle Code section 40202(a)',
    title: 'Required contents of a parking citation',
    verifiedAsOf: '2026-01-01',
    text:
`If a vehicle is unattended during the time of the violation, the peace officer or person authorized to enforce parking laws and regulations shall securely attach to the vehicle a notice of parking violation setting forth the violation, including reference to the section of this code or of the Public Resources Code, the local ordinance, or the federal statute or regulation so violated; the date; the approximate time thereof; the location where the violation occurred; a statement printed on the notice indicating that the date of payment is required to be made not later than 21 calendar days from the date of citation issuance; and the procedure for the registered owner, lessee, or rentee to deposit the parking penalty or, pursuant to Section 40215, contest the citation. The notice of parking violation shall also set forth the vehicle license number and registration expiration date if they are visible, the last four digits of the vehicle identification number, if that number is readable through the windshield, the color of the vehicle, and, if possible, the make of the vehicle. The notice of parking violation, or copy thereof, shall be considered a record kept in the ordinary course of business of the issuing agency and the processing agency and shall be prima facie evidence of the facts contained therein.`,
    useWhen:
`Use to attack a facially defective citation. This section ENUMERATES what a citation must contain: the code section violated, date, approximate time, location, the 21-day payment statement, the contest procedure, license number and registration expiration (if visible), last four of the VIN (if readable through the windshield), vehicle color, and make if possible. A material omission of a required element supports dismissal.

CRITICAL STRATEGIC POINT: the statute makes the citation "prima facie evidence of the facts contained therein." That cuts BOTH ways and is the key insight. The city leans on the citation as its proof. So every inaccuracy in it is an attack on the city's own and only evidence. If the recorded facts are wrong, the evidentiary presumption is undermined at its root.`
  },

  cvc40215: {
    cite: 'California Vehicle Code section 40215(a)',
    title: 'Initial Review: deadline and the three grounds for cancellation',
    verifiedAsOf: '2026-01-01',
    note: 'Amended by AB 1299 (Chapter 346, Statutes of 2025). Re-verify.',
    text:
`For a period of 21 calendar days from the issuance of a notice of parking violation or 14 calendar days from the mailing of a notice of delinquent parking violation, exclusive of any days from the day the processing agency receives a request for a copy or facsimile of the original notice of parking violation pursuant to Section 40206.5 and the day the processing agency complies with the request, a person may request an initial review of the notice by the issuing agency. The request may be made by telephone, in writing, or in person. There shall not be a charge for this review. If, following the initial review, the issuing agency is satisfied that the violation did not occur, that the registered owner was not responsible for the violation, or that extenuating circumstances make dismissal of the citation appropriate in the interest of justice, the issuing agency shall cancel the notice of parking violation or notice of delinquent parking violation.`,
    useWhen:
`This is the governing statute for the Initial Review. It supplies the THREE GROUNDS the reviewer is empowered to act on, and every argument should be framed to land on at least one:
  (1) the violation did not occur;
  (2) the registered owner was not responsible for the violation;
  (3) extenuating circumstances make dismissal appropriate in the interest of justice.

Note the mandatory language: the agency "shall cancel" if satisfied of any one of these. Also note the second deadline: 14 calendar days from the MAILING OF A NOTICE OF DELINQUENT PARKING VIOLATION. That is a separate, later window, and it revives the right to contest for someone past the original 21 days who has since received a delinquency notice.

Also: the request may be made by telephone, in writing, or in person, and there is NO CHARGE.`
  },

  cvc21351: {
    cite: 'California Vehicle Code section 21351',
    title: 'Traffic control devices must conform to the uniform standard',
    verifiedAsOf: '2026-01-01',
    text:
`Local authorities must erect official traffic control devices conforming to the uniform standards and specifications adopted by the Department of Transportation (the California MUTCD) before a restriction is enforceable.`,
    isParaphrase: true,
    useWhen:
`Use for ANY signage-based defense. A parking restriction is only enforceable if it is communicated by a conforming, properly erected traffic control device. If the sign was missing, obscured (by tree growth, a truck, construction), faded, bent away from the roadway, non-conforming, or too distant from the space to give notice, the restriction was not lawfully communicated to the driver.

WARNING TO THE MODEL: the text above is a PARAPHRASE, not verbatim statutory language. Cite the section by number and describe its effect. Do NOT put it in quotation marks or present it as a direct quote.`
  },

  lamc8813: {
    cite: 'Los Angeles Municipal Code section 88.13',
    title: 'Parking meters',
    verifiedAsOf: '2026-01-01',
    text: `Governs parking meter operation and payment in the City of Los Angeles.`,
    isParaphrase: true,
    useWhen:
`Reference for meter violations. Do not quote; cite by number only and argue from the facts: a meter that could not accept payment cannot support a citation for failure to pay it.`
  }
};

/* Which statutes matter for which violation type. This is the "retrieval"
   step — but because the corpus is small and we already know exactly what
   is relevant to each ticket type, a lookup beats semantic search. */
const RELEVANCE = {
  'Expired meter':                  ['cvc40215', 'cvc40202', 'lamc8813'],
  'Street sweeping / cleaning':     ['cvc40215', 'cvc40202', 'cvc21351'],
  'No parking permit / permit zone':['cvc40215', 'cvc40202', 'cvc21351'],
  'Red zone / loading zone':        ['cvc40215', 'cvc40202', 'cvc21351'],
  'Time limit exceeded':            ['cvc40215', 'cvc40202', 'cvc21351'],
  'Expired registration':           ['cvc40215', 'cvc40202'],
  'Other':                          ['cvc40215', 'cvc40202', 'cvc21351']
};

/* Build the statute block that gets pasted into the prompt.
   If the photo found citation defects, 40202 is always included. */
export function statutesFor(violationType, hasDefects) {
  const keys = RELEVANCE[violationType] || RELEVANCE['Other'];
  const set = new Set(keys);
  if (hasDefects) set.add('cvc40202');

  const parts = [...set].map(k => {
    const s = STATUTES[k];
    if (!s) return '';
    const label = s.isParaphrase
      ? `${s.cite} — ${s.title} (SUMMARY, NOT VERBATIM — do not quote):`
      : `${s.cite} — ${s.title} (VERBATIM TEXT — safe to quote):`;
    return `${label}\n"${s.text}"\n\nHOW TO USE IT: ${s.useWhen}`;
  });

  return `CONTROLLING LAW. Quote the VERBATIM provisions where it strengthens the argument. Cite sections by number. Do NOT quote anything marked SUMMARY, and do NOT invent statutory language or section numbers that do not appear below.

${parts.join('\n\n---\n\n')}`;
}
