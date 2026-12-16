export function element(tag, text, attributes = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}

export function button(label, action, attributes) {
  const node = element('button', label, { type: 'button', ...attributes });
  node.onclick = action;
  return node;
}

export function label(text, field, className = 'field') {
  const node = element('label', undefined, { class: className });
  node.append(element('span', text), field);
  return node;
}

export function options(values) {
  return values.map(([value, name]) => element('option', name, { value }));
}

export function download(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = element('a', undefined, { href: url, download: filename });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
