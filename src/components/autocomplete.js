import { element } from './dom.js';
import { editorQuery, suggestMath } from '../services/editor-suggestions.js';

const menuLabel = 'SageMath study suggestions';

function renderOption(node, entry) {
  node.append(element('strong', entry.title, { class: 'suggestion-title' }));
  const details = [entry.requirements, entry.conditions].filter(Boolean).join(' · ');
  if (details) node.append(element('span', details, { class: 'suggestion-inputs' }));
  if (entry.description) node.append(element('span', entry.description, { class: 'suggestion-description' }));
  const lines = entry.code.split('\n').filter(line => line.trim() && !line.trimStart().startsWith('#'));
  const preview = lines.findLast(line => line.startsWith('show(')) ?? lines[0];
  if (preview) node.append(element('code', preview.trim(), { title: entry.code }));
}

function codeMirrorKey(binding) {
  const parts = binding.split('+');
  const key = parts.pop();
  const translated = { Escape: 'Esc', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' };
  return [...parts, translated[key] ?? key].join('-');
}

export function createAutocomplete({ getContext, getPreferences, getCustomTemplates, onAccept }) {
  const fallback = element('ul', undefined, { id: 'suggestions', class: 'math-suggestions fallback-suggestions', role: 'listbox', 'aria-label': menuLabel });
  fallback.hidden = true;
  document.body.append(fallback);
  const notes = new WeakMap();
  let model;
  let pending = 0;

  function close() {
    cancelAnimationFrame(pending);
    if (!model) return;
    const { cell, input, native, removeListeners } = model;
    model = undefined;
    removeListeners?.();
    if (native) cell.editor.closeHint();
    else fallback.hidden = true;
    for (const attr of ['aria-controls', 'aria-expanded', 'aria-autocomplete', 'aria-activedescendant', 'role']) input.removeAttribute(attr);
  }

  function clearNote(cell) {
    const note = notes.get(cell);
    note?.widget?.clear();
    note?.node.remove();
    notes.delete(cell);
  }

  function accept(current, entry) {
    if (model !== current) return;
    const { cell, query, original } = current;
    if (cell.getCode() !== original) { close(); return; }
    close();
    const code = entry.code.replace(/\n(?=.)/g, `\n${query.indent}`);
    cell.replace(code, query.from, query.to);
    clearNote(cell);
    if (entry.meaning) {
      const node = element('div', undefined, { class: 'autocomplete-note', role: 'status' });
      const widget = cell.editor?.addLineWidget(cell.editor.getCursor().line, node, { noHScroll: true });
      if (!widget) cell.section.insertBefore(node, cell.notice);
      notes.set(cell, { widget, node, code: cell.getCode() });
      node.textContent = `Practice note · ${entry.meaning}`;
    }
    onAccept(entry, cell);
  }

  function openNative(current, entries, shortcuts) {
    const { cell, query, input } = current;
    const cm = cell.editor;
    const end = () => { if (model === current) close(); };
    const moved = () => {
      const [start, end] = cell.selection();
      if (cell.getCode() === current.original && (start !== current.start || end !== query.to)) close();
    };
    cm.on('endCompletion', end);
    cm.on('cursorActivity', moved);
    current.removeListeners = () => {
      cm.off('endCompletion', end);
      cm.off('cursorActivity', moved);
    };
    const hint = () => ({
      from: cm.posFromIndex(query.from), to: cm.posFromIndex(query.to),
      list: entries.map(entry => ({
        text: entry.code,
        render(node) {
          node.parentElement.classList.add('math-suggestions');
          node.parentElement.setAttribute('aria-label', menuLabel);
          renderOption(node, entry);
        },
        hint: () => accept(current, entry),
      })),
    });
    hint.supportsSelection = true;
    const keys = { Up: 'Up', Down: 'Down', PageUp: 'PageUp', PageDown: 'PageDown', Enter: 'Enter', Esc: 'Esc' };
    if (shortcuts.accept) keys[codeMirrorKey(shortcuts.accept)] = 'Enter';
    if (shortcuts.dismiss) keys[codeMirrorKey(shortcuts.dismiss)] = 'Esc';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'true');
    cm.showHint({ hint, completeSingle: false, updateOnCursorActivity: false, customKeys: keys, paddingForScrollbar: false });
  }

  function highlight() {
    for (const [index, item] of [...fallback.children].entries()) item.setAttribute('aria-selected', String(index === model.selected));
    const active = fallback.children[model.selected];
    model.input.setAttribute('aria-activedescendant', active.id);
    active.scrollIntoView({ block: 'nearest' });
  }

  function openFallback(current, entries) {
    const { input } = current;
    fallback.replaceChildren(...entries.map((entry, index) => {
      const option = element('li', undefined, { role: 'option', id: `suggestion-${index}` });
      renderOption(option, entry);
      option.onpointerdown = event => event.preventDefault();
      option.onclick = () => accept(current, entry);
      return option;
    }));
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-controls', fallback.id);
    const anchor = input.getBoundingClientRect();
    fallback.hidden = false;
    fallback.style.left = `${Math.max(4, Math.min(anchor.left, innerWidth - fallback.offsetWidth - 6))}px`;
    const top = anchor.bottom + 3 + fallback.offsetHeight > innerHeight
      ? Math.max(5, anchor.top - fallback.offsetHeight - 3) : anchor.bottom + 3;
    fallback.style.top = `${top}px`;
    highlight();
  }

  function open(cell, manual = false) {
    close();
    const preferences = getPreferences();
    if (!preferences.study || (!manual && !preferences.auto) || cell.editor?.listSelections().length > 1) return false;
    const original = cell.getCode();
    const [start, end] = cell.selection();
    const query = editorQuery(original, start, end, manual);
    if (!query) return false;
    const entries = suggestMath(query.text, getContext(cell, query.from), { explicit: manual, custom: getCustomTemplates() });
    if (!entries.length) return false;
    const input = cell.editor?.getInputField() ?? cell.host.querySelector('textarea');
    const native = typeof cell.editor?.showHint === 'function';
    const current = model = { cell, input, native, entries, original, start, query, manual, selected: 0 };
    if (native) openNative(current, entries, preferences.shortcuts);
    else openFallback(current, entries);
    return true;
  }

  document.addEventListener('pointerdown', event => { if (model && !event.target.closest('.math-suggestions')) close(); });
  window.addEventListener('resize', close);
  window.addEventListener('scroll', () => { if (model && !model.native) close(); });
  return {
    close, open, clearNote,
    changed(cell) {
      if (notes.has(cell) && notes.get(cell).code !== cell.getCode()) clearNote(cell);
      if (!cell.isEditing(document.activeElement)) return;
      const manual = model?.cell === cell && model.manual;
      close();
      pending = requestAnimationFrame(() => { if (cell.isEditing(document.activeElement)) open(cell, manual); });
    },
    handle(key, cell) {
      if (!model || model.cell !== cell || model.native) {
        if (key === 'Escape' && !model) cancelAnimationFrame(pending);
        return false;
      }
      const { accept: acceptKey, dismiss } = getPreferences().shortcuts;
      if (key === acceptKey || key === 'Enter') accept(model, model.entries[model.selected]);
      else if (key === dismiss || key === 'Escape') close();
      else if (key === 'ArrowDown' || key === 'ArrowUp') {
        model.selected = (model.selected + (key === 'ArrowDown' ? 1 : -1) + model.entries.length) % model.entries.length;
        highlight();
      } else {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) close();
        return false;
      }
      return true;
    },
  };
}
