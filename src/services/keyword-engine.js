export function normalize(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function editDistance(first, second) {
  let previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let row = 1; row <= first.length; row += 1) {
    const next = [row];
    for (let col = 1; col <= second.length; col += 1) {
      const substitution = previous[col - 1] + Number(first[row - 1] !== second[col - 1]);
      next.push(Math.min(substitution, previous[col] + 1, next[col - 1] + 1));
    }
    previous = next;
  }
  return previous.at(-1);
}

function relevance(query, candidate) {
  if (!candidate) return 0;
  if (candidate === query) return 100;
  if (candidate.replaceAll(' ', '') === query.replaceAll(' ', '')) return 98;
  if (candidate.startsWith(query)) return 80 - Math.min(20, (candidate.length - query.length) / 2);
  if (candidate.includes(query)) return 55;
  const terms = query.split(' ');
  const words = candidate.split(' ');
  if (terms.every(term => words.some(word => word.startsWith(term)))) return 50;
  if (query.length >= 4 && Math.abs(query.length - candidate.length) <= 2) {
    const distance = editDistance(query, candidate);
    if (distance <= (query.length >= 7 ? 2 : 1)) return 45 - distance;
  }
  return 0;
}

export function searchTemplates(text, templates, { limit = Infinity, favorites = [], recent = [] } = {}) {
  const query = normalize(text).slice(0, 160);
  const favoriteIds = new Set(favorites);
  return templates.map(template => {
    const fields = [template.name, ...template.keywords, ...template.synonyms];
    const match = query ? Math.max(...fields.map(field => relevance(query, normalize(field))),
      relevance(query, normalize(template.category)) * 0.4) : 1;
    const index = recent.indexOf(template.id);
    const boost = Number(favoriteIds.has(template.id)) * 2 + (index < 0 ? 0 : 1 / (index + 1));
    return { template, match, boost };
  }).filter(item => item.match > 0)
    .sort((a, b) => b.match - a.match || b.boost - a.boost || a.template.name.localeCompare(b.template.name))
    .slice(0, limit).map(item => item.template);
}
