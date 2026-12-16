import relationships from '../data/mathematical-relationships.json' with { type: 'json' };
import { chooseBindings, renderTemplate } from '../services/context-analyzer.js';
import { interpretRref } from '../services/interpretation.js';
import { searchTemplates, normalize } from '../services/keyword-engine.js';
import { parseMatrix, matrixCode } from '../services/matrix-parser.js';
import { recognizeProblem } from '../services/problem-parser.js';
import { defaultShortcuts, shortcutNames, validateShortcuts } from '../services/shortcuts.js';
import { exportWorksheet, importWorksheet } from '../services/storage.js';
import { categories, templateCategory, validateTemplate } from '../services/templates.js';
import { button, download, element, label, options } from './dom.js';

const textInput = (value = '', attrs = {}) => element('input', undefined, { type: 'text', value, ...attrs });
const textarea = (value = '', attrs = {}) => element('textarea', value, attrs);
const summary = (title, ...children) => {
  const node = element('details');
  node.append(element('summary', title), ...children);
  return node;
};
const actionRow = (...children) => {
  const node = element('div', undefined, { class: 'actions' });
  node.append(...children);
  return node;
};
const note = text => element('p', text, { class: 'panel-note' });
const message = () => element('p', '', { role: 'status', class: 'form-message' });

function report(node, text, fail = false) {
  node.textContent = text;
  node.toggleAttribute('data-error', fail);
}

function checkbox(text, value, action) {
  const input = element('input', undefined, { type: 'checkbox' });
  input.checked = value;
  input.onchange = () => action(input.checked);
  const node = element('label', undefined, { class: 'check' });
  node.append(input, element('span', text));
  return node;
}

function explanation(title, text) {
  const paragraph = element('p');
  paragraph.append(element('strong', title + ' '), text);
  return paragraph;
}

export function setupStudyPanels({ worksheet, storage, getTemplates, getContext, insert, onPreferences }) {
  const panel = document.querySelector('#panel');
  const title = document.querySelector('#panel-title');
  const body = document.querySelector('#panel-body');
  const state = storage.state;
  const titles = { templates: 'Find a SageMath template', matrix: 'Paste a matrix', help: 'Study help', custom: 'Custom templates', files: 'Worksheet files and history', settings: 'Settings and shortcuts' };
  document.querySelector('#panel-close').onclick = () => panel.close();
  panel.addEventListener('click', event => { if (event.target === panel) {
    const bounds = panel.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) panel.close();
  } });

  function open(type, args = {}) {
    body.replaceChildren();
    title.textContent = titles[type];
    const cell = worksheet.active;
    const panels = { templates, matrix, help, custom, files, settings };
    const focus = panels[type](cell, args);
    if (!panel.open) panel.showModal();
    focus?.focus();
    panel.scrollTop = 0;
  }

  function insertAndClose(cell, code, template) {
    panel.close();
    insert(cell, code, template);
  }

  function templateDetail(holder, template, cell, query) {
    holder.replaceChildren();
    if (!template) return;
    const context = getContext(cell, cell.selection()[0]);
    const bindings = chooseBindings(template, context, query);
    holder.append(element('h3', template.name));
    if (template.description && template.description !== template.explanation) holder.append(element('p', template.description));
    if (template.explanation) holder.append(explanation('Method.', template.explanation));
    if (template.inputs.length) {
      const list = element('ul');
      for (const input of template.inputs) {
        const binding = bindings[input.name];
        const item = element('li');
        item.append(element('code', binding.name), ` · ${input.type}. ${input.description}${binding.existing ? ' Reuses a worksheet definition.' : ''}`);
        list.append(item);
      }
      holder.append(element('strong', 'Inputs'), list);
    }
    if (template.interpretation) holder.append(explanation('How to read the output.', template.interpretation));
    const code = renderTemplate(template, context, { bindings });
    const favoriteAction = () => {
      const favorites = state.favorites;
      state.favorites = favorites.includes(template.id) ? favorites.filter(id => id !== template.id) : [...favorites, template.id];
      storage.save();
      favorite.textContent = state.favorites.includes(template.id) ? 'Remove favorite' : 'Add to favorites';
      favorite.setAttribute('aria-pressed', String(state.favorites.includes(template.id)));
    };
    const favorite = button(state.favorites.includes(template.id) ? 'Remove favorite' : 'Add to favorites', favoriteAction,
      { 'aria-pressed': String(state.favorites.includes(template.id)) });
    holder.append(element('pre', code, { class: 'code-preview', tabindex: '0', 'aria-label': 'SageMath code preview' }),
      actionRow(button('Insert template', () => insertAndClose(cell, code, template)), favorite));
    const related = template.related.map(id => getTemplates().find(entry => entry.id === id)).filter(Boolean);
    if (related.length) holder.append(summary('Related templates', actionRow(...related.map(entry => button(entry.name, () => open('templates', { templateId: entry.id }))))));
  }

  function templateList(list, matches, selected, select) {
    list.replaceChildren();
    for (const [index, template] of matches.entries()) {
      const item = element('li');
      const entry = button(template.name, () => select(index), { 'aria-current': String(index === selected) });
      entry.append(element('span', templateCategory(template), { class: 'result-category' }));
      entry.onkeydown = event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
        event.preventDefault();
        const next = (index + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
        list.children[next].firstElementChild.focus();
      };
      item.append(entry);
      list.append(item);
    }
    list.hidden = !matches.length;
  }

  function templates(cell, args) {
    const collection = getTemplates();
    const initial = collection.find(template => template.id === args.templateId);
    const query = textInput(initial?.name ?? '', { placeholder: 'e.g. null space or find all eigenvalues of B', autocomplete: 'off' });
    const category = element('select');
    const names = [...new Set(collection.map(template => template.category))];
    category.append(...options([['', 'All categories'], ...names.map(name => [name, Object.hasOwn(categories, name) ? categories[name] : name])]));
    const filter = element('select');
    filter.append(...options([['all', 'All templates'], ['favorites', 'Favorites'], ['recent', 'Recently used']]));
    const list = element('ul', undefined, { class: 'result-list', 'aria-label': 'Matching templates' });
    const empty = note('No matching templates.');
    const detail = element('section', undefined, { class: 'entry-details' });
    const filters = element('div', undefined, { class: 'field-grid' });
    filters.append(label('Category', category), label('Show', filter));
    body.append(label('Command, topic, or problem', query), filters, list, empty, detail);

    function refresh(preferred = undefined) {
      const value = query.value;
      const pool = collection.filter(template => (!category.value || template.category === category.value) &&
        (filter.value === 'all' || state[filter.value].includes(template.id)));
      const ranked = searchTemplates(value, pool, { favorites: state.favorites, recent: state.recent });
      const matches = value.trim().split(/\s+/).length > 2 ? [...new Set([...recognizeProblem(value, pool), ...ranked])] : ranked;
      const start = Math.max(0, matches.findIndex(template => template.id === preferred));
      empty.hidden = matches.length > 0;
      detail.hidden = !matches.length;
      function select(index) {
        const hadFocus = list.contains(document.activeElement);
        templateList(list, matches, index, select);
        if (hadFocus) list.children[index]?.firstElementChild.focus();
        templateDetail(detail, matches[index], cell, value);
      }
      select(start);
    }
    query.oninput = () => refresh();
    query.onkeydown = event => {
      if (event.key === 'ArrowDown' && list.children.length) {
        event.preventDefault();
        list.firstElementChild.firstElementChild.focus();
      }
    };
    category.onchange = filter.onchange = () => refresh();
    refresh(args.templateId);
    return query;
  }

  function matrix(cell) {
    const input = textarea('', { rows: '5', placeholder: '1 2 3\n4 5 6', spellcheck: 'false' });
    const kind = element('select');
    kind.append(...options([['matrix', 'Matrix'], ['vector', 'Vector'], ['row', 'Row matrix'], ['column', 'Column matrix']]));
    const variable = textInput('A', { autocomplete: 'off', spellcheck: 'false' });
    const fields = element('div', undefined, { class: 'field-grid' });
    fields.append(label('Output type', kind), label('Variable name', variable));
    const preview = element('pre', undefined, { class: 'code-preview', 'aria-label': 'Converted SageMath code', tabindex: '0' });
    let currentCode = '';
    const insertButton = button('Insert code', () => insertAndClose(cell, currentCode));
    const status = message();
    body.append(note('Separate columns with spaces or commas. Use new lines for rows or paste a nested list. A vertical bar marks an augmented matrix. Use commas around symbolic expressions that contain spaces.'),
      label('Matrix or vector entries', input), fields, status, preview, actionRow(insertButton));
    function update() {
      currentCode = '';
      try {
        if (input.value.trim()) {
          const parsed = parseMatrix(input.value);
          currentCode = matrixCode(parsed, variable.value.trim(), kind.value);
          const notes = [`${parsed.rows.length} × ${parsed.columns} input.`, ...(kind.value === 'matrix' ? parsed.warnings : [])];
          if (parsed.symbols.has('lambda_')) notes.push('λ is available in Sage code as lambda_.');
          if (getContext(cell, cell.selection()[0]).some(entry => entry.name === variable.value.trim())) notes.push('Evaluating this definition assigns the existing name again.');
          report(status, notes.join(' '));
        } else report(status, '');
      } catch (error) { report(status, error.message, true); }
      preview.hidden = !currentCode;
      preview.textContent = currentCode;
      insertButton.disabled = !currentCode;
    }
    kind.onchange = () => { if (['A', 'b'].includes(variable.value)) variable.value = kind.value === 'vector' ? 'b' : 'A'; update(); };
    input.oninput = variable.oninput = update;
    update();
    return input;
  }

  function help(cell) {
    const query = textarea('', { rows: '2', placeholder: 'Find a basis for the null space of A.' });
    const matches = element('ul', undefined, { class: 'result-list', 'aria-label': 'Recognized instructions' });
    const details = element('section', undefined, { class: 'entry-details', hidden: '' });
    const status = message();
    function recognize() {
      const results = recognizeProblem(query.value, getTemplates());
      report(status, results.length > 1 ? 'Choose the method that fits your problem.' : results.length ? '' : 'No match. Try a mathematical term such as rank or eigenspace.');
      details.hidden = !results.length;
      function select(index) {
        templateList(matches, results, index, select);
        templateDetail(details, results[index], cell, query.value);
      }
      select(0);
    }
    const filter = textInput('', { placeholder: 'Filter the concept library' });
    const library = element('div');
    const librarySection = summary('Linear algebra concepts', label('Search concepts', filter), library);
    function filterConcepts() {
      const value = normalize(filter.value);
      const found = relationships.filter(concept => normalize(concept.name + ' ' + concept.definition).includes(value));
      library.replaceChildren(...found.map(concept => summary(concept.name,
        explanation('Definition.', concept.definition), explanation('Conditions.', concept.conditions),
        element('pre', concept.commands, { class: 'code-preview' }), explanation('Interpretation.', concept.interpretation),
        explanation('Common mistake.', concept.mistakes), explanation('Worked example.', concept.example),
        actionRow(...concept.related.map(id => button(getTemplates().find(template => template.id === id)?.name ?? id, () => open('templates', { templateId: id })))))));
      if (!found.length) library.append(note('No matching concepts.'));
    }
    filter.oninput = filterConcepts;
    filterConcepts();
    const rref = textarea('', { rows: '3', placeholder: '[1 0  3]\n[0 1 -2]\n[0 0  0]' });
    let augmented = false;
    const interpretation = element('ul');
    const rrefStatus = message();
    const rrefSection = summary('Interpret a numeric RREF', label('Paste the reduced matrix', rref),
      checkbox('Treat the last column as the right-hand side', false, value => { augmented = value; }),
      actionRow(button('Interpret RREF', () => {
        interpretation.replaceChildren();
        try {
          interpretation.append(...interpretRref(rref.value, { augmented }).map(line => element('li', line)));
          report(rrefStatus, '');
        } catch (error) { report(rrefStatus, error.message, true); }
      })), interpretation, rrefStatus);
    body.append(label('Linear algebra instruction', query), actionRow(button('Find methods', recognize)), status, matches, details, librarySection, rrefSection);
    matches.hidden = true;
    query.onkeydown = event => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); recognize(); } };
    return query;
  }

  function custom(_cell, args) {
    const template = state.custom.find(entry => entry.id === args.templateId);
    const picker = element('select');
    picker.append(...options([['', 'Create a template'], ...state.custom.map(entry => [entry.id, entry.name])]));
    picker.value = template?.id ?? '';
    picker.onchange = () => open('custom', { templateId: picker.value });
    const titleInput = textInput(template?.name ?? '', { required: '' });
    const category = textInput(template?.category ?? 'custom', { required: '', list: 'template-categories' });
    const list = element('datalist', undefined, { id: 'template-categories' });
    list.append(...options(Object.entries(categories)));
    const description = textInput(template?.description ?? '');
    const keywords = textInput(template?.keywords.join(', ') ?? '');
    const synonyms = textInput(template?.synonyms.join(', ') ?? '');
    const code = textarea(template?.code ?? '', { rows: '6', spellcheck: 'false', required: '', placeholder: 'show({{A}}.rref())' });
    const command = textInput(template?.command ?? '', { placeholder: '{{A}}.rref()' });
    const inputs = textarea(JSON.stringify(template?.inputs ?? [], null, 2), { rows: '4', spellcheck: 'false' });
    const method = textarea(template?.explanation ?? '');
    const output = textarea(template?.interpretation ?? '');
    const related = textInput(template?.related.join(', ') ?? '', { placeholder: 'rref, null-space' });
    const inputExample = element('pre', JSON.stringify([{ name: 'A', type: 'matrix', description: 'Enter the coefficient matrix.', example: 'matrix(QQ, [[1, 2], [3, 4]])' }], null, 2), { class: 'code-preview' });
    const status = message();
    const form = element('form');
    const save = element('button', 'Save template', { type: 'submit' });
    const actions = actionRow(save);
    if (template) actions.append(button('Delete template', () => {
      state.custom = state.custom.filter(entry => entry.id !== template.id);
      state.favorites = state.favorites.filter(id => id !== template.id);
      state.recent = state.recent.filter(id => id !== template.id);
      storage.save();
      open('custom');
    }));
    const csv = value => value.split(',').map(term => term.trim()).filter(Boolean);
    form.onsubmit = event => {
      event.preventDefault();
      try {
        let parsedInputs;
        try { parsedInputs = JSON.parse(inputs.value || '[]'); } catch { throw new Error('Input placeholders need a valid JSON array.'); }
        const slug = normalize(titleInput.value).replaceAll(' ', '-').slice(0, 40) || 'template';
        const saved = validateTemplate({
          id: template?.id ?? `custom-${slug}-${Date.now().toString(36)}`, name: titleInput.value.trim(), category: category.value.trim(),
          description: description.value.trim(), keywords: csv(keywords.value), synonyms: csv(synonyms.value),
          code: code.value, command: command.value.trim(), inputs: parsedInputs, explanation: method.value.trim(),
          interpretation: output.value.trim(), related: csv(related.value),
        });
        state.custom = [...state.custom.filter(entry => entry.id !== saved.id), saved];
        storage.save();
        open('custom', { templateId: saved.id });
        report(body.querySelector('.form-message'), 'Template saved.');
      } catch (error) { report(status, error.message, true); }
    };
    form.append(label('Name', titleInput), label('Category', category), list, label('Description', description), label('Keywords, comma separated', keywords),
      label('Synonyms, comma separated', synonyms), label('SageMath code', code), label('Quick autocomplete command (optional)', command),
      label('Input placeholders (JSON)', inputs), summary('Example input placeholder', note('Use {{A}} in code to link to the input named A. Types include matrix, vector, scalar, symbolic, and unknown.'), inputExample),
      label('Method explanation', method), label('Output interpretation', output), label('Related template IDs, comma separated', related), actions, status);
    body.append(label('Template', picker), form);
    return template ? picker : titleInput;
  }

  function files() {
    const saveJson = button('Export JSON', () => download(exportWorksheet(worksheet.codes(), 'json'), 'worksheet.json', 'application/json'));
    const saveCode = button('Export Sage code', () => download(exportWorksheet(worksheet.codes(), 'sage'), 'worksheet.sage', 'text/plain'));
    const input = element('input', undefined, { type: 'file', accept: '.json,.sage,.py,.txt,application/json,text/plain' });
    const status = message();
    const replace = button('Load worksheet file', async () => {
      if (!input.files[0]) { report(status, 'Select a worksheet file first.', true); return; }
      const file = input.files[0];
      try {
        if (file.size > 6_000_000) throw new Error('This worksheet is too large.');
        const codes = importWorksheet(await file.text(), file.name);
        storage.checkpoint(worksheet.codes(), 'Before import');
        panel.close();
        worksheet.load(codes);
      } catch (error) { report(status, error.message, true); }
    });
    function renderHistory() {
      history.replaceChildren();
      if (!state.history.length) history.append(note('No snapshots yet.'));
      for (const entry of state.history) {
        const item = element('li');
        item.append(`${new Date(entry.time).toLocaleString()} · ${entry.label} · ${entry.cells.length} cells `,
          button('Restore', () => { storage.checkpoint(worksheet.codes(), 'Before restore'); panel.close(); worksheet.load(entry.cells); }));
        history.append(item);
      }
    }
    const history = element('ul', undefined, { class: 'history' });
    body.append(note('Files and snapshots contain worksheet code. Loading or restoring starts a fresh SageMath session.'), actionRow(saveJson, saveCode),
      label('Import JSON or SageMath code', input), actionRow(replace), status, element('h3', 'Worksheet history'),
      actionRow(button('Save snapshot', () => { storage.checkpoint(worksheet.codes(), 'Saved snapshot'); renderHistory(); })), history);
    renderHistory();
    return saveJson;
  }

  function settings() {
    const prefs = state.prefs;
    const form = element('form');
    const fields = {};
    const status = message();
    function preference(name, value) { prefs[name] = value; storage.save(); onPreferences(); }
    body.append(checkbox('Enable study tools (turn off for standard Sage mode)', prefs.study, value => preference('study', value)),
      checkbox('Show autocomplete while typing recognized terms', prefs.auto, value => preference('auto', value)),
      checkbox('Offer separate study guidance under supported results', prefs.guidance, value => preference('guidance', value)),
      element('h3', 'Keyboard shortcuts'), note('Ctrl+Enter always evaluates. Shortcuts apply when the browser or operating system passes the keypress to the page. Leave a binding blank to disable it.'));
    const grid = element('div', undefined, { class: 'field-grid' });
    for (const [id, name] of Object.entries(shortcutNames)) {
      const field = textInput(prefs.shortcuts[id], { spellcheck: 'false', autocomplete: 'off' });
      fields[id] = field;
      grid.append(label(name, field));
    }
    form.onsubmit = event => {
      event.preventDefault();
      try {
        const updated = validateShortcuts(Object.fromEntries(Object.entries(fields).map(([id, field]) => [id, field.value])));
        for (const [id, value] of Object.entries(updated)) fields[id].value = value;
        preference('shortcuts', updated);
        report(status, 'Shortcuts saved.');
      } catch (error) { report(status, error.message, true); }
    };
    form.append(grid, actionRow(element('button', 'Save shortcuts', { type: 'submit' }), button('Restore defaults', () => {
      preference('shortcuts', { ...defaultShortcuts });
      for (const [id, value] of Object.entries(defaultShortcuts)) fields[id].value = value;
      report(status, 'Default shortcuts restored.');
    })), status);
    body.append(form);
    return body.querySelector('input');
  }

  return { open, get visible() { return panel.open; } };
}
