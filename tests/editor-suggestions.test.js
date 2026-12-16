import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeContext } from '../src/services/context-analyzer.js';
import { editorQuery, editorSuggestions, suggestMath } from '../src/services/editor-suggestions.js';

const rectangular = 'A = matrix(QQ, [[1,2,3,0],\n                [0,1,-2,4],\n                [0,0,0,0]])';
const square = 'B = matrix(QQ, [[1,2],[3,4]])';
const makeContext = (...codes) => analyzeContext(codes);
const names = list => list.map(entry => entry.id);

function first(query, context = []) {
  return suggestMath(query, context)[0];
}

test('detects matrix shapes, symbolic parameters, and vector lengths without evaluating worksheet code', () => {
  const context = makeContext("var('k t')\nR.<p> = PolynomialRing(QQ)\nA = matrix(SR, [[k, 1],\n  [2, t]])\nA_copy = A\nY = zero_matrix(QQ, 3, 5)\nb = vector(QQ, [2, 3, 4])\nz = identity_matrix(4)\n# Fake = matrix([[0]])");
  const byName = Object.fromEntries(context.map(item => [item.name, item]));
  assert.deepEqual(byName.A, { type: 'matrix', name: 'A', rows: 2, columns: 2, parameters: ['k', 't'] });
  assert.equal(byName.A_copy.rows, 2);
  assert.equal(byName.Y.columns, 5);
  assert.equal(byName.z.columns, 4);
  assert.equal(byName.p.type, 'symbolic');
  assert.equal(byName.b.length, 3);
  assert.equal(byName.Fake, undefined);
  assert.equal(makeContext('Z = zero_matrix(QQ, 2, n)')[0].columns, undefined);
});

test('basis, dimensions and eigenbasis use weighted, order-independent matching', () => {
  const context = makeContext(rectangular, square);
  assert.deepEqual(names(suggestMath('basis', context)).slice(0, 4), ['column-space-basis','null-space-basis','row-space-basis','basis-test']);
  for (const query of ['basis null', 'null basis', 'BASIS NUL', 'basis nll', 'Nul(A)', 'find a basis for the null space of A']) {
    assert.equal(first(query, context)?.id, 'null-space-basis', query);
  }
  assert.deepEqual(names(suggestMath('dimension', context)).slice(0, 3), ['column-dimension','null-dimension','ambient-dimension']);
  assert.equal(first('col dimension', context).id, 'column-dimension');
  assert.equal(first('DIMENSION NULL', context).id, 'null-dimension');
  assert.equal(first('eigen basis', context).id, 'eigenspace-basis');
  assert.equal(first('determinatn', context).id, 'determinant');
  assert.equal(first('P D', context).id, 'diagonalization');
  assert.equal(first('Col(A)', context).bindings.A.name, 'A');
  assert.equal(first('penguin algebra waffles', context), undefined);
});

test('binds compatible operands, exposes alternatives, and avoids redefining names', () => {
  const context = makeContext(rectangular, square, 'b = vector(QQ, [4,5,6])', 'c = vector(QQ, [4,5])', 'def _study_parametric():\n    return 42');
  assert.equal(first('eigenvalues', context).code, 'show(B.charpoly())\nshow(B.eigenvalues())');
  for (const [term, id] of [['inverse', 'inverse'], ['determinant', 'determinant'], ['eigenvalues', 'eigenvalues'], ['diagonalizable', 'diagonalization']]) {
    assert.ok(!suggestMath(term, makeContext(rectangular)).some(entry => entry.id === id), term);
    assert.equal(suggestMath(term, context).find(entry => entry.id === id)?.bindings.A.name, 'B', term);
  }
  assert.match(first('belongs b', context).code, /show\(b in A\.column_space\(\)\)/);
  assert.match(first('belongs c', context).code, /show\(c in B\.column_space\(\)\)/);
  assert.match(first('span ℝ³', context).code, /nrows\(\) == 3 and A\.rank\(\) == A\.nrows\(\)/);
  assert.match(first('free variables', context).code, /range\(A\.ncols\(\)\) if i not in A\.pivots\(\)/);
  assert.match(first('general solution', context).code, /def _study_parametric_input[\s\S]*enumerate\(directions, 1\)/);
  assert.match(first('general solution', makeContext(square)).code, /^# TODO: Replace b with your/);
  assert.doesNotMatch(first('general solution', makeContext(square)).code, /matrix\(QQ, \[/);
  assert.match(first('Nul(Z)', context).code, /^# TODO: Replace Z[\s\S]*Z\.right_kernel\(\)/);
  const all = suggestMath('rref', context).filter(entry => entry.id === 'rref');
  assert.deepEqual(all.slice(0, 2).map(entry => entry.bindings.A.name), ['A', 'B']);
  assert.equal(first('rref B', context).bindings.A.name, 'B');
  assert.equal(first('Ax=0', context).id, 'homogeneous');
  assert.equal(first('Ax=b', context).id, 'consistency');
  assert.equal(first('Ax=b', context).bindings.b.name, 'b');
  assert.ok(suggestMath('Ax=b', context).every(entry => entry.id !== 'homogeneous'));
  assert.equal(first('det k', makeContext("k = var('k')\nA = matrix(SR, [[k,1],[1,k]])")).id, 'symbolic-det');
  assert.equal(first('det k', makeContext("k = var('k')\nA = matrix(SR, [[k,1],[1,k]])")).bindings.k.name, 'k');
});

test('completion only targets standalone terms and requires a manual request for ambiguous syntax', () => {
  const definition = rectangular + '\n';
  for (const line of ['A.eigenvalues()', 'A = matrix(QQ, [[1]])', '# basis', 'print("basis")', 'if basis', 'A ^ rank','A - rank']) {
    const code = definition + line;
    assert.equal(editorQuery(code, code.length, code.length, false), null, line);
  }
  for (const fragment of ['A.eig', 'Ax=0', 'Ax=b']) {
    const code = definition + fragment;
    assert.equal(editorQuery(code, code.length, code.length, false), null, fragment);
    assert.equal(editorQuery(code, code.length, code.length, true).text, fragment);
  }
  const code = definition + '  basis\nprint(A)';
  const end = code.indexOf('\nprint');
  const query = editorQuery(code, end, end, false);
  assert.equal(code.slice(0, query.from), definition + '  ');
  assert.equal(code.slice(query.from, query.to), 'basis');
  assert.equal(code.slice(query.to), '\nprint(A)');
  assert.equal(query.indent, '  ');
  const multi = 'def x():\n    """\n    basis';
  assert.equal(editorQuery(multi, multi.length, multi.length, false), null);
  const continued = 'B = matrix(QQ, [\n  basis';
  assert.equal(editorQuery(continued, continued.length, continued.length, false), null);
});

test('every registry entry provides a method, interpretation, operands and complete code when bound', () => {
  const ids = new Set(editorSuggestions.map(entry => entry.id));
  assert.equal(ids.size, editorSuggestions.length);
  for (const entry of editorSuggestions) {
    assert.ok(entry.title && entry.description && entry.meaning && entry.keywords.length, entry.id);
    const inputs = new Set(entry.inputs.map(input => input.key));
    const bindings = new Set([...inputs, ...(entry.locals ?? []), 'ambientTest']);
    for (const [, token] of entry.code.matchAll(/\{\{(\w+)\}\}/g)) assert.ok(bindings.has(token), `${entry.id} ${token}`);
    assert.ok(entry.code.trim(), entry.id);
  }
});
