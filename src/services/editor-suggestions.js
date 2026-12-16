import registry from '../data/editor-suggestions.json' with { type: 'json' };
import { delimiterDepth, maskCode } from './context-analyzer.js';
import { builtInTemplates } from './templates.js';

function reuseTemplate(spec) {
  const template = builtInTemplates.find(entry => entry.id === spec.templateId);
  const argumentsList = spec.inputs.map(input => input.key);
  const body = template.code.replace(/\{\{(\w+)\}\}/g, '$1').split('\n').map(line => line && `    ${line}`).join('\n');
  const code = `def {{run}}(${argumentsList.join(', ')}):\n${body}\n{{run}}(${argumentsList.map(name => `{{${name}}}`).join(', ')})`;
  return { ...spec, title: template.name, category: template.category, keywords: [...template.keywords, ...template.synonyms],
    description: template.explanation, meaning: template.interpretation, locals: ['run'], code };
}

export const editorSuggestions = registry.map(spec => spec.code ? spec : reuseTemplate(spec));

const systemNotation = /^([A-Za-z_]\w*?)\s*\*?\s*x\s*=\s*([A-Za-z_]\w*|0)\s*\??$/i;
const receiverNotation = /^([A-Za-z_]\w*)\.([A-Za-z_]\w*)$/;
const functionNotation = /\b(col|nul|null|ker|rank|det)\s*\(\s*([A-Za-z_]\w*)\s*\)/gi;
const ambientNotation = /\b(?:r|rr)\s*\^?\s*(\d+|n)\b/gi;
const stopWords = new Set('a an and are can check compute determine do does find for how i if in is me of please show tell that the these this to what whether which why with you'.split(' '));
const normalize = text => text.normalize('NFKC').toLowerCase().replace(/λ/g, ' lambda ')
  .replace(ambientNotation, 'r$1').replace(/[^a-z0-9_]+/g, ' ').trim();

export function editorQuery(code, start, end, explicit) {
  const lineStart = start === 0 ? 0 : code.lastIndexOf('\n', start - 1) + 1;
  const nextLine = code.indexOf('\n', end);
  const lineEnd = nextLine === -1 ? code.length : nextLine;
  const prefix = code.slice(lineStart, start);
  if ((start !== end && prefix.trim()) || code.slice(end, lineEnd).trim()) return null;
  const line = code.slice(start === end ? lineStart : start, end);
  if (line.includes('\n')) return null;
  const text = line.trimStart();
  const from = end - text.length;
  const masked = maskCode(code.slice(0, lineEnd));
  if (masked.slice(from, end) !== text || delimiterDepth(masked.slice(0, lineStart)) || /\\\s*\n$/.test(masked.slice(0, lineStart))) return null;
  if (/\s-\s/.test(text) || text.length > 160 || (!explicit && text.trim().length < 3)) return null;
  const phrase = text.replace(functionNotation, '$1 $2').normalize('NFKC');
  if (systemNotation.test(text.trim()) || receiverNotation.test(text.trim())) {
    if (!explicit) return null;
  } else if (!explicit && /^(?:rank|det)\s*\(/i.test(text)) return null;
  else if (!/^[\p{L}\d_\s?-]*$/u.test(phrase.replace(ambientNotation, 'r$1'))) return null;
  if (/^\s*(?:async|assert|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|lambda|nonlocal|pass|raise|return|try|while|with|yield)\s+\S/.test(text)) return null;
  return { text, from, to: end, indent: code.slice(lineStart, from) };
}

function distance(first, second) {
  if (Math.abs(first.length - second.length) > 2) return Infinity;
  const table = [Array.from({ length: second.length + 1 }, (_, index) => index)];
  for (let row = 1; row <= first.length; row += 1) {
    table.push([row]);
    for (let col = 1; col <= second.length; col += 1) {
      const changed = Number(first[row - 1] !== second[col - 1]);
      const skip = row > 1 && col > 1 && first[row - 1] === second[col - 2] && first[row - 2] === second[col - 1]
        ? table[row - 2][col - 2] + 1 : Infinity;
      table[row].push(Math.min(table[row - 1][col] + 1, table[row][col - 1] + 1, table[row - 1][col - 1] + changed, skip));
    }
  }
  return table.at(-1).at(-1);
}

function wordWeight(word, candidate) {
  if (word === candidate) return 20;
  if (word.length >= 2 && candidate.startsWith(word)) return 14 - Math.min(5, (candidate.length - word.length) / 2);
  if ((word.length >= 4 || (word.length === 3 && word[0] === candidate[0])) && /^[a-z]+$/.test(word) && /^[a-z]+$/.test(candidate)) {
    const edits = distance(word, candidate);
    if (edits <= (word.length >= 7 ? 2 : 1)) return 9 - edits;
  }
  return 0;
}

function parseSearch(text, context, explicit) {
  const source = text.trim();
  const system = source.match(systemNotation);
  const receiver = source.match(receiverNotation);
  const known = word => context.find(item => item.name === word) ??
    context.find(item => item.name.toLowerCase() === word.toLowerCase());
  const notation = [...source.matchAll(functionNotation)];
  const mentions = new Set();
  const forced = {};
  if (system) {
    forced.matrix = known(system[1])?.name ?? system[1];
    if (system[2] !== '0') forced.vector = known(system[2])?.name ?? system[2];
  }
  if (receiver) forced.matrix = known(receiver[1])?.name ?? receiver[1];
  if (notation.length === 1) forced.matrix = known(notation[0][2])?.name ?? notation[0][2];
  let phrase = system ? (system[2] === '0' ? 'homogeneous' : 'ax b') : (receiver?.[2] ?? source.replace(functionNotation, '$1'));
  phrase = phrase.normalize('NFKC').replace(ambientNotation, 'r$1');
  const ambient = phrase.match(/\br(\d+)\b/i)?.[1];
  const pd = /^p\s+d$/i.test(phrase);
  let parameter;
  phrase = phrase.replace(/[A-Za-z_][A-Za-z_0-9]*/g, word => {
    if (system || pd || /^r\d+$/i.test(word)) return word;
    if (word === 'a' || (word.length === 1 && stopWords.has(word.toLowerCase()) && !context.some(item => item.name === word))) return word;
    const variable = known(word);
    if (!variable) return word;
    mentions.add(variable.name);
    if (variable.type === 'symbolic') parameter ??= variable.name;
    return '';
  });
  if (!explicit && source && !phrase.trim()) return null;
  let query = normalize(phrase).split(/\s+/).filter(word => word && !stopWords.has(word));
  if (pd) query = ['p', 'd'];
  if (query.some(word => ['det', 'determinant', 'singular', 'solve'].includes(word))) {
    const parameterHint = parameter ?? query.find(word => word === 'k');
    if (parameterHint) {
      forced.symbolic = parameterHint;
      query = [...query.filter(word => word !== 'k'), 'parameter'];
    }
  }
  if (query.length === 1 && query[0] === 'span' && [...mentions].some(name => known(name)?.type === 'vector')) query.push('membership');
  if (ambient && query.includes('span')) query = query.map(word => /^r\d+$/.test(word) ? 'rn' : word);
  return { terms: [...new Set(query)], mentions, forced, ambient, source };
}

const normalizedRegistry = editorSuggestions.map(spec => ({ ...spec, phrases: spec.keywords.map(keyword => normalize(keyword).split(' ')) }));

function score(terms, phrases) {
  if (!terms.length) return 1;
  const words = [...new Set(phrases.flat())];
  const strongest = terms.map(term => words.reduce((best, word) => Math.max(best, wordWeight(term, word)), 0));
  if (strongest.includes(0)) return 0;
  const phraseBonus = phrases.reduce((best, phrase) => {
    const exact = phrase.length === terms.length && terms.every(term => phrase.includes(term));
    const covers = terms.every(term => phrase.some(word => wordWeight(term, word) >= 14));
    return Math.max(best, exact ? 55 : covers ? 18 : 0);
  }, 0);
  return strongest.reduce((total, weight) => total + weight, 0) + phraseBonus;
}

function compatible(input, variable, bindings) {
  const { rows, columns } = variable;
  if (input.square && rows !== undefined && columns !== undefined && rows !== columns) return false;
  const reference = bindings[input.sizeOf];
  if (reference && ((rows !== undefined && reference.rows !== undefined && rows !== reference.rows) ||
    (columns !== undefined && reference.columns !== undefined && columns !== reference.columns))) return false;
  if (input.matches) {
    const [name, axis] = input.matches.split('.');
    const targetSize = bindings[name]?.[axis];
    const valueSize = variable[input.matchAxis ?? 'length'];
    if (targetSize !== undefined && valueSize !== undefined && targetSize !== valueSize) return false;
  }
  return true;
}

function availableName(preferred, occupied) {
  if (!occupied.has(preferred)) return preferred;
  let name = `${preferred}_input`;
  while (occupied.has(name)) name += '_';
  return name;
}

function bind(spec, context, query) {
  const possibilities = [];
  const occupied = new Set(context.map(variable => variable.name));
  const usedTypes = new Set();
  const rules = spec.inputs.map(input => {
    const accepted = new Set([input.type, ...(input.accepts ?? [])]);
    const forced = usedTypes.has(input.type) ? undefined : query.forced[input.type];
    usedTypes.add(input.type);
    const options = context.filter(variable => accepted.has(variable.type));
    return { input, forced, options };
  });
  function collect(index, bindings) {
    if (possibilities.length >= 10) return;
    const rule = rules[index];
    if (!rule) { possibilities.push(bindings); return; }
    const { input, forced, options } = rule;
    const boundNames = new Set(Object.values(bindings).map(value => value.name));
    const candidates = options.filter(variable => !boundNames.has(variable.name));
    const intended = forced ? context.find(variable => variable.name === forced) : undefined;
    if (forced && intended && intended.type !== 'unknown' && !candidates.includes(intended)) return;
    const eligible = candidates.filter(variable => compatible(input, variable, bindings));
    if (intended && !compatible(input, intended, bindings)) return;
    const mentioned = candidates.filter(variable => query.mentions.has(variable.name));
    const otherKeys = new Set(rules.slice(index + 1).map(other => other.input.key));
    const possible = forced ? eligible.filter(variable => variable.name === forced) : eligible;
    const matrixParameter = spec.inputs.find(operand => operand.type === 'symbolic');
    const preferred = Object.values(bindings).find(binding => binding.type === 'matrix')?.parameters ?? [];
    const named = variable => variable.name === input.key || input.aliases?.includes(variable.name);
    const weight = variable => (named(variable) ? 4 : 0) +
      (query.mentions.has(variable.name) && !otherKeys.has(variable.name) ? 8 : 0) +
      (input.type === 'symbolic' && preferred.includes(variable.name) ? 6 : 0) +
      (matrixParameter && variable.parameters?.some(name => !query.forced.symbolic || name === query.forced.symbolic) ? 12 : 0) -
      (otherKeys.has(variable.name) ? 2 : 0);
    const exact = mentioned.find(variable => variable.name === input.key);
    const requested = exact ? [exact] : mentioned.filter(variable => !otherKeys.has(variable.name));
    const choices = !forced && requested.length ? requested.filter(variable => eligible.includes(variable)) : possible;
    if (!forced && requested.length && !choices.length) return;
    const prioritized = choices.sort((first, second) => weight(second) - weight(first));
    const missingBinding = () => ({ name: forced ?? availableName(input.key, new Set([...occupied, ...boundNames])), type: input.type, missing: true });
    if (prioritized.length) {
      if (input.type === 'scalar' && !forced && !requested.length && !prioritized.some(named)) {
        collect(index + 1, { ...bindings, [input.key]: missingBinding() });
      }
      for (const variable of prioritized) collect(index + 1, { ...bindings, [input.key]: variable });
      return;
    }
    if (!forced && input.square && index === 0 && candidates.length && !eligible.length) return;
    if (intended?.type === 'unknown') {
      collect(index + 1, { ...bindings, [input.key]: { ...intended, type: input.type } });
      return;
    }
    collect(index + 1, { ...bindings, [input.key]: missingBinding() });
  }
  collect(0, {});
  return possibilities;
}

function inputName({ name, rows, columns, length, missing }) {
  if (missing) return `${name} (needed)`;
  if (rows !== undefined && columns !== undefined) return `${name} (${rows}×${columns})`;
  if (length !== undefined) return `${name} (length ${length})`;
  return name;
}

function render(spec, bindings, context, query) {
  const replacements = Object.fromEntries(Object.entries(bindings).map(([key, binding]) => [key, binding.name]));
  const occupied = new Set([...context.map(variable => variable.name), ...Object.values(replacements)]);
  for (const key of spec.locals ?? []) {
    const name = availableName(`_study_${key}`, occupied);
    occupied.add(name);
    replacements[key] = name;
  }
  replacements.ambientTest = spec.ambientInput && query.ambient
    ? `${replacements[spec.ambientInput]}.nrows() == ${BigInt(query.ambient)} and ` : '';
  const substitute = text => text.replace(/\{\{(\w+)\}\}/g, (whole, key) => Object.hasOwn(replacements, key) ? replacements[key] : whole);
  const missing = spec.inputs.filter(input => bindings[input.key].missing);
  const reminders = missing.map(input => `# TODO: Replace ${bindings[input.key].name} with your ${input.label}, or define it before evaluating.`);
  return {
    id: spec.id, templateId: spec.templateId, bindings,
    title: substitute(spec.title), description: substitute(spec.description), meaning: substitute(spec.meaning),
    requirements: spec.inputs.map(input => inputName(bindings[input.key])).join(' · '), conditions: spec.conditions,
    code: [...reminders, substitute(spec.code)].join('\n'),
  };
}

export function suggestMath(text, context, { explicit = true, custom = [] } = {}) {
  const query = parseSearch(text, context, explicit);
  if (!query || (!explicit && !query.terms.length)) return [];
  const customSpecs = custom.map(template => ({ id: template.id, title: template.name, templateId: template.id,
    phrases: [template.name, ...template.keywords, ...template.synonyms].map(keyword => normalize(keyword).split(' ')),
    code: template.command || template.code, description: template.explanation || template.description,
    meaning: template.interpretation || template.description, conditions: '',
    inputs: template.inputs.map(input => ({ key: input.name, type: input.type, label: input.description || input.type })),
  }));
  const groups = [...normalizedRegistry, ...customSpecs]
    .map(spec => ({ spec, relevance: score(query.terms, spec.phrases) }))
    .filter(match => match.relevance > 0)
    .sort((a, b) => b.relevance - a.relevance)
    .flatMap(({ spec }) => {
      const bindings = bind(spec, context, query);
      return bindings.length ? [{ spec, bindings }] : [];
    }).slice(0, 10);
  const primary = groups.map(({ spec, bindings }) => render(spec, bindings[0], context, query));
  const variants = groups.slice(0, 6).flatMap(({ spec, bindings }) => bindings.slice(1).map(binding => render(spec, binding, context, query)));
  return [...primary, ...variants].slice(0, 32);
}
