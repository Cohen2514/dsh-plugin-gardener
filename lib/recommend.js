import { DEFAULT_CATALOG_URL } from './catalog.js';

const DAY = 24 * 60 * 60 * 1000;
const FUN_CATEGORIES = new Set(['fun', 'theme', 'ui', 'voice']);

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function keyOf(plugin) {
  return plugin.key || plugin.npm || plugin.url || plugin.name;
}

function repoBase(url) {
  return String(url || '').replace(/#.*$/, '').replace(/\/+$/, '').toLowerCase();
}

function normalized(value) {
  return String(value || '').toLowerCase();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function mentions(haystack, term) {
  const text = normalized(term).trim();
  if (!text) return false;
  if (/^[\x00-\x7f ]+$/.test(text)) {
    return new RegExp(`(^|[^a-z0-9])${escapeRegExp(text)}([^a-z0-9]|$)`, 'i').test(haystack);
  }
  return haystack.includes(text);
}

export function buildFingerprint(packages = [], state = {}) {
  const installedCategories = {};
  for (const plugin of packages) {
    const category = plugin.category || 'unknown';
    installedCategories[category] = (installedCategories[category] || 0) + 1;
  }
  const topTools = packages
    .flatMap((plugin) => (plugin.tools || []).map((tool) => ({ tool, calls: plugin.callsWindow || 0 })))
    .sort((a, b) => b.calls - a.calls)
    .slice(0, 8);
  return {
    interests: state.interests || [],
    workAreas: state.workAreas || [],
    installedCategories,
    topTools,
    installedCount: packages.length,
  };
}

export function installedKeys(packages = []) {
  const keys = new Set();
  for (const plugin of packages) {
    if (plugin.npm) keys.add(normalized(plugin.npm));
    if (plugin.name) keys.add(normalized(plugin.name));
    if (plugin.catalog?.url) keys.add(repoBase(plugin.catalog.url));
  }
  return keys;
}

function isInstalled(plugin, installed, installedRepos) {
  return installed.has(normalized(plugin.npm)) ||
    installed.has(normalized(plugin.name)) ||
    installedRepos.has(repoBase(plugin.url));
}

export function qualityScore(plugin) {
  const downloads = clamp(Math.log10(1 + (plugin.downloads || 0)) / 6);
  const stars = clamp(Math.log10(1 + (plugin.stars || 0)) / 5);
  const hasDescription = plugin.descriptionEn ? 1 : 0;
  const hasRepo = /github\.com/i.test(plugin.url || '') ? 1 : 0;
  const hasVersion = plugin.version ? 1 : 0;
  return 0.55 * downloads + 0.3 * stars + 0.05 * hasDescription + 0.05 * hasRepo + 0.05 * hasVersion;
}

export function relevanceScore(plugin, fingerprint) {
  const haystack = normalized(`${plugin.name} ${plugin.category} ${plugin.descriptionEn} ${plugin.descriptionZh}`);
  let score = 0;
  for (const interest of fingerprint.interests || []) {
    if (normalized(plugin.category) === normalized(interest)) score += 0.35;
    if (interest && mentions(haystack, interest)) score += 0.15;
  }
  for (const area of fingerprint.workAreas || []) {
    if (area && mentions(haystack, area)) score += 0.25;
  }
  // Familiar categories are slightly easier to adopt, but do not let them dominate.
  if (fingerprint.installedCategories[plugin.category]) score += 0.1;
  return clamp(score, 0, 1);
}

export function riskScore(plugin) {
  const capabilities = new Set(plugin.capabilities || []);
  let risk = 0;
  if (capabilities.has('credentials') && capabilities.has('network')) risk += 0.6;
  if (capabilities.has('shell') && capabilities.has('network')) risk += 0.35;
  if (capabilities.has('fs-write') && capabilities.has('network')) risk += 0.2;
  if ((plugin.redLines || []).length) risk += 0.15;
  return clamp(risk);
}

export function freshnessScore(plugin, { days = 14, now = Date.now(), previousKeys } = {}) {
  let score = 0;
  const added = plugin.added ? Date.parse(`${plugin.added}T00:00:00Z`) : 0;
  if (Number.isFinite(added) && added >= now - days * DAY) score += 0.35;
  if (previousKeys && !previousKeys.has(keyOf(plugin))) score += 0.25;
  return clamp(score);
}

function proven(plugin) {
  return (plugin.downloads || 0) >= 3000 || (plugin.stars || 0) >= 100;
}

function riskText(plugin) {
  const capabilities = new Set(plugin.capabilities || []);
  if (capabilities.has('credentials') && capabilities.has('network')) return 'reads credentials + network';
  if (capabilities.has('shell') && capabilities.has('network')) return 'shell + network';
  if ((plugin.redLines || []).length) return plugin.redLines[0];
  return '';
}

function whyText(plugin, fingerprint, scores) {
  const reasons = [];
  const category = normalized(plugin.category);
  if (fingerprint.interests?.some((interest) => normalized(interest) === category)) {
    reasons.push(`matches your interest in ${plugin.category}`);
  }
  const area = (fingerprint.workAreas || []).find((item) => mentions(normalized(plugin.descriptionEn), item));
  if (area) reasons.push(`mentions ${area}, one of your work areas`);
  if (scores.freshness >= 0.35) reasons.push('new in the catalog this cycle');
  if (plugin.downloads >= 10000) reasons.push(`${Math.round(plugin.downloads / 1000)}k downloads in the last 30 days`);
  if (!reasons.length) reasons.push(`fills a gap in ${plugin.category || 'your plugin mix'}`);
  return reasons.slice(0, 3).join('; ');
}

export function recommend({
  catalog = [],
  previous = [],
  packages = [],
  state = {},
  days = 14,
  limit = 5,
  allowRisky = false,
  now = Date.now(),
} = {}) {
  const fingerprint = buildFingerprint(packages, state);
  const installed = installedKeys(packages);
  const installedRepos = new Set(packages.map((plugin) => repoBase(plugin.catalog?.url)).filter(Boolean));
  const previousKeys = new Set((previous || []).map(keyOf));
  const feedback = state.feedback || {};
  const seen = state.seen || {};
  const lastRecommended = state.lastRecommended || {};

  const scored = [];
  const excluded = [];
  for (const plugin of catalog) {
    const key = keyOf(plugin);
    if (!plugin.npm && !plugin.url) continue;
    if (normalized(plugin.name) === 'dsh-plugin-gardener') continue;
    if (isInstalled(plugin, installed, installedRepos)) {
      excluded.push({ plugin, reason: 'already installed' });
      continue;
    }
    const entry = feedback[key];
    if (entry?.action === 'not_interested') {
      excluded.push({ plugin, reason: 'marked not interested' });
      continue;
    }
    if (entry?.action === 'later' && entry.at && now - entry.at < 14 * DAY) {
      excluded.push({ plugin, reason: 'snoozed for two weeks' });
      continue;
    }
    if (lastRecommended[key] && now - Number(lastRecommended[key]) < 14 * DAY) {
      excluded.push({ plugin, reason: 'recommended recently' });
      continue;
    }
    const risk = riskScore(plugin);
    if (risk >= 0.6 && !allowRisky) {
      excluded.push({ plugin, reason: 'high-risk permission combination' });
      continue;
    }
    const scores = {
      quality: qualityScore(plugin),
      relevance: relevanceScore(plugin, fingerprint),
      freshness: freshnessScore(plugin, { days, now, previousKeys }),
      risk,
    };
    if (scores.quality < 0.32) {
      excluded.push({ plugin, reason: 'weak quality signals' });
      continue;
    }
    const seenPenalty = seen[key] ? 0.12 : 0;
    scores.total = clamp(
      0.3 * scores.quality +
      0.45 * scores.relevance +
      0.2 * scores.freshness +
      0.05 * (1 - scores.risk) -
      seenPenalty,
    );
    scored.push({ plugin, scores, key, riskText: riskText(plugin) });
  }

  scored.sort((a, b) => b.scores.total - a.scores.total || (b.plugin.downloads || 0) - (a.plugin.downloads || 0));

  const selected = [];
  const categories = new Set();
  const categoryCounts = new Map();
  const take = (candidate, minQuality = 0) => {
    if (!candidate || candidate.scores.quality < minQuality) return false;
    if (selected.some((item) => item.key === candidate.key)) return false;
    const category = candidate.plugin.category;
    if ((categoryCounts.get(category) || 0) >= 2) return false;
    selected.push(candidate);
    categories.add(category);
    categoryCounts.set(category, (categoryCounts.get(category) || 0) + 1);
    return true;
  };

  for (const candidate of scored) {
    if (selected.length >= Math.min(3, limit)) break;
    if (!proven(candidate.plugin) && candidate.scores.quality < 0.7) continue;
    take(candidate, 0.5);
  }
  for (const candidate of scored) {
    if (selected.length >= Math.min(4, limit)) break;
    if (!categories.has(candidate.plugin.category)) take(candidate, 0.42);
  }
  for (const candidate of scored) {
    if (selected.length >= limit) break;
    if (!FUN_CATEGORIES.has(candidate.plugin.category)) continue;
    if (candidate.plugin.category === selected[0]?.plugin.category) continue;
    take(candidate, 0.4);
  }
  for (const candidate of scored) {
    if (selected.length >= limit) break;
    if (!proven(candidate.plugin) && candidate.scores.quality < 0.7) continue;
    take(candidate, 0.5);
  }

  const items = selected.map((candidate, index) => ({
    key: candidate.key,
    name: candidate.plugin.name,
    npm: candidate.plugin.npm,
    url: candidate.plugin.url,
    page: candidate.plugin.page,
    category: candidate.plugin.category,
    version: candidate.plugin.version,
    description: candidate.plugin.descriptionEn || candidate.plugin.descriptionZh || '',
    descriptionZh: candidate.plugin.descriptionZh || '',
    stars: candidate.plugin.stars || 0,
    downloads: candidate.plugin.downloads || 0,
    added: candidate.plugin.added || '',
    score: Math.round(candidate.scores.total * 100) / 100,
    risk: candidate.riskText,
    why: whyText(candidate.plugin, fingerprint, candidate.scores),
    slot: index < 3 ? 'practical' : index === 3 ? 'adjacent' : 'wildcard',
    install: candidate.plugin.npm
      ? `dsh plugin --profile <profile> add ${candidate.plugin.npm}`
      : `install from ${candidate.plugin.url}`,
  }));

  const whyNot = excluded
    .filter((entry) => entry.plugin.downloads > 1000 || entry.plugin.stars > 100)
    .slice(0, 5)
    .map((entry) => ({
      name: entry.plugin.name,
      category: entry.plugin.category,
      reason: entry.reason,
    }));

  return {
    generatedAt: new Date(now).toISOString(),
    windowDays: days,
    limit,
    fingerprint,
    items,
    whyNot,
    stats: {
      candidates: catalog.length,
      scored: scored.length,
      excluded: excluded.length,
    },
    catalogUrl: DEFAULT_CATALOG_URL,
  };
}
