import { expect, test } from '@playwright/test';
import { builtInTemplates } from '../src/services/templates.js';
import { analyzeContext, renderTemplate } from '../src/services/context-analyzer.js';
import { editorSuggestions, suggestMath } from '../src/services/editor-suggestions.js';
import { matrixCode, parseMatrix } from '../src/services/matrix-parser.js';

test.skip(!process.env.SAGE_LIVE, 'Run npm run test:live for the real SageMathCell integration.');
test.setTimeout(180000);

async function evaluate(page, index, code, { key, output } = {}) {
  const cell = page.locator('.worksheet-cell').nth(index);
  const editor = cell.locator('.CodeMirror');
  await editor.waitFor({ timeout: 30000 });
  await editor.evaluate((node, value) => {
    node.CodeMirror.setValue(value);
    node.CodeMirror.focus();
  }, code);
  if (key) await page.keyboard.press(key);
  else await cell.getByRole('button', { name: 'Evaluate', exact: true }).click();
  const terms = page.getByRole('button', { name: 'Accept', exact: true });
  await terms.waitFor({ timeout: 2500 }).catch(() => {});
  if (await terms.isVisible()) {
    if (process.env.SAGE_ACCEPT_TERMS !== '1') throw new Error('Review the SageMathCell terms in the browser. Set SAGE_ACCEPT_TERMS=1 only if you accept them.');
    await terms.click();
  }
  if (output) {
    const result = cell.locator('.sagecell_sessionOutput');
    await expect.poll(async () => {
      const error = result.locator('.sagecell_pyerr');
      if (await error.isVisible()) throw new Error(await error.innerText());
      return await result.count() ? await result.innerText() : '';
    }, { timeout: 75000 }).toMatch(output);
  }
  await expect(cell.locator('.sagecell_spinner').last()).toBeHidden({ timeout: 75000 });
  return cell;
}

test('real linked computations, graphics, and every built-in example', async ({ page }) => {
  await page.goto('/');
  await evaluate(page, 0, 'A = matrix(QQ, [[1, 2], [3, 4]])\nprint("det", A.det())', { output: 'det -2' });
  await evaluate(page, 1, 'print("rank", A.rank())\nprint("inverse", (A * A.inverse()).is_one())', { key: 'Control+Enter', output: 'inverse True' });
  await page.getByRole('button', { name: '+ Add cell' }).click();
  await evaluate(page, 9, 'print("dynamic", A.rref().is_one())', { output: 'dynamic True' });
  const plot = await evaluate(page, 2, 'show(plot(x^2, (x, -2, 2)))', { key: 'Shift+Enter' });
  await expect(plot.locator('.sagecell_sessionOutput img:not(.sagecell_spinner)')).toBeVisible({ timeout: 30000 });

  const interactive = page.locator('.worksheet-cell').nth(5);
  await interactive.locator('.CodeMirror').evaluate(node => {
    node.CodeMirror.setValue('eig');
    node.CodeMirror.setCursor({ line: 0, ch: 3 });
    node.CodeMirror.focus();
  });
  await page.keyboard.press('Control+Space');
  await expect(page.locator('.CodeMirror-hints.math-suggestions')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect.poll(() => interactive.locator('.CodeMirror').evaluate(node => node.CodeMirror.getValue())).toBe('show(A.charpoly())\nshow(A.eigenvalues())');

  const conversion = matrixCode(parseMatrix('k, lambda | 1/2\nt, 0.5 | -2'), 'Converted');
  await evaluate(page, 4, conversion + '\nprint("imported", Converted.nrows(), Converted.ncols(), bool(Converted[0,2] == 1/2), bool(Converted[1,1] == 1/2))',
    { output: 'imported 2 3 True True' });
  const reduction = await evaluate(page, 6, 'R = matrix(QQ, [[1, 0, 3], [0, 1, -2], [0, 0, 0]])\nprint(R.rref())', { output: /\[\s*1\s+0\s+3\s*\]/ });
  await reduction.getByText('Study guidance · treating the result as a coefficient matrix').click();
  await expect(reduction.getByText(/Rank: 2\./)).toBeVisible();

  const assertions = {
    'general-solution': 'assert A * A.solve_right(b) == b and A.right_kernel().dimension() == 1',
    'linear-independence': 'assert A.rank() == 2 and A.ncols() == 3',
    'diagonalization': 'assert eigen_matrix == eigenvectors * diagonal * eigenvectors.inverse()',
    'diagonal-power': 'assert power == eigen_matrix^n',
    'singular-parameter': 'assert A.det().subs({k: 3}) == 0 and A.det().subs({k: -2}) == 0',
    'steady-state': 'assert P * constraints.solve_right(rhs) == constraints.solve_right(rhs)',
    'pagerank': 'assert sum(ranks) == 1 and all(r > 0 for r in ranks)',
    'image-compression': 'assert approximation.dimensions() == grayscale.dimensions()',
    'svd': 'assert (real_matrix - left * singular * right.transpose()).norm() < 1e-12',
    'least-squares': 'assert transposed * (b - A * coefficients) == zero_vector(QQ, A.ncols())',
  };
  const cases = builtInTemplates.map(template => [template.id,
    renderTemplate(template, []) + (assertions[template.id] ? `\n${assertions[template.id]}` : '')]);
  const diagonal = builtInTemplates.find(template => template.id === 'diagonalization');
  const diagonalCode = renderTemplate(diagonal, []);
  cases.push(['defective-eigenbasis', diagonalCode.replace('[[2, 1], [1, 2]]', '[[2, 1], [0, 2]]') + '\nassert len(eigenvector_columns) == 1']);
  cases.push(['complex-eigenbasis', diagonalCode.replace('[[2, 1], [1, 2]]', '[[0, -1], [1, 0]]').replace('field = QQ', 'field = QQbar') + '\nassert eigen_matrix == eigenvectors * diagonal * eigenvectors.inverse()']);
  const batch = `from sage.repl.preparse import preparse
from contextlib import redirect_stdout
from io import StringIO
cases = ${JSON.stringify(cases)}
for case_name, case_code in cases:
    case_scope = dict(globals(), show=lambda *args, **kwargs: None)
    try:
        with redirect_stdout(StringIO()):
            exec(compile(preparse(case_code), case_name, 'exec'), case_scope)
        print('PASS ' + case_name)
    except Exception as error:
        print('FAIL ' + case_name + ': ' + repr(error))
print('TEMPLATE VALIDATION FINISHED')`;
  const checked = await evaluate(page, 3, batch, { output: 'TEMPLATE VALIDATION FINISHED' });
  const result = await checked.locator('.sagecell_sessionOutput').innerText();
  expect(result.match(/^FAIL .+/gm) ?? []).toEqual([]);
  expect((result.match(/^PASS .+/gm) ?? []).length).toBe(cases.length);
});


test('kernel request failure preserves the real editor and reports the stalled session', async ({ page }) => {
  await page.clock.install();
  await page.route(/\/kernel(?:\?|$)/, route => route.abort());
  await page.goto('/');
  const cell = page.locator('.worksheet-cell').first();
  await cell.locator('.CodeMirror').evaluate(node => node.CodeMirror.setValue('print(2 + 2)'));
  const kernelRequest = page.waitForRequest(/\/kernel(?:\?|$)/, { timeout: 30000 });
  await cell.getByRole('button', { name: 'Evaluate', exact: true }).click();
  const terms = page.getByRole('button', { name: 'Accept', exact: true });
  await terms.waitFor({ timeout: 2500 }).catch(() => {});
  if (await terms.isVisible()) {
    if (process.env.SAGE_ACCEPT_TERMS !== '1') throw new Error('Review SageMathCell’s terms before automated acceptance.');
    await terms.click();
  }
  await kernelRequest;
  await page.clock.fastForward(21000);
  await expect(page.getByRole('button', { name: 'Reload worksheet' })).toBeVisible();
  await expect(cell.getByText('SageMath has not opened a session.', { exact: false })).toBeVisible();
  await expect.poll(() => cell.locator('.CodeMirror').evaluate(node => node.CodeMirror.getValue())).toBe('print(2 + 2)');
});

test('validates editor suggestions in Sage and exercises the native completion workflow', async ({ page }) => {
  await page.goto('/');
  const cell = page.locator('.worksheet-cell').first();
  const editor = cell.locator('.CodeMirror');
  const definition = 'B = matrix(QQ, [[1,2,3],\n                [0,1,-2],\n                [0,0,0]])';
  await editor.evaluate((node, code) => {
    const cm = node.CodeMirror;
    cm.setValue(code + '\n');
    cm.setCursor({ line: cm.lastLine(), ch: 0 });
    cm.focus();
  }, definition);
  await page.keyboard.type('basis');
  const menu = page.getByRole('listbox', { name: 'SageMath study suggestions' });
  await expect(menu.getByRole('option').nth(1)).toContainText('Basis for Nul(B)');
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect.poll(() => editor.evaluate(node => node.CodeMirror.getValue())).toBe(definition + '\nbasis');
  await page.keyboard.press('Control+Space');
  await page.keyboard.press('ArrowDown');
  await expect(menu.getByRole('option').nth(1)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  const inserted = definition + '\nshow(B.rref())\nshow(B.right_kernel().basis())';
  await expect.poll(() => editor.evaluate(node => node.CodeMirror.getValue())).toBe(inserted);
  await expect(cell.getByText(/Practice note · All homogeneous solutions/)).toBeVisible();
  await expect(cell.locator('.sagecell_sessionOutput')).toHaveCount(0);
  await evaluate(page, 0, inserted + '\nprint("Kernel dimension:", B.right_kernel().dimension())', { output: 'Kernel dimension: 1' });

  const setup = `A = matrix(QQ, [[2, 1], [1, 2]])
B = matrix(QQ, [[1, 0], [1, 1]])
P = matrix(QQ, [[3/4, 1/2], [1/4, 1/2]])
D = diagonal_matrix(QQ, [3, 1])
b = vector(QQ, [3, 1])
u = vector(QQ, [1, 1])
v = vector(QQ, [1, 0])
v1 = vector(QQ, [1, 1])
v2 = vector(QQ, [2, -1])
c = vector(QQ, [1, 2])
lam = 3
n = 2
sx = 2
sy = 3
r = 1
k = SR.var('k')
theta = SR(pi/2)
d = 17/20`;
  const cases = editorSuggestions.map(spec => {
    const context = analyzeContext([setup]);
    const entry = spec.keywords.flatMap(keyword => suggestMath(keyword, context)).find(entry => entry.id === spec.id &&
      Object.values(entry.bindings).every(binding => !binding.missing));
    expect(entry, spec.id).toBeDefined();
    return [entry.id, setup + '\n' + entry.code, ''];
  });
  function edge(name, keyword, setup, assertion, id) {
    const candidates = suggestMath(keyword, analyzeContext([setup]));
    const entry = id ? candidates.find(candidate => candidate.id === id) : candidates[0];
    expect(entry, name).toBeDefined();
    expect(entry.code, name).not.toContain('TODO');
    cases.push([name, setup + '\n' + entry.code, assertion]);
  }
  edge('rectangular-column-basis', 'basis col', 'A = matrix(QQ, [[0, 2, 0], [0, 4, 0]])',
    'assert shown[-1] == [vector(QQ, [2, 4])]', 'column-space-basis');
  edge('rectangular-free-variables', 'free variables', 'A = matrix(QQ, [[0, 2, 0], [0, 4, 0]])',
    'assert "[1, 3]" in captured.getvalue()');
  edge('inconsistent-classification', 'no solutions', 'A = matrix(QQ, [[1, 0], [0, 0]])\nb = vector(QQ, [0, 1])',
    'assert captured.getvalue().strip() == "No solutions"');
  edge('inconsistent-general', 'general solution', 'A = matrix(QQ, [[0, 0], [0, 0]])\nb = vector(QQ, [1, 0])',
    'assert captured.getvalue().strip() == "No solution" and not shown');
  edge('general-two-free', 'general solution', 'A = matrix(QQ, [[1, 0, 2, -1], [0, 1, 1, 1]])\nb = vector(QQ, [3, 4])',
    'assert len(shown) == 4 and {str(x) for entry in shown[-1] for x in entry.variables()} == {"t1", "t2"}\nassert all(bool((x - y).expand() == 0) for x, y in zip(A.change_ring(SR) * shown[-1], b))');
  edge('zero-kernel', 'nul(A)', 'A = zero_matrix(QQ, 2, 3)',
    'assert len(shown[-1]) == 3 and all((A*v).is_zero() for v in shown[-1])');
  edge('zero-column-space', 'col(A)', 'A = zero_matrix(QQ, 2, 3)',
    'assert shown[-1] == []');
  edge('symbolic-determinant', 'det k', "k = SR.var('k')\nA = matrix(SR, [[k, 1], [1, k]])",
    'assert {QQ(eq.rhs()) for eq in shown[-1]} == {-1, 1}');
  edge('repeated-eigenvalue', 'algebraic multiplicity', 'A = diagonal_matrix(QQ, [2,2,3])',
    'assert sorted((QQ(root), mult) for root, mult in shown[-1]) == [(2, 2), (3, 1)]');
  edge('defective-matrix', 'diagonalize', 'A = matrix(QQ, [[2,1],[0,2]])',
    'assert not shown and "No complete eigenbasis" in captured.getvalue()');
  edge('diagonalizable-repeated', 'diagonalize', 'A = diagonal_matrix(QQ, [2,2,3])',
    'assert len(shown) == 2 and A * shown[0] == shown[0] * shown[1] and shown[0].is_invertible()');
  edge('field-limits', 'diagonalize', 'A = matrix(QQ, [[0,-1],[1,0]])',
    'assert not shown and "No complete eigenbasis" in captured.getvalue()');
  edge('complex-field', 'diagonalize', 'A = matrix(QQbar, [[0,-1],[1,0]])',
    'assert len(shown) == 2 and A * shown[0] == shown[0] * shown[1] and shown[0].is_invertible()');
  edge('row-markov', 'markov iterations', 'P = matrix(QQ, [[1, 0], [1/3, 2/3]])\nv = vector(QQ, [0, 1])\nn = 2',
    'assert shown == [vector(QQ, [5/9, 4/9])] and "Row convention" in captured.getvalue()');
  edge('nonunique-markov', 'steady state', 'P = identity_matrix(QQ, 2)',
    'assert len(shown) == 2 and all(len(distributions) == 2 for distributions in shown) and "False" in captured.getvalue()');

  const code = `from sage.repl.preparse import preparse
from sage.version import version
from contextlib import redirect_stdout
from io import StringIO
cases = ${JSON.stringify(cases)}
print('SageMath runtime: ' + version)
for name, snippet, verify in cases:
    shown = []
    captured = StringIO()
    scope = dict(globals(), show=shown.append)
    try:
        with redirect_stdout(captured):
            exec(compile(preparse(snippet), name, 'exec'), scope)
        exec(compile(preparse(verify), name, 'exec'), scope)
        print('PASS ' + name)
    except Exception as error:
        print('FAIL ' + name + ': ' + repr(error))
print('EDITOR VALIDATION FINISHED')`;
  const validated = await evaluate(page, 1, code, { output: 'EDITOR VALIDATION FINISHED' });
  const result = await validated.locator('.sagecell_sessionOutput').innerText();
  expect(result.match(/^FAIL .+/gm) ?? []).toEqual([]);
  expect((result.match(/^PASS .+/gm) ?? []).length).toBe(cases.length);
  console.log(`${result.match(/SageMath runtime: .*/)?.[0]} · ${cases.length} editor checks`);

  await page.getByRole('button', { name: 'Study Tools' }).click();
  await page.getByRole('button', { name: 'Settings & shortcuts' }).click();
  await page.getByLabel(/Enable study tools/).uncheck();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  const standard = page.locator('.CodeMirror').nth(2);
  await standard.evaluate(node => {
    node.CodeMirror.setValue('basis');
    node.CodeMirror.setCursor({ line: 0, ch: 5 });
    node.CodeMirror.focus();
  });
  await page.keyboard.press('Control+Space');
  await expect(menu).toBeHidden();
  await evaluate(page, 2, 'print("standard", B.rank())', { key: 'Control+Enter', output: 'standard 2' });
});
