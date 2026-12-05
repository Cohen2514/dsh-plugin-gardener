import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { resolveProfileDir } from './paths.js';
import { loadCatalog } from './catalog.js';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.now();

export const CORE_TOOLS = new Set([
  'read', 'write', 'edit', 'bash', 'glob', 'grep', 'web_search', 'web_fetch',
  'todo_write', 'ask_user_question', 'present', 'subagent', 'subagent_fork',
  'send_message', 'list_agents', 'wait_agent', 'list_subagent_models',
  'job_kill', 'job_list', 'job_output', 'schedule_create', 'schedule_edit',
  'schedule_list', 'schedule_view', 'create_goal', 'get_goal', 'update_goal',
  'skill', 'working_directory', 'load_workspace_dependencies', 'plugin_manager',
  'read_image', 'workflow',
]);

const KNOWN_TOOL_PACKAGES = [
  { re: /^(compress|decompress|search_context|acp_)/, pkg: 'billion-context' },
  { re: /^dsh_im_/, pkg: '@xmanrui/dsh-im' },
];

const INFRA_PACKAGES = new Set(['dshmarket', 'billion-context', 'dsh-context']);
const SELF_PACKAGE = 'dsh-plugin-gardener';
const EXPERIENCE_CATEGORIES = new Set(['ui', 'theme', 'fun', 'notify', 'voice', 'docs']);

export const BUCKET_ORDER = [
  'mainstay', 'keep', 'keep-infra', 'keep-experience', 'keep-project',
  'watch-new', 'disable', 'remove', 'disabled-used',
];

export const BUCKET_LABEL = {
  mainstay: '主力',
  keep: '保留',
  'keep-infra': '保留 · 基础设施',
  'keep-experience': '保留 · 体验型',
  'keep-project': '保留 · 项目型',
  'watch-new': '观察 · 新装',
  disable: '可停用',
  remove: '可删',
  'disabled-used': '已停用但用过',
};

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function walk(dir, predicate, acc = [], budget = { n: 0, max: 20000 }) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (budget.n++ > budget.max) break;
    const file = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.git') continue;
      walk(file, predicate, acc, budget);
    } else if (entry.isFile() && predicate(file)) {
      acc.push(file);
    }
  }
  return acc;
}

function dirSize(dir) {
  let total = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const file = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(file);
      else if (entry.isFile()) {
        try {
          total += fs.statSync(file).size;
        } catch {
          // A file can disappear while the profile is being changed.
        }
      }
    }
  }
  return total;
}

export function parsePatch(file) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const entries = [];
  let current = null;
  for (const line of lines) {
    if (/^\s*-\s+(id|name):/.test(line)) {
      current = {};
      entries.push(current);
    }
    if (!current) continue;
    const match = line.match(/^\s*(id|name|disabled):\s*(.+?)\s*$/);
    if (!match) continue;
    let value = match[2].replace(/\s+#.*$/, '').trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    current[match[1]] = match[1] === 'disabled' ? value === 'true' : value;
  }
  return entries;
}

function buildCorpus(dir) {
  const files = walk(dir, (file) => /\.(m?js|cjs|ts|tsx|json)$/.test(file) && !/\/(docs?|test|tests|__tests__|coverage|assets)\//.test(file));
  let corpus = '';
  for (const file of files.slice(0, 900)) {
    if (corpus.length > 8_000_000) break;
    let stat;
    try {
      stat = fs.statSync(file);
    } catch {
      continue;
    }
    if (stat.size > 1_500_000) continue;
    try {
      corpus += `${fs.readFileSync(file, 'utf8')}\n`;
    } catch {
      // Ignore unreadable source files.
    }
  }
  return corpus;
}

export function formatSize(bytes) {
  if (!bytes) return '0 MB';
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

export function formatAge(timestamp, now = NOW) {
  if (!timestamp) return 'never';
  const ms = now - timestamp;
  if (ms < 0) return 'just now';
  const hours = ms / 3_600_000;
  if (hours < 1) return 'just now';
  if (hours < 24) return `${Math.round(hours)}h ago`;
  const days = hours / 24;
  if (days < 30) return `${Math.round(days)}d ago`;
  if (days < 365) return `${Math.round(days / 30)}mo ago`;
  return `${Math.round(days / 365)}y ago`;
}

export function toolHint(name) {
  if (name.startsWith('office_')) return 'built-in office skill';
  if (name === 'context') return 'possible built-in context tool';
  return null;
}

export function loadProfile(profileDir) {
  const manifestPath = path.join(profileDir, 'package.json');
  const manifest = readJson(manifestPath);
  if (!manifest) throw new Error(`profile manifest not found: ${manifestPath}`);
  const deps = Object.keys(manifest.dependencies || {});
  const bundles = manifest.dsh?.profile?.bundles || [];
  const patchEntries = parsePatch(path.join(profileDir, 'cordis.patch.yml'));
  const packages = [];
  for (const name of deps) {
    const dir = path.join(profileDir, 'node_modules', name);
    if (!fs.existsSync(dir)) continue;
    const meta = readJson(path.join(dir, 'package.json')) || { name };
    let stat;
    try {
      stat = fs.statSync(dir);
    } catch {
      stat = { birthtimeMs: 0, mtimeMs: 0 };
    }
    const installedAt = stat.birthtimeMs || stat.mtimeMs || Date.now();
    const patchDisabled = patchEntries.some((entry) =>
      entry.disabled === true && typeof entry.name === 'string' &&
      (entry.name === name || entry.name.startsWith(`${name}/`)));
    packages.push({
      name,
      dir,
      meta,
      size: dirSize(dir),
      selected: bundles.includes(name),
      enabled: bundles.includes(name) && !patchDisabled,
      patchDisabled,
      installedDays: Math.max(0, Math.floor((Date.now() - installedAt) / DAY)),
    });
  }
  return { manifest, bundles, packages, patchEntries, profileDir };
}

function findZstd() {
  const candidates = [
    process.env.ZSTD_BIN,
    '/Applications/anaconda3/bin/zstd',
    '/opt/homebrew/bin/zstd',
    '/usr/local/bin/zstd',
  ];
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) return candidate;
  }
  try {
    return execFileSync('which', ['zstd'], { encoding: 'utf8' }).trim();
  } catch {
    return null;
  }
}

export function decompressSession(file) {
  const buffer = fs.readFileSync(file);
  const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
  const starts = [];
  let index = 0;
  while ((index = buffer.indexOf(magic, index)) !== -1) {
    starts.push(index);
    index += 4;
  }
  if (starts.length <= 1) return zlib.zstdDecompressSync(buffer).toString('utf8');
  const chunks = [];
  let failed = false;
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1] : buffer.length;
    try {
      chunks.push(zlib.zstdDecompressSync(buffer.subarray(starts[i], end)).toString('utf8'));
    } catch {
      failed = true;
      break;
    }
  }
  if (!failed) return chunks.join('\n');
  const binary = findZstd();
  if (!binary) throw new Error('multi-frame zstd session found, but no zstd binary is available');
  return execFileSync(binary, ['-dc', file], { maxBuffer: 512 * 1024 * 1024 }).toString('utf8');
}

export function sessionsRoot() {
  const home = process.env.DSH_HOME || path.join(process.env.HOME || '', '.dsh');
  return path.join(home, 'sessions');
}

export function loadSessions({ days = 30, root = sessionsRoot(), now = NOW } = {}) {
  const files = walk(root, (file) => file.endsWith('session.v4.jsonl.zstd'));
  const toolAgg = new Map();
  const sessions = [];
  let totalEvents = 0;
  let parsedFiles = 0;
  for (const file of files) {
    let content;
    try {
      content = decompressSession(file);
    } catch {
      continue;
    }
    parsedFiles++;
    let meta = null;
    let calls = 0;
    for (const line of content.split('\n')) {
      if (!line) continue;
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        continue;
      }
      totalEvents++;
      if (event.type === 'session') {
        meta = event;
        continue;
      }
      if (event.type !== 'tool/call' || !event.data?.name) continue;
      const name = event.data.name;
      const time = Number(event.time) || 0;
      let aggregate = toolAgg.get(name);
      if (!aggregate) {
        aggregate = {
          name,
          count: 0,
          callsWindow: 0,
          calls90: 0,
          first: 0,
          last: 0,
          sessions: new Set(),
          sessionLast: new Map(),
          cwds: new Set(),
        };
        toolAgg.set(name, aggregate);
      }
      aggregate.count++;
      calls++;
      if (time >= now - days * DAY) aggregate.callsWindow++;
      if (time >= now - 90 * DAY) aggregate.calls90++;
      if (!aggregate.first || time < aggregate.first) aggregate.first = time;
      if (time > aggregate.last) aggregate.last = time;
      aggregate.sessions.add(file);
      aggregate.sessionLast.set(file, Math.max(aggregate.sessionLast.get(file) || 0, time));
      if (meta?.cwd) aggregate.cwds.add(meta.cwd);
    }
    sessions.push({ file, cwd: meta?.cwd || null, id: meta?.id || null, calls });
  }
  return { toolAgg, sessions, totalEvents, parsedFiles, totalFiles: files.length };
}

export function mapTools(toolAgg, packages) {
  const packageByName = new Map(packages.map((plugin) => [plugin.name, plugin]));
  const mapping = new Map();
  const names = [...toolAgg.keys()].filter((name) => !CORE_TOOLS.has(name));

  for (const name of names) {
    for (const known of KNOWN_TOOL_PACKAGES) {
      if (known.re.test(name) && packageByName.has(known.pkg)) {
        mapping.set(name, known.pkg);
        break;
      }
    }
  }

  const unknownNames = names.filter((name) => !mapping.has(name));
  if (unknownNames.length) {
    const corpora = new Map();
    for (const plugin of packages) corpora.set(plugin.name, buildCorpus(plugin.dir));
    for (const name of unknownNames) {
      let best = null;
      let bestScore = 0;
      let tie = false;
      for (const [packageName, corpus] of corpora) {
        let score = 0;
        if (corpus.includes(`'${name}'`) || corpus.includes(`"${name}"`) || corpus.includes(`\`${name}\``)) score = 2;
        else if (corpus.includes(name)) score = 1;
        if (score > bestScore) {
          best = packageName;
          bestScore = score;
          tie = false;
        } else if (score === bestScore && score > 0) {
          tie = true;
        }
      }
      if (best && !tie) mapping.set(name, best);
    }
  }

  for (const plugin of packages) {
    plugin.tools = [];
    plugin.callsWindow = 0;
    plugin.calls90 = 0;
    plugin.lastUsed = 0;
    plugin.sessionsWindow = new Set();
    plugin.cwds = new Set();
  }
  for (const [tool, packageName] of mapping) {
    const aggregate = toolAgg.get(tool);
    const plugin = packageByName.get(packageName);
    if (!aggregate || !plugin) continue;
    plugin.tools.push(tool);
    plugin.callsWindow += aggregate.callsWindow;
    plugin.calls90 += aggregate.calls90;
    plugin.lastUsed = Math.max(plugin.lastUsed, aggregate.last);
    for (const [session, time] of aggregate.sessionLast) {
      if (time >= NOW - 30 * DAY) plugin.sessionsWindow.add(session);
    }
    for (const cwd of aggregate.cwds) plugin.cwds.add(cwd);
  }
  for (const plugin of packages) {
    plugin.tools.sort();
  }
  const unresolved = names.filter((name) => !mapping.has(name));
  return { mapping, unknown: unresolved };
}

export function indexCatalog(plugins) {
  const map = new Map();
  for (const plugin of plugins || []) {
    if (plugin.npm) map.set(plugin.npm, plugin);
    if (plugin.name && !map.has(plugin.name)) map.set(plugin.name, plugin);
  }
  return map;
}

export function categoryOf(plugin) {
  return plugin.cat?.category || plugin.meta?.dsh?.category || '';
}

export function enrich(packages, catalog, { intents = {}, days = 30, now = NOW } = {}) {
  for (const plugin of packages) {
    const npmName = plugin.meta?.name || plugin.name;
    plugin.cat = catalog.get(npmName) || catalog.get(plugin.name) || null;
    plugin.category = categoryOf(plugin);
    const capabilities = new Set([
      ...(plugin.cat?.capabilities || []),
      ...(plugin.meta?.dsh?.capabilities || []),
      ...(plugin.meta?.capabilities || []),
    ]);
    plugin.capabilities = [...capabilities];
    plugin.risks = [];
    if (capabilities.has('credentials') && capabilities.has('network')) plugin.risks.push('reads credentials/secrets + network');
    if (capabilities.has('shell') && capabilities.has('network')) plugin.risks.push('shell + network');
    if (capabilities.has('fs-write') && capabilities.has('network')) plugin.risks.push('writes files + network');
    if (plugin.patchDisabled) plugin.risks.push('disabled by profile patch');
    plugin.redLines = plugin.cat?.redLines || [];
    plugin.dshRequirement = plugin.meta?.engines?.dsh || null;
    plugin.isSelf = plugin.name === SELF_PACKAGE;
    plugin.isInfra = INFRA_PACKAGES.has(plugin.name);
    plugin.isInteractive = EXPERIENCE_CATEGORIES.has(plugin.category) ||
      Boolean(plugin.meta?.dsh?.client) || Boolean(plugin.meta?.dsh?.ui);
    plugin.intent = intents[plugin.name] || null;
    plugin.bucket = classify(plugin, { days, now });
    plugin.reason = reasonFor(plugin);
    plugin.confidence = confidenceFor(plugin);
  }
  return packages;
}

function intentKind(plugin) {
  return plugin.intent?.kind || '';
}

export function classify(plugin, { days = 30, now = NOW } = {}) {
  const lastDays = plugin.lastUsed ? (now - plugin.lastUsed) / DAY : Infinity;
  if (plugin.isSelf) return 'keep-infra';
  if (!plugin.enabled) {
    if (plugin.calls90 > 0) return 'disabled-used';
    if (plugin.isInteractive) return 'keep-experience';
    if (plugin.isInfra) return 'keep-infra';
    return 'remove';
  }
  if (plugin.callsWindow >= 5 || plugin.sessionsWindow.size >= 3) return 'mainstay';
  if (plugin.callsWindow >= 1) return 'keep';
  if (plugin.isInfra) return 'keep-infra';
  if (plugin.isInteractive) return 'keep-experience';
  if (intentKind(plugin) === 'project') return 'keep-project';
  if (intentKind(plugin) === 'trial' && plugin.intent?.at && now - plugin.intent.at <= 30 * DAY) return 'watch-new';
  if (lastDays <= 30) return 'keep';
  if (plugin.installedDays <= 14) return 'watch-new';
  if (intentKind(plugin) === 'season') return 'keep';
  return 'disable';
}

function reasonFor(plugin) {
  if (plugin.isSelf) return 'this plugin itself';
  if (!plugin.enabled) {
    if (plugin.calls90 > 0) return `disabled, but ${plugin.calls90} calls in the last 90 days`;
    if (plugin.isInteractive) return 'disabled; UI/experience plugin: tool calls cannot judge it';
    return 'disabled and no calls in 90 days';
  }
  if (plugin.bucket === 'mainstay') return `${plugin.callsWindow} calls across ${plugin.sessionsWindow.size} sessions this window`;
  if (plugin.bucket === 'keep') return `${plugin.callsWindow} calls this window`;
  if (plugin.bucket === 'keep-infra') return 'infrastructure: no tool calls is normal';
  if (plugin.bucket === 'keep-experience') return 'UI/experience plugin: tool calls cannot judge it';
  if (plugin.bucket === 'keep-project') return 'tagged as project-bound';
  if (plugin.bucket === 'watch-new') return plugin.intent?.kind === 'trial' ? 'trial within 30 days' : 'installed recently';
  if (plugin.bucket === 'disable') return `no calls this window; last used ${formatAge(plugin.lastUsed)}`;
  return 'not selected by the profile';
}

function confidenceFor(plugin) {
  if (plugin.bucket === 'mainstay' || plugin.bucket === 'keep') return 'high';
  if (plugin.bucket === 'keep-infra' || plugin.bucket === 'keep-experience') return 'medium';
  if (plugin.bucket === 'disabled-used') return 'high';
  if (plugin.tools.length === 0) return 'low';
  return 'medium';
}

export function evidence(plugin) {
  if (plugin.isSelf) return 'this plugin itself';
  if (!plugin.tools.length) {
    if (plugin.isInfra) return '0 calls (infrastructure)';
    if (plugin.isInteractive) return '0 calls (UI/experience; judge subjectively)';
    return `0 calls / last used ${formatAge(plugin.lastUsed)}`;
  }
  const sessions = typeof plugin.sessionsWindow === 'number'
    ? plugin.sessionsWindow
    : plugin.sessionsWindow?.size || 0;
  return `${plugin.callsWindow} calls / ${sessions} sessions / last used ${formatAge(plugin.lastUsed)}`;
}

export function serialize(plugin) {
  return {
    name: plugin.name,
    version: plugin.meta?.version || '',
    description: plugin.meta?.description || plugin.cat?.descriptionEn || '',
    enabled: plugin.enabled,
    selected: plugin.selected,
    patchDisabled: plugin.patchDisabled,
    installedDays: plugin.installedDays,
    sizeMB: Math.round((plugin.size / 1024 ** 2) * 10) / 10,
    category: plugin.category || 'unknown',
    capabilities: plugin.capabilities,
    risks: plugin.risks,
    redLines: plugin.redLines,
    tools: plugin.tools,
    callsWindow: plugin.callsWindow,
    calls90: plugin.calls90,
    sessionsWindow: plugin.sessionsWindow.size,
    lastUsed: plugin.lastUsed || null,
    intent: plugin.intent,
    bucket: plugin.bucket,
    reason: plugin.reason,
    confidence: plugin.confidence,
    evidence: evidence(plugin),
    catalog: plugin.cat
      ? {
          npm: plugin.cat.npm,
          url: plugin.cat.url,
          stars: plugin.cat.stars,
          downloads: plugin.cat.downloads,
          added: plugin.cat.added,
        }
      : null,
  };
}

/**
 * Read-only audit of the installed profile. It never enables, disables,
 * installs, or uninstalls anything.
 */
export async function audit({
  profile,
  profileDir,
  days = 30,
  catalogUrl,
  refreshCatalog = false,
  useCatalog = true,
  state = {},
  signal,
} = {}) {
  const dir = profileDir || resolveProfileDir(profile);
  const profileData = loadProfile(dir);
  const sessionData = loadSessions({ days });
  const { mapping, unknown } = mapTools(sessionData.toolAgg, profileData.packages);

  let catalog = new Map();
  let catalogInfo = { loaded: false, count: 0, updated: '', warning: '' };
  if (useCatalog) {
    try {
      const data = await loadCatalog({ url: catalogUrl, refresh: refreshCatalog, signal });
      catalog = indexCatalog(data.plugins);
      catalogInfo = {
        loaded: true,
        count: data.plugins.length,
        updated: data.updated || '',
        warning: data.warning || '',
      };
    } catch (error) {
      catalogInfo.warning = error.message;
    }
  }

  enrich(profileData.packages, catalog, { intents: state.intents || {}, days });
  const packages = profileData.packages.map(serialize);
  const summary = {};
  for (const bucket of BUCKET_ORDER) summary[bucket] = packages.filter((plugin) => plugin.bucket === bucket).length;

  return {
    generatedAt: new Date().toISOString(),
    profile: profile || process.env.DSH_PROFILE || 'desktop',
    profileDir: dir,
    windowDays: days,
    catalog: catalogInfo,
    sessions: {
      totalFiles: sessionData.totalFiles,
      parsedFiles: sessionData.parsedFiles,
      totalEvents: sessionData.totalEvents,
    },
    summary,
    packages,
    unknownTools: unknown.map((name) => ({ name, hint: toolHint(name) })),
    mapping: Object.fromEntries(mapping),
  };
}
