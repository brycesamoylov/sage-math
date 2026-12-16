const constructors = {
  matrix: 'matrix', Matrix: 'matrix', identity_matrix: 'matrix', diagonal_matrix: 'matrix', zero_matrix: 'matrix',
  block_matrix: 'matrix', random_matrix: 'matrix', vector: 'vector', Vector: 'vector', zero_vector: 'vector',
  random_vector: 'vector', var: 'symbolic', 'SR.var': 'symbolic', SR: 'symbolic', QQ: 'scalar', ZZ: 'scalar', RR: 'scalar', RDF: 'scalar',
};

export function maskCode(code) {
  return code.replace(/'''[\s\S]*?(?:'''|$)|"""[\s\S]*?(?:"""|$)|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|#[^\n]*/g,
    text => text.replace(/[^\n]/g, ' '));
}

export function delimiterDepth(text) {
  let depth = 0;
  for (const character of text) {
    if ('([{'.includes(character)) depth += 1;
    else if (')]}'.includes(character)) depth = Math.max(0, depth - 1);
  }
  return depth;
}

function topLevelItems(text) {
  const items = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === ',' && depth === 0) {
      items.push(text.slice(start, index).trim());
      start = index + 1;
    }
    if ('([{'.includes(char)) depth += 1;
    if (')]}'.includes(char)) depth -= 1;
  }
  const rest = text.slice(start).trim();
  if (rest) items.push(rest);
  return items;
}

function dimensions(constructor, expression) {
  const args = topLevelItems(expression.match(/^[^(]+\(([\s\S]*)\)\s*$/)?.[1] ?? '');
  const integers = args.map(arg => /^\d+$/.test(arg) && Number.isSafeInteger(Number(arg)) ? Number(arg) : undefined);
  const firstData = args[0]?.startsWith('[') || integers[0] !== undefined ? 0 : 1;
  const data = args[firstData];
  const entries = data?.startsWith('[') && data.endsWith(']') ? topLevelItems(data.slice(1, -1)) : undefined;
  if (['vector', 'Vector'].includes(constructor) && entries) return { length: entries.length };
  if (['vector', 'Vector', 'zero_vector', 'random_vector'].includes(constructor) && integers[firstData] !== undefined) return { length: integers[firstData] };
  if (constructor === 'identity_matrix' && integers[firstData] !== undefined) return { rows: integers[firstData], columns: integers[firstData] };
  if (constructor === 'diagonal_matrix' && entries) return { rows: entries.length, columns: entries.length };
  if (['matrix', 'Matrix'].includes(constructor) && entries && entries.every(row => row.startsWith('[') && row.endsWith(']'))) {
    const lengths = entries.map(row => topLevelItems(row.slice(1, -1)).length);
    if (lengths.length && lengths.every(length => length === lengths[0])) return { rows: lengths.length, columns: lengths[0] };
  }
  if (['matrix', 'Matrix', 'zero_matrix', 'random_matrix'].includes(constructor) && integers[firstData] !== undefined) {
    const rows = integers[firstData];
    const columns = integers[firstData + 1] ?? (args.length === firstData + 1 ? rows : undefined);
    return { rows, columns };
  }
  return {};
}

function logicalLines(code) {
  const rawLines = code.split('\n');
  const maskedLines = maskCode(code).split('\n');
  const result = [];
  let text = '';
  let raw = '';
  for (const [index, line] of maskedLines.entries()) {
    if (!text && !line.trim()) continue;
    text += line;
    raw += rawLines[index];
    if (line.trimEnd().endsWith('\\') || delimiterDepth(text)) {
      text += '\n';
      raw += '\n';
    } else {
      result.push([text, raw]);
      text = raw = '';
    }
  }
  return result;
}

export function analyzeContext(codes) {
  const variables = new Map();
  const remember = (name, info) => {
    variables.delete(name);
    variables.set(name, { ...info, name });
  };
  for (const code of codes) {
    for (const [line, raw] of logicalLines(code)) {
      const declaration = line.match(/^(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)\b/)?.[1];
      if (declaration) {
        remember(declaration, { type: 'unknown' });
        continue;
      }
      const polynomial = line.match(/^([A-Za-z_]\w*)\.\<([A-Za-z_]\w*)\>\s*=\s*PolynomialRing\(/);
      if (polynomial) {
        remember(polynomial[1], { type: 'unknown' });
        remember(polynomial[2], { type: 'symbolic' });
        continue;
      }
      const declared = raw.match(/^var\s*\(\s*(['"])([A-Za-z_\w, ]+)\1/)?.[2];
      if (declared) {
        for (const name of declared.split(/[ ,]+/).filter(Boolean)) remember(name, { type: 'symbolic' });
        continue;
      }
      const match = line.match(/^([A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*)\s*=\s*(?![=])([\s\S]+)$/);
      if (!match) continue;
      const [, names, expression] = match;
      const constructor = expression.match(/^([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)\s*\(/)?.[1];
      const alias = variables.get(expression.trim());
      const inferred = /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?(?:\s*\/\s*\d+)?\s*$/.test(expression) ? 'scalar' : 'unknown';
      const type = (constructor && Object.hasOwn(constructors, constructor) && constructors[constructor]) || alias?.type || inferred;
      const info = alias ? { ...alias } : { type, ...dimensions(constructor, expression) };
      if (type === 'matrix' && !alias) {
        const parameters = [...new Set(expression.match(/\b[A-Za-z_]\w*\b/g) ?? [])].filter(name => variables.get(name)?.type === 'symbolic');
        if (parameters.length) info.parameters = parameters;
      }
      const assigned = names.split(/\s*,\s*/);
      for (const name of assigned) remember(name, assigned.length === 1 || type === 'symbolic' ? info : { type: 'unknown' });
    }
  }
  return [...variables.values()].reverse();
}

export function chooseBindings(template, context, query = '') {
  const mentioned = query.match(/\b[A-Za-z_]\w*\b/g) ?? [];
  const used = new Set();
  return Object.fromEntries(template.inputs.map(input => {
    const candidates = context.filter(variable => variable.type === input.type && !used.has(variable.name));
    const explicit = candidates.filter(variable => mentioned.includes(variable.name));
    const choice = explicit.find(variable => variable.name === input.name) ?? explicit[0] ??
      candidates.find(variable => variable.name === input.name) ?? candidates[0];
    let name = choice?.name ?? input.name;
    const occupied = new Set(context.map(variable => variable.name));
    if (!choice) while (used.has(name) || occupied.has(name)) name += '_';
    used.add(name);
    return [input.name, { name, existing: Boolean(choice) }];
  }));
}

export function renderTemplate(template, context, { compact = false, query = '', bindings = chooseBindings(template, context, query) } = {}) {
  const substitute = code => code.replace(/\{\{([A-Za-z_]\w*)\}\}/g, (whole, key) => bindings[key]?.name ?? whole);
  const body = substitute(compact && template.command ? template.command : template.code);
  if (compact && template.command) return body;
  const definitions = template.inputs.filter(input => !bindings[input.name]?.existing && input.example).map(input =>
    `${bindings[input.name]?.name ?? input.name} = ${substitute(input.example)}`);
  return [...(definitions.length ? ['# Example inputs. Edit these values for your problem.', ...definitions, ''] : []), body].join('\n');
}
