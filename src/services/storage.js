import { defaultShortcuts, validateShortcuts } from './shortcuts.js';
import { validateTemplate } from './templates.js';

const key = 'sage-study:v1';
const maxCells = 150;
const maxCodeSize = 750000;
const maxHistory = 15;
export const cellMarker = '# %%';

function validCells(cells) {
  return Array.isArray(cells) && cells.length > 0 && cells.length <= maxCells && cells.every(cell => typeof cell === 'string') &&
    cells.reduce((size, cell) => size + cell.length, 0) <= maxCodeSize;
}

export function createStorage(target, report = () => {}) {
  const defaults = {
    cells: null, favorites: [], recent: [], custom: [], history: [],
    prefs: { study: true, auto: true, guidance: true, shortcuts: { ...defaultShortcuts } },
  };
  const state = structuredClone(defaults);
  try {
    const saved = JSON.parse(target.getItem(key) ?? 'null');
    if (saved && typeof saved === 'object') {
      if (validCells(saved.cells)) state.cells = saved.cells;
      for (const type of ['favorites', 'recent']) {
        if (Array.isArray(saved[type])) state[type] = saved[type].filter(value => typeof value === 'string');
      }
      if (Array.isArray(saved.custom)) state.custom = saved.custom.flatMap(template => {
        try { return [validateTemplate(template)]; } catch { return []; }
      });
      if (Array.isArray(saved.history)) state.history = saved.history.filter(entry => entry?.time && validCells(entry.cells)).slice(0, maxHistory);
      for (const setting of ['study', 'auto', 'guidance']) {
        if (typeof saved.prefs?.[setting] === 'boolean') state.prefs[setting] = saved.prefs[setting];
      }
      if (saved.prefs?.shortcuts) {
        try { state.prefs.shortcuts = validateShortcuts(saved.prefs.shortcuts); } catch { /* Keep the default keys. */ }
      }
    }
  } catch { report('Local storage is unavailable. Export a file to save your work.'); }

  function save() {
    try {
      target.setItem(key, JSON.stringify(state));
      report('Saved locally');
    } catch { report('Could not save locally. Export a file to keep your work.'); }
  }

  function checkpoint(cells, label = 'Worksheet snapshot') {
    if (!validCells(cells) || JSON.stringify(cells) === JSON.stringify(state.history[0]?.cells)) return;
    state.history.unshift({ time: new Date().toISOString(), cells: [...cells], label });
    state.history = state.history.slice(0, maxHistory);
    while (state.history.length > 1 && JSON.stringify(state.history).length > 1000000) state.history.pop();
    save();
  }

  return {
    state, save, checkpoint,
    saveCells(cells) {
      const previous = state.cells;
      state.cells = cells;
      const last = state.history[0];
      if (previous?.some(value => value.trim()) && (!last || Date.now() - Date.parse(last.time) > 180000)) checkpoint(previous);
      save();
    },
    useTemplate(id) { state.recent = [id, ...state.recent.filter(item => item !== id)].slice(0, 20); save(); },
  };
}

export function exportWorksheet(cells, format) {
  if (format === 'json') return JSON.stringify({ format: 'sage-study', version: 1, cells }, null, 2) + '\n';
  return cells.join(`\n${cellMarker}\n`);
}

export function importWorksheet(text, filename) {
  if (text.length > maxCodeSize * 6) throw new Error('This worksheet is too large.');
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let cells;
  if (/\.json$/i.test(filename)) {
    let file;
    try { file = JSON.parse(text); } catch { throw new Error('This is not a valid JSON file.'); }
    if (file?.format !== 'sage-study' || file.version !== 1) throw new Error('Choose a version 1 Sage Study worksheet JSON file.');
    cells = file.cells;
  } else {
    cells = text.split(/(?:^|\n)# %%[\t ]*(?:\n|$)/);
  }
  if (!validCells(cells)) throw new Error(`A worksheet needs 1–${maxCells} cells and at most ${maxCodeSize.toLocaleString()} characters of code.`);
  return cells;
}
