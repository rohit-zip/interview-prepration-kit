/* SQL playground: SQLite (sql.js, WASM) in the browser.
 * Exposes window.SQLPG with:
 *   run(schema, sql)            -> { columns, rows, ms }  (fresh database every call)
 *   compare(user, expected, ordered)
 *   isOrdered(solutionSql)
 *   mountExercise(el, ex, hooks)  ex = { id, schema, promptHtml, hintHtml, solution, ordered }
 *   mountPlayground(el)
 */
(function () {
  'use strict';

  const CDN = 'https://cdn.jsdelivr.net/npm/sql.js@1.17.0/dist/';
  const SCHEMAS = [
    { id: 'company', label: 'company — departments, employees, projects, salary history' },
    { id: 'shop', label: 'shop — customers, products, categories, orders, order_items, reviews' },
    { id: 'school', label: 'school — students, courses, teachers, enrollments' },
    { id: 'activity', label: 'activity — users, logins, transactions, daily_sales, events' },
  ];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let sqlPromise = null;
  const schemaTextCache = {};
  const schemaInfoCache = {};

  function loadSqlJs() {
    if (!sqlPromise) {
      sqlPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = CDN + 'sql-wasm.js';
        s.onload = () => window.initSqlJs({ locateFile: f => CDN + f }).then(resolve, reject);
        s.onerror = () => reject(new Error('Could not load sql.js from the CDN. Check your connection and refresh.'));
        document.head.appendChild(s);
      }).catch(e => { sqlPromise = null; throw e; });
    }
    return sqlPromise;
  }

  function schemaText(name) {
    if (!schemaTextCache[name]) {
      schemaTextCache[name] = fetch(`content/sql/schemas/${name}.sql`).then(r => {
        if (!r.ok) throw new Error(`Could not load the "${name}" database (HTTP ${r.status})`);
        return r.text();
      }).catch(e => { delete schemaTextCache[name]; throw e; });
    }
    return schemaTextCache[name];
  }

  async function openDb(schema) {
    const [SQL, text] = await Promise.all([loadSqlJs(), schemaText(schema)]);
    const db = new SQL.Database();
    db.exec(text);
    return db;
  }

  async function run(schema, sql) {
    const db = await openDb(schema);
    try {
      const t0 = performance.now();
      const res = db.exec(sql);
      const ms = performance.now() - t0;
      const last = res.length ? res[res.length - 1] : { columns: [], values: [] };
      return { columns: last.columns, rows: last.values, ms, changes: db.getRowsModified() };
    } finally {
      db.close();
    }
  }

  async function schemaInfo(name) {
    if (!schemaInfoCache[name]) {
      schemaInfoCache[name] = (async () => {
        const db = await openDb(name);
        try {
          const tables = db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")[0]?.values.map(v => v[0]) || [];
          return tables.map(t => {
            const cols = db.exec(`PRAGMA table_info("${t}")`)[0]?.values.map(v => ({ name: v[1], type: v[2], pk: v[5] > 0 })) || [];
            const count = db.exec(`SELECT COUNT(*) FROM "${t}"`)[0].values[0][0];
            return { name: t, cols, count };
          });
        } finally { db.close(); }
      })().catch(e => { delete schemaInfoCache[name]; throw e; });
    }
    return schemaInfoCache[name];
  }

  // ---- comparison ----
  function norm(v) {
    if (v === null || v === undefined) return '∅NULL';
    if (typeof v === 'number') return String(Math.round(v * 100) / 100);
    if (typeof v === 'bigint') return v.toString();
    if (v instanceof Uint8Array) return '[blob]';
    const s = String(v);
    if (/^-?\d+(\.\d+)?$/.test(s.trim())) return String(Math.round(Number(s) * 100) / 100);
    return s;
  }
  const rowKey = r => r.map(norm).join('␟');

  // Row order matters only when the outermost query has its own ORDER BY.
  // ORDER BY inside parentheses (subqueries, OVER(...) windows) does not count.
  function isOrdered(sql) {
    const s = String(sql).replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
    let depth = 0, quote = null;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quote) { if (c === quote) quote = null; continue; }
      if (c === "'" || c === '"' || c === '`') { quote = c; continue; }
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if (depth === 0 && (c === 'o' || c === 'O') && /^order\s+by\b/i.test(s.slice(i, i + 12)) && !/[\w$]/.test(s[i - 1] || ' ')) return true;
    }
    return false;
  }

  function compare(user, exp, ordered) {
    if (user.columns.length !== exp.columns.length) {
      return { ok: false, reason: `Expected ${exp.columns.length} columns (${exp.columns.join(', ')}), got ${user.columns.length}.` };
    }
    if (user.rows.length !== exp.rows.length) {
      return { ok: false, reason: `Expected ${exp.rows.length} rows, got ${user.rows.length}.` };
    }
    const u = user.rows.map(rowKey);
    const e = exp.rows.map(rowKey);
    if (ordered) {
      const bad = [];
      u.forEach((k, i) => { if (k !== e[i]) bad.push(i); });
      if (bad.length) {
        const sameSet = [...u].sort().join('\n') === [...e].sort().join('\n');
        return {
          ok: false, badRows: bad,
          reason: sameSet ? 'The rows are right but the order is not. Check ORDER BY and the tie-breaker.' : `Values differ from row ${bad[0] + 1} onwards.`,
        };
      }
    } else {
      const count = new Map();
      e.forEach(k => count.set(k, (count.get(k) || 0) + 1));
      const bad = [];
      u.forEach((k, i) => {
        const c = count.get(k);
        if (c) count.set(k, c - 1); else bad.push(i);
      });
      if (bad.length) return { ok: false, badRows: bad, reason: `${bad.length} highlighted row(s) are not in the expected output.` };
    }
    const sameNames = user.columns.every((c, i) => String(c).toLowerCase() === String(exp.columns[i]).toLowerCase());
    return { ok: true, note: sameNames ? '' : `Column names differ (expected ${exp.columns.join(', ')}) — use the names the question asks for in an interview.` };
  }

  function tableHTML(res, opts = {}) {
    const limit = opts.limit || 200;
    if (!res.columns.length) return `<div class="sql-msg info">Query ran and returned no rows${res.changes ? ` (${res.changes} row(s) modified)` : ''}.</div>`;
    const bad = new Set(opts.badRows || []);
    const head = res.columns.map(c => `<th>${esc(c)}</th>`).join('');
    const body = res.rows.slice(0, limit).map((r, i) =>
      `<tr${bad.has(i) ? ' class="diff"' : ''}>${r.map(v => v === null ? '<td class="null">NULL</td>' : `<td>${esc(v)}</td>`).join('')}</tr>`).join('');
    const cap = `${res.rows.length} row${res.rows.length === 1 ? '' : 's'}${res.rows.length > limit ? ` (first ${limit} shown)` : ''}${res.ms != null ? ` · ${res.ms.toFixed(1)} ms` : ''}`;
    return `${opts.title ? `<div class="result-cap"><b>${esc(opts.title)}</b> · ${cap}</div>` : `<div class="result-cap">${cap}</div>`}
      <div class="result-wrap"><table class="result"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function errHTML(e) { return `<div class="sql-msg err">${esc(e && e.message ? e.message : e)}</div>`; }

  async function schemaPanelHTML(name) {
    const info = await schemaInfo(name);
    return `<div class="small muted" style="margin-bottom:10px">Database <b>${esc(name)}</b> · "Preview" se kisi bhi table ki rows dekho.</div>
      <div class="schema-tables">${info.map(t => `
        <div class="schema-table">
          <div class="st-name"><span>${esc(t.name)}</span><button class="btn xs ghost" data-preview="${esc(t.name)}">Preview · ${t.count}</button></div>
          <ul>${t.cols.map(c => `<li>${c.pk ? '<b>' : ''}${esc(c.name)}${c.pk ? '</b><span class="pk">PK</span>' : ''} <span class="faint">${esc(c.type)}</span></li>`).join('')}</ul>
        </div>`).join('')}</div>
      <div class="schema-preview" style="margin-top:10px"></div>`;
  }

  function wireEditor(ta, onRun, onCheck) {
    ta.addEventListener('keydown', e => {
      if (e.key === 'Tab' && !e.shiftKey) {
        e.preventDefault();
        const { selectionStart: s, selectionEnd: en, value } = ta;
        ta.value = value.slice(0, s) + '  ' + value.slice(en);
        ta.selectionStart = ta.selectionEnd = s + 2;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (e.shiftKey && onCheck) onCheck(); else onRun();
      }
    });
  }

  function wireSchemaPanel(panel, schema) {
    panel.addEventListener('click', async e => {
      const b = e.target.closest('[data-preview]');
      if (!b) return;
      const out = panel.querySelector('.schema-preview');
      try {
        const res = await run(schema, `SELECT * FROM "${b.dataset.preview}" LIMIT 50`);
        out.innerHTML = tableHTML(res, { title: b.dataset.preview });
      } catch (err) { out.innerHTML = errHTML(err); }
    });
  }

  // ---- exercise widget ----
  function mountExercise(el, ex, hooks = {}) {
    const draft = (hooks.getDraft && hooks.getDraft(ex.id)) || '';
    const ordered = ex.ordered != null ? ex.ordered : isOrdered(ex.solution);
    el.innerHTML = `
      <div class="prose sql-prompt">${ex.promptHtml}</div>
      <div class="sql-meta">
        <span>Database <b>${esc(ex.schema)}</b></span><span>·</span><span>${ordered ? 'Row order <b>is checked</b>' : 'Row order is not checked'}</span>
        <button class="btn xs" data-a="schema">Show tables</button>
      </div>
      <div class="schema-panel" hidden></div>
      <textarea class="sql-editor" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="-- Apni query yahan likho, phir Ctrl/⌘ + Enter">${esc(draft)}</textarea>
      <div class="sql-actions">
        <button class="btn" data-a="run">Run</button>
        <button class="btn primary" data-a="check">Check answer</button>
        <button class="btn ghost" data-a="expected">Expected output</button>
        ${ex.hintHtml ? '<button class="btn ghost" data-a="hint">Hint</button>' : ''}
        <button class="btn ghost" data-a="solution">Solution</button>
        <span class="kbd-hint">Ctrl/⌘ Enter runs · add Shift to check</span>
      </div>
      <div class="sql-hint callout tip prose" style="max-width:none" hidden><div class="c-head">Hint</div>${ex.hintHtml || ''}</div>
      <div class="sql-solution" hidden></div>
      <div class="sql-out"></div>`;
    const ta = el.querySelector('.sql-editor');
    const out = el.querySelector('.sql-out');
    const panel = el.querySelector('.schema-panel');
    let expected = null;
    const getExpected = async () => (expected = expected || await run(ex.schema, ex.solution));

    ta.addEventListener('input', () => hooks.setDraft && hooks.setDraft(ex.id, ta.value));
    const doRun = async () => {
      if (!ta.value.trim()) { out.innerHTML = '<div class="sql-msg info">Write a query first.</div>'; return; }
      out.innerHTML = '<div class="sql-msg info">Running…</div>';
      try { out.innerHTML = tableHTML(await run(ex.schema, ta.value)); }
      catch (e) { out.innerHTML = errHTML(e); }
    };
    const doCheck = async () => {
      if (!ta.value.trim()) { out.innerHTML = '<div class="sql-msg info">Write a query first.</div>'; return; }
      out.innerHTML = '<div class="sql-msg info">Checking…</div>';
      let user;
      try { user = await run(ex.schema, ta.value); } catch (e) { out.innerHTML = errHTML(e); return; }
      let exp;
      try { exp = await getExpected(); } catch (e) { out.innerHTML = errHTML('The reference solution failed: ' + e.message); return; }
      const r = compare(user, exp, ordered);
      if (r.ok) {
        out.innerHTML = `<div class="sql-msg ok">Correct. ${esc(r.note)}</div>` + tableHTML(user, { title: 'Your output' });
        hooks.onCorrect && hooks.onCorrect(ex.id, el);
      } else {
        out.innerHTML = `<div class="sql-msg bad"><b>Not yet.</b> ${esc(r.reason)}</div>`
          + tableHTML(user, { title: 'Your output', badRows: r.badRows })
          + `<details class="disclosure" style="margin-top:12px"><summary>Show expected output</summary><div style="padding:0 14px 14px">${tableHTML(exp)}</div></details>`;
      }
    };
    wireEditor(ta, doRun, doCheck);
    wireSchemaPanel(panel, ex.schema);
    el.addEventListener('click', async e => {
      const b = e.target.closest('[data-a]');
      if (!b || !el.contains(b)) return;
      const a = b.dataset.a;
      if (a === 'run') doRun();
      else if (a === 'check') doCheck();
      else if (a === 'expected') {
        try { out.innerHTML = tableHTML(await getExpected(), { title: 'Expected output' }); } catch (err) { out.innerHTML = errHTML(err); }
      } else if (a === 'hint') el.querySelector('.sql-hint').hidden = !el.querySelector('.sql-hint').hidden;
      else if (a === 'solution') {
        const box = el.querySelector('.sql-solution');
        if (box.hidden) {
          box.innerHTML = `<div class="prose" style="max-width:none"><pre><code class="language-sql">${esc(ex.solution)}</code></pre></div>
            <div class="small muted" style="margin:-6px 0 12px">Solution dekh ke solve kiya? Rating mein "Couldn't solve" choose karna — revision jaldi aayegi.</div>`;
          const code = box.querySelector('code');
          if (window.hljs) try { window.hljs.highlightElement(code); } catch (_) { /* ignore */ }
        }
        box.hidden = !box.hidden;
      } else if (a === 'schema') {
        if (panel.hidden) {
          panel.hidden = false;
          panel.innerHTML = '<div class="small muted">Loading schema…</div>';
          try { panel.innerHTML = await schemaPanelHTML(ex.schema); } catch (err) { panel.innerHTML = errHTML(err); }
        } else panel.hidden = true;
      }
    });
  }

  // ---- free playground ----
  function mountPlayground(el, opts = {}) {
    const schema0 = opts.schema || 'company';
    el.innerHTML = `
      <div class="pg-layout">
        <div>
          <div class="row wrap" style="margin-bottom:12px">
            <label class="small muted" for="pgSchema">Database</label>
            <select id="pgSchema" style="flex:1;max-width:480px">${SCHEMAS.map(s => `<option value="${s.id}"${s.id === schema0 ? ' selected' : ''}>${esc(s.label)}</option>`).join('')}</select>
          </div>
          <textarea class="sql-editor" style="min-height:200px" spellcheck="false" autocapitalize="off">${esc(opts.initial || 'SELECT first_name, last_name, salary\nFROM employees\nORDER BY salary DESC\nLIMIT 5;')}</textarea>
          <div class="sql-actions">
            <button class="btn primary" data-a="run">Run query</button>
            <button class="btn ghost" data-a="clear">Clear</button>
            <span class="kbd-hint">Ctrl/⌘ Enter runs · every run uses a fresh database</span>
          </div>
          <div class="sql-out"></div>
        </div>
        <div class="schema-panel pg-side" style="margin:0"></div>
      </div>`;
    const ta = el.querySelector('.sql-editor');
    const out = el.querySelector('.sql-out');
    const sel = el.querySelector('#pgSchema');
    const side = el.querySelector('.schema-panel');
    const doRun = async () => {
      out.innerHTML = '<div class="sql-msg info">Running…</div>';
      try { out.innerHTML = tableHTML(await run(sel.value, ta.value)); } catch (e) { out.innerHTML = errHTML(e); }
    };
    const showSchema = async () => {
      side.innerHTML = '<div class="small muted">Loading…</div>';
      try {
        const info = await schemaInfo(sel.value);
        side.innerHTML = `<div class="strong small" style="margin-bottom:10px">Tables</div>` + info.map(t => `
          <div class="schema-table" style="margin-bottom:8px">
            <div class="st-name"><span>${esc(t.name)}</span><button class="btn xs ghost" data-q="${esc(t.name)}">Query · ${t.count}</button></div>
            <ul>${t.cols.map(c => `<li>${c.pk ? '<b>' : ''}${esc(c.name)}${c.pk ? '</b><span class="pk">PK</span>' : ''} <span class="faint">${esc(c.type)}</span></li>`).join('')}</ul>
          </div>`).join('');
      } catch (e) { side.innerHTML = errHTML(e); }
    };
    wireEditor(ta, doRun);
    sel.addEventListener('change', showSchema);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-a],[data-q]');
      if (!b) return;
      if (b.dataset.q) { ta.value = `SELECT *\nFROM ${b.dataset.q}\nLIMIT 50;`; doRun(); }
      else if (b.dataset.a === 'run') doRun();
      else if (b.dataset.a === 'clear') { ta.value = ''; out.innerHTML = ''; ta.focus(); }
    });
    showSchema();
  }

  window.SQLPG = { SCHEMAS, run, compare, isOrdered, tableHTML, schemaInfo, mountExercise, mountPlayground, preload: loadSqlJs };
})();
