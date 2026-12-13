// Config-block checks for tools/validate.mjs (Misc track: Docker, Kubernetes, AWS, shell).
//   ```json        must parse (JSON.parse). ```jsonc may also have // comments, trailing commas and several
//                  values one after another (a message stream).
//   ```yaml/yml    every document must parse (yaml@2, pinned in tools/package.json). A document with apiVersion + kind
//                  is checked as a Kubernetes manifest; one with a top-level `services` map as a Compose file.
//   ```dockerfile  every instruction is a known Dockerfile instruction, the first one is FROM (ARG may come first),
//                  exec-form CMD/ENTRYPOINT/RUN is a JSON array, COPY --from names an earlier stage or an image.
//   ```bash/sh     must pass `bash -n` (syntax only, nothing runs). Terminal transcripts with `$ ` prompts and
//                  output belong in ```text.
// `nocheck` in the info string skips a block. Each function returns a list of { line, msg } (line is 1-based within
// the block, 0 = whole block) and never throws.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

export const CONFIG_LANGS = { json: 'json', jsonc: 'jsonc', yaml: 'yaml', yml: 'yaml', dockerfile: 'dockerfile', Dockerfile: 'dockerfile', bash: 'bash', sh: 'bash', shell: 'bash' };

let YAML = null;
export function loadYaml(root) {
  try { YAML = createRequire(path.join(root, 'tools/package.json'))('yaml'); } catch { YAML = null; }
  return !!YAML;
}

// Remove the common leading indentation (blocks inside list items are indented).
function dedent(code) {
  const lines = code.split('\n');
  const ind = Math.min(...lines.filter(l => l.trim()).map(l => l.match(/^ */)[0].length));
  return Number.isFinite(ind) && ind > 0 ? lines.map(l => l.slice(ind)).join('\n') : code;
}

export function checkConfig(lang, code) {
  code = dedent(code);
  if (lang === 'json') return checkJson(code);
  if (lang === 'jsonc') return checkJson(stripJsonc(code), true);
  if (lang === 'yaml') return checkYaml(code);
  if (lang === 'dockerfile') return checkDockerfile(code);
  if (lang === 'bash') return checkBash(code);
  return [];
}

// Blank out // and /* */ comments outside strings (keeping line breaks), then drop trailing commas.
function stripJsonc(code) {
  let out = '', inStr = false;
  for (let i = 0; i < code.length; i++) {
    const c = code[i];
    if (inStr) { out += c; if (c === '\\') { out += code[++i] ?? ''; } else if (c === '"') inStr = false; continue; }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === '/' && code[i + 1] === '/') { while (i < code.length && code[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && code[i + 1] === '*') { i += 2; while (i < code.length && !(code[i] === '*' && code[i + 1] === '/')) { if (code[i] === '\n') out += '\n'; i++; } i++; continue; }
    out += c;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

function checkJson(code, many = false) {
  let off = 0;
  while (true) {
    const rest = code.slice(off);
    try { JSON.parse(rest); return []; }
    catch (e) {
      const pos = Number((e.message.match(/position (\d+)/) || [])[1]);
      // a second value right after a complete first one: parse the first, then go on (jsonc only)
      if (many && /non-whitespace character after JSON/.test(e.message) && Number.isFinite(pos)) {
        let ok = true;
        try { JSON.parse(rest.slice(0, pos)); } catch { ok = false; }
        if (ok) { off += pos; continue; }
      }
      const line = Number.isFinite(pos) ? code.slice(0, off + pos).split('\n').length : 0;
      return [{ line, msg: `JSON does not parse: ${e.message}` }];
    }
  }
}

function checkBash(code) {
  // <pid>, <namespace>: placeholders in docs, not redirections
  code = code.replace(/(^|[^<])<([a-z][a-z0-9_.-]*)>/gi, '$1__$2__');
  try { execFileSync('bash', ['-n'], { input: code, stdio: ['pipe', 'pipe', 'pipe'] }); return []; }
  catch (e) {
    const msg = String(e.stderr || e.message).trim().split('\n')[0];
    const line = Number((msg.match(/line (\d+):/) || [])[1]) || 0;
    return [{ line, msg: `bash syntax: ${msg.replace(/^bash: (line \d+: )?/, '')}` }];
  }
}

// ---------- YAML: Kubernetes manifests and Compose files ----------

// Current apiVersion per built-in kind (Kubernetes 1.3x). A built-in kind with any other apiVersion is an error:
// it catches removed versions such as extensions/v1beta1 Ingress or batch/v1beta1 CronJob.
const K8S = {
  'v1': ['Pod', 'Service', 'ConfigMap', 'Secret', 'Namespace', 'ServiceAccount', 'PersistentVolume',
    'PersistentVolumeClaim', 'LimitRange', 'ResourceQuota', 'Endpoints', 'Node', 'Event', 'List'],
  'apps/v1': ['Deployment', 'StatefulSet', 'DaemonSet', 'ReplicaSet', 'ControllerRevision'],
  'batch/v1': ['Job', 'CronJob'],
  'networking.k8s.io/v1': ['Ingress', 'IngressClass', 'NetworkPolicy'],
  'autoscaling/v2': ['HorizontalPodAutoscaler'],
  'policy/v1': ['PodDisruptionBudget'],
  'rbac.authorization.k8s.io/v1': ['Role', 'RoleBinding', 'ClusterRole', 'ClusterRoleBinding'],
  'storage.k8s.io/v1': ['StorageClass', 'CSIDriver', 'VolumeAttachment'],
  'discovery.k8s.io/v1': ['EndpointSlice'],
  'scheduling.k8s.io/v1': ['PriorityClass'],
  'coordination.k8s.io/v1': ['Lease'],
  'apiextensions.k8s.io/v1': ['CustomResourceDefinition'],
  'gateway.networking.k8s.io/v1': ['GatewayClass', 'Gateway', 'HTTPRoute', 'GRPCRoute'],
  'autoscaling.k8s.io/v1': ['VerticalPodAutoscaler'],
};
const KIND_API = {};
for (const [api, kinds] of Object.entries(K8S)) for (const k of kinds) (KIND_API[k] ||= []).push(api);
KIND_API.HorizontalPodAutoscaler.push('autoscaling/v1');
const WORKLOADS = new Set(['Deployment', 'StatefulSet', 'DaemonSet', 'ReplicaSet', 'Job', 'CronJob', 'Pod']);
const isMap = v => v && typeof v === 'object' && !Array.isArray(v);

function podSpecOf(doc) {
  if (doc.kind === 'Pod') return { spec: doc.spec, labels: doc.metadata?.labels };
  if (doc.kind === 'CronJob') {
    const t = doc.spec?.jobTemplate?.spec?.template;
    return { spec: t?.spec, labels: t?.metadata?.labels };
  }
  const t = doc.spec?.template;
  return { spec: t?.spec, labels: t?.metadata?.labels };
}

function checkContainers(where, list, out, required) {
  if (!Array.isArray(list)) { if (required) out.push(`${where}: needs a non-empty containers list`); return; }
  if (required && !list.length) out.push(`${where}: containers list is empty`);
  const names = new Set();
  for (const c of list) {
    if (!isMap(c)) { out.push(`${where}: a container must be a map`); continue; }
    if (!c.name) out.push(`${where}: container without a name`);
    else if (names.has(c.name)) out.push(`${where}: duplicate container name "${c.name}"`);
    else names.add(c.name);
    if (!c.image) out.push(`${where}: container "${c.name || '?'}" has no image`);
    for (const p of c.ports || []) if (!Number.isInteger(p?.containerPort)) out.push(`${where}: container "${c.name}" port needs an integer containerPort`);
    for (const pr of ['livenessProbe', 'readinessProbe', 'startupProbe']) {
      const p = c[pr];
      if (p && !['httpGet', 'tcpSocket', 'exec', 'grpc'].some(k => k in p)) out.push(`${where}: ${pr} of "${c.name}" needs httpGet, tcpSocket, exec or grpc`);
    }
  }
}

function checkK8s(doc, out) {
  const { apiVersion, kind } = doc;
  const name = `${kind} ${doc.metadata?.name || '?'}`;
  if (KIND_API[kind] && !KIND_API[kind].includes(apiVersion)) {
    out.push(`${kind} uses apiVersion "${apiVersion}"; current: ${KIND_API[kind].join(' or ')}`);
    return;
  }
  if (!KIND_API[kind] && K8S[apiVersion]) out.push(`unknown kind "${kind}" for apiVersion ${apiVersion}`);
  if (kind === 'List') return;
  if (!doc.metadata?.name && !doc.metadata?.generateName) out.push(`${kind} needs metadata.name`);
  if (WORKLOADS.has(kind)) {
    const { spec, labels } = podSpecOf(doc);
    if (!isMap(spec)) { out.push(`${name}: missing pod template spec`); return; }
    checkContainers(name, spec.containers, out, true);
    checkContainers(name, spec.initContainers, out, false);
    if (!['Pod', 'Job', 'CronJob'].includes(kind)) {
      const sel = doc.spec?.selector?.matchLabels;
      if (!isMap(sel) && !doc.spec?.selector?.matchExpressions) out.push(`${name}: spec.selector.matchLabels is required`);
      else if (isMap(sel)) {
        for (const [k, v] of Object.entries(sel)) {
          if (labels?.[k] !== v) out.push(`${name}: selector ${k}=${v} does not match the pod template labels`);
        }
      }
    }
    if (kind === 'CronJob' && typeof doc.spec?.schedule !== 'string') out.push(`${name}: spec.schedule is required`);
  }
  if (kind === 'Service') {
    const ports = doc.spec?.ports;
    if (doc.spec?.type !== 'ExternalName') {
      if (!Array.isArray(ports) || !ports.length) out.push(`${name}: spec.ports is required`);
      for (const p of ports || []) if (!Number.isInteger(p?.port)) out.push(`${name}: each port needs an integer port`);
      if (Array.isArray(ports) && ports.length > 1 && ports.some(p => !p.name)) out.push(`${name}: with more than one port every port needs a name`);
    }
  }
  if (kind === 'ConfigMap' && doc.data) {
    for (const [k, v] of Object.entries(doc.data)) if (typeof v !== 'string') out.push(`${name}: data.${k} must be a string (quote numbers and booleans)`);
  }
  if (kind === 'HorizontalPodAutoscaler' && apiVersion === 'autoscaling/v2') {
    if (!doc.spec?.scaleTargetRef?.name) out.push(`${name}: spec.scaleTargetRef is required`);
    if (!Number.isInteger(doc.spec?.maxReplicas)) out.push(`${name}: spec.maxReplicas is required`);
  }
}

// Within one block: a Service's selector should select the pods of a workload defined in the same block.
function crossCheck(docs, out) {
  const pods = docs.filter(d => WORKLOADS.has(d.kind)).map(d => podSpecOf(d).labels || {});
  if (!pods.length) return;
  for (const s of docs.filter(d => d.kind === 'Service' && isMap(d.spec?.selector))) {
    const ok = pods.some(l => Object.entries(s.spec.selector).every(([k, v]) => l[k] === v));
    if (!ok) out.push(`Service ${s.metadata?.name}: selector ${JSON.stringify(s.spec.selector)} matches no pod template in this block`);
  }
}

function checkCompose(doc, out) {
  if ('version' in doc) out.push('Compose: the top-level `version` key is obsolete (Compose Specification); remove it');
  for (const [svc, def] of Object.entries(doc.services)) {
    if (!isMap(def)) { out.push(`Compose service "${svc}" must be a map`); continue; }
    if (!def.image && !def.build) out.push(`Compose service "${svc}" needs image or build`);
    for (const dep of Array.isArray(def.depends_on) ? def.depends_on : Object.keys(def.depends_on || {})) {
      if (!(dep in doc.services)) out.push(`Compose service "${svc}" depends_on unknown service "${dep}"`);
    }
  }
}

function checkYaml(code) {
  if (!YAML) return [];
  const res = [];
  const lineOf = off => code.slice(0, off).split('\n').length;
  const docs = YAML.parseAllDocuments(code, { prettyErrors: false });
  const values = [];
  for (const d of docs) {
    for (const e of d.errors) res.push({ line: e.pos ? lineOf(e.pos[0]) : 0, msg: `YAML: ${e.message.split('\n')[0]}` });
    if (d.errors.length) continue;
    const v = d.toJS({ maxAliasCount: 100 });
    if (!isMap(v)) continue;
    const at = d.contents?.range ? lineOf(d.contents.range[0]) : 0;
    const out = [];
    if (typeof v.apiVersion === 'string' && typeof v.kind === 'string') { checkK8s(v, out); values.push(v); }
    else if (isMap(v.services)) checkCompose(v, out);
    for (const msg of out) res.push({ line: at, msg });
  }
  const out = [];
  crossCheck(values, out);
  for (const msg of out) res.push({ line: 0, msg });
  return res;
}

// ---------- Dockerfile ----------
const INSTR = new Set(['FROM', 'RUN', 'CMD', 'LABEL', 'MAINTAINER', 'EXPOSE', 'ENV', 'ADD', 'COPY', 'ENTRYPOINT',
  'VOLUME', 'USER', 'WORKDIR', 'ARG', 'ONBUILD', 'STOPSIGNAL', 'HEALTHCHECK', 'SHELL']);

function checkDockerfile(code) {
  const res = [];
  const lines = code.split('\n');
  const stages = [];
  let first = null, i = 0, directives = true;
  while (i < lines.length) {
    const start = i;
    let line = lines[i++];
    const t = line.trim();
    if (!t) { directives = false; continue; }
    if (t.startsWith('#')) {
      if (directives && !/^#\s*(syntax|escape|check)\s*=/.test(t)) directives = false;
      continue;
    }
    directives = false;
    // join continuation lines (comment lines inside a continuation are skipped, as Docker does)
    while (/\\\s*$/.test(line) && i < lines.length) {
      const next = lines[i++];
      if (next.trim().startsWith('#')) continue;
      line = line.replace(/\\\s*$/, ' ') + next;
    }
    // heredocs: RUN <<EOF ... EOF, COPY <<EOF /path ... EOF
    for (const h of [...line.matchAll(/<<(-?)["']?([A-Za-z_][A-Za-z0-9_]*)["']?/g)]) {
      const term = h[2];
      while (i < lines.length && (h[1] ? lines[i].trim() : lines[i]) !== term) i++;
      if (i >= lines.length) res.push({ line: start + 1, msg: `heredoc <<${term} is never closed` });
      i++;
    }
    const m = line.trim().match(/^(\S+)\s*(.*)$/);
    const ins = m[1].toUpperCase(), rest = m[2];
    if (!INSTR.has(ins)) { res.push({ line: start + 1, msg: `unknown Dockerfile instruction "${m[1]}"` }); continue; }
    if (m[1] !== ins) res.push({ line: start + 1, msg: `write instructions in upper case ("${ins}")` });
    if (!first && ins !== 'ARG') { first = ins; if (ins !== 'FROM') res.push({ line: start + 1, msg: 'the first instruction must be FROM (only ARG may come before it)' }); }
    if (ins === 'MAINTAINER') res.push({ line: start + 1, msg: 'MAINTAINER is deprecated; use LABEL org.opencontainers.image.authors=...' });
    if (ins === 'FROM') {
      const f = rest.match(/^(?:--platform=\S+\s+)?(\S+)(?:\s+[Aa][Ss]\s+(\S+))?\s*$/);
      if (!f) res.push({ line: start + 1, msg: `cannot read FROM "${rest}"` });
      else stages.push(f[2] ? f[2].toLowerCase() : null);
    }
    if (['CMD', 'ENTRYPOINT', 'RUN', 'SHELL'].includes(ins) && rest.startsWith('[')) {
      let arr; try { arr = JSON.parse(rest); } catch { arr = null; }
      if (!Array.isArray(arr) || arr.some(a => typeof a !== 'string')) res.push({ line: start + 1, msg: `${ins} exec form must be a JSON array of double-quoted strings` });
    }
    if (ins === 'COPY' || ins === 'ADD') {
      const from = rest.match(/--from=(\S+)/);
      if (from) {
        const v = from[1].toLowerCase();
        const known = stages.includes(v) || (/^\d+$/.test(v) && Number(v) < stages.length) || /[/:.]/.test(v);
        if (!known) res.push({ line: start + 1, msg: `COPY --from=${from[1]}: no earlier stage with that name` });
      }
      const args = rest.replace(/--\S+/g, '').trim().split(/\s+/).filter(Boolean);
      if (!rest.includes('<<') && !rest.startsWith('[') && args.length < 2) res.push({ line: start + 1, msg: `${ins} needs a source and a destination` });
    }
    if (ins === 'EXPOSE' && !/^(\$\{?\w+\}?|\d+(-\d+)?(\/(tcp|udp))?)(\s+(\$\{?\w+\}?|\d+(-\d+)?(\/(tcp|udp))?))*$/.test(rest.trim())) {
      res.push({ line: start + 1, msg: `EXPOSE "${rest}" is not a port list` });
    }
  }
  if (!first) res.push({ line: 0, msg: 'Dockerfile has no FROM' });
  return res;
}
