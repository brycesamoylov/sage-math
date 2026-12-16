import './styles/base.css';
import './styles/sage.css';
import './styles/study.css';
import { createAutocomplete } from './components/autocomplete.js';
import { setupStudyPanels } from './components/study-panels.js';
import { createWorksheet } from './components/worksheet.js';
import { analyzeContext } from './services/context-analyzer.js';
import { guidanceForOutput } from './services/interpretation.js';
import { shortcutFromEvent } from './services/shortcuts.js';
import { createStorage } from './services/storage.js';
import { builtInTemplates } from './services/templates.js';

const root = document.querySelector('#worksheet');
const saveStatus = document.querySelector('#save-status');
const storage = createStorage({
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
}, message => { saveStatus.textContent = message; });
const { state } = storage;
const worksheet = createWorksheet(root, document.querySelector('#engine-status'), state.cells, () => storage.saveCells(worksheet.codes()));
const getTemplates = () => [...builtInTemplates, ...state.custom];
const getPreferences = () => state.prefs;

function getContext(cell, offset) {
  const index = worksheet.cells.indexOf(cell);
  const codes = worksheet.codes();
  const current = codes[index];
  const nextLine = current.indexOf('\n', offset);
  const end = nextLine === -1 ? current.length : nextLine;
  return analyzeContext([...codes.slice(index + 1), current.slice(end), ...codes.slice(0, index), current.slice(0, end)]);
}

function recordTemplate(template, cell) {
  cell.templateId = template.id;
  storage.useTemplate(template.id);
}

function insert(cell, code, template) {
  const existing = cell.getCode();
  const [start, end] = cell.selection();
  if (start !== end) cell.replace(code, start, end);
  else if (!existing.trim()) cell.replace(code, 0, existing.length);
  else cell.replace(existing.endsWith('\n') ? `\n${code}` : `\n\n${code}`, existing.length, existing.length);
  if (template) recordTemplate(template, cell);
}

const autocomplete = createAutocomplete({
  getContext, getPreferences, getCustomTemplates: () => state.custom,
  onAccept(entry, cell) {
    cell.templateId = entry.templateId;
    if (entry.templateId) storage.useTemplate(entry.templateId);
  },
});
root.addEventListener('cell-change', event => autocomplete.changed(event.detail));
root.addEventListener('sage-output', event => {
  const cell = event.detail;
  if (!state.prefs.study || !state.prefs.guidance) return;
  const template = getTemplates().find(entry => entry.id === cell.templateId);
  worksheet.showGuidance(cell, guidanceForOutput(cell, template));
});

const menuButton = document.querySelector('#tools-button');
const menu = document.querySelector('#tools-menu');
function applyPreferences() {
  for (const item of menu.querySelectorAll('[data-study]')) item.hidden = !state.prefs.study;
  if (!state.prefs.study) {
    autocomplete.close();
    for (const cell of worksheet.cells) autocomplete.clearNote(cell);
  }
  if (!state.prefs.study || !state.prefs.guidance) for (const cell of worksheet.cells) worksheet.showGuidance(cell, null);
}
const panels = setupStudyPanels({ worksheet, storage, getTemplates, getContext, insert, onPreferences: applyPreferences });
applyPreferences();

function toggleMenu(show, focus = true) {
  menu.hidden = !show;
  menuButton.setAttribute('aria-expanded', String(show));
  if (show && focus) menu.querySelector('button:not([hidden])').focus();
}
menuButton.onclick = () => toggleMenu(menu.hidden);
menuButton.onkeydown = event => {
  if (event.key === 'ArrowDown') { event.preventDefault(); toggleMenu(true); }
};
menu.onkeydown = event => {
  if (event.key === 'Escape') { toggleMenu(false); menuButton.focus(); return; }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const items = [...menu.querySelectorAll('button:not([hidden])')];
  const next = (items.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
  items[next].focus();
};
menu.onclick = event => {
  const tool = event.target.closest('[data-tool]');
  if (!tool) return;
  toggleMenu(false);
  menuButton.focus();
  autocomplete.close();
  if (tool.dataset.tool === 'autocomplete') {
    worksheet.active.focus();
    autocomplete.open(worksheet.active, true);
  } else panels.open(tool.dataset.tool);
};
document.addEventListener('pointerdown', event => { if (!event.target.closest('.tools')) toggleMenu(false); });
document.addEventListener('focusin', event => { if (!event.target.closest('.tools')) toggleMenu(false); });
document.querySelector('#add-cell').onclick = () => worksheet.add();

function handleKeyboard(event) {
  if (panels.visible || event.isComposing || event.getModifierState('AltGraph') || document.querySelector('.sage-host .ui-dialog[aria-modal="true"]:not([style*="display: none"])')) return;
  const key = shortcutFromEvent(event);
  const { study, shortcuts } = state.prefs;
  const cell = worksheet.active;
  const editing = cell.isEditing(event.target);
  let action;
  if (editing && study && autocomplete.handle(key, cell)) action = () => {};
  else if (editing && (key === 'Ctrl+Enter' || key === shortcuts.evaluate)) action = () => cell.evaluate();
  else if (editing && study && key === shortcuts.autocomplete) action = () => autocomplete.open(cell, true);
  else if (study && ['templates', 'matrix', 'help'].some(tool => key === shortcuts[tool])) {
    action = () => {
      autocomplete.close();
      const tool = ['templates', 'matrix', 'help'].find(name => key === shortcuts[name]);
      panels.open(tool);
    };
  }
  if (action) {
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) action();
  }
}
window.addEventListener('keydown', handleKeyboard, true);
window.addEventListener('keyup', event => {
  // The widget evaluates Shift+Enter on keyup. Keep the configured binding single-shot.
  if (event.key === 'Enter' && event.shiftKey && worksheet.active.isEditing(event.target)) event.stopPropagation();
}, true);
