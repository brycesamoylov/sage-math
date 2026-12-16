const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/;
const identifier = /^[A-Za-z_][A-Za-z_0-9]*/;
const reserved = new Set('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case'.split(' '));

function rationalLiteral(literal) {
  const [mantissa, exponent = '0'] = literal.toLowerCase().split('e');
  const [whole, fractional = ''] = mantissa.split('.');
  const digits = (whole + fractional).replace(/^0+/, '');
  if (!digits) return '0';
  const scale = BigInt(exponent) - BigInt(fractional.length);
  return scale === 0n ? digits : `(${digits}*10^(${scale}))`;
}

function parseExpression(source, symbols) {
  let cursor = 0;
  let depth = 0;
  const peek = () => source[cursor];
  function atom() {
    if (++depth > 100) throw new Error('An entry is nested too deeply.');
    let result;
    if (peek() === '+' || peek() === '-') {
      const sign = source[cursor++];
      result = sign + atom();
    } else if (peek() === '(') {
      cursor += 1;
      result = `(${sum()})`;
      if (source[cursor++] !== ')') throw new Error(`Unclosed parentheses in “${source}”.`);
    } else {
      const literal = source.slice(cursor).match(number)?.[0];
      const name = literal ? undefined : source.slice(cursor).match(identifier)?.[0];
      if (!literal && !name) throw new Error(`Unsupported matrix entry “${source}”. Use numbers or simple symbolic expressions.`);
      cursor += (literal ?? name).length;
      if (literal) {
        result = rationalLiteral(literal);
      } else {
        if (reserved.has(name) && name !== 'lambda') throw new Error(`“${name}” is reserved in Sage code.`);
        const safeName = name === 'lambda' ? 'lambda_' : name;
        if (symbols.has(safeName) && symbols.get(safeName) !== name) throw new Error('Use either lambda or lambda_, since both map to the same name.');
        symbols.set(safeName, name);
        result = safeName;
      }
    }
    if (peek() === '^' || source.startsWith('**', cursor)) {
      cursor += peek() === '^' ? 1 : 2;
      result += `^${atom()}`;
    }
    depth -= 1;
    return result;
  }
  function product() {
    let value = atom();
    while (peek() === '*' || peek() === '/') {
      const operator = source[cursor++];
      const operand = atom();
      if (operator === '/' && /^[+-]*\(*0+\)*$/.test(operand)) {
        throw new Error(`Division by zero in “${source}”.`);
      }
      value += operator + operand;
    }
    return value;
  }
  function sum() {
    let value = product();
    while (peek() === '+' || peek() === '-') value += source[cursor++] + product();
    return value;
  }
  const code = sum();
  if (cursor !== source.length) throw new Error(`Unsupported matrix entry “${source}”. Use * for multiplication and no function calls.`);
  return code;
}

function rowsFromText(text) {
  if (text.startsWith('[') && /^\[\s*\[/.test(text)) {
    const contents = text.match(/^\[\s*(\[[^\[\]]*\](?:\s*,\s*\[[^\[\]]*\])*)\s*\]$/)?.[1];
    if (!contents) throw new Error('Use a list of rows such as [[1,2],[3,4]].');
    return [...contents.matchAll(/\[([^\[\]]*)\]/g)].map(match => match[1]);
  }
  return text.split(/[\n;]+/).filter(row => row.trim()).map(row => {
    row = row.trim();
    if (row.startsWith('[') && row.endsWith(']')) return row.slice(1, -1);
    if (row.includes('[') || row.includes(']')) throw new Error('Match the brackets around each row.');
    return row;
  });
}

function rowEntries(row) {
  const explicitSeparator = row.includes(',');
  const values = explicitSeparator ? row.split(',').map(entry => entry.trim().replace(/\s+(?=[-+*/^()])|(?<=[-+*/^()])\s+/g, '')) : row.trim().split(/\s+/);
  if (values.some(value => !value)) throw new Error('A matrix entry is missing.');
  return values;
}

export function parseMatrix(input) {
  if (input.length > 100000) throw new Error('Paste at most 100,000 characters at a time.');
  const text = input.trim().replace(/\r\n?/g, '\n').replace(/[−–]/g, '-').replace(/λ/g, 'lambda');
  if (!text) throw new Error('Paste at least one matrix entry.');
  const symbols = new Map();
  let split;
  let hasBar;
  const rows = rowsFromText(text).map(row => {
    const parts = row.split('|');
    if (parts.length > 2) throw new Error('Use one augmentation bar per row.');
    hasBar ??= parts.length === 2;
    if (hasBar !== (parts.length === 2)) throw new Error('Use an augmentation bar in every row.');
    const left = rowEntries(parts[0]);
    const right = hasBar ? rowEntries(parts[1]) : [];
    if (hasBar) {
      split ??= left.length;
      if (split !== left.length) throw new Error('The augmentation bar must follow the same column in every row.');
    }
    return [...left, ...right].map(entry => parseExpression(entry, symbols));
  });
  const columns = rows[0].length;
  if (rows.some(row => row.length !== columns)) throw new Error('Every row must have the same number of entries.');
  return { rows, columns, split, symbols, warnings: rows.length === 1 && columns > 1 && !hasBar
    ? ['The input has one row. Select Vector or Column matrix if these entries represent a column.'] : [] };
}

export function matrixCode(result, name = 'A', kind = 'matrix') {
  if (!identifier.test(name) || name.match(identifier)[0] !== name || reserved.has(name) || ['matrix', 'vector', 'QQ', 'SR', 'var'].includes(name)) {
    throw new Error('Choose a valid Sage variable name, such as A or b.');
  }
  const { rows, columns, split, symbols } = result;
  const ring = symbols.size ? 'SR' : 'QQ';
  const alias = new Map();
  const used = new Set([...symbols.keys(), name, 'QQ', 'SR', 'var', 'matrix', 'vector']);
  for (const key of symbols.keys()) {
    if (!['QQ', 'SR', 'var', 'matrix', 'vector'].includes(key)) continue;
    let replacement = `${key}_symbol`;
    while (used.has(replacement)) replacement += '_';
    used.add(replacement);
    alias.set(key, replacement);
  }
  const rename = entry => entry.replace(/[a-zA-Z_]\w*/g, token => alias.get(token) ?? token);
  const declarations = [...symbols].map(([key, symbol]) => {
    const constructor = symbol === 'lambda' ? "SR.var('lambda_', latex_name=r'\\lambda')" : `SR.var('${symbol}')`;
    return `${alias.get(key) ?? key} = ${constructor}`;
  }).join('\n');
  const prefix = declarations ? declarations + '\n\n' : '';
  if (kind === 'vector' || kind === 'row' || kind === 'column') {
    if (split || (rows.length > 1 && columns > 1)) throw new Error('Vector input must have a single row or column and no augmentation bar.');
    const entries = rows.flat().map(rename);
    if (kind === 'vector') return `${prefix}${name} = vector(${ring}, [${entries.join(', ')}])`;
    if (kind === 'row') return `${prefix}${name} = matrix(${ring}, [[${entries.join(', ')}]])`;
    return `${prefix}${name} = matrix(${ring}, [${entries.map(entry => `[${entry}]`).join(', ')}])`;
  }
  const body = rows.map(row => `    [${row.map(rename).join(', ')}]`).join(',\n');
  return `${prefix}${name} = matrix(${ring}, [\n${body}\n])${split ? `\n${name}.subdivide([], [${split}])  # Mark the augmented columns.` : ''}`;
}
