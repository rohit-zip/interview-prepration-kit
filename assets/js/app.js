/* FAANG Prep Kit — app shell.
 * Router, sidebar, dashboard, topic pages, tracker, revision queue (spaced repetition), recaps,
 * warm-up quizzes, flashcards, mock mode, Ctrl+K search, dark mode, export/import.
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
    catch (e) { toast('⚠️ Progress save nahi hua: ' + e.message); }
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
  function prevTopic(t) {
    const { track, idx } = TOPICS[t.id];
    for (let i = idx - 1; i >= 0; i--) if (track.topics[i].type !== 'recap') return track.topics[i];
    return null;
  }
  function nextTopic(t) {
    const { track, idx } = TOPICS[t.id];
    return track.topics[idx + 1] || null;
  }
  const topicNumLabel = t => t.type === 'recap' ? '↻' : (t.type === 'design' ? '◆' : pad(t.n));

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

  const CALLOUT_TITLES = { tip: '💡 Tip', note: '📝 Note', warn: '⚠️ Dhyan do', interview: '🎯 Interview angle' };
  const FIELD_KEYS = {
    practice: ['hint', 'approach'],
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
    const out = { title: null, body: '', callouts: [], tutorials: {}, practice: {}, quizzes: [], cards: [], sql: {} };
    const body = [];
    let fence = null, cur = null;
    const finish = b => {
      const textBody = b.body.join('\n').trim();
      const f = FIELD_KEYS[b.type] ? parseFields(b.body, FIELD_KEYS[b.type]) : null;
      switch (b.type) {
        case 'tutorial': if (b.id) out.tutorials[b.id] = textBody; break;
        case 'practice': if (b.id) out.practice[b.id] = f; break;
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
      return { pct: n ? Math.round(d * 100 / n) : 0, label: `${d}/${n} solved · core ${cd}/${c}`, done: d, total: n };
    }
    const stats = ts.map(topicStats);
    const avg = stats.reduce((a, s) => a + s.pct, 0) / (stats.length || 1);
    const full = stats.filter(s => s.pct === 100).length;
    return { pct: Math.round(avg), label: `${full}/${ts.length} topics complete` };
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
    if (!n) return { text: 'Track complete 🎉', href: `#/track/${track.id}` };
    if (n.q) return { text: n.q.name, sub: n.topic.title, href: `#/topic/${n.topic.id}?q=${encodeURIComponent(n.q.id)}` };
    if (n.recap) return { text: n.topic.title, sub: 'Recap checkpoint', href: `#/topic/${n.topic.id}` };
    return { text: n.topic.title, sub: n.soon ? 'Content agle build mein' : 'Chapter', href: `#/topic/${n.topic.id}` };
  }

  /* =========================================================================
   * UI helpers: toast, modal, popover
   * ========================================================================= */
  function toast(msg, ms = 2600) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    $('#toasts').appendChild(t);
    setTimeout(() => t.remove(), ms);
  }

  let popEl = null;
  function closePopover() { if (popEl) { popEl.remove(); popEl = null; } }
  function popover(anchor, html, onClick) {
    closePopover();
    popEl = document.createElement('div');
    popEl.className = 'popover';
    popEl.innerHTML = html;
    document.body.appendChild(popEl);
    const r = anchor.getBoundingClientRect();
    const w = popEl.offsetWidth, h = popEl.offsetHeight;
    let left = r.left + window.scrollX;
    let top = r.bottom + window.scrollY + 6;
    if (left + w > window.scrollX + document.documentElement.clientWidth - 8) left = window.scrollX + document.documentElement.clientWidth - w - 8;
    if (r.bottom + h + 8 > window.innerHeight && r.top > h + 8) top = r.top + window.scrollY - h - 6;
    popEl.style.left = Math.max(8, left) + 'px';
    popEl.style.top = top + 'px';
    popEl.addEventListener('click', e => {
      const b = e.target.closest('[data-pop]');
      if (b) { const v = b.dataset.pop; closePopover(); onClick(v); }
    });
    const first = popEl.querySelector('button');
    if (first) first.focus();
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
  // In-page confirm (no browser dialogs). Resolves true/false.
  function confirmBox(title, text, okLabel = 'Haan', danger = false) {
    return new Promise(resolve => {
      const m = modal({
        title: esc(title), body: `<p style="margin:0">${text}</p>`,
        foot: `<button class="btn" data-c="0">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-c="1">${esc(okLabel)}</button>`,
      });
      m.addEventListener('click', e => {
        const b = e.target.closest('[data-c]');
        if (b) { closeModal(); resolve(b.dataset.c === '1'); }
      });
    });
  }

  /* =========================================================================
   * Rating / solve flow
   * ========================================================================= */
  const RATE_HTML = `<div class="p-title">Kaisa gaya? 🤔</div>
    <div class="p-sub">Isi se revision schedule banega (spaced repetition).</div>
    <div class="p-actions">
      <button class="btn easy" data-pop="easy">😎 Easy — khud se solve kiya <span class="faint">· 21 din</span></button>
      <button class="btn medium" data-pop="struggled">😅 Struggled — time laga / hint li <span class="faint">· 7 din</span></button>
      <button class="btn hard" data-pop="couldnt">😵 Couldn't — solution dekhna pada <span class="faint">· 3 din</span></button>
    </div>`;

  function askSolve(anchor, id, after) {
    if (isSolved(id)) {
      const e = S.q[id];
      const r = S.rev[id];
      popover(anchor, `<div class="p-title">Solved ✓</div>
        <div class="p-sub">${fmtDate(e.at)} · ${RATING_LABEL[e.rating] || ''}${r ? ` · next review ${fmtDate(r.due)}` : ''}</div>
        <div class="p-actions">
          <button class="btn" data-pop="rerate">Rating badlo</button>
          <button class="btn danger" data-pop="unmark">Unsolved mark karo</button>
        </div>`, v => {
        if (v === 'unmark') { unmarkSolved(id); after && after(); toast('Unsolved mark ho gaya'); }
        else if (v === 'rerate') askRating(anchor, id, after);
      });
    } else askRating(anchor, id, after);
  }
  function askRating(anchor, id, after) {
    popover(anchor, RATE_HTML, rating => {
      markSolved(id, rating);
      after && after();
      toast(`✅ Solved! Revision: ${fmtDate(S.rev[id].due)}`);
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
  setInterval(() => {
    $$('[data-timer-for]').forEach(el => {
      const e = S.q[el.dataset.timerFor];
      el.textContent = e && e.timer ? `⏹ Stop ${fmtClock(Date.now() - e.timer)}` : '⏱ Start';
    });
    updateTimerChip();
    const big = $('#mockClock');
    if (big && S.activeMock) {
      const left = S.activeMock.start + S.activeMock.dur * 1000 - Date.now();
      big.textContent = left >= 0 ? fmtClock(left) : '-' + fmtClock(-left);
      big.classList.toggle('low', left < 5 * 60 * 1000);
    }
  }, 1000);
  function updateTimerChip() {
    const chip = $('#timerChip');
    if (!chip) return;
    if (S.activeMock) {
      const left = S.activeMock.start + S.activeMock.dur * 1000 - Date.now();
      chip.hidden = false;
      chip.textContent = `⏱ Mock ${left >= 0 ? fmtClock(left) : 'time up'}`;
    } else chip.hidden = true;
  }

  /* =========================================================================
   * Sidebar + breadcrumbs
   * ========================================================================= */
  let curRoute = { name: 'dashboard', parts: [] };

  function renderNav() {
    const due = dueList().length;
    const activeTrack = curRoute.trackId;
    const activeTopic = curRoute.topicId;
    const item = (href, ico, label, active, extra = '') =>
      `<a class="nav-item${active ? ' active' : ''}" href="${href}"><span class="ico">${ico}</span><span class="label">${esc(label)}</span>${extra}</a>`;
    let h = '';
    h += item('#/', '🏠', 'Dashboard', curRoute.name === 'dashboard');
    h += item('#/revision', '🔁', 'Revision queue', curRoute.name === 'revision', due ? `<span class="badge">${due}</span>` : '');
    h += '<div class="nav-section">Tracks</div>';
    for (const track of SYL.tracks) {
      const st = trackStats(track);
      h += item(`#/track/${track.id}`, track.icon, track.title, activeTrack === track.id && !activeTopic, `<span class="pct">${st.pct}%</span>`);
      if (activeTrack === track.id) {
        h += '<div class="nav-topics">';
        for (const t of track.topics) {
          const s = topicStats(t);
          const cls = ['nav-topic', t.id === activeTopic ? 'active' : '', t.type === 'recap' ? 'recap' : '', !t.ready && !(t.questions || []).length && t.type !== 'recap' ? 'planned' : ''].join(' ');
          const title = t.type === 'recap' ? t.title : t.title;
          h += `<a class="${cls}" href="#/topic/${t.id}" title="${esc(t.title)}">
            <div class="row"><span class="num">${topicNumLabel(t)}</span><span class="t">${esc(title)}</span><span class="p">${s.isQ ? s.pct + '%' : (s.pct === 100 ? '✓' : '')}</span></div>
            ${s.isQ ? `<div class="mini"><i style="width:${s.pct}%"></i></div>` : ''}</a>`;
        }
        h += '</div>';
      }
    }
    h += '<div class="nav-section">Tools</div>';
    h += item('#/cheatsheets', '📄', 'Cheat Sheets', curRoute.name === 'cheatsheets' || curRoute.name === 'cheatsheet');
    h += item('#/mock', '⏱️', 'Mock Interview', curRoute.name === 'mock');
    h += item('#/sql-playground', '🧪', 'SQL Playground', curRoute.name === 'playground');
    h += item('#/settings', '⚙️', 'Settings & Backup', curRoute.name === 'settings');
    const nav = $('#nav');
    const scroll = nav.scrollTop;
    nav.innerHTML = h;
    nav.scrollTop = scroll;
    const act = $('.nav-topic.active', nav);
    if (act && curRoute.scrollNav) { act.scrollIntoView({ block: 'nearest' }); curRoute.scrollNav = false; }
  }

  function setCrumbs(items) {
    $('#crumbs').innerHTML = [['Home', '#/'], ...items].map(([label, href], i, arr) =>
      i === arr.length - 1 ? `<span class="cur">${esc(label)}</span>` : `<a href="${href}">${esc(label)}</a><span class="sep">/</span>`).join('');
    document.title = (items.length ? items[items.length - 1][0] + ' · ' : '') + 'FAANG Prep Kit';
  }

  /* =========================================================================
   * Question cards (shared by DSA, SQL, recap, revision)
   * ========================================================================= */
  // Per-page content for lazy rendering of question bodies.
  let pageQ = {};

  function badges(q, opts = {}) {
    const b = [];
    if (q.diff) b.push(`<span class="pill ${q.diff}">${DIFF[q.diff]}</span>`);
    if (q.tier === 'core') b.push('<span class="pill core" title="Core: must-do">⭐ Core</span>');
    if (q.kind === 'tutorial') b.push('<span class="pill tut">Tutorial</span>');
    if (q.premium) b.push('<span class="pill lock" title="LeetCode Premium">🔒</span>');
    if (q.pattern && !opts.hidePattern) b.push(`<span class="pill pattern">${esc(q.pattern)}</span>`);
    const r = S.rev[q.id];
    if (r && r.due <= today()) b.push('<span class="pill lock">🔁 Due</span>');
    return b.join('');
  }

  function revInfo(id) {
    const e = S.q[id];
    if (!isSolved(id)) return 'Abhi solve nahi hua.';
    const r = S.rev[id];
    return `Solved ${fmtDate(e.at)} · ${RATING_LABEL[e.rating] || ''}${r ? ` · next review <b>${fmtDate(r.due)}</b> (gap ${r.interval}d)` : ''}`;
  }

  function trackerHTML(id) {
    const e = S.q[id] || {};
    return `<div class="tracker">
      <div><label class="small muted" for="n-${esc(id)}">Notes (sirf tumhare browser mein save hote hain)</label>
        <textarea id="n-${esc(id)}" data-notes="${esc(id)}" placeholder="Approach, galtiyan, edge cases, pattern…">${esc(e.notes || '')}</textarea></div>
      <div class="t-side">
        <label for="m-${esc(id)}">Time taken (minutes)</label>
        <div class="t-time"><input id="m-${esc(id)}" type="number" min="0" step="1" data-mins="${esc(id)}" value="${esc(e.mins ?? '')}">
          <button class="btn sm" data-action="timer" data-id="${esc(id)}" data-timer-for="${esc(id)}">${e.timer ? '⏹ Stop' : '⏱ Start'}</button></div>
        <div class="rev-info" data-revinfo="${esc(id)}">${revInfo(id)}</div>
        <button class="btn sm ${isSolved(id) ? '' : 'primary'}" data-action="solve" data-id="${esc(id)}" data-solvebtn="${esc(id)}">${isSolved(id) ? '✓ Solved' : 'Mark solved'}</button>
      </div></div>`;
  }

  function qCardHTML(q, opts = {}) {
    const url = qUrl(q);
    const solved = isSolved(q.id);
    const linkLabel = q.lc ? 'LeetCode ↗' : 'Open ↗';
    const nameHTML = opts.hidePattern ? esc(q.name) : esc(q.name);
    return `<div class="q${solved ? ' solved' : ''}${opts.open ? ' open' : ''}" data-q="${esc(q.id)}" data-tier="${esc(q.tier || '')}" id="q-${esc(q.id)}">
      <div class="q-head" data-action="expand">
        <button class="check${solved ? ' on' : ''}" data-action="solve" data-id="${esc(q.id)}" aria-label="Mark solved" title="${solved ? 'Solved' : 'Mark solved'}">${solved ? '✓' : ''}</button>
        <div class="q-name">${q.num && opts.showNum !== false ? `<span class="num">#${q.num}</span>` : ''}${nameHTML}</div>
        <div class="q-meta">${badges(q, opts)}${url ? `<a class="btn sm ghost" href="${url}" target="_blank" rel="noopener" data-stop>${linkLabel}</a>` : ''}</div>
        <span class="q-chevron">▶</span>
      </div>
      <div class="q-body"${opts.open ? '' : ' hidden'}></div>
    </div>`;
  }

  function fillQBody(card) {
    const id = card.dataset.q;
    const body = $('.q-body', card);
    if (body.dataset.filled) return;
    body.dataset.filled = '1';
    const c = pageQ[id] || {};
    const { q } = QS[id];
    let html = '';
    if (c.recapReveal) html += `<div class="banner info" data-reveal-box="${esc(id)}"><span class="b-ico">🧩</span><div class="b-body">Pehle khud pattern socho, phir <button class="btn sm" data-action="reveal" data-id="${esc(id)}">Pattern + topic dikhao</button></div></div>`;
    if (c.tutorial) html += '<div class="md" data-md="tutorial"></div>';
    else if (c.sql) html += '<div data-sqlex></div>';
    else if (c.practice) {
      html += `<details class="reveal"><summary>💡 Hint</summary><div class="md" data-md="hint"></div></details>
        <details class="reveal"><summary>🧠 Approach</summary><div class="md" data-md="approach"></div></details>`;
    } else if (!c.noContentNote) {
      html += `<p class="small muted" style="margin-top:0">${qUrl(q) ? 'Is question ka hint/approach agle build mein aayega. Abhi LeetCode par solve karo aur yahan track karo.' : ''}</p>`;
    }
    html += trackerHTML(id);
    body.innerHTML = html;
    if (c.tutorial) renderMd($('[data-md="tutorial"]', body), c.tutorial);
    if (c.practice) {
      renderMd($('[data-md="hint"]', body), c.practice.hint || '_No hint._');
      renderMd($('[data-md="approach"]', body), c.practice.approach || '_No approach._');
    }
    if (c.sql && window.SQLPG) {
      window.SQLPG.mountExercise($('[data-sqlex]', body), {
        id, schema: c.sql.schema, promptHtml: md(c.sql.prompt), hintHtml: c.sql.hint ? md(c.sql.hint) : '',
        solution: c.sql.solution, ordered: c.sql.ordered ? c.sql.ordered.trim() === 'true' : null,
      }, {
        getDraft: qid => S.q[qid]?.draft || '',
        setDraft: debounce((qid, v) => { qState(qid).draft = v; cleanQ(qid); save(); }, 400),
        onCorrect: (qid, el) => {
          if (!isSolved(qid)) askRating($('.sql-actions .btn', el) || el, qid, () => refreshQ(qid));
        },
      });
    }
  }

  function toggleCard(card, force) {
    const open = force != null ? force : !card.classList.contains('open');
    card.classList.toggle('open', open);
    const body = $('.q-body', card);
    if (open) fillQBody(card);
    body.hidden = !open;
  }

  function refreshQ(id) {
    const solved = isSolved(id);
    $$(`[data-q="${CSS.escape(id)}"]`).forEach(card => {
      card.classList.toggle('solved', solved);
      const chk = $('.check', card);
      if (chk) { chk.classList.toggle('on', solved); chk.textContent = solved ? '✓' : ''; }
      card.dataset.solved = solved ? '1' : '';
    });
    $$(`[data-revinfo="${CSS.escape(id)}"]`).forEach(el => { el.innerHTML = revInfo(id); });
    $$(`[data-solvebtn="${CSS.escape(id)}"]`).forEach(b => { b.textContent = solved ? '✓ Solved' : 'Mark solved'; b.classList.toggle('primary', !solved); });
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
      return `<div class="progress" style="flex:1;min-width:160px"><i style="width:${s.pct}%"></i></div>
        <span class="small muted nowrap">${s.core ? `⭐ Core ${s.coreDone}/${s.core} · ` : ''}All ${s.done}/${s.total}</span>`;
    }
    return `<span class="small muted">${s.pct === 100 ? `✅ Complete (${fmtDate(S.topics[t.id].done)})` : 'Abhi complete nahi'}</span>`;
  }

  /* Filters on question lists */
  let qFilter = 'all';
  function applyFilters() {
    $$('.q-list[data-filterable] .q').forEach(card => {
      const solved = isSolved(card.dataset.q);
      const tier = card.dataset.tier;
      let show = true;
      if (qFilter === 'core') show = tier === 'core';
      else if (qFilter === 'extra') show = tier === 'extra';
      else if (qFilter === 'todo') show = !solved;
      else if (qFilter === 'done') show = solved;
      card.hidden = !show;
    });
    $$('[data-filter]').forEach(c => c.classList.toggle('on', c.dataset.filter === qFilter));
  }
  const filtersHTML = (withTier) => `<div class="filters">
    <span class="small muted">Filter:</span>
    <button class="chip" data-filter="all">All</button>
    ${withTier ? '<button class="chip" data-filter="core">⭐ Core</button><button class="chip" data-filter="extra">Extra</button>' : ''}
    <button class="chip" data-filter="todo">Unsolved</button><button class="chip" data-filter="done">Solved</button></div>`;

  /* =========================================================================
   * Quiz component
   * ========================================================================= */
  function renderQuiz(el, questions, key, opts = {}) {
    if (!questions.length) { el.innerHTML = ''; return; }
    const prev = S.quiz[key];
    const answers = {};
    el.innerHTML = `${opts.head || ''}<div class="quiz-wrap">${questions.map((qq, i) => `
      <div class="quiz-q" data-qi="${i}">
        <div class="qq md">${md(`**Q${i + 1}.** ${qq.q}`)}</div>
        <div class="quiz-opts">${qq.options.map((o, j) => `<button class="quiz-opt" data-oi="${j}"><span class="letter">${'ABCDEFGH'[j]}</span><span>${mdInline(o)}</span></button>`).join('')}</div>
        <div class="quiz-explain" hidden></div>
      </div>`).join('')}</div>
      <div class="quiz-score small muted" style="margin-top:10px">${prev ? `Pichhli baar: ${prev.last}/${prev.total} · Best: ${prev.best}/${prev.total}` : ''}</div>`;
    enhance(el);
    el.addEventListener('click', e => {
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
      ex.innerHTML = `<b>${answers[i] ? '✅ Sahi!' : '❌ Galat.'}</b> ${qq.explain ? md(qq.explain) : ''}`;
      enhance(ex);
      if (Object.keys(answers).length === questions.length) {
        const score = Object.values(answers).filter(Boolean).length;
        const best = Math.max(score, S.quiz[key]?.best || 0);
        S.quiz[key] = { last: score, best, total: questions.length, at: today() };
        bump(); save();
        $('.quiz-score', el).innerHTML = `<b>Score: ${score}/${questions.length}</b> ${score === questions.length ? '🎉' : score >= questions.length * 0.6 ? '👍 Theek hai' : '— concept ek baar phir padh lo'}`;
        opts.onDone && opts.onDone(score);
      }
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
      return { q: `"${q.name}" kis pattern se solve hota hai?`, options, answer: options.indexOf(q.pattern), explain: `Pattern: **${q.pattern}**.` };
    });
  }

  /* =========================================================================
   * Flashcards component
   * ========================================================================= */
  function renderDeck(el, cards, opts = {}) {
    if (!cards.length) { el.innerHTML = '<div class="empty">Is chapter mein abhi flashcards nahi hain.</div>'; return; }
    let onlyUnknown = false;
    let order = shuffle(cards.map((_, i) => i));
    let pos = 0, showA = false;
    const known = c => S.cards[c.id]?.k === 1;
    const draw = () => {
      const list = onlyUnknown ? order.filter(i => !known(cards[i])) : order;
      const k = cards.filter(known).length;
      if (!list.length) {
        el.innerHTML = `<div class="banner ok"><span class="b-ico">🎉</span><div class="b-body">Saare ${cards.length} cards "Got it" ho gaye!</div></div>
          <div class="flash-foot"><button class="btn" data-f="all">Saare cards phir se</button><button class="btn ghost" data-f="reset">Progress reset</button></div>`;
        return;
      }
      pos = Math.min(pos, list.length - 1);
      const c = cards[list[pos]];
      el.innerHTML = `<div class="flash">
        <div class="row small muted" style="margin-bottom:8px"><span>Card ${pos + 1}/${list.length}${opts.source ? ` · ${esc(TOPICS[c.topicId]?.topic.title || '')}` : ''}</span><span class="spacer"></span><span>✅ ${k}/${cards.length} known</span></div>
        <div class="flash-card">
          <div class="fc-label">Question</div><div class="fc-q md">${md(c.q)}</div>
          ${showA ? `<div class="fc-a md">${md(c.a)}</div>` : ''}
        </div>
        <div class="flash-foot">
          ${showA ? `<button class="btn primary" data-f="know">✅ Got it</button><button class="btn" data-f="again">↺ Review again</button>`
                  : `<button class="btn primary" data-f="show">Answer dikhao</button>`}
          <span class="spacer"></span>
          <button class="btn ghost sm" data-f="prev">← Prev</button><button class="btn ghost sm" data-f="next">Next →</button>
          <label class="small muted"><input type="checkbox" data-f="unknown" ${onlyUnknown ? 'checked' : ''}> Sirf unknown</label>
        </div></div>`;
      enhance(el);
    };
    el.onclick = e => {
      const b = e.target.closest('[data-f]');
      if (!b || b.tagName === 'INPUT') return;
      const list = onlyUnknown ? order.filter(i => !known(cards[i])) : order;
      const c = cards[list[pos]];
      const f = b.dataset.f;
      if (f === 'show') showA = true;
      else if (f === 'know' || f === 'again') {
        S.cards[c.id] = { k: f === 'know' ? 1 : 0, at: today() };
        bump(); save();
        showA = false;
        if (!(onlyUnknown && f === 'know')) pos = (pos + 1) % list.length;
      } else if (f === 'next') { pos = (pos + 1) % list.length; showA = false; }
      else if (f === 'prev') { pos = (pos - 1 + list.length) % list.length; showA = false; }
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

  // ---------- Dashboard ----------
  function buildPlan() {
    const items = [];
    const dow = new Date().getDay();
    const weekend = dow === 0 || dow === 6;
    const ph = currentPhase();
    const due = dueList().length;
    if (due) items.push({ key: 'rev', kind: 'manual', text: `${plural(due, 'revision')} due — pehle ye clear karo`, href: '#/revision', tag: 'Spaced repetition' });

    const addTrack = (trackId, role, budget) => {
      const track = TRACKS[trackId];
      if (!track) return;
      const tag = `${role} · ${track.title}`;
      if (track.kind === 'dsa' || track.id === 'sql') {
        const n = trackId === 'dsa' ? (budget === 'big' ? 4 : budget === 'one' ? 1 : 2) : (budget === 'big' ? 5 : 3);
        const nf = nextFor(track);
        if (nf && nf.recap && budget !== 'one') items.push({ key: `recap:${nf.topic.id}`, kind: 'recap', id: nf.topic.id, text: `${nf.topic.title} (bina topic labels ke 8 questions)`, href: `#/topic/${nf.topic.id}`, tag });
        const qs = nextQuestions(track, n);
        if (qs.length) qs.forEach(({ q, topic }) => items.push({ key: `q:${q.id}`, kind: 'q', id: q.id, text: `Solve: ${q.name}`, href: `#/topic/${topic.id}?q=${encodeURIComponent(q.id)}`, tag: `${tag} · ${topic.title}` }));
        else if (nf) items.push({ key: `t:${nf.topic.id}`, kind: 'topic', id: nf.topic.id, text: `${nf.soon ? 'Next (coming soon)' : 'Read'}: ${nf.topic.title}`, href: `#/topic/${nf.topic.id}`, tag });
        return;
      }
      const nf = nextFor(track);
      if (!nf) return;
      const what = budget === 'big' ? 'Padho + flashcards + quiz' : budget === 'small' ? '30–40 min padho' : 'Padho';
      items.push({ key: `t:${nf.topic.id}`, kind: nf.soon ? 'manual' : 'topic', id: nf.topic.id, text: `${what}: ${nf.topic.title}${nf.soon ? ' (content agle build mein — tab tak revise/other track)' : ''}`, href: `#/topic/${nf.topic.id}`, tag });
    };

    addTrack(ph.main.track, 'Main', weekend ? 'big' : 'normal');
    (ph.main.also || []).forEach(t => addTrack(t, 'Main', weekend ? 'normal' : 'small'));
    const sides = ph.side || [];
    if (weekend) sides.forEach(s => addTrack(s.track, 'Side', s.track === 'dsa' ? 'one' : 'normal'));
    else if (sides.length) { const s = sides[dow % sides.length]; addTrack(s.track, 'Side', s.track === 'dsa' ? 'one' : 'small'); }
    if (ph.main.track !== 'dsa' && !sides.some(s => s.track === 'dsa')) addTrack('dsa', 'Maintenance', 'one');
    if (dow === 0 && ph.phase >= 3) items.push({ key: 'mock', kind: 'manual', text: 'Sunday mock: 45-min DSA ya system design mock do', href: '#/mock', tag: 'Mock interview' });
    if (weekend) items.push({ key: 'weekly-review', kind: 'manual', text: 'Weekly review: is hafte ke notes padho, weak patterns note karo', href: '#/revision', tag: 'Review' });
    // de-duplicate keys
    const seen = new Set();
    return items.filter(i => !seen.has(i.key) && seen.add(i.key));
  }
  function planToday() {
    const d = today();
    if (!S.plan[d]) {
      S.plan[d] = { items: buildPlan(), checked: {} };
      // keep only the last 30 days of plans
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
    const weeks = 18;
    const end = parseDate(today());
    const start = new Date(end);
    start.setDate(start.getDate() - (weeks * 7 - 1) - end.getDay());
    let cells = '';
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const k = dateStr(d);
      const n = S.activity[k] || 0;
      const l = n === 0 ? '' : n < 3 ? 'l1' : n < 6 ? 'l2' : n < 10 ? 'l3' : 'l4';
      cells += `<i class="${l}${k === today() ? ' today' : ''}" title="${fmtDate(k)}: ${n} actions"></i>`;
    }
    return `<div class="heatmap">${cells}</div>`;
  }

  function viewDashboard() {
    setCrumbs([]);
    document.title = 'Dashboard · FAANG Prep Kit';
    const plan = planToday();
    const ph = currentPhase();
    const w = weekNo();
    const due = dueList();
    const solvedTotal = Object.values(S.q).filter(e => e.s === 'solved').length;
    const weekStart = addDays(today(), -6);
    const solvedWeek = Object.values(S.q).filter(e => e.s === 'solved' && e.at >= weekStart).length;
    const planDone = plan.items.filter(it => planItemDone(it, plan)).length;
    const firstVisit = !Object.keys(S.q).length && !Object.keys(S.topics).length;

    view().innerHTML = `
      <div class="page-head">
        <div class="small muted">${fmtDateLong(today())}</div>
        <h1>Aaj ka plan 🎯</h1>
        <p class="sub">Week <b>${w}</b> of 28 · Phase ${ph.phase}: <b>${esc(ph.name)}</b> — main: ${esc(ph.main.label)}; side: ${esc((ph.side || []).map(s => s.label).join(', '))}</p>
      </div>
      ${firstVisit ? `<div class="banner info"><span class="b-ico">👋</span><div class="b-body"><b>Welcome!</b> Roadmap tumhari start date (<b>${fmtDate(S.settings.startDate)}</b>) se chalta hai — <a href="#/settings">Settings</a> mein badal sakte ho. Koi bhi track kabhi bhi kholo; order sirf track ke andar matter karta hai. Progress isi browser mein save hota hai — kabhi kabhi <a href="#/settings">Export</a> karke backup le lena.</div></div>` : ''}
      <div class="grid cols-4" style="margin-bottom:16px">
        <div class="card stat"><span class="v">🔥 ${streak()}</span><span class="k">day streak · best ${longestStreak()}</span></div>
        <div class="card stat"><a href="#/revision" style="color:inherit"><span class="v">${due.length}</span></a><span class="k">revisions due today</span></div>
        <div class="card stat"><span class="v">${solvedTotal}</span><span class="k">questions solved · ${solvedWeek} this week</span></div>
        <div class="card stat"><span class="v">${planDone}/${plan.items.length}</span><span class="k">today's plan done</span></div>
      </div>
      <div class="grid cols-2">
        <div class="card">
          <div class="card-title">✅ Today's plan <span class="spacer"></span><button class="btn sm ghost" data-action="plan-regen" title="Plan dobara banao">↻ Regenerate</button></div>
          <ul class="plan-list">${plan.items.map(it => {
            const done = planItemDone(it, plan);
            return `<li class="plan-item${done ? ' done' : ''}">
              <button class="check${done ? ' on' : ''}" data-action="plan-check" data-key="${esc(it.key)}" aria-label="Done">${done ? '✓' : ''}</button>
              <span class="pi-text"><a href="${it.href}">${esc(it.text)}</a><span class="pi-tag">${esc(it.tag || '')}</span></span></li>`;
          }).join('') || '<li class="empty">Aaj ke liye kuch nahi — revision ya koi naya track try karo.</li>'}</ul>
          <p class="small faint" style="margin:10px 0 0">${new Date().getDay() % 6 === 0 ? 'Weekend: ~5–6 hrs' : 'Weekday: ~2 hrs'}. Questions solve karte hi yahan auto-tick ho jaate hain.</p>
        </div>
        <div class="card">
          <div class="card-title">🔁 Revisions due <span class="spacer"></span><a class="small" href="#/revision">Sab dekho →</a></div>
          ${due.length ? `<div class="q-list">${due.slice(0, 5).map(d => `<div class="row" style="justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--border)">
              <a href="#/topic/${d.topic.id}?q=${encodeURIComponent(d.id)}">${esc(d.q.name)}</a><span class="small muted nowrap">${d.r.due < today() ? `overdue ${diffDays(d.r.due, today())}d` : 'today'}</span></div>`).join('')}</div>`
            : '<div class="empty">Aaj koi revision due nahi 🎉<br><span class="small">Question solve karke rating do — wo yahan wapas aayega 21/7/3 din baad.</span></div>'}
          <div class="card-title" style="margin-top:18px">📈 Activity (last 18 weeks)</div>
          ${heatmapHTML()}
        </div>
      </div>
      <h2 class="section-title" style="margin-top:28px">Tracks <span class="count">kisi bhi track pe switch karo, kabhi bhi</span></h2>
      <div class="grid cols-3">${SYL.tracks.map(track => {
        const st = trackStats(track);
        const nx = describeNext(track);
        return `<div class="card track-tile">
          <div class="tt-head"><span>${track.icon}</span><a href="#/track/${track.id}">${esc(track.title)}</a><span class="tt-pct">${st.pct}%</span></div>
          <div class="progress thin"><i style="width:${st.pct}%"></i></div>
          <div class="tt-next">Next: <a href="${nx.href}">${esc(nx.text)}</a>${nx.sub ? ` <span class="faint">· ${esc(nx.sub)}</span>` : ''}</div>
        </div>`;
      }).join('')}</div>
      <h2 class="section-title" style="margin-top:28px">Roadmap <span class="count">28 weeks · ~15 hrs/week · <a href="#/settings">start date: ${fmtDate(S.settings.startDate)}</a></span></h2>
      <div class="card" style="padding:0;overflow:auto">
        <table class="tbl"><thead><tr><th>Phase</th><th>Weeks</th><th>Main track</th><th>Side track</th></tr></thead>
        <tbody>${SYL.roadmap.map(p => `<tr class="${p.phase === ph.phase ? 'current' : ''}"><td><b>${p.phase}. ${esc(p.name)}</b>${p.phase === ph.phase ? ' ← abhi' : ''}</td><td class="nowrap">${p.weeks[0]}–${p.weeks[1]}</td><td>${esc(p.main.label)}</td><td>${esc((p.side || []).map(s => s.label).join(', '))}</td></tr>`).join('')}</tbody></table>
        <p class="small muted" style="padding:0 12px 12px;margin:8px 0 0">DSA kabhi rukta nahi — har phase mein maintenance mode mein chalta rehta hai.</p>
      </div>`;
  }

  // ---------- Track page ----------
  function viewTrack(id) {
    const track = TRACKS[id];
    if (!track) return notFound();
    curRoute.trackId = id;
    setCrumbs([[track.title, `#/track/${id}`]]);
    const st = trackStats(track);
    const nx = describeNext(track);
    const readyCount = track.topics.filter(t => t.ready).length;
    view().innerHTML = `
      <div class="page-head">
        <h1>${track.icon} ${esc(track.title)}</h1>
        <p class="sub">${esc(track.blurb || '')}</p>
      </div>
      <div class="card" style="margin-bottom:18px">
        <div class="row wrap"><div class="progress" style="flex:1;min-width:200px"><i style="width:${st.pct}%"></i></div><b>${st.pct}%</b><span class="small muted">${esc(st.label)}</span></div>
        <div class="row wrap" style="margin-top:12px"><span>👉 Next: <a href="${nx.href}">${esc(nx.text)}</a>${nx.sub ? ` <span class="faint small">· ${esc(nx.sub)}</span>` : ''}</span><span class="spacer"></span>
          ${track.kind === 'theory' || track.id === 'sql' ? `<a class="btn sm" href="#/flashcards/${track.id}">🃏 Flashcards</a>` : ''}
          ${track.id === 'sql' ? '<a class="btn sm" href="#/sql-playground">🧪 Playground</a>' : ''}
          ${track.id === 'dsa' ? '<a class="btn sm" href="#/mock">⏱️ DSA mock</a>' : ''}
          ${track.id === 'hld' ? '<a class="btn sm" href="#/mock">⏱️ Design mock</a>' : ''}
        </div>
        <p class="small faint" style="margin:10px 0 0">${readyCount}/${track.topics.length} topics ka content ready hai; baaki agle builds mein aayenge.${track.id === 'dsa' ? ' DSA ke saare questions abhi se list mein hain — LeetCode par practise karke track kar sakte ho.' : ''}</p>
      </div>
      <div class="topic-list">${track.topics.map(t => {
        const s = topicStats(t);
        const isRecap = t.type === 'recap';
        const planned = !t.ready && !(t.questions || []).length && !isRecap;
        let sub = '';
        if (isRecap) sub = `Mixed questions from topics ${t.covers.map(c => +c.split('-')[1]).join(', ')} — bina labels ke`;
        else if ((t.questions || []).length) sub = `${plural(t.questions.length, 'question')}${s.core ? ` · ${s.core} core` : ''}${t.ready ? '' : ' · tutorial agle build mein'}`;
        else sub = t.ready ? 'Chapter ready' : 'Coming in a later build';
        const prog = isRecap ? (s.done ? '<span class="pill ok">Done</span>' : (recapReady(t) ? '<span class="pill">Ready</span>' : '<span class="pill soon">Locked-ish</span>'))
          : s.isQ ? `<div class="progress thin"><i style="width:${s.pct}%"></i></div><span>${s.done}/${s.total}${s.core ? ` · core ${s.coreDone}/${s.core}` : ''}</span>`
          : (s.pct === 100 ? '<span class="pill ok">✓ Complete</span>' : planned ? '<span class="pill soon">Soon</span>' : '<span class="pill">Ready</span>');
        return `<a class="topic-row${isRecap ? ' recap' : ''}${planned ? ' planned' : ''}" href="#/topic/${t.id}">
          <span class="tr-num">${topicNumLabel(t)}</span>
          <span><div class="tr-title">${esc(t.title)}</div><div class="tr-sub">${sub}</div></span>
          <span class="tr-prog">${prog}</span></a>`;
      }).join('')}</div>`;
  }

  // ---------- Topic page ----------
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
    const tuts = qs.filter(q => q.kind === 'tutorial');
    const rest = qs.filter(q => q.kind !== 'tutorial');
    const prev = prevTopic(t);
    const pending = pendingCount(prev);
    const ack = S.topics[t.id]?.ack;
    const isSql = track.id === 'sql';
    const hasQ = qs.length > 0;
    const nxt = nextTopic(t);

    // Soft-lock banner
    let soft = '';
    if (prev && pending && !ack) {
      const what = (prev.questions || []).length ? `<b>${pending}</b> ${isCoreLike(prev.questions[0]) && prev.questions[0].tier ? 'core ' : ''}practice question${pending > 1 ? 's' : ''} pending hain` : 'chapter abhi complete mark nahi hua';
      soft = `<div class="banner warn" id="softlock"><span class="b-ico">⚠️</span><div class="b-body">Pichhle topic <a href="#/topic/${prev.id}">${esc(prev.title)}</a> mein ${what}. Aage badh sakte ho (koi lock nahi hai), par pehle wo khatam karna better rahega.</div>
        <button class="btn sm" data-action="softlock-ok" data-topic="${t.id}">Samajh gaya, continue</button></div>`;
    }

    const status = t.ready ? '' : (hasQ ? '<span class="pill soon">Question list ready · tutorial agle build mein</span>' : '<span class="pill soon">Coming soon</span>');
    let html = `
      <div class="page-head">
        <div class="small muted">${track.icon} ${esc(track.title)}${t.n ? ` · ${t.type === 'design' ? 'Design' : 'Topic'} ${t.n}` : ''}</div>
        <h1>${esc(parsed?.title || t.title)} ${status}</h1>
        <div class="row wrap" data-topic-progress="${t.id}">${topicProgressHTML(t)}</div>
      </div>
      ${soft}
      <div id="warmup"></div>`;

    if (loadErr) html += `<div class="banner warn"><span class="b-ico">⚠️</span><div class="b-body">Content load nahi hua: ${esc(loadErr.message)}. Local file se khola hai toh <code>python3 -m http.server</code> se serve karo.</div></div>`;

    const toc = [];
    if (parsed && parsed.body) toc.push(['concept', '📘 Concept']);
    if (tuts.length) toc.push(['tutorials', `🧑‍🏫 Tutorial questions (${tuts.length})`]);
    if (rest.length) toc.push(['practice', isSql && t.id !== 'sql-lc50' ? `🧪 Exercises (${rest.length})` : `🏋️ Practice (${rest.length})`]);
    if (parsed && parsed.quizzes.length) toc.push(['selfcheck', `❓ Self-check (${parsed.quizzes.length})`]);
    if (parsed && parsed.cards.length) toc.push(['flashcards', `🃏 Flashcards (${parsed.cards.length})`]);
    if (toc.length > 1) html += `<nav class="toc">${toc.map(([a, l]) => `<a href="#/topic/${t.id}?s=${a}">${l}</a>`).join('')}</nav>`;

    if (parsed && parsed.body) html += `<details class="otp" id="otp" hidden><summary>On this page</summary><ol></ol></details><section id="concept" class="md"></section>`;
    if (!t.ready && !hasQ) {
      html += `<div class="card"><h3 style="margin-top:0">🚧 Ye chapter agle build mein aayega</h3>
        <p>Content staged tarike se add ho raha hai (roadmap order mein, tumhari speed se aage). Tab tak:</p>
        <ul><li>Is track ke ready chapters padho, ya</li><li>kisi aur track pe switch karo — order sirf track ke andar matter karta hai, ya</li><li><a href="#/revision">revision queue</a> clear karo.</li></ul>
        ${nxt ? `<p class="small muted">Next in track: <a href="#/topic/${nxt.id}">${esc(nxt.title)}</a></p>` : ''}</div>`;
    }
    if (!t.ready && hasQ) {
      html += `<div class="banner info"><span class="b-ico">📌</span><div class="b-body">Is topic ka concept tutorial, tutorial walkthroughs aur hints agle build mein aayenge. Questions abhi se ready hain — LeetCode par solve karo, yahan tick karo, notes aur time likho. Revision queue bhi kaam karegi.</div></div>`;
    }

    if (tuts.length) {
      html += `<section class="section" id="tutorials"><h2 class="section-title">🧑‍🏫 Tutorial questions <span class="count">poori explanation ke saath · pehle ye karo</span></h2>
        <div class="q-list">${tuts.map(q => qCardHTML(q)).join('')}</div></section>`;
    }
    if (rest.length) {
      const grouped = t.id === 'sql-lc50';
      const title = isSql && !grouped ? '🧪 Exercises <span class="count">browser mein SQL likho, run karo, check karo</span>'
        : `🏋️ Practice set <span class="count">${grouped ? 'LeetCode par solve karo, yahan track karo' : 'hint aur approach collapsible hain — pehle khud try karo'}</span>`;
      html += `<section class="section" id="practice"><h2 class="section-title">${title}</h2>${filtersHTML(rest.some(q => q.tier === 'extra'))}`;
      if (grouped) {
        const groups = [...new Set(rest.map(q => q.pattern))];
        html += groups.map(g => `<h3>${esc(g)}</h3><div class="q-list" data-filterable>${rest.filter(q => q.pattern === g).map(q => qCardHTML(q, { hidePattern: true })).join('')}</div>`).join('');
      } else html += `<div class="q-list" data-filterable>${rest.map(q => qCardHTML(q, { showNum: !isSql })).join('')}</div>`;
      html += '</section>';
    }
    if (parsed && parsed.quizzes.length) html += `<section class="section" id="selfcheck"><h2 class="section-title">❓ Self-check quiz <span class="count">topic khatam? Check karo kitna yaad hai</span></h2><div class="card" id="quizBox"></div></section>`;
    if (parsed && parsed.cards.length) html += `<section class="section" id="flashcards"><h2 class="section-title">🃏 Interview flashcards <span class="count">answer bolke practise karo, phir reveal</span></h2><div class="card" id="deckBox"></div></section>`;
    if (t.ready && !hasQ) {
      const done = S.topics[t.id]?.done;
      html += `<div class="section card row wrap" style="justify-content:space-between">
        <span>${done ? `✅ Chapter complete (${fmtDate(done)})` : 'Chapter padh liya, flashcards ho gaye?'}</span>
        <span class="row">${done ? `<button class="btn ghost" data-action="chapter-done" data-topic="${t.id}">Undo</button>` : `<button class="btn primary" data-action="chapter-done" data-topic="${t.id}">✓ Mark chapter complete</button>`}
        ${nxt ? `<a class="btn" href="#/topic/${nxt.id}">Next →</a>` : ''}</span></div>`;
    } else if (nxt) {
      html += `<div class="section row" style="justify-content:flex-end"><a class="btn" href="#/topic/${nxt.id}">Next: ${esc(nxt.title)} →</a></div>`;
    }

    view().innerHTML = html;

    // Fill dynamic parts
    if (parsed && parsed.body) {
      const concept = $('#concept');
      renderMd(concept, parsed.body, parsed.callouts);
      const heads = headingIds(concept).filter(h => h.level === 2);
      if (heads.length >= 4) {
        const otp = $('#otp');
        otp.hidden = false;
        $('ol', otp).innerHTML = heads.map(h => `<li><a href="#/topic/${t.id}?s=${h.id}">${esc(h.text)}</a></li>`).join('');
      }
    }
    for (const q of qs) {
      if (parsed?.tutorials[q.id]) pageQ[q.id] = { tutorial: parsed.tutorials[q.id] };
      else if (parsed?.sql[q.id]) pageQ[q.id] = { sql: parsed.sql[q.id] };
      else if (parsed?.practice[q.id]) pageQ[q.id] = { practice: parsed.practice[q.id] };
      else pageQ[q.id] = { noContentNote: !!parsed && isSql };
    }
    if (parsed && parsed.quizzes.length) renderQuiz($('#quizBox'), parsed.quizzes, `self:${t.id}`);
    if (parsed && parsed.cards.length) renderDeck($('#deckBox'), parsed.cards);
    applyFilters();

    // Warm-up quiz from the previous topic
    if (prev && (prev.ready || (prev.questions || []).length)) {
      warmupQuestions(prev).then(wq => {
        if (token !== navToken || !wq.length) return;
        const box = $('#warmup');
        const key = `warmup:${t.id}`;
        const taken = S.quiz[key];
        box.innerHTML = `<details class="card" style="margin-bottom:18px" ${taken ? '' : 'open'}>
          <summary style="cursor:pointer;font-weight:700">🔥 Warm-up: ${wq.length} quick questions on "${esc(prev.title)}" ${taken ? `<span class="pill ok">${taken.best}/${taken.total}</span>` : '<span class="small muted">(2 min · pehle ye karo)</span>'}</summary>
          <div id="warmupQuiz" style="margin-top:8px"></div></details>`;
        renderQuiz($('#warmupQuiz'), wq, key);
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
        setTimeout(() => card.classList.remove('flash'), 2200);
        requestAnimationFrame(() => card.scrollIntoView({ block: 'center' }));
      }
    } else if (sec) {
      const el = document.getElementById(sec);
      if (el) requestAnimationFrame(() => el.scrollIntoView({ block: 'start' }));
    }
  }

  // ---------- Recap ----------
  function genRecap(t) {
    const rand = rng(Date.now() ^ (Math.random() * 1e9));
    const pool = ids => ids.flatMap(id => TOPICS[id].topic.questions || []);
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
    view().innerHTML = `
      <div class="page-head">
        <div class="small muted">${track.icon} ${esc(track.title)} · Recap checkpoint</div>
        <h1>↻ ${esc(t.title)} ${st.done ? '<span class="pill ok">Done</span>' : ''}</h1>
        <p class="sub">Topics ${nums[0]}–${nums[nums.length - 1]} ke mixed questions (zyada focus topics ${t.focus.map(f => +f.split('-')[1]).join(', ')} pe). Topic aur pattern labels chhupe hue hain — interview mein bhi koi nahi batata ki ye "sliding window" hai.</p>
      </div>
      ${ready ? '' : `<div class="banner warn"><span class="b-ico">⚠️</span><div class="b-body">Focus topics ke kuch core questions abhi pending hain. Recap phir bhi kar sakte ho — bas pehle topics khatam karna zyada useful rahega.</div></div>`}
      <div class="card" style="margin-bottom:16px"><b>Kaise karna hai:</b>
        <ol style="margin:6px 0 0"><li>Har question kholo, 2–3 min mein <b>pattern pehchano</b> (notes mein likh do).</li><li>Phir "Pattern + topic dikhao" se check karo.</li><li>LeetCode par solve karo aur rating do — revision queue mein chala jayega.</li></ol></div>
      <div class="q-list">${st.picks.map(id => qCardHTML(QS[id].q, { hidePattern: !st.reveal?.[id] })).join('')}</div>
      <div class="section row wrap">
        <button class="btn" data-action="recap-new" data-topic="${t.id}">🔀 Naya set banao</button>
        <span class="spacer"></span>
        ${st.done ? `<span class="muted">✅ Complete (${fmtDate(st.done)})</span> <button class="btn ghost" data-action="recap-done" data-topic="${t.id}">Undo</button>`
                  : `<button class="btn primary" data-action="recap-done" data-topic="${t.id}">✓ Recap complete</button>`}
      </div>`;
  }

  // ---------- Revision ----------
  function viewRevision() {
    setCrumbs([['Revision queue', '#/revision']]);
    const due = dueList();
    const upcoming = Object.entries(S.rev).filter(([id, r]) => QS[id] && r.due > today()).sort((a, b) => a[1].due.localeCompare(b[1].due));
    const row = d => `<div class="card" style="padding:12px 16px" data-revrow="${esc(d.id)}">
      <div class="row wrap">
        <div style="flex:1;min-width:220px"><a href="#/topic/${d.topic.id}?q=${encodeURIComponent(d.id)}"><b>${esc(d.q.name)}</b></a>
          <div class="small muted">${esc(d.track.title)} · ${esc(d.topic.title)} · last: ${RATING_LABEL[d.r.lastRating] || '-'} · gap ${d.r.interval}d · ${d.r.due < today() ? `<b style="color:var(--danger)">overdue ${diffDays(d.r.due, today())}d</b>` : 'due today'}</div></div>
        ${qUrl(d.q) ? `<a class="btn sm ghost" href="${qUrl(d.q)}" target="_blank" rel="noopener">Open ↗</a>` : ''}
        <button class="btn sm easy" data-action="rev" data-id="${esc(d.id)}" data-r="easy">😎 Easy (×2)</button>
        <button class="btn sm medium" data-action="rev" data-id="${esc(d.id)}" data-r="struggled">😅 Struggled</button>
        <button class="btn sm hard" data-action="rev" data-id="${esc(d.id)}" data-r="couldnt">😵 Couldn't</button>
      </div></div>`;
    view().innerHTML = `
      <div class="page-head"><h1>🔁 Revision queue</h1>
        <p class="sub">Solve karte waqt di gayi rating se schedule banta hai: Easy → 21 din, Struggled → 7 din, Couldn't → 3 din. Review pe <b>Easy</b> = gap double, <b>Struggled</b> = same gap, <b>Couldn't</b> = wapas 3 din.</p></div>
      <h2 class="section-title">Due today <span class="count">${due.length}</span></h2>
      <div class="q-list">${due.map(row).join('') || '<div class="card empty">Kuch due nahi 🎉 Naye questions solve karo.</div>'}</div>
      <h2 class="section-title" style="margin-top:28px">Upcoming <span class="count">${upcoming.length}</span></h2>
      <div class="card" style="padding:0;overflow:auto">${upcoming.length ? `<table class="tbl"><thead><tr><th>Question</th><th>Track</th><th>Due</th><th>Gap</th><th>Reviews</th></tr></thead><tbody>
        ${upcoming.slice(0, 200).map(([id, r]) => { const e = QS[id]; return `<tr><td><a href="#/topic/${e.topic.id}?q=${encodeURIComponent(id)}">${esc(e.q.name)}</a></td><td class="small muted">${esc(e.track.title)}</td><td class="nowrap">${fmtDate(r.due)} <span class="faint small">(${diffDays(today(), r.due)}d)</span></td><td>${r.interval}d</td><td>${r.n || 0}</td></tr>`; }).join('')}
        </tbody></table>` : '<div class="empty">Abhi koi scheduled revision nahi.</div>'}</div>`;
  }

  // ---------- Mock ----------
  const SD_CHECKLIST = [
    ['Functional requirements clarify kiye (3–5 core features, out-of-scope bola)', 4],
    ['Non-functional: scale, latency, availability vs consistency, read/write ratio', 3],
    ['Back-of-envelope: QPS, storage, bandwidth', 4],
    ['API design (endpoints / RPCs, request-response)', 4],
    ['Data model + database choice (with reason)', 5],
    ['High-level design diagram (client → LB → services → DB/cache/queue)', 8],
    ['Deep dive 1: sabse critical component', 7],
    ['Deep dive 2: scaling / bottleneck (sharding, caching, async)', 5],
    ['Failure handling, monitoring, edge cases', 3],
    ['Trade-offs aur alternatives clearly bole', 2],
  ];
  function pickMockQuestion(diff, pool) {
    const dsa = TRACKS.dsa;
    let topics = realTopics(dsa);
    if (pool === 'started') {
      const started = topics.filter(t => (t.questions || []).some(q => S.q[q.id]));
      const lastIdx = started.length ? Math.max(...started.map(t => TOPICS[t.id].idx)) : TOPICS['dsa-02'].idx;
      topics = topics.filter(t => TOPICS[t.id].idx <= lastIdx);
    }
    let cands = topics.flatMap(t => t.questions || []).filter(q => !S.q[q.id] && !S.rev[q.id]);
    if (diff !== 'any') cands = cands.filter(q => q.diff === diff);
    return cands.length ? cands[Math.floor(Math.random() * cands.length)] : null;
  }
  function viewMock() {
    setCrumbs([['Mock Interview', '#/mock']]);
    const m = S.activeMock;
    if (m) {
      const isDsa = m.kind === 'dsa';
      const info = isDsa ? QS[m.id] : TOPICS[m.id];
      const title = isDsa ? info.q.name : info.topic.title.replace(/^Design:\s*/, '');
      view().innerHTML = `
        <div class="page-head"><div class="small muted">${isDsa ? 'DSA mock' : 'System design mock'} · started ${new Date(m.start).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</div>
          <h1>${esc(title)}</h1></div>
        <div class="grid cols-2">
          <div class="card" style="text-align:center">
            <div id="mockClock" class="big-timer">--:--</div>
            <p class="muted small">45 minute ka timer. Interview jaisa socho: bolke socho, pehle clarify, phir code.</p>
            ${isDsa ? `<a class="btn primary" href="${qUrl(info.q)}" target="_blank" rel="noopener">LeetCode pe kholo ↗</a> <span class="small muted">${DIFF[info.q.diff]}</span>`
                    : `<a class="btn" href="#/topic/${m.id}">Design chapter</a>`}
          </div>
          <div class="card">
            ${isDsa ? `<div class="card-title">Interview flow</div><ol class="small" style="margin:0;padding-left:1.2em"><li>Problem apne words mein dohrao, constraints poochho (2 min)</li><li>2–3 examples + edge cases (3 min)</li><li>Brute force bolo + complexity (3 min)</li><li>Optimal approach, dry run (7 min)</li><li>Clean code (20 min)</li><li>Test cases se verify, complexity (5 min)</li></ol>`
                    : `<div class="card-title">Checklist</div><ul class="checklist">${SD_CHECKLIST.map(([txt, min], i) => `<li><button class="check${m.checks?.[i] ? ' on' : ''}" data-action="mock-check" data-i="${i}">${m.checks?.[i] ? '✓' : ''}</button><span>${esc(txt)}</span><span class="cl-min">~${min} min</span></li>`).join('')}</ul>`}
          </div>
        </div>
        <div class="card" style="margin-top:16px"><label class="small muted" for="mockNotes">Notes (approach, kahan atke, kya improve karna hai)</label>
          <textarea id="mockNotes" data-mocknotes rows="5">${esc(m.notes || '')}</textarea>
          <div class="row wrap" style="margin-top:12px">
            ${isDsa ? `<button class="btn primary" data-action="mock-finish" data-r="solved">✅ Solved</button><button class="btn" data-action="mock-finish" data-r="partial">🟡 Partially</button><button class="btn" data-action="mock-finish" data-r="failed">❌ Not solved</button>`
                    : `<span class="small muted">Self-score:</span>${[1, 2, 3, 4, 5].map(n => `<button class="btn" data-action="mock-finish" data-r="${n}">${n}★</button>`).join('')}`}
            <span class="spacer"></span><button class="btn ghost danger" data-action="mock-abort">Abort</button>
          </div></div>`;
      return;
    }
    const designs = TRACKS.hld.topics.filter(t => t.type === 'design');
    const hist = S.mocks.slice().reverse();
    view().innerHTML = `
      <div class="page-head"><h1>⏱️ Mock interview</h1><p class="sub">Real interview jaisa pressure: 45 minute, ek question, koi labels nahi.</p></div>
      <div class="grid cols-2">
        <div class="card"><div class="card-title">🧩 DSA mock</div>
          <p class="small muted" style="margin-top:0">Random <b>unseen</b> question (jise tumne kabhi touch nahi kiya).</p>
          <div class="row wrap" style="margin-bottom:12px">
            <select id="mDiff"><option value="M">Medium</option><option value="H">Hard</option><option value="E">Easy</option><option value="any">Any difficulty</option></select>
            <select id="mPool"><option value="started">Jo topics shuru kiye (tak)</option><option value="all">Saare topics</option></select>
          </div>
          <button class="btn primary" data-action="mock-start-dsa">Start 45-min DSA mock</button></div>
        <div class="card"><div class="card-title">🏗️ System design mock</div>
          <p class="small muted" style="margin-top:0">${designs.length} classic designs mein se random, checklist + timer ke saath.</p>
          <div class="row wrap" style="margin-bottom:12px"><select id="mDesign"><option value="">🎲 Random</option>${designs.map(d => `<option value="${d.id}">${esc(d.title.replace(/^Design:\s*/, ''))}</option>`).join('')}</select></div>
          <button class="btn primary" data-action="mock-start-sd">Start 45-min design mock</button></div>
      </div>
      <h2 class="section-title" style="margin-top:28px">History <span class="count">${hist.length}</span></h2>
      <div class="card" style="padding:0;overflow:auto">${hist.length ? `<table class="tbl"><thead><tr><th>Date</th><th>Type</th><th>Question</th><th>Result</th><th>Time</th><th>Notes</th></tr></thead><tbody>
        ${hist.map(h => { const name = h.kind === 'dsa' ? QS[h.id]?.q.name : TOPICS[h.id]?.topic.title.replace(/^Design:\s*/, ''); return `<tr><td class="nowrap">${fmtDate(dateStr(new Date(h.start)))}</td><td>${h.kind === 'dsa' ? 'DSA' : 'Design'}</td><td>${esc(name || h.id)}</td><td>${esc(h.kind === 'dsa' ? h.result : h.result + '★')}</td><td>${Math.round((h.end - h.start) / 60000)} min</td><td class="small">${esc((h.notes || '').slice(0, 120))}</td></tr>`; }).join('')}
        </tbody></table>` : '<div class="empty">Abhi tak koi mock nahi diya. Phase 3 se har Sunday ek mock karna.</div>'}</div>`;
  }

  // ---------- Cheat sheets ----------
  function viewCheatsheets() {
    setCrumbs([['Cheat Sheets', '#/cheatsheets']]);
    view().innerHTML = `<div class="page-head"><h1>📄 Cheat sheets</h1><p class="sub">Har track ka ek printable page. Interview se pehle 10 minute ka revision.</p></div>
      <div class="sheet-list">${SYL.cheatsheets.map(c => `<a class="card" href="#/cheatsheet/${c.id}"><div class="card-title">📄 ${esc(c.title)}</div><span class="small muted">Open → Print / Save as PDF</span></a>`).join('')}</div>`;
  }
  async function viewCheatsheet(id) {
    const c = SYL.cheatsheets.find(x => x.id === id);
    if (!c) return notFound();
    setCrumbs([['Cheat Sheets', '#/cheatsheets'], [c.title]]);
    const token = navToken;
    view().innerHTML = '<div class="empty">Loading…</div>';
    let text;
    try { text = await fetchText(c.file); } catch (e) {
      if (token === navToken) view().innerHTML = `<div class="card"><h2 style="margin-top:0">${esc(c.title)}</h2><p class="muted">Ye cheat sheet abhi available nahi hai (${esc(e.message)}).</p></div>`;
      return;
    }
    if (token !== navToken) return;
    const p = parseTopic(text, `sheet-${id}`);
    view().innerHTML = `<div class="row no-print" style="justify-content:flex-end;margin-bottom:8px"><button class="btn" data-action="print">🖨️ Print / PDF</button></div>
      <div class="cheatsheet"><h1>${esc(p.title || c.title)}</h1><div class="md" id="sheet"></div></div>`;
    renderMd($('#sheet'), p.body, p.callouts);
    headingIds($('#sheet'));
  }

  // ---------- SQL playground ----------
  function viewPlayground() {
    setCrumbs([['SQL Playground', '#/sql-playground']]);
    view().innerHTML = `<div class="page-head"><h1>🧪 SQL Playground</h1><p class="sub">SQLite (sql.js) tumhare browser mein. 4 sample databases — kuch bhi query karo, kuch tootega nahi: har run fresh database pe hota hai.</p></div><div id="pg"></div>`;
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
    view().innerHTML = `<div class="page-head"><h1>🃏 ${esc(track.title)} flashcards</h1><p class="sub">${ready.length} ready chapters ke ${cards.length} cards, shuffled. Answer pehle bolke socho, phir reveal karo.</p></div><div class="card" id="deckBox"></div>`;
    renderDeck($('#deckBox'), cards, { source: true });
  }

  // ---------- Settings ----------
  function viewSettings() {
    setCrumbs([['Settings & Backup', '#/settings']]);
    const bytes = (localStorage.getItem(KEY) || '').length;
    view().innerHTML = `
      <div class="page-head"><h1>⚙️ Settings & backup</h1><p class="sub">Sab kuch sirf is browser ke localStorage mein hai — koi account, koi server nahi.</p></div>
      <div class="grid cols-2">
        <div class="card"><div class="card-title">🗓️ Roadmap start date</div>
          <p class="small muted" style="margin-top:0">Dashboard ka "Week X" aur today's plan isi se nikalta hai.</p>
          <div class="row"><input type="date" id="startDate" value="${esc(S.settings.startDate)}"><button class="btn" data-action="save-start">Save</button></div>
          <p class="small muted">Abhi: week ${weekNo()} · phase ${currentPhase().phase} (${esc(currentPhase().name)})</p></div>
        <div class="card"><div class="card-title">🎨 Theme</div>
          <div class="row wrap">${['system', 'light', 'dark'].map(v => `<button class="chip${S.settings.theme === v ? ' on' : ''}" data-action="set-theme" data-v="${v}">${v === 'system' ? '🖥️ System' : v === 'light' ? '☀️ Light' : '🌙 Dark'}</button>`).join('')}</div></div>
        <div class="card"><div class="card-title">💾 Export / Import</div>
          <p class="small muted" style="margin-top:0">Hafte mein ek baar export karke backup rakho (browser data clear hua toh progress gaya). Doosre device pe import kar sakte ho.</p>
          <div class="row wrap"><button class="btn primary" data-action="export">⬇️ Export JSON</button>
            <label class="btn">⬆️ Import JSON<input type="file" id="importFile" accept="application/json,.json" hidden></label></div>
          <p class="small faint">Stored: ${(bytes / 1024).toFixed(1)} KB · ${Object.keys(S.q).length} question entries · ${Object.keys(S.rev).length} in revision</p></div>
        <div class="card"><div class="card-title">🧨 Reset</div>
          <p class="small muted" style="margin-top:0">Saara progress delete. Pehle export kar lena.</p>
          <button class="btn danger" data-action="reset">Reset all progress</button></div>
      </div>
      <div class="card" style="margin-top:16px"><div class="card-title">⌨️ Shortcuts</div>
        <p class="small" style="margin:0"><kbd>Ctrl</kbd>/<kbd>⌘</kbd> + <kbd>K</kbd> search · <kbd>Esc</kbd> close · SQL editor mein <kbd>Ctrl</kbd> + <kbd>Enter</kbd> run, <kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>Enter</kbd> check</p></div>`;
    $('#importFile').addEventListener('change', importFile);
  }

  function exportState() {
    const blob = new Blob([JSON.stringify({ app: 'faang-prep-kit', exportedAt: new Date().toISOString(), state: S }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `faang-prep-progress-${today()}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
    toast('⬇️ Backup download ho gaya');
  }
  async function importFile(e) {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const st = data.state || data;
      if (!st || st.v !== 1 || typeof st.q !== 'object') throw new Error('Ye is app ka backup file nahi lagta');
      const n = Object.values(st.q).filter(x => x.s === 'solved').length;
      const ok = await confirmBox('Import progress?', `Is file mein <b>${n}</b> solved questions hain. Import karne se is browser ka current progress <b>replace</b> ho jayega.`, 'Replace & import', true);
      if (!ok) return;
      const base = freshState();
      S = Object.assign(base, st, { settings: Object.assign(base.settings, st.settings || {}) });
      localStorage.setItem(KEY, JSON.stringify(S));
      applyTheme();
      toast('✅ Import ho gaya');
      route();
    } catch (err) { toast('❌ Import fail: ' + err.message, 4000); }
    finally { e.target.value = ''; }
  }

  function notFound() {
    setCrumbs([['Not found']]);
    view().innerHTML = '<div class="card empty"><h2>404</h2><p>Ye page nahi mila. <a href="#/">Dashboard</a> pe jao.</p></div>';
  }

  /* =========================================================================
   * Search (Ctrl+K)
   * ========================================================================= */
  let searchIndex = null;
  let sectionIndexP = null;
  function buildIndex() {
    const idx = [];
    const pages = [['Dashboard', '#/', '🏠'], ['Revision queue', '#/revision', '🔁'], ['Mock interview', '#/mock', '⏱️'], ['SQL Playground', '#/sql-playground', '🧪'], ['Cheat sheets', '#/cheatsheets', '📄'], ['Settings, export & import', '#/settings', '⚙️']];
    pages.forEach(([t, h, i]) => idx.push({ g: 'Pages', title: t, href: h, icon: i, hay: t.toLowerCase() }));
    for (const track of SYL.tracks) {
      idx.push({ g: 'Tracks', title: track.title, href: `#/track/${track.id}`, icon: track.icon, sub: track.blurb || '', hay: track.title.toLowerCase() });
      for (const t of track.topics) {
        idx.push({ g: 'Topics', title: t.title, href: `#/topic/${t.id}`, icon: track.icon, sub: `${track.title}${t.ready ? '' : ' · coming soon'}`, hay: `${t.title} ${track.title}`.toLowerCase() });
        for (const q of t.questions || []) {
          idx.push({ g: 'Questions', title: q.name, href: `#/topic/${t.id}?q=${encodeURIComponent(q.id)}`, icon: isSolved(q.id) ? '✅' : '•', id: q.id,
            sub: `${track.title} · ${t.title}${q.diff ? ` · ${DIFF[q.diff]}` : ''}${q.pattern ? ` · ${q.pattern}` : ''}`,
            hay: `${q.name} ${q.pattern || ''} ${t.title} ${q.num || ''} ${q.lc || ''}`.toLowerCase(), num: q.num });
        }
      }
    }
    SYL.cheatsheets.forEach(c => idx.push({ g: 'Cheat sheets', title: c.title, href: `#/cheatsheet/${c.id}`, icon: '📄', hay: `${c.title} cheat sheet`.toLowerCase() }));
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
            out.push({ g: 'Sections', title: text, href: `#/topic/${t.id}?s=${slugify(text)}`, icon: '§', sub: `${tr.title} · ${t.title}`, hay: `${text} ${t.title}`.toLowerCase() });
          }
          p.cards.forEach(c => out.push({ g: 'Flashcards', title: c.q.replace(/[*_`]/g, ''), href: `#/topic/${t.id}?s=flashcards`, icon: '🃏', sub: `${tr.title} · ${t.title}`, hay: c.q.toLowerCase() }));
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
    if (item.num && String(item.num) === q.replace('#', '')) s += 120;
    s += { Pages: 6, Tracks: 8, Topics: 7, Questions: 4, 'Cheat sheets': 5, Sections: 2, Flashcards: 1 }[item.g] || 0;
    return s - t.length / 200;
  }
  function openSearch() {
    if (!SYL) return;
    searchIndex = buildIndex();
    let extra = [];
    loadSectionIndex().then(r => { extra = r; doSearch(); });
    const m = modal({
      cls: 'search-modal',
      body: `<div class="search-input"><span>🔎</span><input id="sq" type="search" placeholder="Search questions, topics, concepts…  (e.g. sliding window, two sum, #146, isolation)" autocomplete="off"><kbd>Esc</kbd></div>
        <div class="search-results" id="sres"></div>
        <div class="sr-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> navigate</span><span><kbd>Enter</kbd> open</span><span>Questions, topics, sections, flashcards — sab tracks</span></div>`,
    });
    const body = $('.modal-body', m);
    body.style.padding = '0';
    const input = $('#sq', m);
    const res = $('#sres', m);
    let sel = 0, results = [];
    const doSearch = () => {
      const q = input.value.trim().toLowerCase().replace(/^#(?=\d)/, '');
      if (!q) {
        const due = dueList().slice(0, 5).map(d => ({ g: 'Due for revision', title: d.q.name, href: `#/topic/${d.topic.id}?q=${encodeURIComponent(d.id)}`, icon: '🔁', sub: d.topic.title }));
        results = [...due, ...searchIndex.filter(i => i.g === 'Pages' || i.g === 'Tracks')];
      } else {
        const toks = q.split(/\s+/).filter(Boolean);
        results = [...searchIndex, ...extra].map(i => [searchScore(i, q, toks), i]).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]).slice(0, 40).map(([, i]) => i);
      }
      sel = 0;
      let lastG = null;
      res.innerHTML = results.map((r, i) => {
        const head = r.g !== lastG ? `<div class="sr-group">${esc(r.g)}</div>` : '';
        lastG = r.g;
        return `${head}<a class="sr-item${i === 0 ? ' sel' : ''}" href="${r.href}" data-i="${i}"><span>${r.icon || '•'}</span><span class="sr-main"><div class="sr-title">${esc(r.title)}</div>${r.sub ? `<div class="sr-sub">${esc(r.sub)}</div>` : ''}</span></a>`;
      }).join('') || '<div class="empty">Kuch nahi mila. Doosre words try karo.</div>';
    };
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
    if (btn) btn.textContent = t === 'dark' ? '☀️' : '🌙';
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (S.settings.theme === 'system') applyTheme(); });

  /* =========================================================================
   * Router
   * ========================================================================= */
  function route() {
    if (!SYL) return;
    navToken++;
    closePopover();
    closeModal();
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
    if (popEl && !popEl.contains(e.target) && !e.target.closest('[data-action="solve"]')) closePopover();
    if (e.target.closest('[data-stop]')) return; // links inside question headers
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
        if (st && st.timer) { stopTimer(id); const inp = $(`[data-mins="${CSS.escape(id)}"]`); if (inp) inp.value = S.q[id].mins; toast(`⏱ ${S.q[id].mins} min recorded`); }
        else { startTimer(id); bump(); }
        $$(`[data-timer-for="${CSS.escape(id)}"]`).forEach(b => { b.textContent = S.q[id]?.timer ? '⏹ Stop 00:00' : '⏱ Start'; });
        break;
      }
      case 'copy-code': {
        const code = el.parentElement.querySelector('code');
        try { await navigator.clipboard.writeText(code.textContent); el.textContent = 'Copied!'; setTimeout(() => { el.textContent = 'Copy'; }, 1200); }
        catch (err) { toast('Copy nahi hua'); }
        break;
      }
      case 'rev': {
        review(id, el.dataset.r);
        const row = el.closest('[data-revrow]');
        toast(`Next review: ${fmtDate(S.rev[id].due)} (${S.rev[id].interval} din)`);
        if (row) { row.style.opacity = '.4'; setTimeout(() => viewRevision(), 350); }
        renderNav();
        break;
      }
      case 'reveal': {
        const rc = S.recap[curRoute.parts[1]];
        if (rc) { (rc.reveal = rc.reveal || {})[id] = true; save(); }
        const card = el.closest('.q');
        const box = el.closest('[data-reveal-box]');
        const { q, topic } = QS[id];
        if (box) box.innerHTML = `<span class="b-ico">🧩</span><div class="b-body">Pattern: <b>${esc(q.pattern || '-')}</b> · Topic: <a href="#/topic/${topic.id}">${esc(topic.title)}</a></div>`;
        const meta = $('.q-meta', card);
        if (meta) meta.insertAdjacentHTML('afterbegin', `<span class="pill pattern">${esc(q.pattern || '')}</span>`);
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
        if (r.done) delete r.done; else { r.done = today(); bump(); toast('✅ Recap complete!'); }
        save(); route();
        break;
      }
      case 'chapter-done': {
        const tid = el.dataset.topic;
        const st = S.topics[tid] || (S.topics[tid] = {});
        if (st.done) delete st.done; else { st.done = today(); bump(); toast('✅ Chapter complete!'); }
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
        if (it.kind === 'q') { location.hash = it.href.slice(1); break; }
        if (it.kind === 'topic' || it.kind === 'recap') { location.hash = it.href.slice(1); break; }
        plan.checked[it.key] = !plan.checked[it.key];
        if (plan.checked[it.key]) bump();
        save(); viewDashboard();
        break;
      }
      case 'plan-regen': { delete S.plan[today()]; save(); viewDashboard(); toast('Plan refresh ho gaya'); break; }
      case 'mock-start-dsa': {
        const q = pickMockQuestion($('#mDiff').value, $('#mPool').value);
        if (!q) { toast('Is filter mein koi unseen question nahi bacha — filter badlo.'); break; }
        S.activeMock = { kind: 'dsa', id: q.id, start: Date.now(), dur: 45 * 60, notes: '' };
        save(); viewMock();
        break;
      }
      case 'mock-start-sd': {
        const designs = TRACKS.hld.topics.filter(t => t.type === 'design');
        const chosen = $('#mDesign').value;
        const undone = designs.filter(d => !S.topics[d.id]?.done && !S.mocks.some(m => m.id === d.id));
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
        el.textContent = m.checks[el.dataset.i] ? '✓' : '';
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
          const e = qState(m.id);
          if (m.notes) e.notes = [e.notes, `[Mock ${today()}] ${m.notes}`].filter(Boolean).join('\n');
          e.mins = Math.round((Date.now() - m.start) / 60000);
          if (result === 'solved') markSolved(m.id, 'struggled');
          else if (result === 'partial') markSolved(m.id, 'couldnt');
        }
        save(); toast('Mock saved 📝'); viewMock();
        break;
      }
      case 'mock-abort': {
        if (await confirmBox('Mock abort karein?', 'Ye mock history mein save nahi hoga.', 'Abort', true)) { S.activeMock = null; save(); viewMock(); }
        break;
      }
      case 'export': exportState(); break;
      case 'reset': {
        if (await confirmBox('Saara progress delete karein?', 'Solved questions, notes, revision queue, streak — sab chala jayega. Undo nahi hoga.', 'Delete everything', true)) {
          const theme = S.settings.theme;
          S = freshState();
          S.settings.theme = theme;
          localStorage.setItem(KEY, JSON.stringify(S));
          toast('Reset ho gaya'); route();
        }
        break;
      }
      case 'save-start': {
        const v = $('#startDate').value;
        if (v) { S.settings.startDate = v; delete S.plan[today()]; save(); toast('Start date saved'); viewSettings(); }
        break;
      }
      case 'set-theme': { S.settings.theme = el.dataset.v; save(); applyTheme(); viewSettings(); break; }
      case 'print': window.print(); break;
      default: break;
    }
  });

  // Autosave notes / minutes / mock notes
  const saveNotes = debounce((id, v) => { qState(id).notes = v; cleanQ(id); save(); }, 400);
  document.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.notes) saveNotes(t.dataset.notes, t.value);
    else if (t.dataset.mins) { const v = t.value === '' ? undefined : Math.max(0, parseInt(t.value, 10) || 0); qState(t.dataset.mins).mins = v; cleanQ(t.dataset.mins); save(); }
    else if (t.hasAttribute('data-mocknotes') && S.activeMock) { S.activeMock.notes = t.value; save(); }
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
    $('#themeBtn').addEventListener('click', () => {
      const dark = isDark();
      S.settings.theme = dark ? 'light' : 'dark';
      save(); applyTheme();
      if (curRoute.name === 'settings') viewSettings();
    });
    $('#searchBtn').addEventListener('click', openSearch);
    $('#menuBtn').addEventListener('click', () => document.body.classList.toggle('nav-open'));
    $('#scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));
    $('#timerChip').addEventListener('click', () => { location.hash = '/mock'; });
    window.addEventListener('hashchange', route);
    window.addEventListener('storage', e => { if (e.key === KEY) { S = loadState(); route(); } });
    try {
      await loadSyllabus();
    } catch (e) {
      view().innerHTML = `<div class="card"><h2 style="margin-top:0">Syllabus load nahi hua</h2><p>${esc(e.message)}</p>
        <p class="muted">Ye site <code>fetch</code> use karti hai, isliye file:// se nahi chalegi. Repo folder mein <code>python3 -m http.server 8000</code> chalao aur <a href="http://localhost:8000">localhost:8000</a> kholo — ya GitHub Pages pe deploy karo.</p></div>`;
      return;
    }
    if (!localStorage.getItem(KEY)) save();
    route();
    updateTimerChip();
  }
  init();
})();
