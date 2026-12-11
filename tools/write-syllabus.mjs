// Serialises data/syllabus.json in the repo's compact layout: one line per roadmap phase, cheat sheet and question.
// Usage from another script: import { formatSyllabus } from './write-syllabus.mjs'
// CLI: node tools/write-syllabus.mjs   (re-formats data/syllabus.json in place)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const INLINE_PARENTS = new Set(['roadmap', 'cheatsheets', 'questions']);
const ind = n => '  '.repeat(n);

function fmt(v, depth, parentKey) {
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    if (v.every(x => x === null || typeof x !== 'object') || !INLINE_PARENTS.has(parentKey) && v.every(x => typeof x !== 'object')) return JSON.stringify(v).replace(/,(?=\S)/g, ', ');
    if (INLINE_PARENTS.has(parentKey)) return '[\n' + v.map(x => ind(depth + 1) + inline(x)).join(',\n') + '\n' + ind(depth) + ']';
    return '[\n' + v.map(x => ind(depth + 1) + fmt(x, depth + 1, parentKey)).join(',\n') + '\n' + ind(depth) + ']';
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    return '{\n' + keys.map(k => `${ind(depth + 1)}${JSON.stringify(k)}: ${fmt(v[k], depth + 1, k)}`).join(',\n') + '\n' + ind(depth) + '}';
  }
  return JSON.stringify(v);
}
function inline(v) {
  if (Array.isArray(v)) return '[' + v.map(inline).join(', ') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).map(k => `${JSON.stringify(k)}: ${inline(v[k])}`).join(', ') + '}';
  return JSON.stringify(v);
}
export const formatSyllabus = obj => fmt(obj, 0, null) + '\n';

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/syllabus.json');
  fs.writeFileSync(p, formatSyllabus(JSON.parse(fs.readFileSync(p, 'utf8'))));
}
