const rational = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:\/[+-]?\d+)?$/;

function classifyEntry(value) {
  if (!rational.test(value)) throw new Error('Use numeric entries written as integers, decimals, or fractions.');
  const [numerator, denominator = '1'] = value.split('/');
  const [integer, decimals = ''] = numerator.split('.');
  const sign = numerator.startsWith('-') ? -1n : 1n;
  const scaled = sign * BigInt((integer.replace(/[+-]/g, '') + decimals) || '0');
  const divisor = BigInt(denominator) * 10n ** BigInt(decimals.length);
  if (divisor === 0n) throw new Error('A denominator cannot be zero.');
  if (!scaled) return 0;
  return scaled === divisor ? 1 : 2;
}

export function interpretRref(text, { augmented = false } = {}) {
  if (!text.trim() || text.length > 12000) throw new Error('Enter a numeric RREF of at most 12,000 characters.');
  const rows = text.trim().replaceAll('−', '-').split(/\r?\n/).filter(row => row.trim()).map(row =>
    row.trim().replace(/^\[/, '').replace(/\]$/, '').trim().split(/[\s,|]+/).map(classifyEntry));
  const width = rows[0].length;
  if (rows.some(row => row.length !== width)) throw new Error('Use the same number of entries in each row.');
  if (augmented && width < 2) throw new Error('An augmented system needs a coefficient column and a right-hand-side column.');
  const pivots = [];
  let zeroRow = false;
  for (const [index, row] of rows.entries()) {
    const pivot = row.findIndex(Boolean);
    if (pivot === -1) {
      zeroRow = true;
      continue;
    }
    if (zeroRow || pivot <= (pivots.at(-1) ?? -1) || row[pivot] !== 1 || rows.some((other, i) => i !== index && other[pivot] !== 0)) {
      throw new Error('The matrix is not in reduced row echelon form. Evaluate A.rref() first.');
    }
    pivots.push(pivot);
  }
  const variables = width - Number(augmented);
  const coefficientPivots = pivots.filter(pivot => pivot < variables);
  const free = Array.from({ length: variables }, (_, index) => index).filter(index => !coefficientPivots.includes(index));
  const indices = values => values.map(value => value + 1).join(', ') || 'none';
  const rank = coefficientPivots.length;
  const lines = [
    `${augmented ? 'Coefficient rank' : 'Rank'}: ${rank}. Pivot columns (counting from 1): ${indices(coefficientPivots)}.`,
    `Nullity: ${free.length}. Free variable indices in the coefficient matrix: ${indices(free)}.`,
    `The coefficient columns are linearly ${free.length ? 'dependent' : 'independent'}. Their span has dimension ${rank} in R^${rows.length}.`,
  ];
  if (augmented && pivots.includes(variables)) {
    lines.push('The last column contains a pivot, giving a contradictory row and no solutions.');
  } else if (augmented) {
    lines.push(free.length ? 'The system is consistent and has infinitely many solutions over the reals.' : 'The system is consistent and has a unique solution.');
  } else {
    lines.push(free.length ? 'The homogeneous system has infinitely many solutions over the reals.' : 'The homogeneous system has only the zero solution.');
  }
  return lines;
}

export function guidanceForOutput(cell, template) {
  const output = cell.host.querySelector('.sagecell_sessionOutput');
  if (!output || output.querySelector('.sagecell_pyerr')) return null;
  const lines = [];
  let title = 'Study guidance';
  if (template) lines.push(template.interpretation);
  const ending = cell.getCode().split('\n').filter(line => line.trim() && !line.trimStart().startsWith('#')).at(-1) ?? '';
  if (/^\s*(?:(?:show|print)\(\s*)?[A-Za-z_]\w*\.rref\(\)(?:\s*\))?\s*$/.test(ending)) {
    const text = [...output.querySelectorAll('pre')].at(-1)?.textContent;
    if (text?.trim().startsWith('[')) {
      try {
        lines.push(...interpretRref(text));
        title = 'Study guidance · treating the result as a coefficient matrix';
      } catch { /* The manual interpreter accepts numeric text when display output is typeset. */ }
    }
  }
  return lines.length ? { title, lines } : null;
}
