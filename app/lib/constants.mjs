// Shared constants for the Mighty Mistakes topic pipeline.

export const STATUSES = [
  'DISCOVERED', 'RESEARCHING', 'VERIFIED', 'SCRIPT_READY',
  'RENDERED', 'AWAITING_APPROVAL', 'PUBLISHED', 'REJECTED',
];

// Allowed status transitions. Anything not listed is refused.
export const TRANSITIONS = {
  DISCOVERED: ['RESEARCHING', 'REJECTED'],
  RESEARCHING: ['VERIFIED', 'REJECTED', 'DISCOVERED'],
  VERIFIED: ['SCRIPT_READY', 'REJECTED', 'RESEARCHING'],
  SCRIPT_READY: ['RENDERED', 'REJECTED', 'VERIFIED'],
  RENDERED: ['AWAITING_APPROVAL', 'REJECTED', 'SCRIPT_READY'],
  AWAITING_APPROVAL: ['PUBLISHED', 'REJECTED', 'SCRIPT_READY'],
  PUBLISHED: [],
  REJECTED: ['DISCOVERED'],
};

// Transitions only a human may make (never the automated task).
export const HUMAN_ONLY = new Set(['AWAITING_APPROVAL>PUBLISHED', 'REJECTED>DISCOVERED']);

export const RISK_FLAGS = ['medical', 'infant_care', 'safety', 'financial'];

export const CATEGORIES = [
  { name: 'Food and cooking', flags: [] },
  { name: 'Personal hygiene', flags: [] },
  { name: 'Parenting', flags: [] },
  { name: 'Sleep', flags: [] },
  { name: 'Shopping', flags: [] },
  { name: 'Fitness', flags: [] },
  { name: 'Household habits', flags: [] },
  { name: 'Technology', flags: [] },
  { name: 'Psychology', flags: [] },
  { name: 'Financial literacy', flags: ['financial'] },
  { name: 'Medicine awareness', flags: ['medical'] },
  { name: 'Everyday science', flags: [] },
  // Hindi news track (lib/news.mjs): official sources only, checked by newsGate instead of keyword flags.
  { name: 'Govt schemes and jobs', flags: [], newsTrack: true },
];

// Score weights (sum to 1). Each criterion is rated 1-5.
export const CRITERIA = ['relevance', 'curiosity', 'usefulness', 'evidence', 'visual'];
export const WEIGHTS = { relevance: 0.25, curiosity: 0.25, usefulness: 0.2, evidence: 0.2, visual: 0.1 };

export const DUPLICATE_THRESHOLD = 0.75; // lexical similarity at or above: duplicate
export const SIMILAR_THRESHOLD = 0.5;    // lexical similarity at or above: reported as similar
export const SEMANTIC_DUPLICATE = 0.9;   // embedding cosine at or above: duplicate (when available)

export const SOURCE_TYPES = ['government', 'intergovernmental', 'standards', 'peer_reviewed',
  'academic', 'professional_body', 'manufacturer', 'news', 'other'];
export const CLAIM_KINDS = ['fact', 'statistic', 'recommendation', 'illustrative'];
export const CLAIM_STATUSES = ['supported', 'unsupported', 'contested'];
export const VERDICTS = ['verified', 'insufficient', 'conflicting'];
