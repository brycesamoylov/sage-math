import { mountEngine } from '../services/sage-engine.js';

const defaultCells = 9;
const position = (text, index) => {
  const lines = text.slice(0, index).split('\n');
  return { line: lines.length - 1, ch: lines.at(-1).length };
};

export function createWorksheet(root, status, savedCells, onChange) {
  let cells = [];
  let active;
  let engine;
  let linkKey = 0;
  let serial = 0;
  let running;
  let initialized = 0;

  function connectionMessage(message, retry = false) {
    status.hidden = !message;
    status.textContent = message;
    if (retry) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Reload worksheet';
      button.onclick = () => location.reload();
      status.append(button);
    }
  }

  function setNotice(cell, message) {
    if (cell.notice.textContent !== message) cell.notice.textContent = message;
    cell.notice.hidden = !message;
  }

  function showGuidance(cell, guidance) {
    cell.guidance.replaceChildren();
    cell.guidance.hidden = !guidance;
    if (!guidance) return;
    const summary = document.createElement('summary');
    summary.textContent = guidance.title;
    const list = document.createElement('ul');
    for (const line of guidance.lines) {
      const item = document.createElement('li');
      item.textContent = line;
      list.append(item);
    }
    cell.guidance.append(summary, list);
    cell.guidance.open = false;
  }

  function watchEvaluation(cell) {
    const started = performance.now();
    const old = cell.host.sagecell_session;
    let session;
    let terms = false;
    let seenResult = false;
    running = cell;
    setNotice(cell, '');
    showGuidance(cell, null);
    clearInterval(cell.timer);
    cell.timer = setInterval(() => {
      const elapsed = performance.now() - started;
      const termsOpen = [...cell.host.querySelectorAll('.ui-dialog:not([style*="display: none"]) .ui-dialog-title')]
        .some(title => title.textContent.trim() === 'Terms of Service');
      terms ||= termsOpen;
      if (termsOpen) return;
      // The widget owns computation and output. Its session indicator only drives status feedback.
      const current = cell.host.sagecell_session;
      if (current && current !== old) session = current;
      if (!session && terms) {
        end('Evaluation was canceled. Reload the worksheet before retrying if the service does not reopen its terms.');
      } else if (session?.kernel?.opened && session.spinner?.style.display === 'none') {
        seenResult = session.output_block?.classList.contains('sagecell_active') !== false;
        end(!seenResult
          ? 'The SageMath session ended. Evaluate your definitions again before reusing them.' : '');
      } else if (elapsed > 20000 && !session?.kernel?.opened) {
        if (cell.notice.hidden) {
          setNotice(cell, 'SageMath has not opened a session. Check your connection or reload the worksheet to retry.');
          connectionMessage('Waiting for the SageMathCell server.', true);
        }
      } else if (elapsed > 20000) {
        setNotice(cell, 'SageMath is still evaluating this cell.');
      }
    }, 150);

    function end(message) {
      clearInterval(cell.timer);
      if (running === cell) running = undefined;
      setNotice(cell, message);
      if (seenResult && status.textContent.includes('Waiting for the SageMathCell server.')) connectionMessage('');
      if (seenResult) root.dispatchEvent(new CustomEvent('sage-output', { detail: cell }));
    }
  }

  function attach(cell) {
    if (!engine) return;
    const original = cell.getCode();
    engine.makeSagecell({
      inputLocation: `#${cell.host.id}`,
      linked: true,
      linkKey: `study-worksheet-${linkKey}`,
      code: original,
      evalButtonText: 'Evaluate',
      callback() {
        cell.editor = cell.host.querySelector('.CodeMirror')?.CodeMirror;
        if (!cell.editor) {
          connectionMessage('The SageMathCell editor could not initialize.', true);
          return;
        }
        initialized += 1;
        connectionMessage('');
        cell.editor.getInputField().setAttribute('aria-label', `Sage code, cell ${cells.indexOf(cell) + 1}`);
        cell.editor.on('change', () => {
          onChange();
          root.dispatchEvent(new CustomEvent('cell-change', { detail: cell }));
        });
        cell.editor.on('focus', () => { active = cell; });
        cell.evalButton = cell.host.querySelector('.sagecell_evalButton');
        if (cell.initialSelection) {
          const [from, to] = cell.initialSelection;
          cell.editor.setSelection(position(original, from), position(original, to));
          cell.focus();
          delete cell.initialSelection;
        }
      },
    });
  }

  function add(code = '', focus = false) {
    const section = document.createElement('section');
    section.className = 'worksheet-cell';
    const host = document.createElement('div');
    host.className = 'sage-host';
    host.id = `sage-cell-${++serial}`;
    host.innerHTML = '<div class="fallback-editor"><span class="fallback-gutter" aria-hidden="true">1</span><textarea rows="1" spellcheck="false"></textarea></div><button type="button" class="fallback-evaluate">Evaluate</button>';
    const input = host.querySelector('textarea');
    input.value = code;
    input.setAttribute('aria-label', `Sage code, cell ${cells.length + 1}`);
    const notice = document.createElement('p');
    notice.className = 'cell-notice';
    notice.setAttribute('role', 'status');
    notice.hidden = true;
    const guidance = document.createElement('details');
    guidance.className = 'study-guidance';
    guidance.hidden = true;
    section.append(host, notice, guidance);
    root.append(section);
    const cell = {
      host, section, notice, guidance,
      getCode: () => cell.editor?.getValue() ?? input.value,
      focus: () => cell.editor ? cell.editor.focus() : input.focus(),
      evaluate: () => (cell.evalButton ?? host.querySelector('.fallback-evaluate'))?.click(),
      selection() {
        if (!cell.editor) return [input.selectionStart, input.selectionEnd];
        const doc = cell.editor.getDoc();
        return [doc.indexFromPos(doc.getCursor('from')), doc.indexFromPos(doc.getCursor('to'))];
      },
      replace(text, start, end) {
        if (cell.editor) {
          const value = cell.getCode();
          cell.editor.replaceRange(text, position(value, start), position(value, end), '+input');
          cell.editor.setCursor(position(cell.getCode(), start + text.length));
        } else {
          input.setRangeText(text, start, end, 'end');
          input.dispatchEvent(new Event('input'));
        }
        cell.focus();
      },
      isEditing(target) {
        return target === input || cell.editor?.getInputField() === target;
      },
    };
    cells.push(cell);
    active ??= cell;
    section.addEventListener('focusin', () => { active = cell; });
    section.addEventListener('click', event => {
      if (!event.target.closest('button')) return;
      if (event.target.closest('.fallback-evaluate')) {
        setNotice(cell, 'Evaluation requires a connection to SageMathCell.');
      } else if (event.target.closest('.sagecell_evalButton')) {
        if (running) {
          event.preventDefault();
          event.stopPropagation();
          if (running !== cell) setNotice(cell, 'Wait for the current cell to finish before evaluating this one.');
          return;
        }
        watchEvaluation(cell);
      }
    }, true);
    input.addEventListener('input', () => {
      onChange();
      root.dispatchEvent(new CustomEvent('cell-change', { detail: cell }));
    });
    attach(cell);
    if (focus) cell.focus();
    return cell;
  }

  for (const code of savedCells ?? Array(defaultCells).fill('')) add(code);
  mountEngine({
    loading: connectionMessage,
    failed: message => connectionMessage(message, true),
    ready(api) {
      engine = api;
      for (const cell of cells) {
        if (cell.isEditing(document.activeElement)) cell.initialSelection = cell.selection();
        attach(cell);
      }
      setTimeout(() => {
        if (!initialized) connectionMessage('The SageMathCell editor did not initialize.', true);
      }, 7500);
    },
  });

  return {
    get cells() { return cells; },
    get active() { return active; },
    codes: () => cells.map(cell => cell.getCode()),
    add() { add('', true); onChange(); },
    load(codes) {
      const oldKernel = engine?.kernels?.[engine.linkKeys?.[`study-worksheet-${linkKey}`]];
      if (oldKernel?.opened) oldKernel.kill();
      for (const cell of cells) clearInterval(cell.timer);
      running = undefined;
      root.replaceChildren();
      if (engine) connectionMessage('');
      cells = [];
      active = undefined;
      linkKey += 1;
      for (const code of codes) add(code);
      active.focus();
      onChange();
    },
    showGuidance,
  };
}
