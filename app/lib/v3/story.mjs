// Storytelling engine checks: the seven beats in order, a fast curiosity hook, no artificial
// fear, no repeated openings, and keywords that actually occur in the narration.
import { lexicalSimilarity } from '../similarity.mjs';
import { splitSentences } from './audio.mjs';

export const BEATS = ['hook', 'situation', 'mistake', 'explanation', 'demonstration', 'alternative', 'conclusion'];
const FEAR = /\b(terrifying|deadly|dangerous|disaster|nightmare|horrif\w*|scary|ruin(s|ed)? your|destroy\w*|never again|you'?ll regret|panic|catastroph\w*|toxic|poison\w*)\b/i;
const norm = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, '');

export function validateStory(video, { otherOpenings = [] } = {}) {
  const issues = [], warnings = [];
  const sb = video.v3?.storyboard;
  if (!Array.isArray(sb)) return { issues: ['Missing v3.storyboard'], warnings };
  if (sb.length !== video.scenes.length) issues.push(`storyboard has ${sb.length} entries for ${video.scenes.length} scenes`);
  const beats = sb.map((s) => s.beat);
  for (const b of beats) if (!BEATS.includes(b)) issues.push(`Unknown beat "${b}"`);
  for (const b of BEATS) if (!beats.includes(b)) issues.push(`Missing story beat: ${b}`);
  if (beats[0] !== 'hook') issues.push('The first scene must be the hook');
  if (beats.at(-1) !== 'conclusion') issues.push('The last scene must be the conclusion');
  for (let i = 1; i < beats.length; i++) if (BEATS.indexOf(beats[i]) < BEATS.indexOf(beats[i - 1])) issues.push(`Beat order: ${beats[i - 1]} then ${beats[i]}`);
  const first = splitSentences(video.scenes[0][2])[0] || '';
  const n = first.split(/\s+/).length;
  if (n > 8) issues.push(`Hook's first sentence has ${n} words; keep it to 8 or fewer so it lands within about 2 seconds`);
  if (!sb[0]?.hookText) issues.push('Hook scene needs hookText shown on screen from the first frame');
  const texts = video.scenes.flatMap((s) => [s[1], s[2]]).concat(sb.map((s) => s.hookText || ''));
  for (const t of texts) { const m = t.match(FEAR); if (m) issues.push(`Artificial fear wording "${m[0]}": "${t}"`); }
  for (const o of otherOpenings) {
    const sim = lexicalSimilarity(first, o.text);
    if (sim >= 0.45) issues.push(`Opening is too similar (${sim}) to ${o.file}: "${o.text}"`);
    else if (first.split(/\s+/).slice(0, 2).join(' ').toLowerCase() === o.text.split(/\s+/).slice(0, 2).join(' ').toLowerCase()) warnings.push(`Opening starts like ${o.file}`);
  }
  sb.forEach((s, i) => {
    const words = new Set(video.scenes[i]?.[2].split(/\s+/).map(norm));
    for (const k of s.keywords || []) if (!words.has(norm(k))) issues.push(`Scene ${i + 1}: keyword "${k}" is not spoken in that scene`);
  });
  return { issues, warnings, hookFirstSentence: first };
}
