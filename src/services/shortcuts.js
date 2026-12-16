export const defaultShortcuts = {
  autocomplete: 'Ctrl+Space', templates: 'Ctrl+K', evaluate: 'Shift+Enter', matrix: 'Ctrl+Shift+M',
  help: 'Ctrl+Shift+H', accept: 'Tab', dismiss: 'Escape',
};

export const shortcutNames = {
  autocomplete: 'Show suggestions in the editor', templates: 'Find templates', evaluate: 'Evaluate current cell',
  matrix: 'Paste a matrix', help: 'Open study help', accept: 'Accept highlighted suggestion', dismiss: 'Dismiss suggestions',
};

const components = ['Ctrl', 'Alt', 'Shift', 'Meta'];
const supported = /^(?:[A-Z0-9]|Space|Enter|Escape|Tab|Arrow(?:Up|Down|Left|Right)|F(?:[1-9]|1[0-2]))$/;

export function normalizeShortcut(text) {
  if (!text.trim()) return '';
  const pieces = text.split('+').map(piece => piece.trim().toLowerCase());
  const key = pieces.pop();
  const canonical = ['Space', 'Enter', 'Escape', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].find(candidate => candidate.toLowerCase() === key) ?? key.toUpperCase();
  if (!supported.test(canonical) || new Set(pieces).size !== pieces.length || pieces.some(piece => !components.some(part => part.toLowerCase() === piece))) {
    throw new Error(`Invalid shortcut “${text}”. Use a key or a combination like Ctrl+Shift+M.`);
  }
  return [...components.filter(part => pieces.includes(part.toLowerCase())), canonical].join('+');
}

export function shortcutFromEvent(event) {
  const key = event.key === ' ' ? 'Space' : event.key.length === 1 ? event.key.toUpperCase() : event.key;
  return [event.ctrlKey && 'Ctrl', event.altKey && 'Alt', event.shiftKey && 'Shift', event.metaKey && 'Meta', key].filter(Boolean).join('+');
}

export function validateShortcuts(values) {
  const seen = new Set(['Ctrl+Enter', 'F11']);
  return Object.fromEntries(Object.keys(defaultShortcuts).map(action => {
    const key = normalizeShortcut(values[action] ?? defaultShortcuts[action]);
    if (key && (seen.has(key) || /^(Ctrl|Meta)\+[LRTWNQ]$/.test(key))) throw new Error(`“${key}” is already used or reserved.`);
    if (key && ['templates', 'matrix', 'help', 'evaluate', 'autocomplete'].includes(action) && /^[A-Z0-9]|^Space|^Tab|^Enter|^Escape|^Arrow/.test(key) && !key.includes('+')) {
      throw new Error(`Use a modifier or function key for “${shortcutNames[action]}” so typing and editor navigation remain available.`);
    }
    if (key && ['accept', 'dismiss'].includes(action) && /^Arrow/.test(key)) throw new Error('Arrow keys are used to navigate suggestions.');
    if (key) seen.add(key);
    return [action, key];
  }));
}
