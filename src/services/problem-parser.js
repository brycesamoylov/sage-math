import { normalize, searchTemplates } from './keyword-engine.js';

// Specific instructions precede broad words such as "space" or "solution".
const rules = [
  ['nullity', /\b(?:dimension of (?:the )?null ?space|nullity)\b/],
  ['dimension', /\bdimension of (?:the )?column ?space\b|\bcolumn ?space dimension\b/],
  ['geometric-multiplicity', /\bgeometric multiplicit(?:y|ies)\b|\bdimension of (?:the )?eigenspace\b/],
  ['algebraic-multiplicity', /\balgebraic multiplicit(?:y|ies)\b/],
  ['diagonal-power', /\b(?:power|powers)\b.*\bdiagonal/],
  ['verify-diagonalization', /\b(?:verify|check)\b.*\b(?:diagonalization|p d p)\b/],
  ['characteristic-equation', /\bcharacteristic equation\b/],
  ['charpoly', /\bcharacteristic polynomial\b/],
  ['linear-independence', /\blinear(?:ly)? independen(?:t|ce)\b/],
  ['linear-dependence', /\blinear(?:ly)? dependen(?:t|ce)\b/],
  ['spans-codomain', /\bspan(?:s)?\s+(?:(?:all of|the whole|the)\s+)?(?:r\s*[0-9n]+|rr\s*[0-9n]+|codomain)\b/],
  ['span', /\b(?:belong(?:s)? to|in|member of)\b.*\bspan\b|\blinear combination of\b/],
  ['singular-parameter', /\b(?:singular|noninvertible)\b.*\b(?:parameter|value|k|t)\b|\b(?:values? of|find)\b.*\b(?:parameter|k|t)\b.*\bsingular\b/],
  ['general-solution', /\b(?:general|parametric|all) solutions?\b/],
  ['particular-solution', /\bparticular solution\b|\bsolve\s+(?:the\s+)?(?:system|ax b)\b/],
  ['solution-types', /\b(?:unique|infinite|infinitely many|no) solutions?\b|\bhow many solutions\b/],
  ['consistency', /\b(?:consistent|inconsistent|consistency|has a solution)\b/],
  ['free-variables', /\b(?:free variables?|free parameters?|non ?pivot columns?)\b/],
  ['one-to-one', /\b(?:one to one|injective|injectivity)\b/],
  ['onto', /\b(?:onto|surjective|surjectivity)\b/],
  ['null-space', /\bnull ?space\b|\bright kernel\b/],
  ['column-space', /\bcolumn ?space\b/],
  ['row-space', /\brow ?space\b/],
  ['diagonalization', /\b(?:diagonalizable|diagonalisation|diagonalization|diagonalize)\b/],
  ['eigenspaces', /\beigen ?spaces?\b/],
  ['eigenvectors', /\beigen ?vectors?\b/],
  ['eigenvalues', /\beigen ?values?\b/],
  ['rref', /\b(?:rref|reduced row echelon|gauss(?:ian)? elimination)\b/],
  ['pivots', /\b(?:pivot columns?|pivot positions?|pivots)\b/],
  ['determinant', /\bdeterminant\b/],
  ['invertible', /\binvertib(?:le|ility)\b|\bnonsingular\b/],
  ['inverse', /\binverse\b/],
  ['rank', /\brank\b/],
];

const subsumed = {
  nullity: ['null-space'], dimension: ['column-space'], 'geometric-multiplicity': ['eigenspaces'],
  'diagonal-power': ['diagonalization'], 'verify-diagonalization': ['diagonalization'],
  'singular-parameter': ['invertible', 'determinant'], 'free-variables': ['pivots'],
};

export function recognizeProblem(text, templates) {
  const phrase = normalize(text).slice(0, 1000);
  if (!phrase) return [];
  const matches = rules.filter(([, pattern]) => pattern.test(phrase)).map(([id]) => id);
  const suppressed = new Set(matches.flatMap(id => subsumed[id] ?? []));
  const direct = matches.filter(id => !suppressed.has(id))
    .map(id => templates.find(template => template.id === id)).filter(Boolean);
  if (direct.length) return direct;
  const keywords = phrase.replace(/\b(?:find|calculate|determine|whether|compute|check|what|are|is|the|of|for|all|please)\b/g, ' ')
    .replace(/\b[a-z]\b$/g, '').trim();
  return searchTemplates(keywords, templates, { limit: 6 });
}
