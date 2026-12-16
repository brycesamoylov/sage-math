import matrix from '../data/matrix-operations-templates.json' with { type: 'json' };
import systems from '../data/systems-templates.json' with { type: 'json' };
import vectors from '../data/vector-spaces-templates.json' with { type: 'json' };
import transformations from '../data/transformations-templates.json' with { type: 'json' };
import determinants from '../data/determinants-templates.json' with { type: 'json' };
import eigenvalues from '../data/eigenvalues-templates.json' with { type: 'json' };
import applications from '../data/applications-templates.json' with { type: 'json' };

export const builtInTemplates = [...matrix, ...systems, ...vectors, ...transformations, ...determinants, ...eigenvalues, ...applications];
export const categories = {
  'matrix-operations': 'Matrix operations', systems: 'Systems of equations', 'vector-spaces': 'Vector spaces',
  transformations: 'Linear transformations', determinants: 'Determinants and invertibility',
  eigenvalues: 'Eigenvalues and eigenvectors', applications: 'Applied linear algebra', custom: 'Custom',
};

export function templateCategory(template) {
  return Object.hasOwn(categories, template.category) ? categories[template.category] : template.category;
}

const identifier = /^[A-Za-z_]\w*$/;
const fields = ['id', 'name', 'category', 'code', 'description', 'explanation', 'interpretation'];
const listFields = ['keywords', 'synonyms', 'related'];
const inputTypes = ['matrix', 'vector', 'scalar', 'symbolic', 'unknown'];

export function validateTemplate(template) {
  if (!template || !fields.every(field => typeof template[field] === 'string') || !template.name.trim() || !template.code.trim() ||
      !/^[a-z0-9][a-z0-9-]*$/.test(template.id) || !template.category.trim()) {
    throw new Error('Enter a template name, category, and code.');
  }
  for (const field of listFields) {
    if (!Array.isArray(template[field]) || template[field].some(value => typeof value !== 'string')) throw new Error(`Enter valid ${field}.`);
  }
  if (!Array.isArray(template.inputs) || template.inputs.some(input => !input || !identifier.test(input.name) || !inputTypes.includes(input.type) ||
    typeof input.description !== 'string' || typeof input.example !== 'string')) {
    throw new Error('Use valid inputs with a name, type, description, and example.');
  }
  const names = new Set(template.inputs.map(input => input.name));
  if (names.size !== template.inputs.length) throw new Error('Input names must be unique.');
  const command = template.command ?? '';
  if (typeof command !== 'string') throw new Error('The quick command must be text.');
  for (const text of [template.code, command, ...template.inputs.map(input => input.example)]) {
    const tokens = [...text.matchAll(/\{\{([A-Za-z_]\w*)\}\}/g)];
    if (tokens.some(([, name]) => !names.has(name))) throw new Error('Add an input definition for every {{placeholder}} in the code.');
  }
  return { ...Object.fromEntries(fields.map(field => [field, template[field]])),
    ...Object.fromEntries(listFields.map(field => [field, template[field]])), inputs: template.inputs.map(({ name, type, description, example }) => ({ name, type, description, example })), command };
}
