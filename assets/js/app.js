/* MAANG Prep Kit — app shell.
 * Router, sidebar, dashboard, topic pages, tracker, revision queue (spaced repetition), recaps,
 * warm-up quizzes, flashcards, mock mode, Ctrl+K search, dark mode, text size, collapsible sidebar, export/import.
 * Content format: docs/CONTENT_FORMAT.md. Progress lives in localStorage under "fpk:v1".
 */
(function () {
  'use strict';

  /* =========================================================================
   * Utilities
   * ========================================================================= */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const dateStr = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => dateStr(new Date());
  const parseDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return dateStr(d); };
  const diffDays = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);
  const fmtDate = s => parseDate(s).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  const fmtDateLong = s => parseDate(s).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const DIFF = { E: 'Easy', M: 'Medium', H: 'Hard' };
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function hash(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function slugify(s) {
    return String(s).toLowerCase().replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, '').replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 64) || 'section';
  }
  function rng(seed) {
    let s = (seed >>> 0) || 0x9e3779b9;
    return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function shuffle(arr, rand = Math.random) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
  const isDark = () => document.documentElement.dataset.theme === 'dark';

  /* =========================================================================
   * Store (localStorage)
   * ========================================================================= */
  const KEY = 'fpk:v1';
  const freshState = () => ({
    v: 1, createdAt: today(),
    settings: { theme: 'system', startDate: today() },
    q: {},        // qid -> { s:'solved', at, rating, notes, mins, timer, draft }
    rev: {},      // qid -> { interval, due, n, last, lastRating, hist }
    topics: {},   // topicId -> { done: date, ack: bool }
    cards: {},    // cardId -> { k: 0|1, at }
    quiz: {},     // key -> { last, best, total, at }
    recap: {},    // recapId -> { picks: [qid], reveal: {qid:true}, done: date }
    mocks: [],    // { kind, id, start, end, result, notes, checks }
    activeMock: null,
    activity: {}, // date -> count of actions
    plan: {},     // date -> { items: [...], checked: {key:true} }
  });
  let S = loadState();

  function loadState() {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY));
      if (raw && raw.v === 1) {
        const base = freshState();
        return Object.assign(base, raw, { settings: Object.assign(base.settings, raw.settings || {}) });
      }
    } catch (e) { /* corrupted state: start fresh */ }
    return freshState();
  }
  const persist = debounce(() => {
    try { localStorage.setItem(KEY, JSON.stringify(S)); }
    catch (e) { toast('Could not save progress: ' + e.message); }
  }, 120);
  const save = () => persist();
  function bump() { const d = today(); S.activity[d] = (S.activity[d] || 0) + 1; }
  function qState(id) { return S.q[id] || (S.q[id] = {}); }
  function cleanQ(id) {
    const e = S.q[id];
    if (e && !Object.keys(e).some(k => e[k] !== undefined && e[k] !== '' && e[k] !== null)) delete S.q[id];
  }

  /* =========================================================================
   * Syllabus
   * ========================================================================= */
  let SYL = null;
  const TRACKS = {};
  const TOPICS = {};
  const QS = {};

  async function loadSyllabus() {
    const res = await fetch('data/syllabus.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`data/syllabus.json: HTTP ${res.status}`);
    SYL = await res.json();
    for (const track of SYL.tracks) {
      TRACKS[track.id] = track;
      track.topics.forEach((t, idx) => {
        TOPICS[t.id] = { topic: t, track, idx };
        (t.questions || []).forEach(q => { QS[q.id] = { q, topic: t, track }; });
      });
    }
  }
  const qUrl = q => q.lc ? `https://leetcode.com/problems/${q.lc}/` : (q.url || null);
  const realTopics = track => track.topics.filter(t => t.type !== 'recap');
  // Topic types that get their own eyebrow label instead of "Topic N of M" (and no number in the track list)
  const TYPE_LABEL = { design: 'Design problem', live: 'Live feature problem', repo: 'Practice repo' };
  const typeLabel = (t, track) => t.type === 'design' && track.id === 'mc' ? 'Machine coding problem' : TYPE_LABEL[t.type];
  // Where things live in the learner's own practice repo. Java tracks: topic.pkg (+ track.srcRoot for a separate module
  // such as spring-lab), topic.groupPkg (DSA 00 drill groups), drills of other topics in <pkg>.warmup, class name from
  // q.cls, topic.subs (one sub-package each), topic.app (entry class of a machine-coding problem). Other tracks:
  // topic.dir, a folder (SQL: one .sql file per exercise) or a notes file. Null when a track has no repo layout.
  const drillPkg = (t, group) => t.groupPkg?.[group] || `${t.pkg}.warmup`;
  const pkgPath = (pkg, track) => `${track?.srcRoot ? track.srcRoot + '/' : ''}${pkg.replace(/\./g, '/')}`;
  function javaHome(q) {
    const t = QS[q.id]?.topic;
    if (!t?.pkg || !q.cls) return null;
    const pkg = q.kind === 'drill' ? drillPkg(t, q.group) : t.pkg;
    return { pkg, cls: q.cls, path: `${pkgPath(pkg, QS[q.id].track)}/${q.cls}.java` };
  }
  const javaStubText = (pkg, cls, comment) => `package ${pkg};\n\n// ${comment}\npublic class ${cls} {\n\n    public static void main(String[] args) {\n    }\n}\n`;
  function sqlHome(q) {
    const t = QS[q.id]?.topic;
    if (!t?.dir || QS[q.id].track.id !== 'sql' || /\.[a-z]+$/.test(t.dir)) return null;
    return { path: `${t.dir}/${(q.lc || q.id).replace(/-/g, '_')}.sql` };
  }
  // File of a question in the practice repo + the text "Copy stub" puts on the clipboard
  function qHome(q) {
    const j = javaHome(q), url = qUrl(q);
    if (j) return { path: j.path, name: `${j.cls}.java`, label: 'Copy class stub', stub: () => javaStubText(j.pkg, j.cls, `${q.name}${url ? ` - ${url}` : ''}`) };
    const s = sqlHome(q);
    if (s) return { path: s.path, name: s.path.split('/').pop(), label: 'Copy file stub', stub: () => `-- ${q.name}\n-- ${url || `Exercise ${q.id} (${QS[q.id].topic.title})`}\n\n` };
    return null;
  }
  const pkgHTML = (pkg, label = 'Package') => `<span class="pkg"><span class="pkg-k">${label}</span><code>${esc(pkg)}</code><button class="pkg-copy" data-action="copy-text" data-text="${esc(pkg)}" title="Copy ${label.toLowerCase()}" aria-label="Copy ${label.toLowerCase()}">${icon('copy', 'sm')}</button></span>`;
  function qFileHTML(q) {
    const h = qHome(q);
    return h ? `<div class="q-file">${icon('file', 'sm')}<code title="File in your practice repo">${esc(h.path)}</code><button class="btn sm ghost" data-action="copy-stub" data-id="${esc(q.id)}">${h.label}</button></div>` : '';
  }
  // The "where does my code go" line under a topic's title
  function repoLineHTML(t, track, drills) {
    if (t.pkg) {
      let note = t.groupPkg ? 'Each drill group below has its own sub-package.' : drills.length ? `Warm-up drills go in <code>${esc(drillPkg(t))}</code>.` : '';
      if (track.srcRoot) note = `In your <code>${esc(track.srcRoot.split('/')[0])}</code> module: <code>${esc(pkgPath(t.pkg, track))}/</code>`;
      if (t.subs) note = `One sub-package each: ${t.subs.map(x => `<code>${esc(x)}</code>`).join(', ')}.${(t.questions || []).length ? ' The LeetCode questions below go in the package itself.' : ''}`;
      let html = `<div class="pkg-line">${pkgHTML(t.pkg)}${note ? `<span class="pkg-note">${note}</span>` : ''}</div>`;
      if (t.app) html += `<div class="pkg-line sm-top"><span class="pkg-note">Split it into <code>model</code>, <code>service</code>, <code>repository</code> and <code>exception</code> sub-packages; the entry point with <code>main</code>:</span></div>
        <div class="q-file">${icon('file', 'sm')}<code title="File in your practice repo">${esc(pkgPath(t.pkg, track))}/${esc(t.app)}.java</code><button class="btn sm ghost" data-action="copy-app" data-topic="${esc(t.id)}">Copy class stub</button></div>`;
      return html;
    }
    if (t.dir) {
      const isFile = /\.[a-z]+$/.test(t.dir);
      const note = (t.questions || []).length && !isFile ? 'One <code>.sql</code> file per exercise, named after its id.'
        : t.type === 'repo' ? 'Unzip the download here and open it in IntelliJ as its own module.'
        : isFile ? 'Your own notes for this topic.' : '';
      return `<div class="pkg-line">${pkgHTML(t.dir, isFile ? 'File' : 'Folder')}${note ? `<span class="pkg-note">${note}</span>` : ''}</div>`;
    }
    return '';
  }

  function prevTopic(t) {
    const { track, idx } = TOPICS[t.id];
    for (let i = idx - 1; i >= 0; i--) if (track.topics[i].type !== 'recap') return track.topics[i];
    return null;
  }
  function nextTopic(t) {
    const { track, idx } = TOPICS[t.id];
    return track.topics[idx + 1] || null;
  }

  /* =========================================================================
   * Content fetching and parsing
   * ========================================================================= */
  const fileCache = new Map();
  function fetchText(path) {
    if (!fileCache.has(path)) {
      fileCache.set(path, fetch(path, { cache: 'no-cache' }).then(r => {
        if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
        return r.text();
      }).catch(e => { fileCache.delete(path); throw e; }));
    }
    return fileCache.get(path);
  }
  const parsedCache = new Map();
  async function loadTopic(t) {
    if (!t.ready || !t.file) return null;
    if (!parsedCache.has(t.id)) parsedCache.set(t.id, parseTopic(await fetchText(t.file), t.id));
    return parsedCache.get(t.id);
  }

  const CALLOUT_TITLES = { tip: 'Tip', note: 'Note', warn: 'Watch out', interview: 'Interview angle' };
  const FIELD_KEYS = {
    practice: ['hint', 'approach'],
    drill: ['problem', 'hint', 'solution'],
    quiz: ['q', 'options', 'answer', 'explain'],
    card: ['q', 'a'],
    sql: ['schema', 'prompt', 'hint', 'solution', 'ordered', 'title'],
  };
  function parseFields(lines, allowed) {
    const out = {};
    let key = null, fence = null;
    for (const line of lines) {
      const fm = line.match(/^\s*(`{3,}|~{3,})/);
      if (fm) {
        if (!fence) fence = fm[1];
        else if (fm[1][0] === fence[0] && line.trim() === fm[1]) fence = null;
      }
      const m = !fence && !fm && line.match(/^@([a-z]+)\b\s?(.*)$/);
      if (m && allowed.includes(m[1])) { key = m[1]; out[key] = m[2] ? [m[2]] : []; continue; }
      if (key) out[key].push(line);
    }
    for (const k of Object.keys(out)) out[k] = out[k].join('\n').trim();
    return out;
  }

  function parseTopic(text, topicId) {
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    const out = { title: null, body: '', callouts: [], tutorials: {}, practice: {}, drills: {}, quizzes: [], cards: [], sql: {} };
    const body = [];
    let fence = null, cur = null;
    const finish = b => {
      const textBody = b.body.join('\n').trim();
      const f = FIELD_KEYS[b.type] ? parseFields(b.body, FIELD_KEYS[b.type]) : null;
      switch (b.type) {
        case 'tutorial': if (b.id) out.tutorials[b.id] = textBody; break;
        case 'practice': if (b.id) out.practice[b.id] = f; break;
        case 'drill': if (b.id) out.drills[b.id] = f; break;
        case 'sql': if (b.id) out.sql[b.id] = f; break;
        case 'quiz': {
          const opts = (f.options || '').split('\n').filter(l => /^\s*[-*]\s+/.test(l)).map(l => l.replace(/^\s*[-*]\s+/, ''));
          out.quizzes.push({ q: f.q || '', options: opts, answer: parseInt(f.answer, 10) - 1, explain: f.explain || '', id: hash(f.q || '') });
          break;
        }
        case 'card': out.cards.push({ q: f.q || '', a: f.a || '', id: `${topicId}:${hash(f.q || '')}`, topicId }); break;
        default: {
          const type = CALLOUT_TITLES[b.type] ? b.type : 'note';
          out.callouts.push({ type, text: textBody });
          body.push('', `<div data-callout="${out.callouts.length - 1}"></div>`, '');
        }
      }
    };
    for (const line of lines) {
      const fm = line.match(/^\s*(`{3,}|~{3,})/);
      if (fm) {
        if (!fence) fence = fm[1];
        else if (fm[1][0] === fence[0] && fm[1].length >= fence.length && line.trim() === fm[1]) fence = null;
      }
      if (!fence && !fm) {
        const open = !cur && line.match(/^:::\s*([a-z-]+)(?:\s+(\S+))?\s*$/);
        if (open) { cur = { type: open[1], id: open[2] || null, body: [] }; continue; }
        if (cur && line.trim() === ':::') { finish(cur); cur = null; continue; }
        if (!cur && out.title === null && /^#\s+/.test(line)) { out.title = line.replace(/^#\s+/, '').trim(); continue; }
      }
      (cur ? cur.body : body).push(line);
    }
    if (cur) finish(cur);
    out.body = body.join('\n').trim();
    return out;
  }

  /* =========================================================================
   * Markdown rendering
   * ========================================================================= */
  if (window.marked) window.marked.setOptions({ gfm: true, breaks: false });
  const md = src => window.marked ? window.marked.parse(String(src || '')) : `<pre>${esc(src)}</pre>`;
  const mdInline = src => window.marked ? window.marked.parseInline(String(src || '')) : esc(src);

  function renderMd(el, src, callouts) {
    el.innerHTML = md(src);
    if (callouts) {
      $$('div[data-callout]', el).forEach(ph => {
        const c = callouts[+ph.dataset.callout];
        if (!c) return;
        const div = document.createElement('div');
        div.className = `callout ${c.type}`;
        div.innerHTML = `<div class="c-head">${CALLOUT_TITLES[c.type]}</div>${md(c.text)}`;
        ph.replaceWith(div);
      });
    }
    enhance(el);
    return el;
  }

  function enhance(root) {
    $$('pre > code', root).forEach(code => {
      if (code.dataset.enhanced) return;
      code.dataset.enhanced = '1';
      const lang = (code.className.match(/language-([\w+-]+)/) || [])[1];
      if (lang === 'mermaid') {
        const box = document.createElement('div');
        box.className = 'mermaid-box';
        box.dataset.src = code.textContent;
        box.textContent = 'Diagram load ho raha hai…';
        code.parentElement.replaceWith(box);
        return;
      }
      if (lang === 'output' || lang === 'input') {
        code.parentElement.classList.add('io-block');
        code.parentElement.dataset.label = lang === 'output' ? 'Output' : 'Input (stdin)';
      }
      if (window.hljs && lang && window.hljs.getLanguage(lang)) {
        try { window.hljs.highlightElement(code); } catch (e) { /* ignore */ }
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'copy-btn';
      btn.dataset.action = 'copy-code';
      btn.textContent = 'Copy';
      code.parentElement.appendChild(btn);
    });
    $$('a[href^="http"]', root).forEach(a => { a.target = '_blank'; a.rel = 'noopener'; });
    if ($('.mermaid-box:not([data-done])', root)) renderMermaid(root);
  }

  let mermaidMod = null;
  async function renderMermaid(root) {
    try {
      mermaidMod = mermaidMod || import('https://cdn.jsdelivr.net/npm/mermaid@12.4.1/dist/mermaid.esm.min.mjs').then(m => m.default);
      const mermaid = await mermaidMod;
      mermaid.initialize({ startOnLoad: false, theme: isDark() ? 'dark' : 'default', securityLevel: 'strict', fontFamily: 'inherit' });
      for (const box of $$('.mermaid-box:not([data-done])', root)) {
        box.dataset.done = '1';
        try {
          const { svg } = await mermaid.render('mmd' + Math.random().toString(36).slice(2), box.dataset.src);
          box.innerHTML = svg;
        } catch (e) {
          box.innerHTML = `<pre style="text-align:left"><code>${esc(box.dataset.src)}</code></pre>`;
        }
      }
    } catch (e) {
      $$('.mermaid-box:not([data-done])', root).forEach(b => { b.dataset.done = '1'; b.innerHTML = `<pre style="text-align:left"><code>${esc(b.dataset.src)}</code></pre>`; });
    }
  }

  function headingIds(root) {
    const used = new Set();
    const list = [];
    $$('h2, h3', root).forEach(h => {
      let id = slugify(h.textContent);
      let n = 2;
      while (used.has(id)) id = `${slugify(h.textContent)}-${n++}`;
      used.add(id);
      h.id = id;
      list.push({ id, level: h.tagName === 'H2' ? 2 : 3, text: h.textContent });
    });
    return list;
  }

  /* =========================================================================
   * Progress, revision, streaks
   * ========================================================================= */
  const isSolved = id => S.q[id]?.s === 'solved';
  const isCoreLike = q => q.tier ? q.tier === 'core' : true;

  function topicStats(t) {
    if (t.type === 'recap') {
      const done = !!S.recap[t.id]?.done;
      return { pct: done ? 100 : 0, done: done ? 1 : 0, total: 1, label: done ? 'Done' : '' };
    }
    const qs = t.questions || [];
    if (qs.length) {
      let done = 0, core = 0, coreDone = 0;
      for (const q of qs) {
        const s = isSolved(q.id);
        if (s) done++;
        if (q.tier === 'core') { core++; if (s) coreDone++; }
      }
      return { pct: Math.round(done * 100 / qs.length), done, total: qs.length, core, coreDone, label: `${done}/${qs.length}`, isQ: true };
    }
    const done = !!S.topics[t.id]?.done;
    return { pct: done ? 100 : 0, done: done ? 1 : 0, total: 1, label: done ? '✓' : '' };
  }

  function trackStats(track) {
    const ts = realTopics(track);
    if (track.kind === 'dsa') {
      let d = 0, n = 0, c = 0, cd = 0;
      ts.forEach(t => { const s = topicStats(t); d += s.done; n += s.total; c += s.core || 0; cd += s.coreDone || 0; });
      return { pct: n ? Math.round(d * 100 / n) : 0, label: `${d} of ${n} solved · core ${cd} of ${c}`, done: d, total: n };
    }
    const stats = ts.map(topicStats);
    const avg = stats.reduce((a, s) => a + s.pct, 0) / (stats.length || 1);
    const full = stats.filter(s => s.pct === 100).length;
    return { pct: Math.round(avg), label: `${full} of ${ts.length} topics complete` };
  }

  function pendingCount(t) {
    if (!t) return 0;
    const qs = t.questions || [];
    if (qs.length) return qs.filter(q => isCoreLike(q) && !isSolved(q.id)).length;
    return t.ready && !S.topics[t.id]?.done ? 1 : 0;
  }

  const FIRST_GAP = { easy: 21, struggled: 7, couldnt: 3 };
  const RATING_LABEL = { easy: 'Easy', struggled: 'Struggled', couldnt: "Couldn't" };

  function markSolved(id, rating) {
    const e = qState(id);
    e.s = 'solved'; e.at = today(); e.rating = rating;
    if (e.timer) stopTimer(id);
    S.rev[id] = { interval: FIRST_GAP[rating], due: addDays(today(), FIRST_GAP[rating]), n: 0, last: today(), lastRating: rating, hist: [[today(), rating]] };
    bump(); save();
  }
  function unmarkSolved(id) {
    const e = S.q[id];
    if (e) { delete e.s; delete e.at; delete e.rating; cleanQ(id); }
    delete S.rev[id];
    save();
  }
  function review(id, rating) {
    const r = S.rev[id];
    if (!r) return;
    if (rating === 'easy') r.interval = Math.min(r.interval * 2, 365);
    else if (rating === 'couldnt') r.interval = 3;
    r.due = addDays(today(), r.interval);
    r.n = (r.n || 0) + 1; r.last = today(); r.lastRating = rating;
    (r.hist = r.hist || []).push([today(), rating]);
    bump(); save();
  }
  function dueList(on = today()) {
    return Object.entries(S.rev)
      .filter(([id, r]) => QS[id] && r.due <= on)
      .sort((a, b) => a[1].due.localeCompare(b[1].due))
      .map(([id, r]) => ({ id, r, ...QS[id] }));
  }
  function streak() {
    let d = today();
    if (!S.activity[d]) d = addDays(d, -1);
    let n = 0;
    while (S.activity[d]) { n++; d = addDays(d, -1); }
    return n;
  }
  function longestStreak() {
    const days = Object.keys(S.activity).filter(k => S.activity[k] > 0).sort();
    let best = 0, cur = 0, prev = null;
    for (const d of days) { cur = prev && diffDays(prev, d) === 1 ? cur + 1 : 1; best = Math.max(best, cur); prev = d; }
    return best;
  }
  function weekNo() { return Math.max(1, Math.floor(diffDays(S.settings.startDate || today(), today()) / 7) + 1); }
  function currentPhase() {
    const w = weekNo();
    const r = SYL.roadmap;
    return r.find(p => w >= p.weeks[0] && w <= p.weeks[1]) || (w > r[r.length - 1].weeks[1] ? r[r.length - 1] : r[0]);
  }

  function recapReady(t) {
    return (t.focus || []).every(id => pendingCount(TOPICS[id].topic) === 0);
  }
  // Next suggested item in a track: a question, a chapter, a recap or a "coming soon" chapter.
  function nextFor(track) {
    for (const t of track.topics) {
      if (t.type === 'recap') {
        if (!S.recap[t.id]?.done && recapReady(t)) return { topic: t, recap: true };
        continue;
      }
      const qs = t.questions || [];
      if (qs.length) {
        const q = qs.find(x => isCoreLike(x) && !isSolved(x.id));
        if (q) return { topic: t, q };
      } else if (t.ready) {
        if (!S.topics[t.id]?.done) return { topic: t };
      } else return { topic: t, soon: true };
    }
    for (const t of realTopics(track)) {
      const q = (t.questions || []).find(x => !isSolved(x.id));
      if (q) return { topic: t, q };
    }
    return null;
  }
  function nextQuestions(track, n) {
    const out = [];
    for (const t of realTopics(track)) {
      for (const q of t.questions || []) {
        if (out.length >= n) return out;
        if (isCoreLike(q) && !isSolved(q.id)) out.push({ q, topic: t });
      }
    }
    return out;
  }
  function describeNext(track) {
    const n = nextFor(track);
    if (!n) return { text: 'Track complete', href: `#/track/${track.id}` };
    if (n.q) return { text: n.q.name, sub: n.topic.title, href: `#/topic/${n.topic.id}?q=${encodeURIComponent(n.q.id)}` };
    if (n.recap) return { text: n.topic.title.replace('Recap ', ''), sub: 'Checkpoint', href: `#/topic/${n.topic.id}` };
    return { text: n.topic.title, sub: n.soon ? 'Coming in a later build' : 'Chapter', href: `#/topic/${n.topic.id}` };
  }

  /* =========================================================================
   * Icons (inline SVG, 24px grid, stroke = currentColor)
   * ========================================================================= */
  const ICON_PATHS = {
    home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v11h13V9"/><path d="M10 20v-5.5h4V20"/>',
    repeat: '<path d="M4 11.5a8 8 0 0 1 13.7-5.2L20 8.5"/><path d="M20 4v4.5h-4.5"/><path d="M20 12.5a8 8 0 0 1-13.7 5.2L4 15.5"/><path d="M4 20v-4.5h4.5"/>',
    code: '<path d="m8.5 7-5 5 5 5"/><path d="m15.5 7 5 5-5 5"/>',
    database: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.5"/><path d="M4.5 5.5v13c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5v-13"/><path d="M4.5 12c0 1.4 3.4 2.5 7.5 2.5s7.5-1.1 7.5-2.5"/>',
    network: '<rect x="9" y="3" width="6" height="5" rx="1.2"/><rect x="3" y="16" width="6" height="5" rx="1.2"/><rect x="15" y="16" width="6" height="5" rx="1.2"/><path d="M12 8v4M6 16v-2a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v2"/>',
    shapes: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><circle cx="17" cy="7" r="3.5"/><path d="M7 13.5l3.8 6.5H3.2z"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
    coffee: '<path d="M4 9h12.5v4.5a5 5 0 0 1-5 5h-2.5a5 5 0 0 1-5-5z"/><path d="M16.5 10.5h1.2a2.6 2.6 0 0 1 0 5.2h-1.6"/><path d="M8 3.5v2.5M12 3.5v2.5"/>',
    threads: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="1.6" fill="currentColor"/><circle cx="15.5" cy="12" r="1.6" fill="currentColor"/><circle cx="10.5" cy="18" r="1.6" fill="currentColor"/>',
    leaf: '<path d="M5 19.5C5 11 10 5 20 4c-.6 10.4-6.6 15.5-15 15.5z"/><path d="M5 19.5 13.5 11"/>',
    braces: '<path d="M9 4H8a2 2 0 0 0-2 2v3.5a2.5 2.5 0 0 1-2 2.5 2.5 2.5 0 0 1 2 2.5V18a2 2 0 0 0 2 2h1"/><path d="M15 4h1a2 2 0 0 1 2 2v3.5a2.5 2.5 0 0 0 2 2.5 2.5 2.5 0 0 0-2 2.5V18a2 2 0 0 1-2 2h-1"/>',
    atom: '<circle cx="12" cy="12" r="1.5" fill="currentColor"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="9.5" ry="3.8" transform="rotate(120 12 12)"/>',
    toolbox: '<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M8.5 8V6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v2"/><path d="M3 13.5h18"/>',
    message: '<path d="M4 5.5h16v11H9.5L4 20.5z"/><path d="M8 10h8M8 13h5"/>',
    sparkle: '<path d="M12 3.5c.6 4.4 2.1 5.9 6.5 6.5-4.4.6-5.9 2.1-6.5 6.5-.6-4.4-2.1-5.9-6.5-6.5 4.4-.6 5.9-2.1 6.5-6.5z"/><path d="M18.5 15.5c.3 1.9.9 2.5 2.8 2.8-1.9.3-2.5.9-2.8 2.8-.3-1.9-.9-2.5-2.8-2.8 1.9-.3 2.5-.9 2.8-2.8z"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><rect x="9.5" y="9.5" width="5" height="5" rx=".8"/><path d="M9.5 2.5V6M14.5 2.5V6M9.5 18v3.5M14.5 18v3.5M2.5 9.5H6M2.5 14.5H6M18 9.5h3.5M18 14.5h3.5"/>',
    chart: '<path d="M4 4v16h16"/><path d="m7.5 14.5 3.5-4 3 2.5 4.5-6"/><circle cx="18.5" cy="7" r=".9" fill="currentColor"/>',
    file: '<path d="M6.5 3h7.5l4 4v14h-11.5z"/><path d="M14 3v4h4"/><path d="M9.5 12h5M9.5 15.5h5"/>',
    timer: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9.5V13l2.5 2"/><path d="M10 2.5h4"/>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7.5 9.5 3 2.5-3 2.5"/><path d="M13 15h3.5"/>',
    settings: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
    moon: '<path d="M19.5 14.5A7.5 7.5 0 1 1 9.5 4.5a6 6 0 0 0 10 10z"/>',
    sun: '<circle cx="12" cy="12" r="3.8"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
    external: '<path d="M14 4.5h5.5V10"/><path d="M19.5 4.5 11 13"/><path d="M17.5 13.5v5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1h5"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    chevron: '<path d="m9.5 6 6 6-6 6"/>',
    fold: '<rect x="3.5" y="4" width="17" height="16" rx="3"/><path d="M9.5 4v16"/><path d="m15.5 10-2 2 2 2"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    arrow: '<path d="M5 12h14M13.5 6.5 19 12l-5.5 5.5"/>',
    play: '<path d="M8 5.5v13l10-6.5z" fill="currentColor" stroke="none"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>',
    alert: '<path d="M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0z"/><path d="M12 9.5v4M12 16.8h.01"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5"/>',
    hash: '<path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16"/>',
    layers: '<path d="m12 3.5 9 4.5-9 4.5L3 8z"/><path d="m3 12.5 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
    circle: '<circle cx="12" cy="12" r="7.5"/>',
    download: '<path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5"/><path d="M5 19.5h14"/>',
    upload: '<path d="M12 15.5v-11M7.5 9 12 4.5 16.5 9"/><path d="M5 19.5h14"/>',
    copy: '<rect x="8.5" y="8.5" width="12" height="12" rx="2"/><path d="M15.5 8.5V5.5a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3"/>',
    printer: '<path d="M7 9V3.5h10V9"/><rect x="3.5" y="9" width="17" height="8" rx="2"/><path d="M7 14h10v6.5H7z"/>',
  };
  function icon(name, cls = '') {
    const p = ICON_PATHS[name];
    return p ? `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>` : '';
  }
  const trackIcon = track => icon(track.icon || 'book');

  /* =========================================================================
   * UI helpers: toast, popover, modal
   * ========================================================================= */
  function toast(msg, ms = 2600) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  let popEl = null;
  function closePopover() { if (popEl) { popEl.remove(); popEl = null; $('#displayBtn')?.classList.remove('on'); } }
  function popover(anchor, html, onClick) {
    closePopover();
    popEl = document.createElement('div');
    popEl.className = 'popover';
    popEl.setAttribute('role', 'dialog');
    popEl.innerHTML = html;
    document.body.appendChild(popEl);
    const r = anchor.getBoundingClientRect();
    const w = popEl.offsetWidth, h = popEl.offsetHeight;
    const vw = document.documentElement.clientWidth;
    let left = r.left + window.scrollX;
    let top = r.bottom + window.scrollY + 6;
    if (left + w > window.scrollX + vw - 10) left = window.scrollX + vw - w - 10;
    if (r.bottom + h + 10 > window.innerHeight && r.top > h + 10) top = r.top + window.scrollY - h - 6;
    popEl.style.left = Math.max(10, left) + 'px';
    popEl.style.top = top + 'px';
    popEl.addEventListener('click', e => {
      const b = e.target.closest('[data-pop]');
      if (b) { const v = b.dataset.pop; closePopover(); onClick(v); }
    });
    popEl.querySelector('button')?.focus();
  }

  let modalEl = null;
  function closeModal() { if (modalEl) { modalEl.remove(); modalEl = null; } }
  function modal({ title, body, foot = '', cls = '' }) {
    closeModal();
    modalEl = document.createElement('div');
    modalEl.className = 'modal-back';
    modalEl.innerHTML = `<div class="modal ${cls}" role="dialog" aria-modal="true">
      ${title ? `<div class="modal-head">${title}</div>` : ''}<div class="modal-body">${body}</div>${foot ? `<div class="modal-foot">${foot}</div>` : ''}</div>`;
    modalEl.addEventListener('mousedown', e => { if (e.target === modalEl) closeModal(); });
    document.body.appendChild(modalEl);
    return modalEl;
  }
  // In-page confirm (never a browser dialog). Resolves true/false.
  function confirmBox(title, text, okLabel = 'Confirm', danger = false) {
    return new Promise(resolve => {
      const m = modal({
        title: esc(title), body: `<p style="margin:0">${text}</p>`,
        foot: `<button class="btn" data-c="0">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-c="1">${esc(okLabel)}</button>`,
      });
      m.addEventListener('click', e => {
        const b = e.target.closest('[data-c]');
        if (b) { closeModal(); resolve(b.dataset.c === '1'); }
      });
      m.querySelector('[data-c="1"]').focus();
    });
  }

  /* =========================================================================
   * Rating / solve flow
   * ========================================================================= */
  const RATE_OPTS = [
    ['easy', 'Easy', 'Solved it on my own', 'var(--easy)'],
    ['struggled', 'Struggled', 'Needed time or a hint', 'var(--medium)'],
    ['couldnt', "Couldn't solve", 'Had to read the solution', 'var(--hard)'],
  ];
  const RATE_HTML = `<div class="p-head"><div class="p-title">How did it go?</div>
    <div class="p-sub">Your answer decides when this comes back for revision.</div></div>
    ${RATE_OPTS.map(([v, t, s, c]) => `<button class="opt" data-pop="${v}"><span class="o-dot" style="background:${c}"></span>
      <span><div class="o-title">${t}</div><div class="o-sub">${s} · review in ${FIRST_GAP[v]} days</div></span></button>`).join('')}`;

  // Warm-up drills are quick checks: one click marks them done, and they stay out of the revision queue.
  function toggleDrill(id, after) {
    if (isSolved(id)) { unmarkSolved(id); toast('Marked as not done'); }
    else {
      const e = qState(id);
      e.s = 'solved'; e.at = today(); delete e.rating;
      if (e.timer) stopTimer(id);
      bump(); save(); toast('Drill done');
    }
    after && after();
  }
  function askSolve(anchor, id, after) {
    if (QS[id]?.q.kind === 'drill') return toggleDrill(id, after);
    if (!isSolved(id)) return askRating(anchor, id, after);
    const e = S.q[id];
    const r = S.rev[id];
    popover(anchor, `<div class="p-head"><div class="p-title">Solved</div>
      <div class="p-sub">${fmtDate(e.at)} · ${RATING_LABEL[e.rating] || ''}${r ? ` · next review ${fmtDate(r.due)}` : ''}</div></div>
      <button class="opt" data-pop="rerate"><span><div class="o-title">Change rating</div><div class="o-sub">Reschedules the revision</div></span></button>
      <button class="opt danger" data-pop="unmark"><span><div class="o-title">Mark as unsolved</div><div class="o-sub">Removes it from the revision queue</div></span></button>`, v => {
      if (v === 'unmark') { unmarkSolved(id); after && after(); toast('Marked as unsolved'); }
      else if (v === 'rerate') askRating(anchor, id, after);
    });
  }
  function askRating(anchor, id, after) {
    popover(anchor, RATE_HTML, rating => {
      markSolved(id, rating);
      after && after();
      toast(`Solved. Next review on ${fmtDate(S.rev[id].due)}`);
    });
  }

  /* =========================================================================
   * Timers (per-question stopwatch + mock countdown)
   * ========================================================================= */
  function startTimer(id) { qState(id).timer = Date.now(); save(); }
  function stopTimer(id) {
    const e = S.q[id];
    if (!e || !e.timer) return;
    const mins = Math.max(1, Math.round((Date.now() - e.timer) / 60000));
    e.mins = (Number(e.mins) || 0) + mins;
    delete e.timer;
    save();
  }
  const fmtClock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
  const timerLabel = id => { const e = S.q[id]; return e && e.timer ? `Stop · ${fmtClock(Date.now() - e.timer)}` : 'Start timer'; };
  setInterval(() => {
    $$('[data-timer-for]').forEach(el => { el.textContent = timerLabel(el.dataset.timerFor); });
    updateTimerChip();
    const big = $('#mockClock');
    if (big && S.activeMock) {
      const left = S.activeMock.start + S.activeMock.dur * 1000 - Date.now();
      big.textContent = left >= 0 ? fmtClock(left) : '−' + fmtClock(-left);
      big.classList.toggle('low', left < 5 * 60 * 1000);
    }
  }, 1000);
  function updateTimerChip() {
    const chip = $('#timerChip');
    if (!chip) return;
    if (S.activeMock) {
      const left = S.activeMock.start + S.activeMock.dur * 1000 - Date.now();
      chip.hidden = false;
      chip.innerHTML = `${icon('timer', 'sm')} Mock · ${left >= 0 ? fmtClock(left) : 'time up'}`;
    } else chip.hidden = true;
  }

  /* =========================================================================
   * Sidebar + breadcrumbs
   * ========================================================================= */
  let curRoute = { name: 'dashboard', parts: [] };

  function statusDot(t) {
    if (t.type === 'recap') return `<span class="st cp${S.recap[t.id]?.done ? ' done' : ''}"></span>`;
    const s = topicStats(t);
    if (s.pct === 100) return '<span class="st done"></span>';
    if (s.isQ && s.done > 0) return `<span class="st part" style="--p:${Math.max(8, s.pct)}%"></span>`;
    if (!t.ready && !s.isQ) return '<span class="st soon"></span>';
    return '<span class="st"></span>';
  }

  // A track's topic list is open when the learner opened it with its caret; until they touch it, only the track
  // being viewed is open. Groups (Tracks, Tools) fold the same way. Both are remembered in settings.
  const navOpen = () => S.settings.navOpen || (S.settings.navOpen = {});
  const navGroupsClosed = () => S.settings.navGroupsClosed || (S.settings.navGroupsClosed = {});
  function trackOpen(id) {
    const v = navOpen()[id];
    return v == null ? curRoute.trackId === id : v;
  }

  function renderNav() {
    const due = dueList().length;
    const activeTrack = curRoute.trackId;
    const activeTopic = curRoute.topicId;
    // Opening a topic shows it in the sidebar, even inside a track the learner had folded.
    if (curRoute.scrollNav && activeTopic && navOpen()[activeTrack] === false) delete navOpen()[activeTrack];
    const item = (href, ic, label, active, extra = '') =>
      `<a class="nav-item${active ? ' active' : ''}" href="${href}" title="${esc(label)}">${icon(ic)}<span class="label">${esc(label)}</span>${extra}</a>`;
    const group = (key, label, body) => {
      const closed = !!navGroupsClosed()[key];
      return `<div class="nav-group${closed ? ' closed' : ''}">${label ? `<button class="nav-label" data-action="nav-group" data-key="${key}" aria-expanded="${!closed}"><span>${esc(label)}</span>${icon('chevron')}</button>` : ''}<div class="nav-body">${body}</div></div>`;
    };
    let h = group('main', '',
      item('#/', 'home', 'Dashboard', curRoute.name === 'dashboard') +
      item('#/revision', 'repeat', 'Revision', curRoute.name === 'revision', due ? `<span class="count">${due}</span>` : ''));
    let tracks = '';
    for (const track of SYL.tracks) {
      const st = trackStats(track);
      const here = activeTrack === track.id;
      const open = trackOpen(track.id);
      const name = track.short || track.title;
      const cls = here && !activeTopic ? ' active' : here ? ' within' : '';
      tracks += `<div class="nav-track${open ? ' open' : ''}"><a class="nav-item${cls}" href="#/track/${track.id}" title="${esc(name)}${st.pct ? ` · ${st.pct}%` : ''}">${trackIcon(track)}<span class="label">${esc(name)}</span><span class="meta">${st.pct ? st.pct + '%' : ''}</span></a>`
        + `<button class="nav-caret" data-action="nav-toggle" data-id="${track.id}" aria-expanded="${open}" aria-label="${open ? 'Collapse' : 'Expand'} ${esc(name)} topics">${icon('chevron')}</button>`;
      if (open) {
        tracks += '<div class="nav-topics">';
        for (const t of track.topics) {
          const tc = ['nav-topic', t.id === activeTopic ? 'active' : '', t.type === 'recap' ? 'checkpoint' : '',
            !t.ready && !(t.questions || []).length && t.type !== 'recap' ? 'planned' : ''].join(' ');
          const title = t.type === 'recap' ? t.title.replace('Recap Checkpoint', 'Checkpoint') : t.title;
          tracks += `<a class="${tc}" href="#/topic/${t.id}" title="${esc(t.title)}">${statusDot(t)}<span class="t">${esc(title)}</span></a>`;
        }
        tracks += '</div>';
      }
      tracks += '</div>';
    }
    h += group('tracks', 'Tracks', tracks);
    h += group('tools', 'Tools',
      item('#/cheatsheets', 'file', 'Cheat sheets', curRoute.name === 'cheatsheets' || curRoute.name === 'cheatsheet') +
      item('#/mock', 'timer', 'Mock interview', curRoute.name === 'mock') +
      item('#/sql-playground', 'terminal', 'SQL playground', curRoute.name === 'playground') +
      item('#/settings', 'settings', 'Settings', curRoute.name === 'settings'));
    const nav = $('#nav');
    const scroll = nav.scrollTop;
    nav.innerHTML = h;
    nav.scrollTop = scroll;
    const act = $('.nav-topic.active', nav);
    if (act && curRoute.scrollNav) { act.scrollIntoView({ block: 'nearest' }); curRoute.scrollNav = false; }
  }

  function setCrumbs(items) {
    $('#crumbs').innerHTML = items.length
      ? [['Dashboard', '#/'], ...items].map(([label, href], i, arr) =>
        i === arr.length - 1 ? `<span class="cur">${esc(label)}</span>` : `<a href="${href}">${esc(label)}</a><span class="sep">/</span>`).join('')
      : '<span class="cur">Dashboard</span>';
    document.title = (items.length ? items[items.length - 1][0] + ' · ' : '') + 'MAANG Prep Kit';
  }

  /* =========================================================================
   * Question rows (DSA, SQL, recap)
   * ========================================================================= */
  let pageQ = {};
  const qSubline = id => {
    if (!isSolved(id)) return '';
    const e = S.q[id], r = S.rev[id];
    return `Solved ${fmtDate(e.at)}${r ? ` · review ${r.due <= today() ? '<b style="color:var(--warn)">due now</b>' : fmtDate(r.due)}` : ''}${e.mins ? ` · ${e.mins} min` : ''}`;
  };

  function qRowHTML(q, opts = {}) {
    const url = qUrl(q);
    const solved = isSolved(q.id);
    const due = S.rev[q.id] && S.rev[q.id].due <= today();
    const sub = qSubline(q.id);
    return `<div class="q${solved ? ' solved' : ''}" data-q="${esc(q.id)}" data-tier="${esc(q.tier || '')}" id="q-${esc(q.id)}">
      <div class="q-head" data-action="expand">
        <button class="check${solved ? ' on' : ''}" data-action="solve" data-id="${esc(q.id)}" aria-label="${solved ? 'Solved' : 'Mark as solved'}" title="${solved ? 'Solved' : 'Mark as solved'}">${icon('check')}</button>
        <div class="q-title"><div class="q-name">${q.num && opts.showNum !== false ? `<span class="qnum">${q.num}.</span>` : ''}${esc(q.name)}</div>
          <div class="q-sub" data-qsub="${esc(q.id)}"${sub ? '' : ' hidden'}>${sub}</div></div>
        <div class="q-meta">
          ${due && !solved ? '' : due ? '<span class="due">Review due</span>' : ''}
          ${q.tier === 'core' ? '<span class="core-tag" title="Core: must-do">Core</span>' : ''}
          ${q.diff ? `<span class="diff ${q.diff}">${DIFF[q.diff]}</span>` : ''}
          ${url ? `<a class="ext" href="${url}" target="_blank" rel="noopener" data-stop title="Open on ${q.lc ? 'LeetCode' : 'the judge'}">${q.lc ? 'LeetCode' : 'Open'} ${icon('external', 'sm')}</a>` : ''}
        </div>
        <span class="q-chevron">${icon('chevron', 'sm')}</span>
      </div>
      <div class="q-body" hidden></div>
    </div>`;
  }

  function trackerHTML(id) {
    const e = S.q[id] || {};
    const solved = isSolved(id);
    return `<div class="tracker">
      <div><div class="t-label">Your notes</div>
        <textarea data-notes="${esc(id)}" aria-label="Notes" placeholder="Approach, mistakes, edge cases — sirf tumhare browser mein save hota hai">${esc(e.notes || '')}</textarea></div>
      <div class="t-side">
        <div><div class="t-label">Time spent (minutes)</div>
          <div class="t-time"><input type="number" min="0" step="1" data-mins="${esc(id)}" aria-label="Minutes" value="${esc(e.mins ?? '')}">
          <button class="btn sm" data-action="timer" data-id="${esc(id)}" data-timer-for="${esc(id)}">${timerLabel(id)}</button></div></div>
        <div class="rev-info" data-revinfo="${esc(id)}">${revInfo(id)}</div>
        <button class="btn sm ${solved ? '' : 'primary'}" data-action="solve" data-id="${esc(id)}" data-solvebtn="${esc(id)}">${solved ? `${icon('check', 'sm')} Solved` : 'Mark as solved'}</button>
      </div></div>`;
  }
  function revInfo(id) {
    if (QS[id]?.q.kind === 'drill') return isSolved(id) ? `Done ${fmtDate(S.q[id].at)} · drills skip the revision queue` : 'Not done yet.';
    if (!isSolved(id)) return 'Not solved yet.';
    const e = S.q[id], r = S.rev[id];
    return `Solved ${fmtDate(e.at)} · ${RATING_LABEL[e.rating] || ''}${r ? `<br>Next review <b>${fmtDate(r.due)}</b> (every ${r.interval} days)` : ''}`;
  }

  function fillQBody(card) {
    const id = card.dataset.q;
    const body = $('.q-body', card);
    if (body.dataset.filled) return;
    body.dataset.filled = '1';
    const c = pageQ[id] || {};
    const { q } = QS[id];
    let html = '';
    if (c.recapReveal) html += `<div class="notice info" data-reveal-box="${esc(id)}">${icon('info')}<div class="n-body">Pehle 2–3 minute mein pattern pehchano, phir check karo. <button class="link-btn" data-action="reveal" data-id="${esc(id)}">Reveal pattern and topic</button></div></div>`;
    else if (c.tutorial && q.pattern) html += `<div class="q-pattern">Pattern: <b>${esc(q.pattern)}</b></div>`;
    if (!c.recapReveal) html += qFileHTML(q);
    if (c.drill) {
      html += `<div class="prose drill-problem" data-md="problem"></div>
        <details class="disclosure"><summary>${icon('chevron', 'sm')} Hint <span class="d-sub">— a small nudge</span></summary><div class="prose" data-md="hint"></div></details>
        <details class="disclosure"><summary>${icon('chevron', 'sm')} Solution <span class="d-sub">— approach, runnable Java, output</span></summary><div class="prose" data-md="solution"></div></details>`;
    } else if (c.tutorial) html += '<div class="prose" data-md="tutorial"></div>';
    else if (c.sql) html += '<div data-sqlex></div>';
    else if (c.practice) {
      html += `<details class="disclosure"><summary>${icon('chevron', 'sm')} Hint <span class="d-sub">— a small nudge</span></summary><div class="prose" data-md="hint"></div></details>
        <details class="disclosure"><summary>${icon('chevron', 'sm')} Approach <span class="d-sub">— full idea and complexity</span></summary><div class="prose" data-md="approach"></div></details>`;
    } else if (!c.noContentNote && qUrl(q)) {
      html += `<p class="small muted" style="margin:0">Hint aur approach is topic ke content build ke saath aayenge. Abhi LeetCode par solve karo aur yahan track karo.</p>`;
    }
    html += trackerHTML(id);
    body.innerHTML = html;
    if (c.tutorial) renderMd($('[data-md="tutorial"]', body), c.tutorial);
    if (c.drill) {
      renderMd($('[data-md="problem"]', body), c.drill.problem || '');
      renderMd($('[data-md="hint"]', body), c.drill.hint || '_No hint._');
      renderMd($('[data-md="solution"]', body), c.drill.solution || '');
    }
    if (c.practice) {
      renderMd($('[data-md="hint"]', body), c.practice.hint || '_No hint._');
      const ap = $('[data-md="approach"]', body);
      renderMd(ap, (q.pattern ? `**Pattern:** ${q.pattern}\n\n` : '') + (c.practice.approach || '_No approach._'));
    }
    if (c.sql && window.SQLPG) {
      window.SQLPG.mountExercise($('[data-sqlex]', body), {
        id, schema: c.sql.schema, promptHtml: md(c.sql.prompt), hintHtml: c.sql.hint ? md(c.sql.hint) : '',
        solution: c.sql.solution, ordered: c.sql.ordered ? c.sql.ordered.trim() === 'true' : null,
      }, {
        getDraft: qid => S.q[qid]?.draft || '',
        setDraft: debounce((qid, v) => { qState(qid).draft = v; cleanQ(qid); save(); }, 400),
        onCorrect: (qid, el) => { if (!isSolved(qid)) askRating($('.sql-actions .btn', el) || el, qid, () => refreshQ(qid)); },
      });
    }
  }

  function toggleCard(card, force) {
    const open = force != null ? force : !card.classList.contains('open');
    card.classList.toggle('open', open);
    if (open) fillQBody(card);
    $('.q-body', card).hidden = !open;
  }

  function refreshQ(id) {
    const solved = isSolved(id);
    const sel = CSS.escape(id);
    $$(`[data-q="${sel}"]`).forEach(card => {
      card.classList.toggle('solved', solved);
      const chk = $('.check', card);
      if (chk) chk.classList.toggle('on', solved);
    });
    $$(`[data-qsub="${sel}"]`).forEach(el => { const s = qSubline(id); el.innerHTML = s; el.hidden = !s; });
    $$(`[data-revinfo="${sel}"]`).forEach(el => { el.innerHTML = revInfo(id); });
    $$(`[data-solvebtn="${sel}"]`).forEach(b => { b.innerHTML = solved ? `${icon('check', 'sm')} Solved` : 'Mark as solved'; b.classList.toggle('primary', !solved); });
    refreshProgress();
  }

  function refreshProgress() {
    $$('[data-topic-progress]').forEach(el => { el.innerHTML = topicProgressHTML(TOPICS[el.dataset.topicProgress].topic); });
    applyFilters();
    renderNav();
  }

  function topicProgressHTML(t) {
    const s = topicStats(t);
    if (s.isQ) {
      return `<div class="bar"><i style="width:${s.pct}%"></i></div>
        <div class="lbls">${s.core ? `<span>Core <b>${s.coreDone}/${s.core}</b></span>` : ''}<span>${s.core ? 'All' : 'Solved'} <b>${s.done}/${s.total}</b></span></div>`;
    }
    return '';
  }

  /* Filters on question lists */
  let qFilter = 'all';
  function applyFilters() {
    const counts = { all: 0, core: 0, extra: 0, todo: 0, done: 0 };
    $$('.q-list[data-filterable] .q').forEach(card => {
      const solved = isSolved(card.dataset.q);
      const tier = card.dataset.tier;
      counts.all++; if (tier === 'core') counts.core++; if (tier === 'extra') counts.extra++; if (solved) counts.done++; else counts.todo++;
      let show = true;
      if (qFilter === 'core') show = tier === 'core';
      else if (qFilter === 'extra') show = tier === 'extra';
      else if (qFilter === 'todo') show = !solved;
      else if (qFilter === 'done') show = solved;
      card.hidden = !show;
    });
    $$('[data-filter]').forEach(c => {
      c.classList.toggle('on', c.dataset.filter === qFilter);
      const n = $('.c', c);
      if (n) n.textContent = counts[c.dataset.filter];
    });
  }
  const filtersHTML = withTier => `<div class="toolbar"><div class="seg" role="tablist" aria-label="Filter questions">
    <button data-filter="all">All <span class="c"></span></button>
    ${withTier ? '<button data-filter="core">Core <span class="c"></span></button><button data-filter="extra">Extra <span class="c"></span></button>' : ''}
    <button data-filter="todo">To do <span class="c"></span></button><button data-filter="done">Solved <span class="c"></span></button></div></div>`;

  /* =========================================================================
   * Quiz component
   * ========================================================================= */
  function renderQuiz(el, questions, key, opts = {}) {
    if (!questions.length) { el.innerHTML = ''; return; }
    const prev = S.quiz[key];
    const answers = {};
    const stepper = !!opts.stepper;
    let cur = 0;
    const qHTML = (qq, i) => `
      <div class="quiz-q" data-qi="${i}">
        <div class="qq prose">${md(`${stepper ? '' : `${i + 1}. `}${qq.q}`)}</div>
        <div class="quiz-opts">${qq.options.map((o, j) => `<button class="quiz-opt" data-oi="${j}"><span class="letter">${'ABCDEFGH'[j]}</span><span>${mdInline(o)}</span></button>`).join('')}</div>
        <div class="quiz-explain prose" hidden></div>
      </div>`;
    const finish = () => {
      const score = Object.values(answers).filter(Boolean).length;
      const best = Math.max(score, S.quiz[key]?.best || 0);
      S.quiz[key] = { last: score, best, total: questions.length, at: today() };
      bump(); save();
      const verdict = score === questions.length ? 'Perfect.' : score >= questions.length * 0.6 ? 'Good — review the ones you missed.' : 'Concept section ek baar phir padh lo.';
      $('[data-quizfoot]', el).innerHTML = `<b style="color:var(--text)">Score ${score}/${questions.length}</b><span>${verdict}</span>${stepper ? '<span class="spacer"></span><button class="btn sm" data-quiz="restart">Try again</button>' : ''}`;
      opts.onDone && opts.onDone(score);
    };
    const drawStep = () => {
      el.innerHTML = `<div class="row small muted" style="padding-top:14px"><span>Question <b style="color:var(--text)">${cur + 1}</b> of ${questions.length}</span><span class="spacer"></span>
          <div class="bar thin" style="width:120px"><i style="width:${Math.round(cur * 100 / questions.length)}%"></i></div></div>
        ${qHTML(questions[cur], cur)}
        <div class="quiz-foot" data-quizfoot>${prev ? `Last attempt ${prev.last}/${prev.total} · best ${prev.best}/${prev.total}` : 'Answer to see the explanation.'}</div>`;
      enhance(el);
    };
    if (stepper) drawStep();
    else {
      el.innerHTML = `<div>${questions.map(qHTML).join('')}</div>
        <div class="quiz-foot" data-quizfoot>${prev ? `Last attempt ${prev.last}/${prev.total} · best ${prev.best}/${prev.total}` : `${questions.length} questions · answer to see the explanation`}</div>`;
      enhance(el);
    }
    el.addEventListener('click', e => {
      const ctl = e.target.closest('[data-quiz]');
      if (ctl) {
        if (ctl.dataset.quiz === 'next') { cur++; drawStep(); }
        else if (ctl.dataset.quiz === 'restart') { cur = 0; Object.keys(answers).forEach(k => delete answers[k]); drawStep(); }
        return;
      }
      const b = e.target.closest('.quiz-opt');
      if (!b || b.disabled) return;
      const box = b.closest('.quiz-q');
      const i = +box.dataset.qi, j = +b.dataset.oi;
      const qq = questions[i];
      answers[i] = j === qq.answer;
      $$('.quiz-opt', box).forEach((o, k) => {
        o.disabled = true;
        if (k === qq.answer) o.classList.add('right');
        else if (k === j) o.classList.add('wrong');
      });
      const ex = $('.quiz-explain', box);
      ex.hidden = false;
      ex.innerHTML = `<span class="verdict ${answers[i] ? 'ok' : 'no'}">${answers[i] ? 'Correct.' : 'Not quite.'}</span> ${qq.explain ? md(qq.explain) : ''}`;
      enhance(ex);
      const done = Object.keys(answers).length === questions.length;
      if (stepper && !done) {
        $('[data-quizfoot]', el).innerHTML = `<span>${Object.values(answers).filter(Boolean).length} correct so far</span><span class="spacer"></span><button class="btn sm primary" data-quiz="next">Next question</button>`;
      }
      if (done) finish();
    });
  }

  // Warm-up quiz: from the previous topic's quiz blocks, else generated from patterns.
  async function warmupQuestions(prev) {
    let pool = [];
    try { const p = await loadTopic(prev); if (p) pool = p.quizzes.filter(q => q.options.length >= 2 && q.answer >= 0); } catch (e) { /* ignore */ }
    if (pool.length >= 3) return shuffle(pool).slice(0, 5);
    const qs = (prev.questions || []).filter(q => q.pattern);
    const patterns = [...new Set(qs.map(q => q.pattern))];
    if (patterns.length < 3) return [];
    return shuffle(qs).slice(0, 5).map(q => {
      const wrong = shuffle(patterns.filter(p => p !== q.pattern)).slice(0, 3);
      const options = shuffle([q.pattern, ...wrong]);
      return { q: `Which pattern solves **${q.name}**?`, options, answer: options.indexOf(q.pattern), explain: `Pattern: **${q.pattern}**.` };
    });
  }

  /* =========================================================================
   * Flashcards component
   * ========================================================================= */
  /* =========================================================================
   * Practice repo viewer (AI track): Starter / Solution, file tree, highlighted file, zip download.
   * A repo topic's files live next to its Markdown: content/ai/repos/p01-x.md -> content/ai/repos/p01-x/
   * with manifest.json { title, main, starter: [paths], solution: [paths], expectedFailing: [test names] }.
   * ========================================================================= */
  const repoDir = t => t.file.replace(/\.md$/, '');
  const REPO_LANG = { java: 'java', py: 'python', md: 'markdown', json: 'json', sh: 'bash', txt: 'plaintext', csv: 'plaintext', log: 'plaintext', properties: 'properties' };
  let jszipLoad = null;
  function loadJsZip() {
    jszipLoad = jszipLoad || new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js';
      s.onload = () => resolve(window.JSZip);
      s.onerror = () => { jszipLoad = null; reject(new Error('Could not load JSZip from the CDN')); };
      document.head.appendChild(s);
    });
    return jszipLoad;
  }
  function repoTreeHTML(paths) {
    const root = {};
    for (const p of paths) {
      const parts = p.split('/');
      let node = root;
      parts.forEach((part, i) => {
        if (i === parts.length - 1) node[part] = p;
        else node = node[part] = node[part] && typeof node[part] === 'object' ? node[part] : {};
      });
    }
    const walk = node => {
      const names = Object.keys(node).sort((a, b) => {
        const da = typeof node[a] === 'object', db = typeof node[b] === 'object';
        return da !== db ? (da ? -1 : 1) : a.localeCompare(b);
      });
      return `<ul>${names.map(n => typeof node[n] === 'object'
        ? `<li><details open><summary>${icon('chevron', 'sm')}${esc(n)}/</summary>${walk(node[n])}</details></li>`
        : `<li><button type="button" class="repo-f" data-repo-file="${esc(node[n])}">${esc(n)}</button></li>`).join('')}</ul>`;
    };
    return walk(root);
  }
  async function renderRepo(el, t, token) {
    const dir = repoDir(t);
    const slug = dir.split('/').pop();
    let man;
    try { man = JSON.parse(await fetchText(`${dir}/manifest.json`)); }
    catch (e) { el.innerHTML = noticeHTML('warn', 'alert', 'Repo failed to load', esc(e.message)); return; }
    if (token !== navToken) return;
    const st = { variant: 'starter', file: null };
    const files = () => man[st.variant] || [];
    const firstFile = () => files().find(f => /(^|\/)README\.md$/i.test(f)) || files()[0];
    const run = `javac -d out $(find src -name "*.java") && java -cp out ${man.main}`;
    el.innerHTML = `<div class="repo-bar">
        <div class="seg" role="tablist" aria-label="Repo version"><button data-repo-variant="starter" class="on">Starter</button><button data-repo-variant="solution">Solution <span class="c">spoiler</span></button></div>
        <button class="btn sm" data-repo-zip>${icon('download', 'sm')} Download .zip</button>
      </div>
      <div class="repo-run small muted">Run the tests: <code>${esc(run)}</code> · or open the folder in IntelliJ, mark <code>src</code> as Sources Root and run <code>${esc(man.main.split('.').pop())}</code>.</div>
      <div class="repo-view"><nav class="repo-tree" aria-label="Files"></nav><div class="repo-file"><div class="repo-path"></div><div class="repo-body"></div></div></div>`;
    const showFile = async path => {
      st.file = path;
      $$('.repo-f', el).forEach(b => b.classList.toggle('on', b.dataset.repoFile === path));
      $('.repo-path', el).textContent = `${slug}/${st.variant}/${path}`;
      const body = $('.repo-body', el);
      body.innerHTML = '<div class="empty">Loading…</div>';
      let text;
      try { text = await fetchText(`${dir}/${st.variant}/${path}`); }
      catch (e) { body.innerHTML = noticeHTML('warn', 'alert', 'File failed to load', esc(e.message)); return; }
      if (st.file !== path) return;
      const ext = path.split('.').pop().toLowerCase();
      if (ext === 'md') { body.innerHTML = `<div class="prose">${md(text)}</div>`; return; }
      body.innerHTML = `<pre><code class="language-${REPO_LANG[ext] || 'plaintext'}"></code></pre>`;
      const code = $('code', body);
      code.textContent = text;
      if (window.hljs && window.hljs.getLanguage(REPO_LANG[ext] || '')) { try { window.hljs.highlightElement(code); } catch (e) { /* ignore */ } }
    };
    const showVariant = v => {
      st.variant = v;
      $$('[data-repo-variant]', el).forEach(b => b.classList.toggle('on', b.dataset.repoVariant === v));
      $('.repo-tree', el).innerHTML = repoTreeHTML(files());
      const keep = files().includes(st.file) ? st.file : firstFile();
      if (keep) showFile(keep);
    };
    el.addEventListener('click', async e => {
      const vb = e.target.closest('[data-repo-variant]');
      if (vb) return showVariant(vb.dataset.repoVariant);
      const fb = e.target.closest('[data-repo-file]');
      if (fb) return showFile(fb.dataset.repoFile);
      const zb = e.target.closest('[data-repo-zip]');
      if (!zb) return;
      const label = zb.innerHTML;
      zb.disabled = true;
      zb.textContent = 'Preparing…';
      try {
        const JSZip = await loadJsZip();
        const zip = new JSZip();
        const rootName = `${slug}-${st.variant}`;
        const texts = await Promise.all(files().map(f => fetchText(`${dir}/${st.variant}/${f}`)));
        files().forEach((f, i) => zip.file(`${rootName}/${f}`, texts[i]));
        const blob = await zip.generateAsync({ type: 'blob' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${rootName}.zip`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        toast(`Downloaded ${rootName}.zip`);
      } catch (err) {
        toast(`Download failed: ${err.message}`);
      } finally {
        zb.disabled = false;
        zb.innerHTML = label;
      }
    });
    showVariant('starter');
  }

  function renderDeck(el, cards, opts = {}) {
    if (!cards.length) { el.innerHTML = '<div class="empty">No flashcards in this chapter yet.</div>'; return; }
    let onlyUnknown = false;
    const order = shuffle(cards.map((_, i) => i));
    let pos = 0, showA = false;
    const known = c => S.cards[c.id]?.k === 1;
    const list = () => onlyUnknown ? order.filter(i => !known(cards[i])) : order;
    const draw = () => {
      const l = list();
      const k = cards.filter(known).length;
      if (!l.length) {
        el.innerHTML = `<div class="notice success">${icon('check')}<div class="n-body"><div class="n-title">All ${cards.length} cards marked as known.</div>
          <div class="flash-actions"><button class="btn sm" data-f="all">Review all again</button><button class="btn sm ghost" data-f="reset">Reset progress</button></div></div></div>`;
        return;
      }
      pos = Math.min(pos, l.length - 1);
      const c = cards[l[pos]];
      el.innerHTML = `<div class="flash-top"><span>Card <b>${pos + 1}</b> of ${l.length}${opts.source ? ` · ${esc(TOPICS[c.topicId]?.topic.title || '')}` : ''}</span><span class="spacer"></span>
          <span>${k}/${cards.length} known</span>
          <label class="row" style="gap:6px"><input type="checkbox" data-f="unknown" ${onlyUnknown ? 'checked' : ''}> Unknown only</label></div>
        <div class="flash-card">
          <div class="fc-q prose">${md(c.q)}</div>
          ${showA ? `<div class="fc-a prose">${md(c.a)}</div>` : '<div class="fc-hint">Answer pehle zor se bolo, phir reveal karo.</div>'}
        </div>
        <div class="flash-actions">
          ${showA ? `<button class="btn primary" data-f="know">${icon('check', 'sm')} Got it</button><button class="btn" data-f="again">Review again</button>`
                  : '<button class="btn primary" data-f="show">Show answer</button>'}
          <span class="spacer"></span>
          <button class="btn ghost sm" data-f="prev">Previous</button><button class="btn ghost sm" data-f="next">Next</button>
        </div>`;
      enhance(el);
    };
    el.onclick = e => {
      const b = e.target.closest('[data-f]');
      if (!b || b.tagName === 'INPUT') return;
      const l = list();
      const c = cards[l[pos]];
      const f = b.dataset.f;
      if (f === 'show') showA = true;
      else if (f === 'know' || f === 'again') {
        S.cards[c.id] = { k: f === 'know' ? 1 : 0, at: today() };
        bump(); save();
        showA = false;
        if (!(onlyUnknown && f === 'know')) pos = (pos + 1) % l.length;
      } else if (f === 'next') { pos = (pos + 1) % l.length; showA = false; }
      else if (f === 'prev') { pos = (pos - 1 + l.length) % l.length; showA = false; }
      else if (f === 'all') { onlyUnknown = false; pos = 0; }
      else if (f === 'reset') { cards.forEach(x => delete S.cards[x.id]); save(); pos = 0; }
      draw();
    };
    el.onchange = e => { if (e.target.dataset.f === 'unknown') { onlyUnknown = e.target.checked; pos = 0; showA = false; draw(); } };
    draw();
  }

  /* =========================================================================
   * Views
   * ========================================================================= */
  const view = () => $('#view');
  let navToken = 0;
  const noticeHTML = (kind, ic, title, body, actions = '') =>
    `<div class="notice ${kind}">${icon(ic)}<div class="n-body">${title ? `<div class="n-title">${title}</div>` : ''}${body ? `<div>${body}</div>` : ''}${actions ? `<div class="row wrap mt-8">${actions}</div>` : ''}</div></div>`;

  // ---------- Dashboard ----------
  function buildPlan() {
    const items = [];
    const dow = new Date().getDay();
    const weekend = dow === 0 || dow === 6;
    const ph = currentPhase();
    const due = dueList().length;
    if (due) items.push({ key: 'rev', kind: 'manual', text: `Clear ${plural(due, 'due revision')}`, href: '#/revision', tag: 'Revision · do this first' });

    const addTrack = (trackId, role, budget) => {
      const track = TRACKS[trackId];
      if (!track) return;
      const tag = `${role} · ${track.title}`;
      if (track.kind === 'dsa' || track.id === 'sql') {
        const n = trackId === 'dsa' ? (budget === 'big' ? 4 : budget === 'one' ? 1 : 2) : (budget === 'big' ? 5 : 3);
        const nf = nextFor(track);
        if (nf && nf.recap && budget !== 'one') items.push({ key: `recap:${nf.topic.id}`, kind: 'recap', id: nf.topic.id, text: `${nf.topic.title.replace('Recap ', '')}: 8 mixed questions`, href: `#/topic/${nf.topic.id}`, tag });
        const qs = nextQuestions(track, n);
        if (qs.length) qs.forEach(({ q, topic }) => items.push({ key: `q:${q.id}`, kind: 'q', id: q.id, text: `Solve ${q.name}`, href: `#/topic/${topic.id}?q=${encodeURIComponent(q.id)}`, tag: `${tag} · ${topic.title}` }));
        else if (nf) items.push({ key: `t:${nf.topic.id}`, kind: nf.soon ? 'manual' : 'topic', id: nf.topic.id, text: `${nf.soon ? 'Coming next' : 'Read'}: ${nf.topic.title}`, href: `#/topic/${nf.topic.id}`, tag });
        return;
      }
      const nf = nextFor(track);
      if (!nf) return;
      const what = budget === 'big' ? 'Read + flashcards + quiz' : budget === 'small' ? 'Read for 30–40 min' : 'Read';
      items.push({ key: `t:${nf.topic.id}`, kind: nf.soon ? 'manual' : 'topic', id: nf.topic.id, text: `${nf.soon ? 'Coming next' : what}: ${nf.topic.title}`, href: `#/topic/${nf.topic.id}`, tag });
    };

    addTrack(ph.main.track, 'Main', weekend ? 'big' : 'normal');
    (ph.main.also || []).forEach(t => addTrack(t, 'Main', weekend ? 'normal' : 'small'));
    const sides = ph.side || [];
    if (weekend) sides.forEach(s => addTrack(s.track, 'Side', s.track === 'dsa' ? 'one' : 'normal'));
    else if (sides.length) { const s = sides[dow % sides.length]; addTrack(s.track, 'Side', s.track === 'dsa' ? 'one' : 'small'); }
    if (ph.main.track !== 'dsa' && !sides.some(s => s.track === 'dsa')) addTrack('dsa', 'Maintenance', 'one');
    if (dow === 0 && ph.phase >= 3) items.push({ key: 'mock', kind: 'manual', text: 'Take a 45-minute mock interview', href: '#/mock', tag: 'Sunday mock' });
    if (weekend) items.push({ key: 'weekly-review', kind: 'manual', text: 'Weekly review: re-read this week’s notes', href: '#/revision', tag: 'Review' });
    const seen = new Set();
    return items.filter(i => !seen.has(i.key) && seen.add(i.key));
  }
  function planToday() {
    const d = today();
    if (!S.plan[d] || S.plan[d].v !== 2) {
      S.plan[d] = { v: 2, items: buildPlan(), checked: (S.plan[d] && S.plan[d].checked) || {} };
      Object.keys(S.plan).sort().slice(0, -30).forEach(k => delete S.plan[k]);
      save();
    }
    return S.plan[d];
  }
  function planItemDone(it, plan) {
    if (it.kind === 'q') return isSolved(it.id);
    if (it.kind === 'topic') return !!S.topics[it.id]?.done;
    if (it.kind === 'recap') return !!S.recap[it.id]?.done;
    return !!plan.checked[it.key];
  }

  function heatmapHTML() {
    const weeks = 20;
    const end = parseDate(today());
    const start = new Date(end);
    start.setDate(start.getDate() - (weeks * 7 - 1) - end.getDay());
    let cells = '';
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const k = dateStr(d);
      const n = S.activity[k] || 0;
      const l = n === 0 ? '' : n < 3 ? 'l1' : n < 6 ? 'l2' : n < 10 ? 'l3' : 'l4';
      cells += `<i class="${l}${k === today() ? ' today' : ''}" title="${fmtDate(k)}: ${n} ${n === 1 ? 'action' : 'actions'}"></i>`;
    }
    return `<div class="heatmap">${cells}</div>`;
  }

  function upNextHTML(ph) {
    const track = TRACKS[ph.main.track];
    const n = nextFor(track);
    if (!n) return `<div class="upnext"><div class="un-label">Up next</div><div class="un-title">${esc(track.title)} complete</div></div>`;
    let title, meta, href, cta;
    if (n.q) {
      title = n.q.name;
      meta = [esc(n.topic.title), n.q.diff ? `<span class="diff ${n.q.diff}">${DIFF[n.q.diff]}</span>` : '', n.q.kind === 'tutorial' ? 'Tutorial question' : n.q.kind === 'drill' ? 'Warm-up drill' : 'Practice'].filter(Boolean).join('<span class="faint">·</span>');
      href = `#/topic/${n.topic.id}?q=${encodeURIComponent(n.q.id)}`;
      cta = 'Open question';
    } else {
      title = n.topic.title;
      meta = n.recap ? 'Recap checkpoint · 8 mixed questions' : n.soon ? 'Content arrives in a later build' : 'Chapter';
      href = `#/topic/${n.topic.id}`;
      cta = n.recap ? 'Start checkpoint' : 'Open chapter';
    }
    const st = trackStats(track);
    return `<div class="upnext">
      <div class="un-label">Up next · ${esc(track.title)}</div>
      <div><div class="un-title">${esc(title)}</div><div class="un-meta mt-8">${meta}</div></div>
      <div class="row wrap"><a class="btn primary" href="${href}">${cta} ${icon('arrow', 'sm')}</a>
        <a class="btn ghost" href="#/track/${track.id}">View track</a></div>
      <div class="progress-line"><div class="bar thin"><i style="width:${st.pct}%"></i></div><span class="lbl">${esc(st.label)}</span></div>
    </div>`;
  }

  function viewDashboard() {
    setCrumbs([]);
    document.title = 'Dashboard · MAANG Prep Kit';
    const plan = planToday();
    const ph = currentPhase();
    const w = weekNo();
    const due = dueList();
    const solved = Object.values(S.q).filter(e => e.s === 'solved');
    const weekStart = addDays(today(), -6);
    const solvedWeek = solved.filter(e => e.at >= weekStart).length;
    const planDone = plan.items.filter(it => planItemDone(it, plan)).length;
    const firstVisit = !Object.keys(S.q).length && !Object.keys(S.topics).length;
    const hr = new Date().getHours();
    const greet = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const weekend = [0, 6].includes(new Date().getDay());
    const totalWeeks = SYL.roadmap[SYL.roadmap.length - 1].weeks[1];

    view().innerHTML = `
      <div class="page-head">
        <div class="eyebrow">${fmtDateLong(today())}<span class="dot-sep"></span>Week ${w} of ${totalWeeks}</div>
        <h1>${greet}</h1>
        <p class="lede">Phase ${ph.phase}, ${esc(ph.name)}: main focus <b>${esc(ph.main.label)}</b>, side track ${esc((ph.side || []).map(s => s.label).join(', '))}.</p>
      </div>
      ${firstVisit ? noticeHTML('info', 'info', 'Welcome', `Progress isi browser mein save hota hai — koi account nahi. Roadmap ${fmtDate(S.settings.startDate)} se start hai (Settings mein badal sakte ho). Har hafte ek baar Settings se backup export kar lena.`) : ''}
      <div class="card flush"><div class="stats">
        <div class="stat"><div class="k">Current streak</div><div class="v">${streak()} <small>${streak() === 1 ? 'day' : 'days'}</small></div><div class="d">Best ${longestStreak()}</div></div>
        <a class="stat" href="#/revision"><div class="k">Due for revision</div><div class="v">${due.length}</div><div class="d">${due.length ? 'Open the queue' : 'All clear'}</div></a>
        <div class="stat"><div class="k">Solved this week</div><div class="v">${solvedWeek}</div><div class="d">Last 7 days</div></div>
        <div class="stat"><div class="k">Total solved</div><div class="v">${solved.length}</div><div class="d">Across all tracks</div></div>
      </div></div>

      <div class="grid main-side mt-16">
        <div class="stack" style="gap:16px">
          <div class="card">${upNextHTML(ph)}</div>
          <div class="card">
            <div class="card-head"><h3>Today's plan</h3><span class="sub">${planDone} of ${plan.items.length} done · ${weekend ? 'weekend, about 5–6 hours' : 'weekday, about 2 hours'}</span><span class="spacer"></span>
              <button class="btn ghost xs" data-action="plan-regen" title="Rebuild today's plan">Refresh</button></div>
            <ul class="plan">${plan.items.map(it => {
              const done = planItemDone(it, plan);
              return `<li class="${done ? 'done' : ''}"><button class="check${done ? ' on' : ''}" data-action="plan-check" data-key="${esc(it.key)}" aria-label="${done ? 'Done' : 'Mark done'}">${icon('check')}</button>
                <div class="p-main"><div class="p-title"><a href="${it.href}">${esc(it.text)}</a></div><div class="p-meta">${esc(it.tag || '')}</div></div></li>`;
            }).join('') || '<li><div class="empty">Nothing planned for today.</div></li>'}</ul>
          </div>
        </div>
        <div class="stack" style="gap:16px">
          <div class="card">
            <div class="card-head"><h3>Due for revision</h3><span class="spacer"></span>${due.length ? '<a class="small" href="#/revision">See all</a>' : ''}</div>
            ${due.length ? due.slice(0, 5).map(d => `<div class="list-row"><div class="lr-main"><a class="lr-title" href="#/topic/${d.topic.id}?q=${encodeURIComponent(d.id)}">${esc(d.q.name)}</a>
                <div class="lr-meta">${esc(d.topic.title)}</div></div><span class="xs ${d.r.due < today() ? '' : 'muted'}" style="${d.r.due < today() ? 'color:var(--warn);font-weight:600' : ''}">${d.r.due < today() ? `${diffDays(d.r.due, today())}d overdue` : 'Today'}</span></div>`).join('')
              : '<div class="empty"><div class="e-title">Nothing due</div>Solve a question and rate it — it comes back here after 21, 7 or 3 days.</div>'}
          </div>
          <div class="card">
            <div class="card-head"><h3>Activity</h3><span class="sub">last 20 weeks</span></div>
            ${heatmapHTML()}
          </div>
        </div>
      </div>

      <section class="section">
        <div class="section-head"><h2>Tracks</h2><span class="desc">Kisi bhi track pe kabhi bhi switch karo — order sirf track ke andar matter karta hai.</span></div>
        <div class="card flush"><table class="track-table"><tbody>${SYL.tracks.map(track => {
          const st = trackStats(track);
          const nx = describeNext(track);
          return `<tr><td><a class="tt-name" href="#/track/${track.id}">${trackIcon(track)}${esc(track.short || track.title)}</a></td>
            <td class="tt-bar"><div class="bar thin"><i style="width:${st.pct}%"></i></div></td>
            <td class="tt-pct">${st.pct}%</td>
            <td class="tt-next">Next: <a href="${nx.href}">${esc(nx.text)}</a></td></tr>`;
        }).join('')}</tbody></table></div>
      </section>

      <section class="section">
        <div class="section-head"><h2>Roadmap</h2><span class="count">${totalWeeks} weeks · about 15 hours a week · started ${fmtDate(S.settings.startDate)}</span></div>
        <div class="timeline">${SYL.roadmap.map(p => {
          const cls = p.phase === ph.phase ? 'now' : p.weeks[1] < w ? 'past' : '';
          return `<div class="ph ${cls}" style="--w:${p.weeks[1] - p.weeks[0] + 1}"><div class="ph-name">${p.phase}. ${esc(p.name)}</div>
            <div class="ph-weeks">Weeks ${p.weeks[0]}–${p.weeks[1]}${cls === 'now' ? ' · now' : ''}</div><div class="ph-main">${esc(p.main.label)}</div></div>`;
        }).join('')}</div>
        <p class="small muted mt-8">DSA never stops — it continues in maintenance mode through every phase.</p>
      </section>`;
  }

  // ---------- Track page ----------
  function viewTrack(id) {
    const track = TRACKS[id];
    if (!track) return notFound();
    curRoute.trackId = id;
    setCrumbs([[track.title, `#/track/${id}`]]);
    const st = trackStats(track);
    const nx = describeNext(track);
    const real = realTopics(track);
    const readyCount = real.filter(t => t.ready).length;
    const extraLinks = [
      track.kind === 'theory' || track.id === 'sql' ? `<a class="btn sm" href="#/flashcards/${track.id}">Flashcards</a>` : '',
      track.id === 'sql' ? '<a class="btn sm" href="#/sql-playground">SQL playground</a>' : '',
      track.id === 'dsa' || track.id === 'hld' ? '<a class="btn sm" href="#/mock">Mock interview</a>' : '',
    ].join('');
    view().innerHTML = `
      <div class="page-head">
        <div class="head-row">
          <div><div class="eyebrow">Track</div><h1>${esc(track.title)}</h1><p class="lede">${esc(track.blurb || '')}</p></div>
          <a class="btn primary" href="${nx.href}">Continue ${icon('arrow', 'sm')}</a>
        </div>
        <div class="progress-line mt-16" style="max-width:640px"><div class="bar"><i style="width:${st.pct}%"></i></div><span class="lbl"><b>${st.pct}%</b> · ${esc(st.label)}</span></div>
        <div class="small muted mt-8">Next: <a href="${nx.href}">${esc(nx.text)}</a>${nx.sub ? ` <span class="faint">· ${esc(nx.sub)}</span>` : ''}</div>
        ${extraLinks ? `<div class="row wrap mt-16">${extraLinks}</div>` : ''}
      </div>
      <div class="card flush"><div class="topic-list">${track.topics.map(t => {
        const s = topicStats(t);
        if (t.type === 'recap') {
          const nums = t.covers.map(c => +c.split('-')[1]);
          return `<a class="topic-row checkpoint" href="#/topic/${t.id}"><span>${statusDot(t)}</span>
            <span><div class="tr-title">${esc(t.title.replace('Recap ', ''))}</div><div class="tr-sub">Mixed, unlabelled questions from topics ${nums[0]}–${nums[nums.length - 1]}</div></span>
            <span class="tr-prog"><span class="lbl">${s.done ? 'Done' : recapReady(t) ? 'Ready' : ''}</span></span><span class="chev">${icon('chevron', 'sm')}</span></a>`;
        }
        const qs = t.questions || [];
        const planned = !t.ready && !qs.length;
        let sub;
        if (qs.length) sub = `${plural(qs.length, 'question')}${s.core ? ` · ${s.core} core` : ''}${t.ready ? '' : ' · questions only for now'}`;
        else sub = t.ready ? 'Chapter' : 'Coming in a later build';
        const prog = s.isQ ? `<div class="bar thin"><i style="width:${s.pct}%"></i></div><span class="lbl">${s.done}/${s.total} solved</span>`
          : `<span class="lbl">${s.pct === 100 ? 'Complete' : planned ? '' : 'Not started'}</span>`;
        return `<a class="topic-row${planned ? ' planned' : ''}" href="#/topic/${t.id}">
          <span class="tr-num">${TYPE_LABEL[t.type] ? '' : pad(t.n)}</span>
          <span><div class="tr-title">${esc(t.title)}</div><div class="tr-sub">${sub}</div></span>
          <span class="tr-prog">${prog}</span><span class="chev">${icon('chevron', 'sm')}</span></a>`;
      }).join('')}</div></div>
      <p class="small muted mt-16">${readyCount} of ${real.length} topics have full content. The rest arrive in later builds${track.id === 'dsa' ? '; every DSA question is already listed so you can practise on LeetCode and track it here' : ''}.</p>`;
  }

  // ---------- Topic page ----------
  let spyHandler = null;
  function setupScrollSpy() {
    if (spyHandler) window.removeEventListener('scroll', spyHandler);
    const tabs = $$('.topic-tabs a[data-sec]');
    if (!tabs.length) { spyHandler = null; return; }
    const secs = tabs.map(a => document.getElementById(a.dataset.sec)).filter(Boolean);
    let ticking = false;
    spyHandler = () => {
      if (ticking) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        const line = ($('.topic-tabs')?.getBoundingClientRect().bottom || 120) + 56;
        let cur = secs[0];
        for (const s of secs) if (s.getBoundingClientRect().top <= line) cur = s;
        tabs.forEach(a => a.classList.toggle('on', a.dataset.sec === cur.id));
      });
    };
    window.addEventListener('scroll', spyHandler, { passive: true });
    spyHandler();
  }

  async function viewTopic(id, params) {
    const ent = TOPICS[id];
    if (!ent) return notFound();
    const { topic: t, track } = ent;
    curRoute.trackId = track.id;
    curRoute.topicId = id;
    curRoute.scrollNav = true;
    if (t.type === 'recap') return viewRecap(t, track);
    setCrumbs([[track.title, `#/track/${track.id}`], [t.title]]);
    const token = navToken;
    let parsed = null, loadErr = null;
    if (t.ready) {
      view().innerHTML = '<div class="empty">Loading…</div>';
      try { parsed = await loadTopic(t); } catch (e) { loadErr = e; }
      if (token !== navToken) return;
    }
    pageQ = {};
    qFilter = 'all';
    const qs = t.questions || [];
    const drills = qs.filter(q => q.kind === 'drill');
    const tuts = qs.filter(q => q.kind === 'tutorial');
    const rest = qs.filter(q => q.kind !== 'tutorial' && q.kind !== 'drill');
    const prev = prevTopic(t);
    const pending = pendingCount(prev);
    const ack = S.topics[t.id]?.ack;
    const isSql = track.id === 'sql';
    const isLc50 = t.id === 'sql-lc50';
    const nxt = nextTopic(t);
    const real = realTopics(track);
    const s = topicStats(t);

    // Header meta line
    const metaBits = [];
    if (qs.length) {
      metaBits.push(plural(qs.length, isSql && !isLc50 ? 'exercise' : 'question'));
      if (s.core) metaBits.push(`${s.core} core`);
      if (drills.length) metaBits.push(plural(drills.length, 'warm-up drill'));
      if (tuts.length) metaBits.push(`${tuts.length} with full walkthroughs`);
    }
    if (parsed && parsed.body) metaBits.push(`about ${Math.max(1, Math.round(parsed.body.split(/\s+/).length / 200))} min read`);
    if (parsed && parsed.cards.length) metaBits.push(plural(parsed.cards.length, 'flashcard'));

    let html = `<div class="page-head">
        <div class="eyebrow">${esc(track.title)}<span class="dot-sep"></span>${TYPE_LABEL[t.type] ? typeLabel(t, track) : t.n === 0 ? 'Start here' : `Topic ${t.n} of ${Math.max(...real.map(x => x.n || 0))}`}${!t.ready ? `<span class="badge outline">${qs.length ? 'Questions only' : 'Coming soon'}</span>` : ''}</div>
        <h1>${esc(parsed?.title || t.title)}</h1>
        ${metaBits.length ? `<p class="lede">${metaBits.join(' · ')}</p>` : ''}
        ${repoLineHTML(t, track, drills)}
        ${s.isQ ? `<div class="head-progress" data-topic-progress="${t.id}">${topicProgressHTML(t)}</div>` : ''}
      </div>`;

    if (prev && pending && !ack) {
      const qWord = (prev.questions || []).length ? `${pending} ${prev.questions[0].tier ? 'core ' : ''}question${pending > 1 ? 's' : ''} abhi baaki ${pending > 1 ? 'hain' : 'hai'}` : 'chapter abhi complete mark nahi hua';
      html += `<div id="softlock">${noticeHTML('warn', 'alert', `Previous topic not finished`, `<a href="#/topic/${prev.id}">${esc(prev.title)}</a> mein ${qWord}. Aage badh sakte ho — kuch lock nahi hai — par pehle wo khatam karna better rahega.`,
        `<a class="btn sm" href="#/topic/${prev.id}">Go to ${esc(prev.title.length > 28 ? 'previous topic' : prev.title)}</a><button class="btn sm ghost" data-action="softlock-ok" data-topic="${t.id}">Continue anyway</button>`)}</div>`;
    }
    if (loadErr) html += noticeHTML('warn', 'alert', 'Content failed to load', `${esc(loadErr.message)}. Agar file:// se khola hai toh <code>python3 -m http.server</code> se serve karo.`);
    if (!t.ready && qs.length) html += noticeHTML('info', 'info', 'Questions are ready, the lesson is not', 'Concept tutorial, walkthroughs aur hints agle build mein aayenge. Tab tak questions LeetCode par solve karo aur yahan track karo — revision queue bhi kaam karegi.');

    // Section tabs
    const tabs = [];
    const isRepo = t.type === 'repo' && t.ready && !loadErr;
    if (isRepo) tabs.push(['repo', 'Repo', '']);
    if (parsed && parsed.body) tabs.push(['learn', isRepo ? 'Task' : 'Concept', '']);
    if (drills.length) tabs.push(['drills', 'Warm-up', drills.length]);
    if (tuts.length) tabs.push(['tutorials', 'Tutorial questions', tuts.length]);
    if (rest.length) tabs.push(['practice', isSql && !isLc50 ? 'Exercises' : 'Practice', rest.length]);
    if (parsed && parsed.quizzes.length) tabs.push(['quiz', 'Quiz', parsed.quizzes.length]);
    if (parsed && parsed.cards.length) tabs.push(['cards', 'Flashcards', parsed.cards.length]);
    if (tabs.length > 1) html += `<nav class="topic-tabs" aria-label="Sections">${tabs.map(([sec, label, c]) => `<a href="#/topic/${t.id}?s=${sec}" data-sec="${sec}">${label}${c !== '' ? ` <span class="c">${c}</span>` : ''}</a>`).join('')}</nav>`;

    html += '<div id="warmup"></div>';

    if (isRepo) html += `<section id="repo" class="section mt-0"><div class="section-head"><h2>Repo</h2><span class="desc">Starter download karo, IntelliJ mein AI assistant ke saath kholo, aur neeche ke Parts karo. Solution tab tak mat kholo.</span></div><div class="card repo-card" id="repoBox"></div></section>`;
    if (parsed && parsed.body) html += `<section id="learn" class="section${isRepo ? '' : ' mt-0'}"><details class="toc" id="otp" hidden><summary>${icon('chevron', 'sm')} Contents</summary><ol></ol></details><article class="prose" id="concept"></article></section>`;
    if (!t.ready && !qs.length) {
      html += `<div class="card"><h3>This chapter arrives in a later build</h3>
        <p class="muted" style="margin:8px 0 0">Content roadmap order mein add ho raha hai, tumhari speed se thoda aage. Tab tak is track ke ready chapters padho, kisi aur track pe switch karo, ya <a href="#/revision">revision queue</a> clear karo.</p>
        ${nxt ? `<p class="small muted" style="margin:12px 0 0">Next in this track: <a href="#/topic/${nxt.id}">${esc(nxt.title)}</a></p>` : ''}</div>`;
    }
    if (drills.length) {
      const groups = [...new Set(drills.map(q => q.group || ''))];
      const list = qs2 => `<div class="q-list">${qs2.map(q => qRowHTML(q, { showNum: false })).join('')}</div>`;
      html += `<section class="section" id="drills"><div class="section-head"><h2>Warm-up drills</h2><span class="count">${drills.length}</span>
        <span class="desc">Chhote, seedhe sawaal: question yahin hai, solution bhi yahin. IntelliJ mein khud likho, run karo, output match karo, phir solution dekho.</span></div>
        ${groups.length > 1 ? groups.map((g, i) => `<h3 class="${i ? 'mt-24' : ''}" style="margin-bottom:10px">${esc(g)}</h3>${t.pkg ? `<div class="pkg-line sm">${pkgHTML(drillPkg(t, g))}</div>` : ''}${list(drills.filter(q => (q.group || '') === g))}`).join('')
          : (t.pkg ? `<div class="pkg-line sm">${pkgHTML(drillPkg(t))}</div>` : '') + list(drills)}</section>`;
    }
    if (tuts.length) {
      html += `<section class="section" id="tutorials"><div class="section-head"><h2>Tutorial questions</h2><span class="count">${tuts.length}</span>
        <span class="desc">Poori walkthrough ke saath: brute force, intuition, dry run, code, complexity. Pehle ye karo.</span></div>
        <div class="q-list">${tuts.map(q => qRowHTML(q)).join('')}</div></section>`;
    }
    if (rest.length) {
      const desc = isLc50 ? 'LeetCode par solve karo (MySQL default hai), yahan tick karo.'
        : isSql ? 'Query likho, run karo, aur expected output se check karo — sab browser mein.'
        : t.ready ? 'Pehle khud try karo. Hint aur approach tab kholo jab atak jao.' : 'LeetCode par solve karo aur yahan track karo.';
      html += `<section class="section" id="practice"><div class="section-head"><h2>${isSql && !isLc50 ? 'Exercises' : 'Practice'}</h2><span class="count">${rest.length}</span><span class="desc">${desc}</span></div>${filtersHTML(rest.some(q => q.tier === 'extra'))}`;
      if (isLc50) {
        const groups = [...new Set(rest.map(q => q.pattern))];
        html += groups.map((g, i) => `<h3 class="${i ? 'mt-24' : ''}" style="margin-bottom:10px">${esc(g)}</h3><div class="q-list" data-filterable>${rest.filter(q => q.pattern === g).map(q => qRowHTML(q)).join('')}</div>`).join('');
      } else html += `<div class="q-list" data-filterable>${rest.map(q => qRowHTML(q, { showNum: !isSql })).join('')}</div>`;
      html += '</section>';
    }
    if (parsed && parsed.quizzes.length) html += `<section class="section" id="quiz"><div class="section-head"><h2>Quiz</h2><span class="count">${parsed.quizzes.length}</span><span class="desc">Topic khatam? Check karo kitna yaad hai.</span></div><div class="card" id="quizBox"></div></section>`;
    if (parsed && parsed.cards.length) html += `<section class="section" id="cards"><div class="section-head"><h2>Flashcards</h2><span class="count">${parsed.cards.length}</span><span class="desc">Interview-style Q&amp;A. Answer bolke practise karo, phir reveal.</span></div><div class="card" id="deckBox"></div></section>`;
    if (t.ready && !qs.length) {
      const done = S.topics[t.id]?.done;
      html += `<div class="complete-bar"><div class="cb-text"><div class="cb-title">${done ? 'Chapter complete' : 'Finished this chapter?'}</div>
          <div class="cb-sub">${done ? `Marked on ${fmtDate(done)}` : 'Mark it complete once you have read it and gone through the flashcards.'}</div></div>
        ${done ? `<button class="btn ghost" data-action="chapter-done" data-topic="${t.id}">Undo</button>` : `<button class="btn primary" data-action="chapter-done" data-topic="${t.id}">${icon('check', 'sm')} Mark complete</button>`}
        ${nxt ? `<a class="btn" href="#/topic/${nxt.id}">Next chapter ${icon('arrow', 'sm')}</a>` : ''}</div>`;
    } else if (nxt) {
      html += `<div class="next-link"><a class="btn" href="#/topic/${nxt.id}">Next: ${esc(nxt.title)} ${icon('arrow', 'sm')}</a></div>`;
    }

    view().innerHTML = html;

    if (parsed && parsed.body) {
      const concept = $('#concept');
      renderMd(concept, parsed.body, parsed.callouts);
      const heads = headingIds(concept).filter(h => h.level === 2);
      if (heads.length >= 4) {
        const otp = $('#otp');
        otp.hidden = false;
        $('ol', otp).innerHTML = heads.map(h => `<li><a href="#/topic/${t.id}?s=${h.id}" data-sec="${h.id}">${esc(h.text)}</a></li>`).join('');
      }
    }
    for (const q of qs) {
      if (parsed?.drills[q.id]) pageQ[q.id] = { drill: parsed.drills[q.id] };
      else if (parsed?.tutorials[q.id]) pageQ[q.id] = { tutorial: parsed.tutorials[q.id] };
      else if (parsed?.sql[q.id]) pageQ[q.id] = { sql: parsed.sql[q.id] };
      else if (parsed?.practice[q.id]) pageQ[q.id] = { practice: parsed.practice[q.id] };
      else pageQ[q.id] = { noContentNote: !!parsed && isSql };
    }
    if (isRepo) renderRepo($('#repoBox'), t, token);
    if (parsed && parsed.quizzes.length) renderQuiz($('#quizBox'), parsed.quizzes, `self:${t.id}`);
    if (parsed && parsed.cards.length) renderDeck($('#deckBox'), parsed.cards);
    applyFilters();
    setupScrollSpy();

    // Warm-up quiz from the previous topic
    if (prev && (prev.ready || (prev.questions || []).length)) {
      warmupQuestions(prev).then(wq => {
        if (token !== navToken || !wq.length) return;
        const box = $('#warmup');
        const key = `warmup:${t.id}`;
        const taken = S.quiz[key];
        box.innerHTML = `<details class="warmup" ${taken ? '' : 'open'}>
          <summary>${icon('chevron', 'sm chev')}<div style="flex:1"><div class="w-title">Warm-up: ${wq.length} quick questions on ${esc(prev.title)}</div>
            <div class="w-sub">${taken ? `Done · best score ${taken.best}/${taken.total}` : 'Two minutes. Pichhla topic fresh karo, phir aage badho.'}</div></div>
            ${taken ? `<span class="badge success">${taken.best}/${taken.total}</span>` : ''}</summary>
          <div class="w-body" id="warmupQuiz"></div></details>`;
        renderQuiz($('#warmupQuiz'), wq, key, { stepper: true });
      });
    }

    // Deep links
    const qid = params.get('q');
    const sec = params.get('s');
    if (qid && QS[qid]) {
      const card = document.getElementById(`q-${qid}`);
      if (card) {
        if (card.hidden) { qFilter = 'all'; applyFilters(); }
        toggleCard(card, true);
        card.classList.add('flash');
        setTimeout(() => card.classList.remove('flash'), 2400);
        requestAnimationFrame(() => card.scrollIntoView({ block: 'start' }));
      }
    } else if (sec) {
      const el = document.getElementById(sec);
      if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }));
    }
  }

  // ---------- Recap ----------
  function genRecap(t) {
    const rand = rng(Date.now() ^ (Math.random() * 1e9));
    const pool = ids => ids.flatMap(id => (TOPICS[id].topic.questions || []).filter(q => q.lc));
    const focus = pool(t.focus);
    const older = pool(t.covers.filter(c => !t.focus.includes(c)));
    const pick = (list, n) => {
      const pr = list.filter(q => q.kind === 'practice');
      const base = pr.length >= n ? pr : list;
      const uns = shuffle(base.filter(q => !isSolved(q.id)), rand);
      const sol = shuffle(base.filter(q => isSolved(q.id)), rand);
      const nu = Math.min(uns.length, Math.ceil(n * 0.7));
      return [...uns.slice(0, nu), ...sol, ...uns.slice(nu)].slice(0, n);
    };
    const nOld = older.length ? Math.round(t.count * 0.4) : 0;
    return shuffle([...pick(focus, t.count - nOld), ...pick(older, nOld)], rand).map(q => q.id);
  }
  function viewRecap(t, track) {
    setCrumbs([[track.title, `#/track/${track.id}`], [t.title]]);
    const st = S.recap[t.id] || (S.recap[t.id] = {});
    if (!st.picks || !st.picks.every(id => QS[id])) { st.picks = genRecap(t); st.reveal = {}; save(); }
    pageQ = {};
    st.picks.forEach(id => { pageQ[id] = { recapReveal: !st.reveal?.[id] }; });
    const ready = recapReady(t);
    const nums = t.covers.map(c => +c.split('-')[1]);
    const solvedHere = st.picks.filter(isSolved).length;
    view().innerHTML = `
      <div class="page-head">
        <div class="head-row"><div>
          <div class="eyebrow">${esc(track.title)}<span class="dot-sep"></span>Checkpoint${st.done ? '<span class="badge success">Complete</span>' : ''}</div>
          <h1>${esc(t.title.replace('Recap ', ''))}</h1>
          <p class="lede">${t.count} mixed questions from topics ${nums[0]}–${nums[nums.length - 1]}, weighted towards topics ${t.focus.map(f => +f.split('-')[1]).join(', ')}. Topic and pattern labels are hidden — interview mein bhi koi nahi batata ki ye "sliding window" hai.</p>
        </div></div>
        <div class="progress-line mt-16" style="max-width:640px"><div class="bar"><i style="width:${Math.round(solvedHere * 100 / st.picks.length)}%"></i></div><span class="lbl"><b>${solvedHere}/${st.picks.length}</b> solved in this set</span></div>
      </div>
      ${ready ? '' : noticeHTML('warn', 'alert', 'Some focus topics are unfinished', 'Checkpoint abhi bhi kar sakte ho, par pehle un topics ke core questions khatam karna zyada useful rahega.')}
      <div class="card tight" style="margin-bottom:20px"><ol class="small" style="margin:0;padding-left:1.3em;color:var(--text-2)">
        <li>Question kholo aur 2–3 minute mein <b>pattern pehchano</b> — notes mein likh do.</li>
        <li>"Reveal pattern and topic" se apna guess check karo.</li>
        <li>LeetCode par solve karo aur rating do — question revision queue mein chala jayega.</li></ol></div>
      <div class="q-list">${st.picks.map(id => qRowHTML(QS[id].q)).join('')}</div>
      <div class="complete-bar">
        <div class="cb-text"><div class="cb-title">${st.done ? 'Checkpoint complete' : 'Done with this set?'}</div><div class="cb-sub">${st.done ? `Marked on ${fmtDate(st.done)}` : 'Mark it complete, or shuffle a fresh set to practise again.'}</div></div>
        <button class="btn ghost" data-action="recap-new" data-topic="${t.id}">New set</button>
        ${st.done ? `<button class="btn" data-action="recap-done" data-topic="${t.id}">Undo</button>` : `<button class="btn primary" data-action="recap-done" data-topic="${t.id}">${icon('check', 'sm')} Mark complete</button>`}
      </div>`;
  }

  // ---------- Revision ----------
  function viewRevision() {
    setCrumbs([['Revision', '#/revision']]);
    const due = dueList();
    const upcoming = Object.entries(S.rev).filter(([id, r]) => QS[id] && r.due > today()).sort((a, b) => a[1].due.localeCompare(b[1].due));
    const row = d => `<div class="list-row" style="padding:14px 18px" data-revrow="${esc(d.id)}">
        <div class="lr-main"><a class="lr-title" href="#/topic/${d.topic.id}?q=${encodeURIComponent(d.id)}">${esc(d.q.name)}</a>
          <div class="lr-meta">${esc(d.track.title)} · ${esc(d.topic.title)} · last rated ${RATING_LABEL[d.r.lastRating] || '-'} · every ${d.r.interval} days · ${d.r.due < today() ? `<b style="color:var(--warn)">${diffDays(d.r.due, today())} days overdue</b>` : 'due today'}</div></div>
        ${qUrl(d.q) ? `<a class="btn sm ghost" href="${qUrl(d.q)}" target="_blank" rel="noopener">Open ${icon('external', 'sm')}</a>` : ''}
        <div class="row" style="gap:6px"><button class="btn sm" data-action="rev" data-id="${esc(d.id)}" data-r="easy" title="Double the gap"><span class="diff E">Easy</span></button>
        <button class="btn sm" data-action="rev" data-id="${esc(d.id)}" data-r="struggled" title="Keep the same gap"><span class="diff M">Struggled</span></button>
        <button class="btn sm" data-action="rev" data-id="${esc(d.id)}" data-r="couldnt" title="Back to 3 days"><span class="diff H">Couldn't</span></button></div>
      </div>`;
    view().innerHTML = `
      <div class="page-head"><h1>Revision</h1>
        <p class="lede">Solve karte waqt di gayi rating se schedule banta hai: Easy 21 din, Struggled 7 din, Couldn't 3 din. Har review pe Easy gap double karta hai, Struggled same rakhta hai, Couldn't wapas 3 din kar deta hai.</p></div>
      <section class="section mt-0"><div class="section-head"><h2>Due today</h2><span class="count">${due.length}</span><span class="desc">Re-solve from scratch on LeetCode without looking at your old code, then rate honestly.</span></div>
        <div class="card flush">${due.map(row).join('') || '<div class="empty"><div class="e-title">Nothing due</div>Naye questions solve karo — unki revision yahan apne aap aayegi.</div>'}</div></section>
      <section class="section"><div class="section-head"><h2>Upcoming</h2><span class="count">${upcoming.length}</span></div>
        <div class="card flush">${upcoming.length ? `<table class="tbl"><thead><tr><th>Question</th><th>Track</th><th>Due</th><th>Gap</th><th>Reviews</th></tr></thead><tbody>
          ${upcoming.slice(0, 200).map(([id, r]) => { const e = QS[id]; return `<tr><td><a href="#/topic/${e.topic.id}?q=${encodeURIComponent(id)}">${esc(e.q.name)}</a></td><td class="muted">${esc(e.track.title)}</td><td class="nowrap">${fmtDate(r.due)} <span class="faint">· in ${diffDays(today(), r.due)}d</span></td><td class="num">${r.interval}d</td><td class="num">${r.n || 0}</td></tr>`; }).join('')}
          </tbody></table>` : '<div class="empty">No revisions scheduled yet.</div>'}</div></section>`;
  }

  // ---------- Mock ----------
  const SD_CHECKLIST = [
    ['Clarify functional requirements (3–5 core features, call out what is out of scope)', 4],
    ['Non-functional: scale, latency, availability vs consistency, read/write ratio', 3],
    ['Back-of-the-envelope: QPS, storage, bandwidth', 4],
    ['API design (endpoints or RPCs, request and response)', 4],
    ['Data model and database choice, with the reason', 5],
    ['High-level diagram: client → load balancer → services → DB / cache / queue', 8],
    ['Deep dive 1: the most critical component', 7],
    ['Deep dive 2: scaling and bottlenecks (sharding, caching, async)', 5],
    ['Failure handling, monitoring and edge cases', 3],
    ['Trade-offs and alternatives, said out loud', 2],
  ];
  const DSA_FLOW = [
    ['Restate the problem, ask about constraints', 2], ['Walk through 2–3 examples and edge cases', 3], ['Brute force and its complexity', 3],
    ['Optimal approach, dry run', 7], ['Write clean code', 20], ['Test with your cases, state complexity', 5],
  ];
  function pickMockQuestion(diff, pool) {
    let topics = realTopics(TRACKS.dsa);
    if (pool === 'started') {
      const started = topics.filter(t => (t.questions || []).some(q => S.q[q.id]));
      const lastIdx = started.length ? Math.max(...started.map(t => TOPICS[t.id].idx)) : TOPICS['dsa-02'].idx;
      topics = topics.filter(t => TOPICS[t.id].idx <= lastIdx);
    }
    let cands = topics.flatMap(t => t.questions || []).filter(q => q.lc && !S.q[q.id] && !S.rev[q.id]);
    if (diff !== 'any') cands = cands.filter(q => q.diff === diff);
    return cands.length ? cands[Math.floor(Math.random() * cands.length)] : null;
  }
  function viewMock() {
    setCrumbs([['Mock interview', '#/mock']]);
    const m = S.activeMock;
    if (m) {
      const isDsa = m.kind === 'dsa';
      const info = isDsa ? QS[m.id] : TOPICS[m.id];
      const title = isDsa ? info.q.name : info.topic.title.replace(/^Design:\s*/, '');
      const steps = isDsa ? DSA_FLOW : SD_CHECKLIST;
      view().innerHTML = `
        <div class="page-head"><div class="eyebrow">${isDsa ? 'DSA mock' : 'System design mock'}<span class="dot-sep"></span>started at ${new Date(m.start).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
          <h1>${esc(title)}</h1></div>
        <div class="grid main-side">
          <div class="card">
            <div class="card-head"><h3>${isDsa ? 'Interview flow' : 'Checklist'}</h3><span class="sub">suggested minutes</span></div>
            <ul class="steps">${steps.map(([txt, min], i) => isDsa
              ? `<li><span class="s-n">${i + 1}</span><span>${esc(txt)}</span><span class="s-min">${min} min</span></li>`
              : `<li><button class="check${m.checks?.[i] ? ' on' : ''}" data-action="mock-check" data-i="${i}" aria-label="Done">${icon('check')}</button><span>${esc(txt)}</span><span class="s-min">${min} min</span></li>`).join('')}</ul>
          </div>
          <div class="card" style="text-align:center">
            <div class="small muted">Time left</div>
            <div id="mockClock" class="big-timer mt-8">--:--</div>
            <div class="mt-16">${isDsa ? `<a class="btn primary" href="${qUrl(info.q)}" target="_blank" rel="noopener">Open on LeetCode ${icon('external', 'sm')}</a><div class="small muted mt-8">${DIFF[info.q.diff]} · pattern hidden</div>`
                                       : `<a class="btn" href="#/topic/${m.id}">Open design chapter</a>`}</div>
          </div>
        </div>
        <div class="card mt-16"><label class="field" for="mockNotes">Notes — approach, kahan atke, kya improve karna hai
          <textarea id="mockNotes" data-mocknotes rows="5">${esc(m.notes || '')}</textarea></label>
          <div class="row wrap mt-16">
            ${isDsa ? `<button class="btn primary" data-action="mock-finish" data-r="solved">Solved</button><button class="btn" data-action="mock-finish" data-r="partial">Partially solved</button><button class="btn" data-action="mock-finish" data-r="failed">Not solved</button>`
                    : `<span class="small muted">Rate yourself</span>${[1, 2, 3, 4, 5].map(n => `<button class="btn sm" data-action="mock-finish" data-r="${n}">${n} / 5</button>`).join('')}`}
            <span class="spacer"></span><button class="btn ghost danger" data-action="mock-abort">Abort</button>
          </div></div>`;
      return;
    }
    const designs = TRACKS.hld.topics.filter(t => t.type === 'design');
    const hist = S.mocks.slice().reverse();
    view().innerHTML = `
      <div class="page-head"><h1>Mock interview</h1><p class="lede">45 minutes, one question, no labels — the closest thing to the real round.</p></div>
      <div class="grid cols-2">
        <div class="card stack">
          <div><h3>DSA mock</h3><p class="small muted" style="margin:4px 0 0">A random question you have never touched.</p></div>
          <div class="row wrap">
            <label class="field">Difficulty<select id="mDiff"><option value="M">Medium</option><option value="H">Hard</option><option value="E">Easy</option><option value="any">Any</option></select></label>
            <label class="field">Pool<select id="mPool"><option value="started">Topics I have started</option><option value="all">All topics</option></select></label>
          </div>
          <div><button class="btn primary" data-action="mock-start-dsa">Start 45-minute DSA mock</button></div>
        </div>
        <div class="card stack">
          <div><h3>System design mock</h3><p class="small muted" style="margin:4px 0 0">One of ${designs.length} classic designs, with a time-boxed checklist.</p></div>
          <div class="row wrap"><label class="field" style="flex:1">Problem<select id="mDesign"><option value="">Random</option>${designs.map(d => `<option value="${d.id}">${esc(d.title.replace(/^Design:\s*/, ''))}</option>`).join('')}</select></label></div>
          <div><button class="btn primary" data-action="mock-start-sd">Start 45-minute design mock</button></div>
        </div>
      </div>
      <section class="section"><div class="section-head"><h2>History</h2><span class="count">${hist.length}</span></div>
        <div class="card flush">${hist.length ? `<table class="tbl"><thead><tr><th>Date</th><th>Type</th><th>Question</th><th>Result</th><th>Time</th><th>Notes</th></tr></thead><tbody>
          ${hist.map(h => { const name = h.kind === 'dsa' ? QS[h.id]?.q.name : TOPICS[h.id]?.topic.title.replace(/^Design:\s*/, ''); const res = h.kind === 'dsa' ? ({ solved: 'Solved', partial: 'Partial', failed: 'Not solved' }[h.result] || h.result) : `${h.result}/5`; return `<tr><td class="nowrap">${fmtDate(dateStr(new Date(h.start)))}</td><td>${h.kind === 'dsa' ? 'DSA' : 'Design'}</td><td>${esc(name || h.id)}</td><td>${esc(res)}</td><td class="num">${Math.round((h.end - h.start) / 60000)} min</td><td class="small muted">${esc((h.notes || '').slice(0, 120))}</td></tr>`; }).join('')}
          </tbody></table>` : '<div class="empty"><div class="e-title">No mocks yet</div>Phase 3 se har Sunday ek mock karna.</div>'}</div></section>`;
  }

  // ---------- Cheat sheets ----------
  function viewCheatsheets() {
    setCrumbs([['Cheat sheets', '#/cheatsheets']]);
    view().innerHTML = `<div class="page-head"><h1>Cheat sheets</h1><p class="lede">One printable page per area, for a ten-minute revision before an interview.</p></div>
      <div class="sheet-grid">${SYL.cheatsheets.map(c => `<a class="sheet-card" href="#/cheatsheet/${c.id}">${icon('file', 'lg')}<span><div class="sc-title">${esc(c.title)}</div><div class="sc-sub">Open, then print or save as PDF</div></span></a>`).join('')}</div>`;
  }
  async function viewCheatsheet(id) {
    const c = SYL.cheatsheets.find(x => x.id === id);
    if (!c) return notFound();
    setCrumbs([['Cheat sheets', '#/cheatsheets'], [c.title]]);
    const token = navToken;
    view().innerHTML = '<div class="empty">Loading…</div>';
    let text;
    try { text = await fetchText(c.file); } catch (e) {
      if (token === navToken) view().innerHTML = `<div class="card"><h3>${esc(c.title)}</h3><p class="muted">This cheat sheet is not available (${esc(e.message)}).</p></div>`;
      return;
    }
    if (token !== navToken) return;
    const p = parseTopic(text, `sheet-${id}`);
    view().innerHTML = `<div class="page-head"><div class="head-row"><div><div class="eyebrow">Cheat sheet</div><h1>${esc(p.title || c.title)}</h1></div>
        <button class="btn no-print" data-action="print">${icon('printer', 'sm')} Print or PDF</button></div></div>
      <div class="cheatsheet"><article class="prose" id="sheet"></article></div>`;
    renderMd($('#sheet'), p.body, p.callouts);
    headingIds($('#sheet'));
  }

  // ---------- SQL playground ----------
  function viewPlayground() {
    setCrumbs([['SQL playground', '#/sql-playground']]);
    view().innerHTML = `<div class="page-head"><h1>SQL playground</h1><p class="lede">SQLite running in your browser with four sample databases. Kuch bhi query karo — har run fresh database pe hota hai, kuch tootega nahi.</p></div><div id="pg"></div>`;
    if (window.SQLPG) window.SQLPG.mountPlayground($('#pg'));
    $('#view').classList.add('wide');
  }

  // ---------- Flashcards (whole track) ----------
  async function viewFlashcards(trackId) {
    const track = TRACKS[trackId];
    if (!track) return notFound();
    curRoute.trackId = trackId;
    setCrumbs([[track.title, `#/track/${trackId}`], ['Flashcards']]);
    const token = navToken;
    view().innerHTML = '<div class="empty">Loading flashcards…</div>';
    const ready = track.topics.filter(t => t.ready);
    const parsed = await Promise.all(ready.map(t => loadTopic(t).catch(() => null)));
    if (token !== navToken) return;
    const cards = parsed.flatMap(p => p ? p.cards : []);
    view().innerHTML = `<div class="page-head"><div class="eyebrow">${esc(track.title)}</div><h1>Flashcards</h1><p class="lede">${plural(cards.length, 'card')} from ${plural(ready.length, 'ready chapter')}, shuffled.</p></div><div class="card" id="deckBox"></div>`;
    renderDeck($('#deckBox'), cards, { source: true });
  }

  // ---------- Settings ----------
  function viewSettings() {
    setCrumbs([['Settings', '#/settings']]);
    const bytes = (localStorage.getItem(KEY) || '').length;
    const ph = currentPhase();
    view().innerHTML = `
      <div class="page-head"><h1>Settings</h1><p class="lede">Everything lives in this browser's local storage — no account, no server.</p></div>
      <div class="grid cols-2" style="align-items:start">
        <div class="card stack"><div><h3>Roadmap start date</h3><p class="small muted" style="margin:4px 0 0">The dashboard's week number and today's plan are based on this.</p></div>
          <div class="row"><input type="date" id="startDate" value="${esc(S.settings.startDate)}" aria-label="Start date"><button class="btn" data-action="save-start">Save</button></div>
          <div class="small muted">Now: week ${weekNo()}, phase ${ph.phase} (${esc(ph.name)})</div></div>
        <div class="card stack"><div><h3>Appearance</h3><p class="small muted" style="margin:4px 0 0">Text size scales the whole kit, sidebar included. System theme follows your OS. The <b>Aa</b> button in the top bar has the same controls.</p></div>
          <div class="display-settings" id="displaySettings">${displayHTML(true)}</div></div>
        <div class="card stack"><div><h3>Backup</h3><p class="small muted" style="margin:4px 0 0">Export once a week. Clearing browser data deletes progress; an export lets you restore it here or on another device.</p></div>
          <div class="row wrap"><button class="btn primary" data-action="export">${icon('download', 'sm')} Export JSON</button>
            <label class="btn">${icon('upload', 'sm')} Import JSON<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>
          <div class="xs faint">${(bytes / 1024).toFixed(1)} KB stored · ${Object.keys(S.q).length} question entries · ${Object.keys(S.rev).length} in revision</div></div>
        <div class="card stack"><div><h3>Reset</h3><p class="small muted" style="margin:4px 0 0">Deletes all progress, notes and the revision queue. Export first.</p></div>
          <div><button class="btn danger" data-action="reset">Reset all progress</button></div></div>
      </div>
      <div class="card mt-16"><h3>Keyboard shortcuts</h3>
        <p class="small muted" style="margin:8px 0 0"><kbd>Ctrl</kbd> / <kbd>⌘</kbd> <kbd>K</kbd> search · <kbd>/</kbd> search · <kbd>Esc</kbd> close · in the SQL editor <kbd>Ctrl</kbd> <kbd>Enter</kbd> runs and <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Enter</kbd> checks</p></div>`;
    $('#importFile').addEventListener('change', importFile);
  }

  function exportState() {
    const blob = new Blob([JSON.stringify({ app: 'maang-prep-kit', exportedAt: new Date().toISOString(), state: S }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `maang-prep-progress-${today()}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('Backup downloaded');
  }
  async function importFile(e) {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const st = data.state || data;
      if (!st || st.v !== 1 || typeof st.q !== 'object') throw new Error('This does not look like a backup from this app');
      const n = Object.values(st.q).filter(x => x.s === 'solved').length;
      const ok = await confirmBox('Import this backup?', `It contains <b>${n}</b> solved questions. Importing <b>replaces</b> the progress currently in this browser.`, 'Replace and import', true);
      if (!ok) return;
      const base = freshState();
      S = Object.assign(base, st, { settings: Object.assign(base.settings, st.settings || {}) });
      localStorage.setItem(KEY, JSON.stringify(S));
      applyTheme(); applyFontScale(); applyLayout();
      toast('Backup imported');
      route();
    } catch (err) { toast('Import failed: ' + err.message, 4000); }
    finally { e.target.value = ''; }
  }

  function notFound() {
    setCrumbs([['Not found']]);
    view().innerHTML = '<div class="card empty"><div class="e-title">Page not found</div><a href="#/">Back to the dashboard</a></div>';
  }

  /* =========================================================================
   * Search (Ctrl+K)
   * ========================================================================= */
  let searchIndex = null;
  let sectionIndexP = null;
  function buildIndex() {
    const idx = [];
    [['Dashboard', '#/', 'home'], ['Revision', '#/revision', 'repeat'], ['Mock interview', '#/mock', 'timer'], ['SQL playground', '#/sql-playground', 'terminal'], ['Cheat sheets', '#/cheatsheets', 'file'], ['Settings, export and import', '#/settings', 'settings']]
      .forEach(([t, h, i]) => idx.push({ g: 'Pages', title: t, href: h, icon: i, hay: t.toLowerCase() }));
    for (const track of SYL.tracks) {
      idx.push({ g: 'Tracks', title: track.title, href: `#/track/${track.id}`, icon: track.icon, sub: track.blurb || '', hay: track.title.toLowerCase() });
      for (const t of track.topics) {
        idx.push({ g: 'Topics', title: t.title, href: `#/topic/${t.id}`, icon: 'book', sub: `${track.title}${t.ready ? '' : ' · coming soon'}`, hay: `${t.title} ${track.title}`.toLowerCase() });
        for (const q of t.questions || []) {
          idx.push({ g: 'Questions', title: q.name, href: `#/topic/${t.id}?q=${encodeURIComponent(q.id)}`, icon: isSolved(q.id) ? 'check' : 'circle',
            sub: `${track.title} · ${t.title}${q.diff ? ` · ${DIFF[q.diff]}` : ''}`,
            hay: `${q.name} ${q.cls || ''} ${q.pattern || ''} ${q.group || ''} ${q.kind === 'drill' ? 'drill warm-up' : ''} ${t.title} ${q.num || ''} ${q.lc || ''}`.toLowerCase(), num: q.num });
        }
      }
    }
    SYL.cheatsheets.forEach(c => idx.push({ g: 'Cheat sheets', title: c.title, href: `#/cheatsheet/${c.id}`, icon: 'file', hay: `${c.title} cheat sheet`.toLowerCase() }));
    return idx;
  }
  function loadSectionIndex() {
    if (!sectionIndexP) {
      const ready = SYL.tracks.flatMap(tr => tr.topics.filter(t => t.ready).map(t => ({ t, tr })));
      sectionIndexP = Promise.all(ready.map(async ({ t, tr }) => {
        try {
          const p = await loadTopic(t);
          const out = [];
          const re = /^(#{2,3})\s+(.+)$/gm;
          let m;
          const fenceFree = p.body.replace(/```[\s\S]*?```/g, '').replace(/~~~[\s\S]*?~~~/g, '');
          while ((m = re.exec(fenceFree))) {
            const text = m[2].replace(/[*_`]/g, '').trim();
            out.push({ g: 'Sections', title: text, href: `#/topic/${t.id}?s=${slugify(text)}`, icon: 'hash', sub: `${tr.title} · ${t.title}`, hay: `${text} ${t.title}`.toLowerCase() });
          }
          p.cards.forEach(c => out.push({ g: 'Flashcards', title: c.q.replace(/[*_`]/g, ''), href: `#/topic/${t.id}?s=cards`, icon: 'layers', sub: `${tr.title} · ${t.title}`, hay: c.q.toLowerCase() }));
          return out;
        } catch (e) { return []; }
      })).then(r => r.flat());
    }
    return sectionIndexP;
  }
  function searchScore(item, q, toks) {
    const t = item.title.toLowerCase();
    if (!toks.every(tok => item.hay.includes(tok))) return 0;
    let s = 1;
    if (t === q) s += 100;
    else if (t.startsWith(q)) s += 60;
    else if (t.includes(q)) s += 30;
    if (toks.every(tok => new RegExp(`(^|[^a-z0-9])${tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(t))) s += 15;
    if (item.num && String(item.num) === q) s += 120;
    s += { Pages: 6, Tracks: 8, Topics: 7, Questions: 4, 'Cheat sheets': 5, Sections: 2, Flashcards: 1 }[item.g] || 0;
    return s - t.length / 200;
  }
  function openSearch() {
    if (!SYL) return;
    searchIndex = buildIndex();
    let extra = [];
    const m = modal({
      cls: 'search-modal',
      body: `<div class="search-input">${icon('search', 'lg')}<input id="sq" type="search" placeholder="Search questions, topics and concepts" autocomplete="off" aria-label="Search"><kbd>Esc</kbd></div>
        <div class="search-results" id="sres"></div>
        <div class="sr-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> to move</span><span><kbd>Enter</kbd> to open</span><span>Try "sliding window", "#146" or "isolation"</span></div>`,
    });
    const body = $('.modal-body', m);
    body.style.padding = '0';
    const input = $('#sq', m);
    const res = $('#sres', m);
    let sel = 0, results = [];
    const doSearch = () => {
      const q = input.value.trim().toLowerCase().replace(/^#(?=\d)/, '');
      if (!q) {
        const due = dueList().slice(0, 5).map(d => ({ g: 'Due for revision', title: d.q.name, href: `#/topic/${d.topic.id}?q=${encodeURIComponent(d.id)}`, icon: 'repeat', sub: d.topic.title }));
        results = [...due, ...searchIndex.filter(i => i.g === 'Pages' || i.g === 'Tracks')];
      } else {
        const toks = q.split(/\s+/).filter(Boolean);
        const scored = [...searchIndex, ...extra].map(i => [searchScore(i, q, toks), i]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).slice(0, 40);
        const best = {};
        scored.forEach(([s, i]) => { if (!(i.g in best)) best[i.g] = s; });
        results = scored.sort((a, b) => (best[b[1].g] - best[a[1].g]) || (b[0] - a[0])).map(([, i]) => i);
      }
      sel = 0;
      let lastG = null;
      res.innerHTML = results.map((r, i) => {
        const head = r.g !== lastG ? `<div class="sr-group">${esc(r.g)}</div>` : '';
        lastG = r.g;
        return `${head}<a class="sr-item${i === 0 ? ' sel' : ''}" href="${r.href}" data-i="${i}">${icon(r.icon || 'circle')}<span class="sr-main"><div class="sr-title">${esc(r.title)}</div>${r.sub ? `<div class="sr-sub">${esc(r.sub)}</div>` : ''}</span></a>`;
      }).join('') || '<div class="empty">No results. Try different words.</div>';
    };
    loadSectionIndex().then(r => { extra = r; if (modalEl === m) doSearch(); });
    const move = d => {
      const items = $$('.sr-item', res);
      if (!items.length) return;
      items[sel]?.classList.remove('sel');
      sel = (sel + d + items.length) % items.length;
      items[sel].classList.add('sel');
      items[sel].scrollIntoView({ block: 'nearest' });
    };
    input.addEventListener('input', doSearch);
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); const r = results[sel]; if (r) { closeModal(); location.hash = r.href.slice(1); } }
    });
    res.addEventListener('click', e => { if (e.target.closest('.sr-item')) closeModal(); });
    doSearch();
    input.focus();
  }

  /* =========================================================================
   * Theme
   * ========================================================================= */
  function applyTheme() {
    let t = S.settings.theme;
    if (!t || t === 'system') t = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    document.documentElement.dataset.theme = t;
    const light = $('#hljs-light'), dark = $('#hljs-dark');
    if (light) light.disabled = t === 'dark';
    if (dark) dark.disabled = t !== 'dark';
    const btn = $('#themeBtn');
    if (btn) { btn.innerHTML = icon(t === 'dark' ? 'sun' : 'moon', 'lg'); btn.title = t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'; }
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (S.settings.theme === 'system') applyTheme(); });

  /* =========================================================================
   * Text size and the folded sidebar
   * Every font size in app.css is in rem, and <html> sets font-size: calc(100% * --font-scale), so one variable
   * scales the whole kit. index.html applies both settings before first paint too.
   * ========================================================================= */
  const FONT_STEPS = [0.875, 0.9375, 1, 1.0625, 1.125, 1.1875, 1.25, 1.375];
  const fontPct = v => Math.round(v * 100) + '%';
  function fontIndex() {
    const v = S.settings.fontScale || 1;
    let best = 0;
    FONT_STEPS.forEach((x, i) => { if (Math.abs(x - v) < Math.abs(FONT_STEPS[best] - v)) best = i; });
    return best;
  }
  function applyFontScale() {
    const v = S.settings.fontScale || 1;
    if (v === 1) document.documentElement.style.removeProperty('--font-scale');
    else document.documentElement.style.setProperty('--font-scale', v);
  }
  function setFontScale(i) {
    const idx = Math.max(0, Math.min(FONT_STEPS.length - 1, i));
    const v = FONT_STEPS[idx];
    if (v === 1) delete S.settings.fontScale; else S.settings.fontScale = v;
    save(); applyFontScale(); refreshDisplayControls();
  }
  function applyLayout() {
    const folded = !!S.settings.navFolded;
    document.documentElement.classList.toggle('nav-folded', folded);
    const b = $('#foldBtn');
    if (b) {
      const label = folded ? 'Expand sidebar' : 'Collapse sidebar';
      b.innerHTML = `${icon('fold')}<span class="label">${label}</span>`;
      b.title = label; b.setAttribute('aria-label', label);
    }
  }
  // The text size and theme controls, shared by the top bar's "Aa" popover and the Settings page.
  function displayHTML(withSidebar) {
    const i = fontIndex();
    const theme = S.settings.theme || 'system';
    return `<div class="dp-sec">
        <div class="dp-label">Text size <b>${fontPct(FONT_STEPS[i])}</b></div>
        <div class="font-ctl">
          <button class="fc-step dn" data-action="font-step" data-v="-1" aria-label="Smaller text" title="Smaller text" ${i === 0 ? 'disabled' : ''}>A</button>
          <div class="fc-track" role="group" aria-label="Text size">${FONT_STEPS.map((v, k) =>
            `<button class="fc-dot${k === i ? ' on' : ''}" data-action="font-set" data-v="${k}" title="${fontPct(v)}" aria-label="Text size ${fontPct(v)}" aria-pressed="${k === i}"><i></i></button>`).join('')}</div>
          <button class="fc-step up" data-action="font-step" data-v="1" aria-label="Larger text" title="Larger text" ${i === FONT_STEPS.length - 1 ? 'disabled' : ''}>A</button>
        </div>
        <div class="font-preview">Sliding window: contiguous subarray dikhe toh do pointers lo.</div>
        ${FONT_STEPS[i] !== 1 ? `<button class="btn ghost xs dp-reset" data-action="font-set" data-v="${FONT_STEPS.indexOf(1)}">Reset to 100%</button>` : ''}
      </div>
      <div class="dp-sec">
        <div class="dp-label">Theme</div>
        <div class="seg">${['system', 'light', 'dark'].map(v => `<button class="${theme === v ? 'on' : ''}" data-action="set-theme" data-v="${v}">${v[0].toUpperCase() + v.slice(1)}</button>`).join('')}</div>
      </div>
      ${withSidebar ? `<div class="dp-sec">
        <div class="dp-label">Sidebar</div>
        <div class="seg">${[[false, 'Full'], [true, 'Icons only']].map(([v, l]) => `<button class="${!!S.settings.navFolded === v ? 'on' : ''}" ${!!S.settings.navFolded === v ? '' : 'data-action="nav-fold"'}>${l}</button>`).join('')}</div>
      </div>` : ''}`;
  }
  function openDisplay(anchor) {
    popover(anchor, displayHTML(false), () => {});
    popEl.classList.add('display-pop');
    popEl.setAttribute('aria-label', 'Text size and theme');
    anchor.classList.add('on');
  }
  function refreshDisplayControls() {
    if (popEl && popEl.classList.contains('display-pop')) popEl.innerHTML = displayHTML(false);
    const box = $('#displaySettings');
    if (box) box.innerHTML = displayHTML(true);
  }

  /* =========================================================================
   * Router
   * ========================================================================= */
  function route() {
    if (!SYL) return;
    navToken++;
    closePopover();
    closeModal();
    if (spyHandler) { window.removeEventListener('scroll', spyHandler); spyHandler = null; }
    document.body.classList.remove('nav-open');
    $('#view').classList.remove('wide');
    const hash = location.hash.replace(/^#/, '') || '/';
    const [path, qs] = hash.split('?');
    const params = new URLSearchParams(qs || '');
    const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
    curRoute = { name: parts[0] || 'dashboard', parts };
    const keepScroll = params.get('q') || params.get('s');
    switch (parts[0]) {
      case undefined: case 'dashboard': curRoute.name = 'dashboard'; viewDashboard(); break;
      case 'track': viewTrack(parts[1]); break;
      case 'topic': viewTopic(parts[1], params); break;
      case 'revision': viewRevision(); break;
      case 'mock': viewMock(); break;
      case 'cheatsheets': viewCheatsheets(); break;
      case 'cheatsheet': viewCheatsheet(parts[1]); break;
      case 'sql-playground': curRoute.name = 'playground'; viewPlayground(); break;
      case 'flashcards': viewFlashcards(parts[1]); break;
      case 'settings': viewSettings(); break;
      default: notFound();
    }
    renderNav();
    if (!keepScroll) window.scrollTo(0, 0);
  }

  /* =========================================================================
   * Global event delegation
   * ========================================================================= */
  document.addEventListener('click', async e => {
    if (popEl && !popEl.contains(e.target) && !e.target.closest('[data-action="solve"],[data-action="display"]')) closePopover();
    if (e.target.closest('[data-stop]')) return; // links inside question rows
    const secLink = e.target.closest('a[data-sec]');
    if (secLink) {
      const el = document.getElementById(secLink.dataset.sec);
      if (el) {
        e.preventDefault();
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        history.replaceState(null, '', secLink.getAttribute('href'));
      }
      return;
    }
    const el = e.target.closest('[data-action],[data-filter]');
    if (!el) return;
    if (el.dataset.filter) { qFilter = el.dataset.filter; applyFilters(); return; }
    const a = el.dataset.action;
    const id = el.dataset.id;
    switch (a) {
      case 'expand': {
        if (e.target.closest('button, a, input, textarea')) return;
        toggleCard(el.closest('.q'));
        break;
      }
      case 'solve': {
        e.stopPropagation();
        askSolve(el, id, () => refreshQ(id));
        break;
      }
      case 'timer': {
        const st = S.q[id];
        if (st && st.timer) {
          stopTimer(id);
          $$(`[data-mins="${CSS.escape(id)}"]`).forEach(inp => { inp.value = S.q[id].mins; });
          toast(`${S.q[id].mins} min recorded`);
        } else { startTimer(id); bump(); }
        $$(`[data-timer-for="${CSS.escape(id)}"]`).forEach(b => { b.textContent = timerLabel(id); });
        break;
      }
      case 'copy-text':
      case 'copy-app':
      case 'copy-stub': {
        const at = a === 'copy-app' ? TOPICS[el.dataset.topic]?.topic : null, h = a === 'copy-stub' ? qHome(QS[id].q) : null;
        const text = h ? h.stub() : at ? javaStubText(at.pkg, at.app, at.title) : el.dataset.text;
        try { await navigator.clipboard.writeText(text); toast(h ? `Copied ${h.name} stub` : at ? `Copied ${at.app}.java stub` : `Copied ${text}`); }
        catch (err) { toast('Could not copy'); }
        break;
      }
      case 'copy-code': {
        const code = el.parentElement.querySelector('code');
        try { await navigator.clipboard.writeText(code.textContent); el.textContent = 'Copied'; setTimeout(() => { el.textContent = 'Copy'; }, 1200); }
        catch (err) { toast('Could not copy'); }
        break;
      }
      case 'rev': {
        review(id, el.dataset.r);
        toast(`Next review on ${fmtDate(S.rev[id].due)} (${S.rev[id].interval} days)`);
        const row = el.closest('[data-revrow]');
        if (row) { row.style.opacity = '.4'; setTimeout(() => viewRevision(), 300); }
        renderNav();
        break;
      }
      case 'reveal': {
        const rc = S.recap[curRoute.parts[1]];
        if (rc) { (rc.reveal = rc.reveal || {})[id] = true; save(); }
        const box = el.closest('[data-reveal-box]');
        const { q, topic } = QS[id];
        if (box) box.outerHTML = `<div class="q-pattern">Pattern: <b>${esc(q.pattern || '-')}</b> · Topic: <a href="#/topic/${topic.id}">${esc(topic.title)}</a></div>${qFileHTML(q)}`;
        break;
      }
      case 'recap-new': {
        const t = TOPICS[el.dataset.topic].topic;
        S.recap[t.id] = { ...(S.recap[t.id] || {}), picks: genRecap(t), reveal: {} };
        save(); route();
        break;
      }
      case 'recap-done': {
        const r = S.recap[el.dataset.topic] || (S.recap[el.dataset.topic] = {});
        if (r.done) delete r.done; else { r.done = today(); bump(); toast('Checkpoint complete'); }
        save(); route();
        break;
      }
      case 'chapter-done': {
        const tid = el.dataset.topic;
        const st = S.topics[tid] || (S.topics[tid] = {});
        if (st.done) delete st.done; else { st.done = today(); bump(); toast('Chapter marked complete'); }
        save(); route();
        break;
      }
      case 'softlock-ok': {
        (S.topics[el.dataset.topic] = S.topics[el.dataset.topic] || {}).ack = true;
        save();
        $('#softlock')?.remove();
        break;
      }
      case 'plan-check': {
        const plan = planToday();
        const it = plan.items.find(x => x.key === el.dataset.key);
        if (!it) break;
        if (it.kind === 'q' || it.kind === 'topic' || it.kind === 'recap') { location.hash = it.href.slice(1); break; }
        plan.checked[it.key] = !plan.checked[it.key];
        if (plan.checked[it.key]) bump();
        save(); viewDashboard();
        break;
      }
      case 'plan-regen': { const old = S.plan[today()]; S.plan[today()] = { v: 2, items: buildPlan(), checked: old?.checked || {} }; save(); viewDashboard(); toast("Today's plan refreshed"); break; }
      case 'mock-start-dsa': {
        const q = pickMockQuestion($('#mDiff').value, $('#mPool').value);
        if (!q) { toast('No unseen question matches this filter — widen it.'); break; }
        S.activeMock = { kind: 'dsa', id: q.id, start: Date.now(), dur: 45 * 60, notes: '' };
        save(); viewMock();
        break;
      }
      case 'mock-start-sd': {
        const designs = TRACKS.hld.topics.filter(t => t.type === 'design');
        const chosen = $('#mDesign').value;
        const undone = designs.filter(d => !S.topics[d.id]?.done && !S.mocks.some(x => x.id === d.id));
        const pool = undone.length ? undone : designs;
        const d = chosen ? TOPICS[chosen].topic : pool[Math.floor(Math.random() * pool.length)];
        S.activeMock = { kind: 'sd', id: d.id, start: Date.now(), dur: 45 * 60, notes: '', checks: {} };
        save(); viewMock();
        break;
      }
      case 'mock-check': {
        const m = S.activeMock;
        if (!m) break;
        m.checks = m.checks || {};
        m.checks[el.dataset.i] = !m.checks[el.dataset.i];
        el.classList.toggle('on', !!m.checks[el.dataset.i]);
        save();
        break;
      }
      case 'mock-finish': {
        const m = S.activeMock;
        if (!m) break;
        m.notes = $('#mockNotes')?.value || m.notes;
        const result = el.dataset.r;
        S.mocks.push({ kind: m.kind, id: m.id, start: m.start, end: Date.now(), result, notes: m.notes, checks: m.checks });
        S.activeMock = null;
        bump();
        if (m.kind === 'dsa') {
          const e2 = qState(m.id);
          if (m.notes) e2.notes = [e2.notes, `[Mock ${today()}] ${m.notes}`].filter(Boolean).join('\n');
          e2.mins = Math.round((Date.now() - m.start) / 60000);
          if (result === 'solved') markSolved(m.id, 'struggled');
          else if (result === 'partial') markSolved(m.id, 'couldnt');
        }
        save(); toast('Mock saved'); viewMock();
        break;
      }
      case 'mock-abort': {
        if (await confirmBox('Abort this mock?', 'It will not be saved to your history.', 'Abort', true)) { S.activeMock = null; save(); viewMock(); }
        break;
      }
      case 'export': exportState(); break;
      case 'reset': {
        if (await confirmBox('Delete all progress?', 'Solved questions, notes, the revision queue and your streak will be deleted. This cannot be undone.', 'Delete everything', true)) {
          const { theme, fontScale, navFolded, navOpen: open, navGroupsClosed: closed } = S.settings;
          S = freshState();
          Object.assign(S.settings, { theme, fontScale, navFolded, navOpen: open, navGroupsClosed: closed });
          localStorage.setItem(KEY, JSON.stringify(S));
          toast('All progress deleted'); route();
        }
        break;
      }
      case 'save-start': {
        const v = $('#startDate').value;
        if (v) { S.settings.startDate = v; delete S.plan[today()]; save(); toast('Start date saved'); viewSettings(); }
        break;
      }
      case 'set-theme': { S.settings.theme = el.dataset.v; save(); applyTheme(); refreshDisplayControls(); break; }
      case 'display': {
        if (popEl && popEl.classList.contains('display-pop')) closePopover();
        else openDisplay(el);
        break;
      }
      case 'font-step': setFontScale(fontIndex() + Number(el.dataset.v)); break;
      case 'font-set': setFontScale(Number(el.dataset.v)); break;
      case 'nav-toggle': {
        navOpen()[el.dataset.id] = !trackOpen(el.dataset.id);
        save(); renderNav();
        break;
      }
      case 'nav-group': {
        const g = navGroupsClosed();
        if (g[el.dataset.key]) delete g[el.dataset.key]; else g[el.dataset.key] = true;
        save(); renderNav();
        break;
      }
      case 'nav-fold': { S.settings.navFolded = !S.settings.navFolded; save(); applyLayout(); refreshDisplayControls(); break; }
      case 'print': window.print(); break;
      default: break;
    }
  });

  // Autosave notes / minutes / mock notes
  const saveNotes = debounce((id, v) => { qState(id).notes = v; cleanQ(id); save(); }, 400);
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.notes) saveNotes(t.dataset.notes, t.value);
    else if (t.dataset.mins) {
      const v = t.value === '' ? undefined : Math.max(0, parseInt(t.value, 10) || 0);
      qState(t.dataset.mins).mins = v; cleanQ(t.dataset.mins); save();
    } else if (t.hasAttribute('data-mocknotes') && S.activeMock) { S.activeMock.notes = t.value; save(); }
  });

  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (modalEl) closeModal(); else openSearch(); }
    else if (e.key === 'Escape') { closePopover(); closeModal(); document.body.classList.remove('nav-open'); }
    else if (e.key === '/' && !modalEl && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) { e.preventDefault(); openSearch(); }
  });

  /* =========================================================================
   * Init
   * ========================================================================= */
  async function init() {
    applyTheme();
    applyFontScale();
    applyLayout();
    $('#foldBtn').dataset.action = 'nav-fold';
    $('#menuBtn').innerHTML = icon('menu', 'lg');
    $('#searchBtn').insertAdjacentHTML('afterbegin', icon('search'));
    $('#themeBtn').addEventListener('click', () => {
      S.settings.theme = isDark() ? 'light' : 'dark';
      save(); applyTheme(); refreshDisplayControls();
    });
    $('#searchBtn').addEventListener('click', openSearch);
    $('#menuBtn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
    $('#scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));
    $('#timerChip').addEventListener('click', () => { location.hash = '/mock'; });
    window.addEventListener('hashchange', route);
    window.addEventListener('storage', e => { if (e.key === KEY) { S = loadState(); applyTheme(); applyFontScale(); applyLayout(); route(); } });
    try {
      await loadSyllabus();
    } catch (e) {
      view().innerHTML = `<div class="card"><h3>Could not load the syllabus</h3><p>${esc(e.message)}</p>
        <p class="muted">The site uses <code>fetch</code>, so it does not work from file://. Run <code>python3 -m http.server 8000</code> in the repo folder and open <a href="http://localhost:8000">localhost:8000</a>, or deploy to GitHub Pages.</p></div>`;
      return;
    }
    if (!localStorage.getItem(KEY)) save();
    route();
    updateTimerChip();
  }
  init();
})();
