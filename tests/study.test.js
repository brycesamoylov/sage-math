import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeContext, chooseBindings, renderTemplate } from '../src/services/context-analyzer.js';
import { interpretRref } from '../src/services/interpretation.js';
import { searchTemplates } from '../src/services/keyword-engine.js';
import { matrixCode, parseMatrix } from '../src/services/matrix-parser.js';
import { recognizeProblem } from '../src/services/problem-parser.js';
import { defaultShortcuts, normalizeShortcut, validateShortcuts } from '../src/services/shortcuts.js';
import { createStorage, exportWorksheet, importWorksheet } from '../src/services/storage.js';
import { builtInTemplates, validateTemplate } from '../src/services/templates.js';
import relationships from '../src/data/mathematical-relationships.json' with { type: 'json' };

const template = id => builtInTemplates.find(entry => entry.id === id);

test('keyword matching ranks exact terms, aliases, prefixes, and common misspellings', () => {
  const queries = { rref: 'rref', rre: 'rref', determinant: 'determinant', determiant: 'determinant', inverse: 'inverse',
    rank: 'rank', nullspace: 'null-space', 'null space': 'null-space', 'column space': 'column-space', 'row space': 'row-space',
    eigenvalues: 'eigenvalues', 'eigen vectors': 'eigenvectors', eigvec: 'eigenvectors', eig: 'eigenvalues', eigen: 'eigenvalues',
    transpose: 'transpose', independent: 'linear-independence', invertible: 'invertible', 'solve system': 'particular-solution',
    pivots: 'pivots', nullity: 'nullity', span: 'span', 'characteristic polynomial': 'charpoly',
    'characteristic equation': 'characteristic-equation', 'pivot columns': 'pivots', 'reduced row echelon': 'rref' };
  for (const [query, id] of Object.entries(queries)) assert.equal(searchTemplates(query, builtInTemplates)[0]?.id, id, query);
  assert.deepEqual(searchTemplates('gibberish penguin', builtInTemplates), []);
});

test('problem recognition identifies requested methods and exposes ambiguity', () => {
  const problems = {
    'Find a basis for the null space of A.': 'null-space',
    'Determine whether the vectors are linearly independent.': 'linear-independence',
    'Does b belong to the span of the columns of A?': 'span',
    'Find all eigenvalues of A.': 'eigenvalues',
    'Determine whether A is diagonalizable.': 'diagonalization',
    'Find the dimension of the column space.': 'dimension',
    'Determine whether Ax = b is consistent.': 'consistency',
    'Find the general solution.': 'general-solution', 'Find the free variables.': 'free-variables',
    'Does this matrix span R3?': 'spans-codomain', 'Determine whether the transformation is one-to-one.': 'one-to-one',
    'Determine whether the transformation is onto.': 'onto', 'Find the geometric multiplicity.': 'geometric-multiplicity',
    'Find the algebraic multiplicity.': 'algebraic-multiplicity',
  };
  for (const [problem, id] of Object.entries(problems)) {
    assert.deepEqual(recognizeProblem(problem, builtInTemplates).map(entry => entry.id), [id], problem);
  }
  assert.deepEqual(recognizeProblem('Find the eigenvectors and eigenvalues of B.', builtInTemplates).map(entry => entry.id), ['eigenvectors', 'eigenvalues']);
  assert.ok(recognizeProblem('Find eig', builtInTemplates).some(entry => entry.id === 'eigenvectors'));
  assert.deepEqual(recognizeProblem('Can you help me choose dinner?', builtInTemplates), []);
});

test('matrix parser converts common numeric formats, including exact decimals', () => {
  const formats = ['1 2 3\n4 5 6', '1,2,3\n4,5,6', '[[1,2,3],\n[4,5,6]]', '[1 2 3]\n[4 5 6]', '1\t2\t3\r\n4\t5\t6'];
  for (const input of formats) {
    const parsed = parseMatrix(input);
    assert.deepEqual(parsed.rows, [['1', '2', '3'], ['4', '5', '6']]);
    assert.equal(matrixCode(parsed), 'A = matrix(QQ, [\n    [1, 2, 3],\n    [4, 5, 6]\n])');
  }
  assert.equal(matrixCode(parseMatrix('−1/2, 0.10, -2e-3'), 'v', 'vector'), 'v = vector(QQ, [-1/2, (10*10^(-2)), -(2*10^(-3))])');
  assert.equal(matrixCode(parseMatrix('1\n2'), 'v', 'row'), 'v = matrix(QQ, [[1, 2]])');
  assert.equal(matrixCode(parseMatrix('1 2'), 'v', 'column'), 'v = matrix(QQ, [[1], [2]])');
});

test('matrix parser handles augmented and symbolic entries and rejects unsafe or ambiguous input', () => {
  const parsed = parseMatrix('k + 1, -t | 1/3\nlambda, (2*k)^2 | 0.5');
  assert.equal(parsed.split, 2);
  assert.deepEqual([...parsed.symbols], [['k', 'k'], ['t', 't'], ['lambda_', 'lambda']]);
  assert.match(matrixCode(parsed, 'B'), /lambda_ = SR\.var\('lambda_', latex_name=r'\\lambda'\)[\s\S]+B = matrix\(SR[\s\S]+B\.subdivide\(\[\], \[2\]\)/);
  assert.equal(parseMatrix('1 2').warnings.length, 1);
  for (const [input, error] of [
    ['1 2\n3', /same number/], ['1 | 2\n3 4', /every row/], ['1 | 2 3\n4 5 | 6', /same column/],
    ['[1,,2]', /missing/], ['[[1,2],[3,4]', /list of rows/], ['1/0', /Division by zero/],
    ['alert(1)', /function calls/], ['x.constructor', /Unsupported/], ['1+2; window.open()', /function calls/], ['import', /reserved/],
  ]) assert.throws(() => parseMatrix(input), error, input);
  assert.throws(() => matrixCode(parseMatrix('1'), 'a; print(1)'), /valid Sage variable/);
  assert.throws(() => matrixCode(parseMatrix('1 2\n3 4'), 'b', 'vector'), /single row or column/);
});

test('context uses matrix and vector definitions with safe fallback names', () => {
  const context = analyzeContext(['# A = matrix([[8]])\nB = matrix(QQ, [[1,2],[3,4]])', 'b = vector(QQ, [5,6])\n"""\nF = matrix([[9]])\n"""\nA = 5']);
  assert.deepEqual(context, [{ name: 'A', type: 'scalar' }, { name: 'b', type: 'vector', length: 2 }, { name: 'B', type: 'matrix', rows: 2, columns: 2 }]);
  assert.equal(renderTemplate(template('eigenvalues'), context, { compact: true }), 'B.eigenvalues()');
  assert.equal(renderTemplate(template('particular-solution'), context, { compact: true }), 'B.solve_right(b)');
  assert.match(renderTemplate(template('eigenvalues'), context), /^# Sage lists eigenvalues/);
  const more = analyzeContext(['A = matrix([[1]])', 'B = matrix([[2]])', 'C = B']);
  assert.equal(chooseBindings(template('eigenvalues'), more, 'Find eigenvalues of B').A.name, 'B');
  assert.match(renderTemplate(template('multiplication'), analyzeContext(['B = matrix([[1]])'])), /B_ = matrix\(QQ/);
  const symbolic = analyzeContext(["t = var('t')"]);
  assert.match(renderTemplate(template('singular-parameter'), symbolic), /\[\[t, 2\], \[3, t - 1\]\]/);
});

test('relationships and templates have complete valid data and related references', () => {
  const identifiers = new Set(builtInTemplates.map(template => template.id));
  assert.equal(identifiers.size, builtInTemplates.length);
  for (const entry of builtInTemplates) {
    assert.equal(validateTemplate(entry).id, entry.id);
    assert.doesNotMatch(renderTemplate(entry, []), /\{\{/);
    for (const related of entry.related) assert.ok(identifiers.has(related), related);
  }
  assert.equal(relationships.length, 15);
  for (const concept of relationships) {
    for (const field of ['definition', 'commands', 'conditions', 'interpretation', 'mistakes', 'example']) assert.ok(concept[field]);
    for (const related of concept.related) assert.ok(identifiers.has(related), related);
  }
});

test('RREF interpretation distinguishes consistent, inconsistent, and homogeneous systems', () => {
  const guidance = interpretRref('[1 0 3]\n[0 1 -2]\n[0 0 0]');
  assert.match(guidance.join(' '), /Rank: 2.*columns \(counting from 1\): 1, 2.*Nullity: 1.*dependent.*dimension 2 in R\^3.*infinitely many/);
  assert.match(interpretRref('[1 0 3]\n[0 1 -2]', { augmented: true }).join(' '), /unique solution/);
  assert.match(interpretRref('[1 2 0]\n[0 0 1]', { augmented: true }).join(' '), /contradictory row/);
  assert.match(interpretRref('[1 2 3]\n[0 0 0]', { augmented: true }).join(' '), /infinitely many/);
  assert.throws(() => interpretRref('[1 0 3]\n[0 2 -2]'), /not in reduced/);
});

test('shortcut validation avoids duplicates and keeps defaults usable', () => {
  assert.deepEqual(validateShortcuts(defaultShortcuts), defaultShortcuts);
  assert.equal(normalizeShortcut('shift+ctrl+m'), 'Ctrl+Shift+M');
  assert.throws(() => validateShortcuts({ ...defaultShortcuts, matrix: 'Ctrl+K' }), /already used/);
  assert.throws(() => validateShortcuts({ ...defaultShortcuts, matrix: 'M' }), /modifier/);
});

test('storage persists worksheet and preferences and round-trips the two file formats', () => {
  let saved;
  const memory = { getItem: () => saved, setItem: (_key, value) => { saved = value; } };
  const cells = ['A = matrix(QQ, [[1]])', '', 'print(A)\n'];
  const store = createStorage(memory);
  store.saveCells(cells);
  store.checkpoint(cells, 'Manual checkpoint');
  store.state.prefs.study = false;
  store.state.favorites.push('rref');
  store.useTemplate('rref');
  const reloaded = createStorage(memory).state;
  assert.deepEqual(reloaded.cells, cells);
  assert.deepEqual(reloaded.favorites, ['rref']);
  assert.deepEqual(reloaded.recent, ['rref']);
  assert.equal(reloaded.prefs.study, false);
  assert.equal(reloaded.history[0].label, 'Manual checkpoint');
  assert.deepEqual(importWorksheet(exportWorksheet(cells, 'json'), 'worksheet.json'), cells);
  assert.deepEqual(importWorksheet(exportWorksheet(cells, 'sage'), 'worksheet.sage'), cells);
  assert.throws(() => importWorksheet('{"version": 3}', 'worksheet.json'), /version 1/);
});
