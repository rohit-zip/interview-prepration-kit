#!/usr/bin/env node
// Content validator. Run from the repo root:   node tools/validate.mjs [--no-java] [--no-sql] [path ...]
// Checks: syllabus ids, practice-repo homes (pkg, groupPkg, subs, app, cls, dir, srcRoot), directive syntax, every tutorial/practice/sql question of a ready topic has content,
// quiz/card fields, SQL solutions run on their schema, Java blocks compile, `java run` blocks print exactly their
// ```output block, no Devanagari text. JavaScript/TypeScript: ```js blocks must parse, ```js run / ```ts run blocks run
// with Node and must print exactly their ```output block, ```ts / ```tsx blocks are type-checked (strict, React and
// Next.js types), ```jsx run / ```tsx run blocks are compiled and run (`run dom` = inside a jsdom window). Config blocks
// (tools/config-check.mjs): ```json/```jsonc parse, ```yaml parses (+ Kubernetes manifest and Compose checks),
// ```dockerfile is linted, ```bash passes `bash -n`. Python: ```python / ```py blocks must parse, ```python run blocks run
// with python3 (stdlib only) and must print exactly their ```output block. Needs the dev packages in tools/ (npm install --prefix tools).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, execFile } from 'node:child_process';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { CONFIG_LANGS, checkConfig, loadYaml } from './config-check.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const NO_JAVA = args.includes('--no-java');
const NO_SQL = args.includes('--no-sql');
const NO_JS = args.includes('--no-js');
const NO_PY = args.includes('--no-python');
// --part <file> <topicId>: check a partial file against a topic (missing-question checks skipped)
const PARTS = [];
for (let i = args.indexOf('--part'); i !== -1; i = args.indexOf('--part', i + 1)) {
  PARTS.push({ file: path.resolve(args[i + 1]), topicId: args[i + 2] });
  args.splice(i + 1, 2);
}
// --topic <topicId>: fully check a topic's file even if it is not marked ready yet
const FORCE = new Set();
for (let i = args.indexOf('--topic'); i !== -1; i = args.indexOf('--topic', i + 1)) {
  FORCE.add(args[i + 1]);
  args.splice(i + 1, 1);
}
const ONLY = args.filter(a => !a.startsWith('--')).map(a => path.resolve(a));
if (PARTS.length || FORCE.size) ONLY.push('__none__');

let errors = 0, warnings = 0;
const err = (where, msg) => { errors++; console.log(`ERROR ${where}: ${msg}`); };
const warn = (where, msg) => { warnings++; console.log(`warn  ${where}: ${msg}`); };
const rel = p => path.relative(ROOT, p);

// ---------- directive parser (mirrors assets/js/app.js parseTopic) ----------
const CALLOUTS = ['tip', 'note', 'warn', 'interview'];
const TYPES = [...CALLOUTS, 'tutorial', 'practice', 'drill', 'quiz', 'card', 'sql'];
const FIELDS = {
  practice: ['hint', 'approach'],
  drill: ['problem', 'hint', 'solution'],
  quiz: ['q', 'options', 'answer', 'explain'],
  card: ['q', 'a'],
  sql: ['schema', 'prompt', 'hint', 'solution', 'ordered', 'title'],
};

export function parseDirectives(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  const problems = [];
  let fence = null;
  let cur = null;
  lines.forEach((line, i) => {
    const fm = line.match(/^\s*(`{3,}|~{3,})/);
    if (fm) {
      if (!fence) fence = fm[1];
      else if (fm[1][0] === fence[0] && fm[1].length >= fence.length && line.trim() === fm[1]) fence = null;
    }
    if (!fence && !fm) {
      const open = line.match(/^:::\s*([a-z-]+)(?:\s+(\S+))?\s*$/);
      if (open && !cur) {
        cur = { type: open[1], id: open[2] || null, line: i + 1, body: [] };
        if (!TYPES.includes(cur.type)) problems.push(`line ${i + 1}: unknown directive "${cur.type}"`);
        return;
      }
      if (line.trim() === ':::') {
        if (!cur) problems.push(`line ${i + 1}: stray closing :::`);
        else { blocks.push(cur); cur = null; }
        return;
      }
      if (open && cur) problems.push(`line ${i + 1}: directive opened inside another (started line ${cur.line})`);
    }
    if (cur) cur.body.push(line);
  });
  if (cur) problems.push(`line ${cur.line}: directive "${cur.type}" never closed`);
  if (fence) problems.push(`unclosed code fence`);
  for (const b of blocks) {
    b.text = b.body.join('\n').trim();
    if (FIELDS[b.type]) b.fields = parseFields(b.body, FIELDS[b.type]);
  }
  return { blocks, problems };
}

function parseFields(lines, allowed) {
  const out = {};
  let key = null;
  let fence = null;
  for (const line of lines) {
    const fm = line.match(/^\s*(`{3,}|~{3,})/);
    if (fm) {
      if (!fence) fence = fm[1];
      else if (fm[1][0] === fence[0] && line.trim() === fm[1]) fence = null;
    }
    const m = !fence && !fm && line.match(/^@([a-z]+)\b\s?(.*)$/);
    if (m && allowed.includes(m[1])) {
      key = m[1];
      out[key] = m[2] ? [m[2]] : [];
      continue;
    }
    if (key) out[key].push(line);
  }
  for (const k of Object.keys(out)) out[k] = out[k].join('\n').trim();
  return out;
}

const stripComments = code => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

function codeBlocks(text) {
  const lines = text.split('\n');
  const res = [];
  let cur = null;
  lines.forEach((line, i) => {
    const fm = line.match(/^(\s*)(`{3,}|~{3,})(.*)$/);
    if (!cur && fm) { cur = { fence: fm[2], info: fm[3].trim(), line: i + 1, code: [] }; return; }
    if (cur && fm && fm[2][0] === cur.fence[0] && fm[2].length >= cur.fence.length && fm[3].trim() === '') {
      res.push({ ...cur, code: cur.code.join('\n') }); cur = null; return;
    }
    if (cur) cur.code.push(line);
  });
  return res;
}

// ---------- load syllabus ----------
const syllabusPath = path.join(ROOT, 'data/syllabus.json');
let syllabus;
try { syllabus = JSON.parse(fs.readFileSync(syllabusPath, 'utf8')); }
catch (e) { err('data/syllabus.json', e.message); process.exit(1); }

const lcPath = path.join(ROOT, 'tools/lc-problems.json');
const LC = fs.existsSync(lcPath) ? JSON.parse(fs.readFileSync(lcPath, 'utf8')) : null;

const allIds = new Map();
const topicIds = new Set();
for (const track of syllabus.tracks) {
  for (const t of track.topics) {
    if (topicIds.has(t.id)) err('syllabus', `duplicate topic id ${t.id}`);
    topicIds.add(t.id);
    if (t.type === 'recap') {
      for (const c of t.covers || []) if (!track.topics.some(x => x.id === c)) err('syllabus', `${t.id} covers unknown ${c}`);
      continue;
    }
    for (const q of t.questions || []) {
      if (!q.id || !q.name) err('syllabus', `question without id/name in ${t.id}`);
      if (allIds.has(q.id)) err('syllabus', `duplicate question id ${q.id} (${t.id} and ${allIds.get(q.id).topic.id})`);
      allIds.set(q.id, { q, topic: t, track });
      if (q.lc && LC) {
        const info = LC[q.lc];
        if (!info) err('syllabus', `${q.id}: LeetCode slug "${q.lc}" not found in tools/lc-problems.json`);
        else {
          if (info[1] !== q.name) warn('syllabus', `${q.id}: name "${q.name}" differs from LeetCode title "${info[1]}"`);
          if (info[3] && !q.premium) warn('syllabus', `${q.id}: premium problem not flagged`);
        }
      }
    }
  }
}
for (const c of syllabus.cheatsheets || []) {
  if (!fs.existsSync(path.join(ROOT, c.file))) warn('syllabus', `cheat sheet file missing: ${c.file}`);
}

// ---------- Practice-repo homes: Java packages (pkg, groupPkg, subs, app, question.cls) and folders (dir, srcRoot) ----------
{
  const KEYWORDS = new Set(('abstract assert boolean break byte case catch char class const continue default do double else enum ' +
    'extends final finally float for goto if implements import instanceof int interface long native new package private ' +
    'protected public return short static strictfp super switch synchronized this throw throws transient try void volatile ' +
    'while true false null var record yield sealed permits').split(' '));
  // Classes a question class must not shadow: java.lang, the LeetCode harness and the shared helpers in dsa.common
  const SHADOW = new Set(('String StringBuilder Math Integer Long Short Byte Double Float Character Boolean Number Object ' +
    'System Thread Runnable Record Enum Class Process Runtime Iterable Comparable Exception Error Override Void ' +
    'Main Solution ListNode TreeNode Node').split(' '));
  const segOk = x => /^[a-z][a-z0-9]*$/.test(x) && !KEYWORDS.has(x);
  // java.* and javax.* are reserved: the JVM refuses to load such classes ("Prohibited package name")
  const pkgOk = p => typeof p === 'string' && p.split('.').every(segOk) && !['java', 'javax'].includes(p.split('.')[0]);
  const clsOk = (c, who) => {
    if (!/^[A-Z][A-Za-z0-9]*$/.test(c)) { err('syllabus', `${who}: class "${c}" must be PascalCase letters/digits, starting with a capital`); return false; }
    if (SHADOW.has(c)) { err('syllabus', `${who}: class "${c}" would shadow a JDK/helper class`); return false; }
    return true;
  };
  const dirOk = d => typeof d === 'string' && /^[a-z0-9][a-z0-9_.\/-]*[a-z0-9]$/.test(d) && !d.includes('..') && !d.includes('//');
  const homes = new Map(); // "pkg.Class" -> question id / topic id
  const pkgOwner = new Map(); // package -> topic id (+ group)
  const dirOwner = new Map(); // folder or file -> topic id
  const claim = (pkg, who) => {
    if (!pkgOk(pkg)) err('syllabus', `${who}: "${pkg}" is not a valid Java package name (lowercase segments, no keywords, not java.* / javax.*)`);
    else if (pkgOwner.has(pkg)) err('syllabus', `${who}: package ${pkg} is already used by ${pkgOwner.get(pkg)}`);
    else pkgOwner.set(pkg, who);
  };
  const home = (key, who) => {
    key = key.toLowerCase(); // macOS/Windows file names ignore case
    if (homes.has(key)) err('syllabus', `${who}: class ${key} is also used by ${homes.get(key)}`);
    else homes.set(key, who);
  };
  for (const track of syllabus.tracks) {
    const topics = track.topics.filter(t => t.type !== 'recap');
    if (track.srcRoot !== undefined && !dirOk(track.srcRoot)) err('syllabus', `${track.id}: srcRoot "${track.srcRoot}" is not a clean relative path`);
    for (const t of topics) {
      if (t.dir === undefined) continue;
      if (t.pkg) err('syllabus', `${t.id}: give a topic either "pkg" (Java) or "dir" (folder/file), not both`);
      if (!dirOk(t.dir)) { err('syllabus', `${t.id}: dir "${t.dir}" must be a relative path of lowercase letters, digits, _ . / -`); continue; }
      if (dirOwner.has(t.dir)) err('syllabus', `${t.id}: dir ${t.dir} is already used by ${dirOwner.get(t.dir)}`);
      else dirOwner.set(t.dir, t.id);
      if ((t.questions || []).length && /\.[a-z]+$/.test(t.dir)) err('syllabus', `${t.id}: a topic with questions needs a folder as dir (one file per question), not a file`);
    }
    if (!topics.some(t => t.pkg)) continue;
    for (const t of topics) {
      if (!t.pkg) { err('syllabus', `${t.id}: track ${track.id} uses Java packages, so this topic needs "pkg"`); continue; }
      const qs = t.questions || [];
      if (t.subs) {
        // One sub-package per pattern/classic; topics may share the parent package (lld.patterns.creational)
        if (!Array.isArray(t.subs) || !t.subs.length) err('syllabus', `${t.id}: subs must be a non-empty array of package segments`);
        else for (const x of t.subs) segOk(x) ? claim(`${t.pkg}.${x}`, t.id) : err('syllabus', `${t.id}: sub-package "${x}" is not a valid package segment`);
        if (!pkgOk(t.pkg)) err('syllabus', `${t.id}: "${t.pkg}" is not a valid Java package name`);
        if (qs.some(q => q.kind !== 'drill') || t.app) claim(t.pkg, t.id); // the parent package holds classes too
      } else claim(t.pkg, t.id);
      if (t.app !== undefined && clsOk(t.app, `${t.id} app`)) home(`${t.pkg}.${t.app}`, t.id);
      const drills = qs.filter(q => q.kind === 'drill');
      const groups = new Set(drills.map(q => q.group || ''));
      if (t.groupPkg) {
        for (const g of groups) if (!t.groupPkg[g]) err('syllabus', `${t.id}: drill group "${g}" has no entry in groupPkg`);
        for (const [g, p] of Object.entries(t.groupPkg)) {
          if (!groups.has(g)) err('syllabus', `${t.id}: groupPkg names unknown drill group "${g}"`);
          if (pkgOk(p) && !p.startsWith(t.pkg + '.')) err('syllabus', `${t.id}: group package ${p} should sit under ${t.pkg}`);
          claim(p, `${t.id} (${g})`);
        }
      } else if (drills.length) claim(`${t.pkg}.warmup`, `${t.id} (warm-up)`);
      for (const q of qs) {
        if (!q.cls) { err('syllabus', `${q.id}: topic ${t.id} has a package, so the question needs "cls" (its Java class name)`); continue; }
        if (!clsOk(q.cls, q.id)) continue;
        const pkg = q.kind === 'drill' ? (t.groupPkg?.[q.group] || `${t.pkg}.warmup`) : t.pkg;
        home(`${pkg}.${q.cls}`, q.id);
      }
    }
  }
}

// ---------- check content files ----------
const javaJobs = [];
const jsJobs = [];
const JS_LANGS = { js: 'js', javascript: 'js', ts: 'ts', typescript: 'ts', jsx: 'jsx', tsx: 'tsx' };
const pyJobs = [];
const PY_LANGS = new Set(['python', 'py']);
const sqlJobs = [];
const configCount = { json: 0, jsonc: 0, yaml: 0, dockerfile: 0, bash: 0 };
const yamlLoaded = loadYaml(ROOT);
const schemaDir = path.join(ROOT, 'content/sql/schemas');
const schemas = fs.existsSync(schemaDir) ? fs.readdirSync(schemaDir).filter(f => f.endsWith('.sql')).map(f => f.slice(0, -4)) : [];

function checkCommon(file, text) {
  const deva = text.match(/[ऀ-ॿ]+/);
  if (deva) err(rel(file), `Devanagari text found ("${deva[0]}"). Use Roman-script Hinglish.`);
  const cbs = codeBlocks(text);
  cbs.forEach((b, i) => {
    const lang = b.info.split(/\s+/)[0];
    if (CONFIG_LANGS[lang] && !/\bnocheck\b/.test(b.info)) {
      const kind = CONFIG_LANGS[lang];
      configCount[kind]++;
      for (const p of checkConfig(kind, b.code)) err(`${rel(file)}:${b.line + p.line}`, p.msg);
      return;
    }
    if (JS_LANGS[lang] && !/\bnocheck\b/.test(b.info)) {
      const job = { file, line: b.line, code: b.code, lang: JS_LANGS[lang], module: /\bmodule\b/.test(b.info), dom: /\bdom\b/.test(b.info) };
      if (/\brun\b/.test(b.info)) {
        let k = i + 1, input = '';
        if (cbs[k] && cbs[k].info.trim() === 'input') { input = cbs[k].code + '\n'; k++; }
        if (!cbs[k] || cbs[k].info.trim() !== 'output') err(`${rel(file)}:${b.line}`, `\`${lang} run\` block must be followed by an \`\`\`output block (optionally \`\`\`input first)`);
        else job.run = { input, expected: cbs[k].code };
      }
      jsJobs.push(job);
      return;
    }
    if (PY_LANGS.has(lang) && !/\bnocheck\b/.test(b.info)) {
      const job = { file, line: b.line, code: b.code, where: `${rel(file)}:${b.line}`, venv: /\bvenv\b/.test(b.info) };
      if (job.venv && !/\brun\b/.test(b.info)) err(job.where, `"venv" only makes sense on a \`${lang} run\` block`);
      if (/\brun\b/.test(b.info)) {
        let k = i + 1, input = '';
        if (cbs[k] && cbs[k].info.trim() === 'input') { input = cbs[k].code + '\n'; k++; }
        if (!cbs[k] || cbs[k].info.trim() !== 'output') err(job.where, `\`${lang} run\` block must be followed by an \`\`\`output block (optionally \`\`\`input first)`);
        else job.run = { input, expected: cbs[k].code };
      }
      pyJobs.push(job);
      return;
    }
    if (lang !== 'java' || /\bnocheck\b/.test(b.info)) return;
    const job = { file, line: b.line, code: b.code };
    if (/\brun\b/.test(b.info)) {
      // Expected stdout: the next fence must be ```output, optionally preceded by ```input (fed to System.in).
      let k = i + 1, input = '';
      if (cbs[k] && cbs[k].info.trim() === 'input') { input = cbs[k].code + '\n'; k++; }
      if (!cbs[k] || cbs[k].info.trim() !== 'output') err(`${rel(file)}:${b.line}`, '`java run` block must be followed by an ```output block (optionally ```input first)');
      else if (!/\bclass\s+Main\b/.test(b.code) || !/public\s+static\s+void\s+main\s*\(/.test(b.code)) err(`${rel(file)}:${b.line}`, '`java run` block needs `class Main` with `public static void main(String[] args)`');
      else job.run = { input, expected: cbs[k].code };
    }
    javaJobs.push(job);
  });
}

function checkTopic(track, topic, partFile = null) {
  const file = partFile || path.join(ROOT, topic.file);
  if (!partFile && ONLY.length && !ONLY.includes(file)) return;
  if (!fs.existsSync(file)) { err(topic.id, `ready but file missing: ${topic.file}`); return; }
  const text = fs.readFileSync(file, 'utf8');
  checkCommon(file, text);
  const where = rel(file);
  const { blocks, problems } = parseDirectives(text);
  problems.forEach(p => err(where, p));
  const inTopic = new Map((topic.questions || []).map(q => [q.id, q]));
  const seen = { tutorial: new Set(), practice: new Set(), drill: new Set(), sql: new Set() };
  const quizAnswers = [];
  for (const b of blocks) {
    const at = `${where}:${b.line}`;
    if (['tutorial', 'practice', 'drill', 'sql'].includes(b.type)) {
      if (!b.id) { err(at, `${b.type} block needs an id`); continue; }
      if (!inTopic.has(b.id)) { err(at, `${b.type} id "${b.id}" is not a question of ${topic.id}`); continue; }
      if ((b.type === 'drill') !== (inTopic.get(b.id).kind === 'drill')) err(at, `${b.type} block for ${b.id}, but its syllabus kind is "${inTopic.get(b.id).kind}"`);
      if (seen[b.type].has(b.id)) err(at, `duplicate ${b.type} block for ${b.id}`);
      seen[b.type].add(b.id);
    }
    if (b.type === 'tutorial') {
      const need = ['Problem', 'Brute force', 'Optimal intuition', 'Dry run', 'Java code', 'Complexity', 'Common mistakes'];
      const heads = [...b.text.matchAll(/^####\s+(.+)$/gm)].map(m => m[1]);
      for (const n of need) if (!heads.some(h => h.toLowerCase().startsWith(n.toLowerCase()))) err(at, `tutorial ${b.id} missing "#### ${n}" section`);
    }
    if ((b.type === 'tutorial' || b.type === 'practice') && LC) {
      const q = inTopic.get(b.id);
      const info = q && q.lc ? LC[q.lc] : null;
      const codes = codeBlocks(b.text).filter(c => c.info.split(/\s+/)[0] === 'java' && !/\bnocheck\b/.test(c.info)).map(c => c.code);
      if (info && info[5] && codes.length) {
        const [cls, methods] = [info[5], info[6] || []];
        const ok = codes.map(stripComments).some(c => new RegExp(`class\\s+${cls}\\b`).test(c) && methods.every(m => new RegExp(`\\b${m}\\s*\\(`).test(c)));
        if (!ok) err(at, `${b.type} ${b.id}: no Java block uses LeetCode's signature (class ${cls}, methods ${methods.join(', ')})`);
      }
    }
    const hasRun = src => codeBlocks(src).some(c => c.info.split(/\s+/)[0] === 'java' && /\brun\b/.test(c.info));
    if (b.type === 'drill') {
      for (const f of FIELDS.drill) if (!b.fields[f]) err(at, `drill ${b.id} missing @${f}`);
      if (b.fields.solution && !hasRun(b.fields.solution)) err(at, `drill ${b.id}: @solution needs a runnable \`\`\`java run block (class Main) + \`\`\`output block`);
    }
    if (b.type === 'tutorial' && !inTopic.get(b.id).lc && !hasRun(b.text)) err(at, `tutorial ${b.id} has no LeetCode link, so its Java code must be a \`\`\`java run block (class Main) + \`\`\`output block`);
    if (b.type === 'practice') {
      if (!b.fields.hint) err(at, `practice ${b.id} missing @hint`);
      if (!b.fields.approach) err(at, `practice ${b.id} missing @approach`);
    }
    if (b.type === 'quiz') {
      const f = b.fields;
      const opts = (f.options || '').split('\n').filter(l => /^\s*[-*]\s+/.test(l));
      const ans = parseInt(f.answer, 10);
      if (!f.q) err(at, 'quiz missing @q');
      if (opts.length < 2) err(at, 'quiz needs at least 2 options as a "- " list');
      if (!(ans >= 1 && ans <= opts.length)) err(at, `quiz @answer "${f.answer}" out of range`);
      quizAnswers.push(ans);
    }
    if (b.type === 'card' && (!b.fields.q || !b.fields.a)) err(at, 'card needs @q and @a');
    if (b.type === 'sql') {
      const f = b.fields;
      if (!f.prompt) err(at, `sql ${b.id} missing @prompt`);
      if (!f.solution) err(at, `sql ${b.id} missing @solution`);
      if (!schemas.includes(f.schema)) err(at, `sql ${b.id} unknown @schema "${f.schema}"`);
      else if (f.solution) sqlJobs.push({ at, id: b.id, schema: f.schema, sql: f.solution });
    }
  }
  // The app does not shuffle options, so a file whose answers pile up on one position teaches "pick option 2".
  if (quizAnswers.length >= 8) {
    const top = Math.max(...[1, 2, 3, 4].map(p => quizAnswers.filter(a => a === p).length));
    if (top / quizAnswers.length > 0.5) warn(where, `${top} of ${quizAnswers.length} quiz answers sit on one option position: spread @answer over 1–4`);
  }
  if (partFile) return;
  for (const q of topic.questions || []) {
    if (q.kind === 'tutorial' && !seen.tutorial.has(q.id)) err(where, `missing tutorial block for ${q.id}`);
    if (q.kind === 'practice' && track.id === 'dsa' && !seen.practice.has(q.id)) err(where, `missing practice block for ${q.id}`);
    if (q.kind === 'drill' && !seen.drill.has(q.id)) err(where, `missing drill block for ${q.id}`);
    if (q.kind === 'sql' && !seen.sql.has(q.id)) err(where, `missing sql block for ${q.id}`);
  }
  const quizzes = blocks.filter(b => b.type === 'quiz').length;
  const cards = blocks.filter(b => b.type === 'card').length;
  if (track.id === 'dsa' && quizzes < 5) warn(where, `only ${quizzes} quiz questions (aim for 6–10)`);
  if (track.kind === 'theory' && topic.type !== 'design' && topic.type !== 'repo' && cards < 8) warn(where, `only ${cards} flashcards (aim for 10–20)`);
  if (topic.type === 'repo') checkRepo(topic);
}

// ---------- practice repos (AI track) ----------
// content/ai/repos/pNN-slug.md has its project in content/ai/repos/pNN-slug/{manifest.json, starter/, solution/}.
// Both variants must compile with plain javac; their TestMain prints "PASS name" / "FAIL name: reason" per test and
// a final "N passed, M failed". The solution passes everything; the starter fails exactly manifest.expectedFailing.
let repoCount = 0;
function listFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => {
    const full = path.join(dir, d.name);
    if (d.name === '.DS_Store') return [];
    return d.isDirectory() ? listFiles(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}
function checkRepo(topic) {
  const dir = path.join(ROOT, topic.file.replace(/\.md$/, ''));
  const where = rel(dir);
  const mf = path.join(dir, 'manifest.json');
  if (!fs.existsSync(mf)) { err(where, 'repo topic needs manifest.json'); return; }
  let man;
  try { man = JSON.parse(fs.readFileSync(mf, 'utf8')); } catch (e) { err(where, `manifest.json: ${e.message}`); return; }
  for (const k of ['title', 'main']) if (typeof man[k] !== 'string' || !man[k]) err(where, `manifest.json needs "${k}"`);
  for (const k of ['starter', 'solution', 'expectedFailing']) if (!Array.isArray(man[k])) { err(where, `manifest.json needs a "${k}" array`); return; }
  const results = {};
  for (const v of ['starter', 'solution']) {
    const vdir = path.join(dir, v);
    const listed = new Set(man[v]);
    const onDisk = new Set(listFiles(vdir));
    for (const f of listed) if (!onDisk.has(f)) err(where, `${v}/${f} is listed in manifest.json but missing`);
    for (const f of onDisk) if (!listed.has(f)) err(where, `${v}/${f} exists but is not listed in manifest.json`);
    for (const f of onDisk) {
      const text = fs.readFileSync(path.join(vdir, f), 'utf8');
      if (f.endsWith('.md')) checkCommon(path.join(vdir, f), text);
      else if (/[\u0900-\u097F]/.test(text)) err(`${where}/${v}/${f}`, 'Devanagari text found');
    }
    const isPy = man.language === 'python';
    if (man.language !== undefined && !['java', 'python'].includes(man.language)) err(where, `manifest.json "language" must be "java" or "python"`);
    const ext = isPy ? '.py' : '.java';
    const srcFiles = man[v].filter(f => f.endsWith(ext) && onDisk.has(f)).map(f => path.join(vdir, f));
    if (!srcFiles.length) { err(where, `${v} has no ${ext} files`); continue; }
    if (isPy ? NO_PY : NO_JAVA) continue;
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'repo-'));
    try {
      let stdout = '';
      if (isPy) {
        // Python repos: every .py must parse; `main` is a script path relative to the variant folder, run from a
        // temp copy (so no __pycache__ lands in the repo) with -E -s -S (no env vars, no site-packages: stdlib only).
        // The script's own folder is on sys.path, so the tests import the repo's packages.
        try {
          execFileSync('python3', ['-I', '-S', '-c', 'import ast,sys\nfor f in sys.argv[1:]:\n  ast.parse(open(f,encoding="utf-8").read(),f)', ...srcFiles], { encoding: 'utf8', stdio: 'pipe' });
        } catch (e) {
          err(where, `${v} does not parse:\n${String(e.stderr || e.stdout || e.message).slice(0, 2000)}`);
          continue;
        }
        fs.cpSync(vdir, out, { recursive: true });
        try {
          stdout = execFileSync('python3', ['-E', '-s', '-S', '-B', man.main], { cwd: out, encoding: 'utf8', timeout: 60000, stdio: 'pipe', maxBuffer: 16 * 1024 * 1024, env: { PATH: process.env.PATH, PYTHONHASHSEED: '0' } });
        } catch (e) {
          if (e.signal) { err(where, `${v} tests did not finish in 60 s`); continue; }
          stdout = String(e.stdout || '');
          if (!/^\d+ passed, \d+ failed\s*$/m.test(stdout)) err(where, `${v} crashed:\n${String(e.stderr || '').slice(-2000)}`);
        }
      } else {
        try {
          execFileSync('javac', ['-encoding', 'UTF-8', '-d', out, ...srcFiles], { encoding: 'utf8', stdio: 'pipe' });
        } catch (e) {
          err(where, `${v} does not compile:\n${String(e.stderr || e.stdout || e.message).slice(0, 2000)}`);
          continue;
        }
        try {
          stdout = execFileSync('java', ['-cp', out, man.main], { encoding: 'utf8', timeout: 60000, stdio: 'pipe', maxBuffer: 16 * 1024 * 1024 });
        } catch (e) {
          if (e.signal) { err(where, `${v} tests did not finish in 60 s`); continue; }
          stdout = String(e.stdout || '');   // a non-zero exit code on failures is fine
        }
      }
      const pass = [], fail = [];
      for (const line of stdout.split(/\r?\n/)) {
        const m = line.match(/^(PASS|FAIL) ([\w.$-]+)/);
        if (m) (m[1] === 'PASS' ? pass : fail).push(m[2]);
      }
      const names = [...pass, ...fail];
      const dup = names.filter((n, i) => names.indexOf(n) !== i);
      if (dup.length) err(where, `${v}: duplicate test names ${[...new Set(dup)].join(', ')}`);
      const summary = stdout.match(/^(\d+) passed, (\d+) failed\s*$/m);
      if (!summary || +summary[1] !== pass.length || +summary[2] !== fail.length)
        err(where, `${v}: TestMain must print "PASS name" or "FAIL name: reason" per test, then "N passed, M failed"`);
      results[v] = { pass: new Set(pass), fail: new Set(fail), all: new Set(names) };
    } finally {
      fs.rmSync(out, { recursive: true, force: true });
    }
  }
  const { starter, solution } = results;
  if (!starter || !solution) return;
  if (!solution.all.size) err(where, 'solution ran no tests');
  if ([...starter.all].some(n => !solution.all.has(n)) || [...solution.all].some(n => !starter.all.has(n)))
    err(where, 'starter and solution must run the same set of tests');
  if (solution.fail.size) err(where, `solution tests failing: ${[...solution.fail].join(', ')}`);
  const expected = new Set(man.expectedFailing);
  if (!expected.size) err(where, 'expectedFailing is empty: the starter must have failing tests');
  const notFailing = [...expected].filter(n => !starter.fail.has(n));
  const unexpected = [...starter.fail].filter(n => !expected.has(n));
  if (notFailing.length || unexpected.length)
    err(where, `starter failures differ from expectedFailing (expected to fail but passed: ${notFailing.join(', ') || '-'}; failed but not expected: ${unexpected.join(', ') || '-'})`);
  repoCount++;
}

for (const track of syllabus.tracks) {
  for (const topic of track.topics) {
    if (FORCE.has(topic.id) && topic.file) {
      ONLY.push(path.join(ROOT, topic.file));
      checkTopic(track, topic);
    } else if (topic.ready && topic.file) checkTopic(track, topic);
  }
}
if (repoCount) console.log(`checked ${repoCount} practice repo(s): starter and solution compile, tests behave as declared`);
for (const p of PARTS) {
  const track = syllabus.tracks.find(t => t.topics.some(x => x.id === p.topicId));
  if (!track) err('--part', `unknown topic ${p.topicId}`);
  else if (!fs.existsSync(p.file)) err('--part', `missing file ${p.file}`);
  else checkTopic(track, track.topics.find(x => x.id === p.topicId), p.file);
}
for (const c of syllabus.cheatsheets || []) {
  const file = path.join(ROOT, c.file);
  if (fs.existsSync(file) && (!ONLY.length || ONLY.includes(file))) {
    const text = fs.readFileSync(file, 'utf8');
    checkCommon(file, text);
    parseDirectives(text).problems.forEach(p => err(rel(file), p));
  }
}

// ---------- SQL ----------
if (!NO_SQL && sqlJobs.length) {
  const { DatabaseSync } = await import('node:sqlite');
  const schemaSql = Object.fromEntries(schemas.map(s => [s, fs.readFileSync(path.join(schemaDir, s + '.sql'), 'utf8')]));
  for (const j of sqlJobs) {
    const db = new DatabaseSync(':memory:');
    try {
      db.exec(schemaSql[j.schema]);
      const rows = db.prepare(j.sql.replace(/;\s*$/, '')).all();
      if (!rows.length) warn(j.at, `sql ${j.id} solution returns 0 rows`);
    } catch (e) {
      err(j.at, `sql ${j.id} solution fails: ${e.message}`);
    } finally { db.close(); }
  }
  console.log(`checked ${sqlJobs.length} SQL solutions`);
}

// ---------- Java ----------
const STUBS = {
  ListNode: `class ListNode { int val; ListNode next; ListNode() {} ListNode(int val) { this.val = val; } ListNode(int val, ListNode next) { this.val = val; this.next = next; } }`,
  TreeNode: `class TreeNode { int val; TreeNode left; TreeNode right; TreeNode() {} TreeNode(int val) { this.val = val; } TreeNode(int val, TreeNode left, TreeNode right) { this.val = val; this.left = left; this.right = right; } }`,
  Node: `class Node { public int val; public Node next, random, left, right, prev, child; public List<Node> neighbors = new ArrayList<>(); public List<Node> children = new ArrayList<>(); public Node() {} public Node(int val) { this.val = val; } public Node(int val, ArrayList<Node> neighbors) { this.val = val; this.neighbors = neighbors; } public Node(int val, Node left, Node right, Node next) { this.val = val; this.left = left; this.right = right; this.next = next; } }`,
  MountainArray: `interface MountainArray { int get(int index); int length(); }`,
  GuessGame: `class GuessGame { int guess(int num) { return 0; } }`,
  VersionControl: `class VersionControl { boolean isBadVersion(int version) { return false; } }`,
  NestedInteger: `interface NestedInteger { boolean isInteger(); Integer getInteger(); List<NestedInteger> getList(); }`,
};
const IMPORTS = 'import java.util.*;\nimport java.util.function.*;\nimport java.util.stream.*;\n';
const DECL = /^\s*(?:(?:public|private|protected|final|abstract|static|sealed|non-sealed)\s+)*(class|interface|record|enum)\s+\w+/m;

if (!NO_JAVA && javaJobs.length) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'javacheck-'));
  const jobs = [];
  javaJobs.forEach((j, i) => {
    const hasDecl = DECL.test(j.code);
    const code = j.code.replace(/^public\s+(?=(?:(?:final|abstract|sealed|non-sealed)\s+)*(?:class|interface|record|enum)\b)/gm, '');
    const imports = /^\s*import\s/m.test(code) ? '' : IMPORTS;
    const bare = stripComments(code);
    const stubs = Object.entries(STUBS)
      .filter(([name]) => new RegExp(`\\b${name}\\b`).test(bare) && !new RegExp(`(class|interface|record)\\s+${name}\\b`).test(bare))
      .map(([, s]) => s).join('\n');
    const isDsa = j.file.includes(`${path.sep}content${path.sep}dsa${path.sep}`);
    const opts = isDsa ? '--release\n21\n' : '--release\n25\n--enable-preview\n';
    const variants = hasDecl
      ? [`${imports}${code}\n${stubs}\n`]
      : [`${IMPORTS}class Snippet { void run() throws Exception {\n${code}\n} }\n${stubs}\n`,
         `${IMPORTS}class Snippet {\n${code}\n}\n${stubs}\n`];
    variants.forEach((src, v) => {
      const dir = path.join(tmp, `b${String(i).padStart(4, '0')}_${v}`);
      fs.mkdirSync(dir);
      fs.writeFileSync(path.join(dir, 'Snippet.java'), src);
      fs.writeFileSync(path.join(dir, 'opts.txt'), opts);
      if (j.run) fs.writeFileSync(path.join(dir, 'stdin.txt'), j.run.input);
    });
    jobs.push({ ...j, hasDecl, variants: variants.length, idx: i });
  });
  let out = '';
  try {
    out = execFileSync('java', [path.join(ROOT, 'tools/JavaCheck.java'), tmp], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) { out = (e.stdout || '') + (e.stderr || ''); }
  const results = {};
  let cur = null;
  for (const line of out.split('\n')) {
    const m = line.match(/^(OK|FAIL|RUNOK|RUNFAIL) (b\d+_\d)$/);
    if (m && m[1].startsWith('RUN')) { cur = results[m[2]].run = { ok: m[1] === 'RUNOK', msg: '' }; }
    else if (m) { cur = results[m[2]] = { ok: m[1] === 'OK', msg: '' }; }
    else if (cur && line.trim()) cur.msg += line.trim() + '\n';
  }
  const norm = s => s.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');
  let compiled = 0, ran = 0, runs = 0;
  for (const j of jobs) {
    const keys = Array.from({ length: j.variants }, (_, v) => `b${String(j.idx).padStart(4, '0')}_${v}`);
    const ok = keys.some(k => results[k]?.ok);
    if (ok && j.run) {
      runs++;
      const r = results[keys[0]].run;
      const where = `${rel(j.file)}:${j.line}`;
      if (!r) err(where, 'Java run produced no result');
      else if (!r.ok) err(where, `Java run failed: ${r.msg.split('\n').slice(0, 3).join(' | ')}`);
      else {
        const actual = norm(fs.readFileSync(path.join(tmp, keys[0], 'actual.txt'), 'utf8'));
        const expected = norm(j.run.expected);
        if (actual === expected) ran++;
        else {
          const a = actual.split('\n'), e = expected.split('\n');
          let d = 0; while (d < Math.max(a.length, e.length) && a[d] === e[d]) d++;
          err(where, `output differs from the \`\`\`output block at line ${d + 1}: expected ${JSON.stringify(e[d] ?? '<end>')}, got ${JSON.stringify(a[d] ?? '<end>')}`);
        }
      }
    }
    if (ok) { compiled++; continue; }
    const msg = (results[keys[0]]?.msg || 'no result').split('\n').slice(0, 4).join(' | ');
    if (j.hasDecl) err(`${rel(j.file)}:${j.line}`, `Java does not compile: ${msg}`);
    else warn(`${rel(j.file)}:${j.line}`, `Java snippet does not compile (add "nocheck" if partial on purpose): ${msg}`);
  }
  console.log(`compiled ${compiled}/${jobs.length} Java blocks; ran ${runs} \`java run\` blocks, ${ran} matched their output`);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---------- JavaScript / TypeScript / JSX ----------
// ```js        must parse (as a classic script, or as an ES module if it uses import/export/top-level await).
// ```js run    runs with Node as a CommonJS script (sloppy mode, like a browser classic script), or as an ES module
//              when the fence says `js run module` or the code only parses as a module; stdout must match ```output.
// ```ts        type-checked with tsc --strict (lib: ES2023 + DOM). Every block is its own module, so names never clash.
//              Show a deliberate compile error with a `// @ts-expect-error` line above it.
// ```ts run    type-checked, then run with Node (types stripped), stdout must match ```output.
// ```tsx       type-checked like ts, with JSX (react-jsx) against the React / Next.js types installed in tools/.
// ```jsx       must parse (JSX syntax only, no type check).
// ```jsx run / ```tsx run   compiled with TypeScript (JSX → react/jsx-runtime) to an ES module and run with Node.
// `... run dom` preloads tools/dom-env.mjs: a jsdom window (document, HTMLElement, events) for React DOM and
//              React Testing Library. Packages a block may import (react, react-dom, @testing-library/*, next types,
//              zustand, redux toolkit, tanstack query) come from tools/package.json.
// Add `nocheck` to skip a block (partial snippets with "..." placeholders).
if (!NO_JS && jsJobs.length) {
  // Work inside tools/ so that imports ('react', 'next/headers', ...) resolve to tools/node_modules.
  const tmpRoot = path.join(ROOT, 'tools/.tmp');
  fs.mkdirSync(tmpRoot, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(tmpRoot, 'jscheck-'));
  let ts = null;
  try { ts = createRequire(path.join(ROOT, 'tools/package.json'))('typescript'); } catch { /* not installed */ }
  const parsesAs = code => {
    try { new vm.Script(code); return 'script'; } catch (e) { if (!(e instanceof SyntaxError)) return 'script'; }
    return null;
  };
  const isModule = code => /^\s*(import|export)\s/m.test(code);
  // 1. Syntax (js) and file layout
  const modCheck = [];
  const typed = [];          // files given to the TypeScript program
  jsJobs.forEach((j, i) => {
    j.where = `${rel(j.file)}:${j.line}`;
    j.name = `b${String(i).padStart(4, '0')}`;
    if (j.lang === 'ts' || j.lang === 'tsx' || j.lang === 'jsx') {
      j.src = path.join(tmp, j.name + '.' + j.lang);
      const iso = j.lang !== 'jsx' && !isModule(j.code) ? '\nexport {};\n' : '\n';
      fs.writeFileSync(j.src, j.code + iso);
      typed.push(j);
      j.path = j.lang === 'ts' ? path.join(tmp, j.name + '.mts') : path.join(tmp, j.name + '.mjs');
      if (j.lang === 'ts') fs.writeFileSync(j.path, j.code + iso);
      return;
    }
    const kind = j.module ? null : parsesAs(j.code);
    j.path = path.join(tmp, j.name + (kind === 'script' ? '.cjs' : '.mjs'));
    fs.writeFileSync(j.path, j.code + '\n');
    if (kind !== 'script') modCheck.push(j);
  });
  const run = (cmd, argv, opts = {}) => new Promise(res => {
    const child = execFile(cmd, argv, { encoding: 'utf8', timeout: 15000, maxBuffer: 16 * 1024 * 1024, cwd: tmp, ...opts },
      (e, stdout, stderr) => res({ e, stdout: String(stdout || ''), stderr: String(stderr || '') }));
    if (opts.input !== undefined) { child.stdin.end(opts.input); }
  });
  const pool = async (items, n, fn) => {
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) { const it = items[next++]; await fn(it); }
    }));
  };
  const CPUS = Math.max(2, os.cpus().length);
  const firstErr = s => s.split('\n').filter(l => /Error|error/.test(l)).slice(0, 2).join(' | ') || s.split('\n').slice(0, 3).join(' | ');
  await pool(modCheck, CPUS, async j => {
    const r = await run(process.execPath, ['--check', j.path]);
    if (r.e) { j.bad = true; err(j.where, `JavaScript does not parse (add "nocheck" if partial on purpose): ${firstErr(r.stderr)}`); }
  });

  // 2. Type-check ts/tsx (and syntax-check jsx) in one program
  let tsChecked = false;
  if (typed.length) {
    if (!ts) {
      warn('typescript', `TypeScript is not installed, so ${typed.length} ts/tsx/jsx block(s) were not checked and jsx/tsx blocks cannot run. Run: npm install --prefix tools`);
      typed.filter(j => j.lang !== 'ts').forEach(j => { j.bad = true; });
    } else {
      tsChecked = true;
      // Next.js app globals (process.env, 'server-only', CSS modules, Node types) for every block, so a block
      // type-checks the same whether or not another block in this run happens to import from 'next'.
      const nextGlobals = path.join(ROOT, 'tools/node_modules/next/types/global.d.ts');
      const roots = typed.map(j => j.src).concat(fs.existsSync(nextGlobals) ? [nextGlobals] : []);
      const program = ts.createProgram(roots, {
        strict: true, noEmit: true, target: ts.ScriptTarget.ES2023, module: ts.ModuleKind.ESNext,
        moduleResolution: ts.ModuleResolutionKind.Bundler, lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
        types: [], skipLibCheck: true, allowImportingTsExtensions: true, jsx: ts.JsxEmit.ReactJSX,
        allowJs: true, checkJs: false, esModuleInterop: true,
      });
      const bySrc = new Map(typed.map(j => [path.resolve(j.src), j]));
      for (const d of ts.getPreEmitDiagnostics(program)) {
        const j = d.file && bySrc.get(path.resolve(d.file.fileName));
        const msg = ts.flattenDiagnosticMessageText(d.messageText, ' ');
        if (!j) { err('typescript', `${d.file ? rel(d.file.fileName) + ': ' : ''}${msg}`); continue; }
        const { line } = d.file.getLineAndCharacterOfPosition(d.start || 0);
        j.bad = true;
        err(`${rel(j.file)}:${j.line + 1 + line}`, `${j.lang === 'jsx' ? 'JSX does not parse' : 'TypeScript error'} TS${d.code}: ${msg}`);
      }
      // JSX → plain ES module for running
      for (const j of typed) {
        if (j.lang === 'ts' || !j.run || j.bad) continue;
        const out = ts.transpileModule(j.code, { fileName: j.name + '.' + j.lang, compilerOptions: {
          jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2023, esModuleInterop: true } });
        fs.writeFileSync(j.path, out.outputText);
      }
    }
  }

  // 3. Run `js run` / `ts run` / `jsx run` / `tsx run` blocks
  const norm = s => s.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');
  const runJobs = jsJobs.filter(j => j.run && !j.bad);
  const domEnv = path.join(ROOT, 'tools/dom-env.mjs');
  let matched = 0;
  await pool(runJobs, CPUS, async j => {
    const flags = ['--no-warnings', ...(j.lang === 'ts' ? ['--experimental-transform-types'] : []), ...(j.dom ? ['--import', domEnv] : [])];
    const limit = j.dom ? 30000 : 15000;   // jsdom + React start-up is slow when many runs share the CPU
    const r = await run(process.execPath, [...flags, j.path], { input: j.run.input, timeout: limit });
    if (r.e) {
      const why = r.e.killed ? `did not finish in ${limit / 1000} s` : `exited with an error: ${firstErr(r.stderr)}`;
      err(j.where, `${j.lang} run ${why}`);
      return;
    }
    const actual = norm(r.stdout), expected = norm(j.run.expected);
    if (actual === expected) { matched++; return; }
    const a = actual.split('\n'), e = expected.split('\n');
    let d = 0; while (d < Math.max(a.length, e.length) && a[d] === e[d]) d++;
    err(j.where, `output differs from the \`\`\`output block at line ${d + 1}: expected ${JSON.stringify(e[d] ?? '<end>')}, got ${JSON.stringify(a[d] ?? '<end>')}`);
  });
  const count = l => jsJobs.filter(j => j.lang === l).length;
  const parts = [['js', 'JS'], ['ts', 'TS'], ['jsx', 'JSX'], ['tsx', 'TSX']].filter(([l]) => count(l)).map(([l, n]) => `${count(l)} ${n}`);
  console.log(`checked ${parts.join(' + ')} blocks${typed.length ? (tsChecked ? ' (TS/TSX type-checked)' : ' (TS not type-checked)') : ''}; ran ${runJobs.length} run blocks, ${matched} matched their output`);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// ---------- Python ----------
// ```python / ```py   must parse (ast, with the local python3; write for Python 3.10+).
// ```python run       runs with `python3 -I -S` (isolated, no site-packages: stdlib only), stdout must match ```output
//                     (optional ```input = stdin). It runs twice with different PYTHONHASHSEED values, so output that
//                     depends on set / str-hash order fails every time instead of now and then.
// ```python run venv  same, but with tools/.venv/bin/python (NumPy/pandas pinned in tools/requirements-ml.txt; create it
//                     with `python3 -m venv tools/.venv && tools/.venv/bin/pip install -r tools/requirements-ml.txt`).
//                     Without the venv these blocks are skipped with a warning; a version mismatch is an error.
if (!NO_PY && pyJobs.length) {
  let py = null;
  try { execFileSync('python3', ['--version'], { stdio: 'ignore' }); py = 'python3'; } catch { /* missing */ }
  if (!py) warn('python', `python3 not found, so ${pyJobs.length} Python block(s) were not checked`);
  else {
    const tmpRoot = path.join(ROOT, 'tools/.tmp');
    fs.mkdirSync(tmpRoot, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(tmpRoot, 'pycheck-'));
    // 1. Parse every block in one python3 process
    const PARSE = 'import ast, json, sys\nout = []\nfor src in json.load(sys.stdin):\n' +
      '    try:\n        ast.parse(src)\n        out.append(None)\n' +
      '    except SyntaxError as e:\n        out.append([e.lineno or 1, e.msg])\nprint(json.dumps(out))\n';
    let parsed = [];
    try {
      parsed = JSON.parse(execFileSync(py, ['-I', '-S', '-c', PARSE], { input: JSON.stringify(pyJobs.map(j => j.code)), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
    } catch (e) { err('python', `parse check failed: ${String(e.stderr || e.message).split('\n')[0]}`); }
    pyJobs.forEach((j, i) => {
      const p = parsed[i];
      if (p) { j.bad = true; err(`${rel(j.file)}:${j.line + p[0]}`, `Python does not parse (add "nocheck" if partial on purpose): ${p[1]}`); }
    });
    // 2. Run `python run` blocks
    const norm = s => s.replace(/\r\n/g, '\n').split('\n').map(l => l.replace(/\s+$/, '')).join('\n').replace(/\n+$/, '');
    const runOnce = (file, input, seed, venv) => new Promise(res => {
      const child = execFile(venv ? venvPy : py, venv ? ['-I', '-X', 'utf8', file] : ['-I', '-S', '-X', 'utf8', file], { encoding: 'utf8', timeout: 15000, maxBuffer: 16 * 1024 * 1024, cwd: tmp,
        env: { PATH: process.env.PATH, PYTHONHASHSEED: seed, PYTHONDONTWRITEBYTECODE: '1' } },
      (e, stdout, stderr) => res({ e, stdout: String(stdout || ''), stderr: String(stderr || '') }));
      child.stdin.end(input);
    });
    // `python run venv` blocks need the pinned venv
    const venvPy = path.join(ROOT, 'tools/.venv/bin/python');
    let venvOk = false;
    if (pyJobs.some(j => j.run && j.venv)) {
      if (!fs.existsSync(venvPy)) warn('python', `tools/.venv not found, so ${pyJobs.filter(j => j.run && j.venv).length} \`python run venv\` block(s) were not run (see tools/requirements-ml.txt)`);
      else {
        const want = fs.readFileSync(path.join(ROOT, 'tools/requirements-ml.txt'), 'utf8').split('\n')
          .map(l => l.replace(/#.*/, '').trim()).filter(Boolean).map(l => l.split('==')).filter(p => p.length === 2);
        let have = '';
        try { have = execFileSync(venvPy, ['-m', 'pip', 'freeze', '--disable-pip-version-check'], { encoding: 'utf8' }); } catch { /* reported below */ }
        const bad = want.filter(([n, v]) => !new RegExp(`^${n.replace(/[-_.]/g, '[-_.]')}==${v.replace(/\./g, '\\.')}$`, 'im').test(have));
        if (bad.length) err('python', `tools/.venv does not match tools/requirements-ml.txt (${bad.map(p => p.join('==')).join(', ')}): reinstall with pip install -r tools/requirements-ml.txt`);
        else venvOk = true;
      }
    }
    const runJobs = pyJobs.filter(j => j.run && !j.bad && (!j.venv || venvOk));
    let matched = 0, next = 0;
    await Promise.all(Array.from({ length: Math.min(Math.max(2, os.cpus().length), runJobs.length) }, async () => {
      while (next < runJobs.length) {
        const idx = next++, j = runJobs[idx];
        const file = path.join(tmp, `b${String(idx).padStart(4, '0')}.py`);
        fs.writeFileSync(file, j.code + '\n');
        const expected = norm(j.run.expected);
        let ok = true;
        for (const seed of ['0', '4242']) {
          const r = await runOnce(file, j.run.input, seed, j.venv);
          if (r.e) {
            const lines = r.stderr.trim().split('\n');
            err(j.where, `python run ${r.e.killed ? 'did not finish in 15 s' : `exited with an error: ${lines[lines.length - 1] || r.e.message}`}`);
            ok = false; break;
          }
          const actual = norm(r.stdout);
          if (actual !== expected) {
            const a = actual.split('\n'), e = expected.split('\n');
            let d = 0; while (d < Math.max(a.length, e.length) && a[d] === e[d]) d++;
            err(j.where, `output differs from the \`\`\`output block at line ${d + 1}${seed !== '0' ? ' (only with another PYTHONHASHSEED: printed order depends on set/str hashing)' : ''}: expected ${JSON.stringify(e[d] ?? '<end>')}, got ${JSON.stringify(a[d] ?? '<end>')}`);
            ok = false; break;
          }
        }
        if (ok) matched++;
      }
    }));
    console.log(`checked ${pyJobs.length} Python blocks; ran ${runJobs.length} \`python run\` blocks, ${matched} matched their output`);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

{
  const c = configCount;
  if (c.yaml && !yamlLoaded) warn('tools', 'yaml package not installed (npm install --prefix tools): YAML blocks not checked');
  console.log(`checked config blocks: ${c.json} JSON + ${c.jsonc} JSONC, ${c.yaml} YAML${yamlLoaded ? '' : ' (not parsed)'}, ${c.dockerfile} Dockerfile, ${c.bash} bash`);
}

console.log(`\n${errors} error(s), ${warnings} warning(s)`);
process.exit(errors ? 1 : 0);
