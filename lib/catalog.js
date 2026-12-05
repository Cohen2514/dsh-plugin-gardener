import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { cacheDir } from './paths.js';

export const DEFAULT_CATALOG_URL = 'https://awesome-dsh-plugin.com/plugins.json';
const CACHE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

function cacheFiles() {
  const dir = cacheDir();
  return {
    current: path.join(dir, 'catalog.json.gz'),
    previous: path.join(dir, 'catalog-prev.json.gz'),
  };
}

function readCache(file) {
  try {
    const parsed = JSON.parse(gunzipSync(fs.readFileSync(file)).toString('utf8'));
    if (!parsed || !Array.isArray(parsed.plugins)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCache(file, payload) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(temp, gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'), { level: 6 }));
  fs.renameSync(temp, file);
}

function asArray(value) {
  return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
}

function text(value) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return value.en || value.zh || '';
  return '';
}

/** Normalize one catalog row without trusting optional fields. */
export function normalizePlugin(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  const npm = typeof raw.npm === 'string' ? raw.npm.trim() : '';
  if (!name && !url && !npm) return null;
  const description = raw.description;
  return {
    key: npm || url || name,
    name,
    owner: typeof raw.owner === 'string' ? raw.owner : '',
    url,
    page: typeof raw.page === 'string' ? raw.page : '',
    category: typeof raw.category === 'string' ? raw.category : 'unknown',
    descriptionEn: text(description),
    descriptionZh: description && typeof description === 'object' && typeof description.zh === 'string' ? description.zh : '',
    npm,
    version: typeof raw.version === 'string' ? raw.version : '',
    stars: Number.isFinite(Number(raw.stars)) ? Number(raw.stars) : 0,
    downloads: Number.isFinite(Number(raw.downloads)) ? Number(raw.downloads) : 0,
    capabilities: asArray(raw.capabilities),
    redLines: asArray(raw.capabilityRedLines),
    install: typeof raw.install === 'string' ? raw.install : '',
    added: typeof raw.added === 'string' ? raw.added : '',
    icon: typeof raw.icon === 'string' ? raw.icon : '',
    tarball: typeof raw.tarball === 'string' ? raw.tarball : '',
  };
}

export function dedupePlugins(plugins) {
  const byBase = new Map();
  for (const plugin of plugins) {
    if (!plugin) continue;
    // A suite is often published as several sub-packages under one repository.
    const base = (plugin.url || plugin.key)
      .replace(/#.*$/, '')
      .replace(/\/(tree|blob)\/.*$/, '')
      .replace(/\/+$/, '')
      .toLowerCase();
    const previous = byBase.get(base);
    if (!previous) {
      byBase.set(base, plugin);
      continue;
    }
    const better =
      (plugin.npm ? 1 : 0) - (previous.npm ? 1 : 0) ||
      plugin.downloads - previous.downloads ||
      plugin.stars - previous.stars;
    if (better > 0) byBase.set(base, plugin);
  }
  return [...byBase.values()];
}

async function fetchCatalog(url, signal) {
  const timeout = AbortSignal.timeout(30_000);
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const response = await fetch(url, {
    signal: requestSignal,
    headers: {
      accept: 'application/json',
      'user-agent': 'dsh-plugin-gardener/0.1.0',
    },
  });
  if (!response.ok) throw new Error(`catalog HTTP ${response.status}`);
  const data = await response.json();
  const rawPlugins = Array.isArray(data) ? data : data?.plugins;
  if (!Array.isArray(rawPlugins)) throw new Error('catalog has no plugins array');
  const plugins = dedupePlugins(rawPlugins.map(normalizePlugin).filter(Boolean));
  const updated = typeof data?.updated === 'string' ? data.updated : '';
  return { plugins, updated, count: plugins.length };
}

/**
 * Load the community catalog with a local gzip cache. A network or parse
 * failure falls back to the cache and reports the failure instead of losing
 * the previous snapshot.
 */
export async function loadCatalog({ url = DEFAULT_CATALOG_URL, refresh = false, signal } = {}) {
  const files = cacheFiles();
  const cached = readCache(files.current);
  const fresh = cached && Date.now() - Number(cached.fetchedAt || 0) < CACHE_MAX_AGE;
  if (!refresh && fresh) {
    return {
      ...cached,
      previous: readCache(files.previous)?.plugins || [],
      cached: true,
      warning: '',
    };
  }

  try {
    const fetched = await fetchCatalog(url, signal);
    if (cached) writeCache(files.previous, cached);
    const payload = { ...fetched, fetchedAt: Date.now(), source: url };
    writeCache(files.current, payload);
    return { ...payload, previous: cached?.plugins || [], cached: false, warning: '' };
  } catch (error) {
    if (cached) {
      return {
        ...cached,
        previous: readCache(files.previous)?.plugins || [],
        cached: true,
        warning: `catalog refresh failed, using cached snapshot: ${error.message}`,
      };
    }
    throw new Error(`could not load plugin catalog: ${error.message}`);
  }
}

export function diffCatalog(previous, current, { days = 14 } = {}) {
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
  const oldByKey = new Map((previous || []).map((plugin) => [plugin.key, plugin]));
  const fresh = [];
  const updated = [];
  for (const plugin of current || []) {
    const old = oldByKey.get(plugin.key);
    if (!old) {
      const added = plugin.added ? Date.parse(`${plugin.added}T00:00:00Z`) : 0;
      if (!Number.isFinite(added) || added >= cutoff) fresh.push(plugin);
      continue;
    }
    if (plugin.version && old.version && plugin.version !== old.version) updated.push(plugin);
  }
  return {
    fresh,
    updated,
    removed: Math.max(0, oldByKey.size - new Set((current || []).map((plugin) => plugin.key)).size),
    previousCount: oldByKey.size,
  };
}
