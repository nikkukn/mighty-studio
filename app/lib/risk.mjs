// Flags topics that need review by a qualified human (medical, infant care, safety, financial).
import { CATEGORIES, RISK_FLAGS } from './constants.mjs';

const KEYWORDS = {
  medical: [/\bantibiotic/, /\bmedic(ine|ation)/, /\bdos(e|es|ing|age)\b/, /\bpainkiller/,
    /\bparacetamol|acetaminophen|ibuprofen|aspirin/, /\bsymptom/, /\bdiagnos/, /\bdisease/,
    /\barthritis/, /\binfection/, /\bsunscreen/, /\bfluoride|\bteeth\b|\btooth|\bdental|\benamel/,
    /\bears?\b/, /\bvaccin/, /\bsupplement/, /\balcohol/, /\bblood\b|\bheart\b|\bdiabet/,
    /\bprescription/, /\bgrapefruit/, /\bcatch(es|ing)? a cold\b|\bgives? you a cold\b/],
  infant_care: [/\bbab(y|ies)\b/, /\binfants?\b/, /\bnewborns?\b/, /\btoddlers?\b/, /\bcar seat/,
    /\bunder one\b/, /\bbreastfe/, /\bformula milk/],
  safety: [/\bbleach/, /\bmix(ing)?\b.*\bclean|\bfumes?\b/, /\bfires?\b/, /\bgas(es)?\b/, /\belectric(al)? (shock|fire)/,
    /\binternal burns\b|\bscald/, /\bpoison/, /\bchok/, /\bbutton batter(y|ies)/, /\bfood poisoning|\bspores?\b/,
    /\braw (chicken|meat|egg)/, /\bthaw/,
    /\breheat/, /\blightning/, /\blifting\b/, /\bbath\b/, /\bdrown/, /\bcarbon monoxide/,
    /\bmicrowav.*plastic|plastic.*microwav/, /\buse by\b/, /\bcooked food out\b/],
  financial: [/\bcredit\b/, /\bloans?\b/, /\bemi\b/, /\binterest rates?\b|\binterest keeps\b/,
    /\binvest/, /\bsavings?\b/, /\bdebt/, /\botp\b/, /\bscam/, /\bbank/, /\bextended warrant/,
    /\bsubscription|\bfree trials?\b/, /\bpay later/, /\binsurance/, /\btax(es)?\b/],
};

export function detectFlags({ title = '', angle = '', category = '', declared = [] } = {}) {
  const text = `${title} ${angle}`.toLowerCase();
  const out = new Set(declared.filter((f) => RISK_FLAGS.includes(f)));
  const cat = CATEGORIES.find((c) => c.name === category);
  for (const f of cat?.flags || []) out.add(f);
  // News track: words like loan or bank describe the scheme, not advice; its own gate (lib/news.mjs) applies. Owner decision 2026-12-24.
  if (cat?.newsTrack) return RISK_FLAGS.filter((f) => out.has(f));
  for (const [flag, patterns] of Object.entries(KEYWORDS)) {
    if (patterns.some((p) => p.test(text))) out.add(flag);
  }
  return RISK_FLAGS.filter((f) => out.has(f));
}

export const DISCLAIMERS = {
  medical: /not medical advice/i,
  infant_care: /not medical advice/i,
  financial: /not financial advice/i,
  safety: null, // safety topics need human review but no fixed wording
};
