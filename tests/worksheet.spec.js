import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/static/embedded_sagecell.js', route => route.abort());
  await page.goto('/');
});

async function openTool(page, name) {
  await page.getByRole('button', { name: 'Study Tools' }).click();
  await page.getByRole('button', { name }).click();
  return page.getByRole('dialog');
}

test('outage retains worksheet input, gives feedback, and saves edits on reload', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Sage Cells' })).toBeVisible();
  await expect(page.locator('.worksheet-cell')).toHaveCount(9);
  await expect(page.getByText('SageMathCell could not be reached.')).toBeVisible();
  const first = page.getByLabel('Sage code, cell 1', { exact: true });
  await first.fill('A = matrix(QQ, [[1, 2], [3, 4]])');
  await first.press('Control+Enter');
  await expect(page.getByText('Evaluation requires a connection to SageMathCell.')).toBeVisible();
  await page.getByRole('button', { name: '+ Add cell' }).click();
  await page.getByLabel('Sage code, cell 10', { exact: true }).fill('A.det()');
  await page.reload();
  await expect(page.getByLabel('Sage code, cell 10', { exact: true })).toHaveValue('A.det()');
  await expect(first).toHaveValue('A = matrix(QQ, [[1, 2], [3, 4]])');
});

test('contextual autocomplete requires acceptance and preserves other code', async ({ page }) => {
  await page.getByLabel('Sage code, cell 1', { exact: true }).fill('B = matrix(QQ, [[1, 2], [3, 4]])');
  const input = page.getByLabel('Sage code, cell 2', { exact: true });
  await input.fill('eig');
  await input.press('Control+Space');
  const list = page.getByRole('listbox', { name: 'SageMath study suggestions' });
  await expect(list).toBeVisible();
  await expect(list.getByRole('option').first()).toContainText('B.eigenvalues()');
  await expect(input).toHaveValue('eig');
  await input.press('Escape');
  await expect(list).toBeHidden();
  await expect(input).toHaveValue('eig');
  await input.press('Control+Space');
  await input.press('Tab');
  await expect(input).toHaveValue('show(B.charpoly())\nshow(B.eigenvalues())');
});

test('template search, natural language, favorite, and matrix import use the active cell', async ({ page }) => {
  await page.getByLabel('Sage code, cell 1', { exact: true }).fill('B = matrix(QQ, [[1, 2], [3, 4]])');
  const input = page.getByLabel('Sage code, cell 2', { exact: true });
  await input.focus();
  await input.press('Control+K');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Command, topic, or problem').fill('Find the eigenvectors and eigenvalues of B');
  await expect(dialog.getByRole('button', { name: /Find eigenvectors/ })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Find eigenvalues/ })).toBeVisible();
  await dialog.getByRole('button', { name: /Find eigenvalues/ }).click();
  await expect(dialog.getByLabel('SageMath code preview')).toContainText('show(B.eigenvalues())');
  await dialog.getByRole('button', { name: 'Add to favorites' }).click();
  await dialog.getByRole('button', { name: 'Insert template' }).click();
  await expect(input).toHaveValue(/show\(B.eigenvalues\(\)\)/);
  await input.press('Control+Shift+M');
  await dialog.getByLabel('Matrix or vector entries').fill('1 2\n3');
  await expect(dialog.getByText('Every row must have the same number of entries.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Insert code' })).toBeDisabled();
  await dialog.getByLabel('Matrix or vector entries').fill('1/2 2 | 3\n4 5 | 6');
  await dialog.getByRole('button', { name: 'Insert code' }).click();
  await expect(input).toHaveValue(/A\.subdivide\(\[\], \[2\]\)/);
  await input.press('Control+K');
  await dialog.getByRole('combobox', { name: 'Show', exact: true }).selectOption('favorites');
  await expect(dialog.getByRole('button', { name: /Find eigenvalues/ })).toBeVisible();
});

test('standard mode hides assistance, shortcut edits persist, and mobile has no horizontal scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  const dialog = await openTool(page, 'Settings & shortcuts');
  await dialog.getByLabel('Open study help').fill('Alt+H');
  await dialog.getByRole('button', { name: 'Save shortcuts' }).click();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  const input = page.getByLabel('Sage code, cell 1', { exact: true });
  await input.press('Alt+H');
  await expect(dialog.getByRole('heading', { name: 'Study help' })).toBeVisible();
  await dialog.getByLabel('Linear algebra instruction').fill('Find the geometric multiplicity.');
  await dialog.getByRole('button', { name: 'Find methods' }).click();
  await expect(dialog.getByText('Find geometric multiplicities', { exact: true }).first()).toBeVisible();
  await dialog.getByText('Interpret a numeric RREF').click();
  await dialog.getByLabel('Paste the reduced matrix').fill('[1 0 3]\n[0 1 -2]\n[0 0 0]');
  await dialog.getByRole('button', { name: 'Interpret RREF' }).click();
  await expect(dialog.getByText(/Rank: 2/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await openTool(page, 'Settings & shortcuts');
  await dialog.getByLabel('Enable study tools', { exact: false }).uncheck();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await page.reload();
  await input.press('Alt+H');
  await expect(dialog).toBeHidden();
  await page.getByRole('button', { name: 'Study Tools' }).click();
  await expect(page.getByRole('button', { name: 'Find templates…' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Evaluate', exact: true }).first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
});

test('custom templates and worksheet snapshots are usable through the interface', async ({ page }) => {
  const input = page.getByLabel('Sage code, cell 1', { exact: true });
  await input.fill('A = identity_matrix(QQ, 2)');
  const dialog = await openTool(page, 'Custom templates');
  await dialog.getByLabel('Name', { exact: true }).fill('My determinant');
  await dialog.getByLabel('SageMath code', { exact: true }).fill('print(A.det())');
  await dialog.getByRole('button', { name: 'Save template' }).click();
  await expect(dialog.getByText('Template saved.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  await openTool(page, 'Worksheet files & history');
  await dialog.getByRole('button', { name: 'Save snapshot' }).click();
  const downloadPromise = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export JSON' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('worksheet.json');
  await dialog.getByLabel('Import JSON or SageMath code').setInputFiles({
    name: 'worksheet.sage', mimeType: 'text/plain', buffer: Buffer.from('B = matrix([[1]])\n# %%\nB.rank()'),
  });
  await dialog.getByRole('button', { name: 'Load worksheet file' }).click();
  await expect(page.locator('.worksheet-cell')).toHaveCount(2);
  await expect(input).toHaveValue('B = matrix([[1]])');
  await openTool(page, 'Worksheet files & history');
  await dialog.getByRole('button', { name: 'Restore', exact: true }).first().click();
  await expect(input).toHaveValue('A = identity_matrix(QQ, 2)');
  await page.reload();
  await openTool(page, 'Find templates');
  await dialog.getByLabel('Command, topic, or problem').fill('My determinant');
  await expect(dialog.getByRole('button', { name: /My determinant/ })).toBeVisible();
});

test('typing suggestions can be enabled and are still opt-in to insert', async ({ page }) => {
  const dialog = await openTool(page, 'Settings & shortcuts');
  await dialog.getByLabel('Show autocomplete while typing recognized terms').check();
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  const input = page.getByLabel('Sage code, cell 1', { exact: true });
  await input.fill('nullsp');
  const list = page.getByRole('listbox', { name: 'SageMath study suggestions' });
  await expect(list.getByRole('option').first()).toContainText('right_kernel');
  await expect(input).toHaveValue('nullsp');
  await input.press('Enter');
  await expect(input).toHaveValue(/# TODO: Replace A[\s\S]*show\(A.right_kernel\(\).basis\(\)\)/);
});

test('basis choices, multiple matrices, and syntax guards stay in the editor', async ({ page }) => {
  const first = page.getByLabel('Sage code, cell 1', { exact: true });
  const second = page.getByLabel('Sage code, cell 2', { exact: true });
  const definition = 'A = matrix(QQ, [[1,2,3],\n                [0,1,-2],\n                [0,0,0]])';
  await second.fill('B = matrix(QQ, [[1,2],[3,4]])');
  await first.fill(definition + '\nbasis');
  const list = page.getByRole('listbox', { name: 'SageMath study suggestions' });
  await expect(list.getByRole('option').nth(0)).toContainText('Basis for Col(A)');
  await expect(list.getByRole('option').nth(1)).toContainText('Basis for Nul(A)');
  await expect(list.getByRole('option').nth(2)).toContainText('Basis for row space');
  await expect(list.getByRole('option').nth(3)).toContainText('Check if vectors form a basis');
  await expect(first).toHaveValue(definition + '\nbasis');
  await first.press('Escape');
  await expect(list).toBeHidden();
  await first.press('Enter');
  await expect(first).toHaveValue(definition + '\nbasis\n');
  await first.fill(definition + '\nbasis null');
  await expect(list.getByRole('option').first()).toContainText('Basis for Nul(A)');
  await list.getByRole('option', { name: /Basis for Nul\(B\)/ }).click();
  await expect(first).toHaveValue(definition + '\nshow(B.rref())\nshow(B.right_kernel().basis())');
  await expect(page.getByText(/Practice note · All homogeneous solutions/)).toBeVisible();
  await expect(page.locator('.sagecell_sessionOutput')).toHaveCount(0);
  await first.fill(definition + '\nprint("basis")');
  await first.press('Control+Space');
  await expect(list).toBeHidden();
  await expect(first).toHaveValue(definition + '\nprint("basis")');
});
