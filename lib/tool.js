import { audit } from './audit.js';
import { loadCatalog } from './catalog.js';
import { recommend } from './recommend.js';
import {
  buildDigestReport,
  buildDiscoverReport,
  buildPassport,
  buildSetup,
  buildSurveyReport,
} from './report.js';
import { readState, writeReport, writeState } from './store.js';

const INTENTS = ['trial', 'workflow', 'theme', 'dependency', 'curiosity', 'project', 'season'];
const FEEDBACK = ['seen', 'not_interested', 'later', 'installed'];
const ACTIONS = ['survey', 'discover', 'digest', 'intent', 'feedback', 'passport', 'preferences', 'setup', 'help'];

function positiveInt(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(number)));
}

function shortList(items) {
  if (!items.length) return 'none';
  return items.map((item) => `${item.name}（${item.bucket}）`).join('、');
}

function catalogKey(item) {
  return item.npm || item.name;
}

async function runSurvey({ profile, days, state }) {
  const data = await audit({ profile, days, state });
  const previous = state.lastSurvey || null;
  const markdown = buildSurveyReport(data, { previous });
  const reportPath = writeReport('survey', markdown);
  const next = readState();
  next.lastSurvey = {
    at: Date.now(),
    profile: data.profile,
    windowDays: data.windowDays,
    summary: data.summary,
    packages: data.packages,
  };
  writeState(next);
  return `${markdown}\n\nReport saved to: ${reportPath}\n`;
}

async function runDiscover({ profile, days, limit, refresh, allowRisky, state, catalogUrl }) {
  const installed = await audit({ profile, days, state, useCatalog: false });
  let catalog;
  try {
    catalog = await loadCatalog({ url: catalogUrl, refresh });
  } catch (error) {
    return `# 插件园丁 · 双周发现\n\nCatalog is unavailable and there is no local snapshot yet.\n\n${error.message}\n\nTry again later, or run \`survey\` in the meantime.\n`;
  }
  const catalogByName = new Map(catalog.plugins.map((plugin) => [plugin.npm || plugin.name, plugin]));
  for (const plugin of installed.packages) {
    const meta = catalogByName.get(plugin.name);
    if (meta?.category) plugin.category = meta.category;
  }
  const recommendation = recommend({
    catalog: catalog.plugins,
    previous: catalog.previous,
    packages: installed.packages,
    state,
    days,
    limit,
    allowRisky,
  });
  const markdown = buildDiscoverReport(recommendation);
  const reportPath = writeReport('discover', markdown);
  const next = readState();
  const now = Date.now();
  for (const item of recommendation.items) {
    const key = catalogKey(item);
    if (key) {
      next.lastRecommended[key] = now;
      next.seen[key] = now;
    }
  }
  next.lastDiscover = {
    at: now,
    profile: installed.profile,
    windowDays: days,
    items: recommendation.items.map((item) => ({ name: item.name, npm: item.npm, category: item.category })),
  };
  next.catalog = {
    updated: catalog.updated || '',
    count: catalog.plugins.length,
    fetchedAt: catalog.fetchedAt || now,
  };
  writeState(next);
  const warning = catalog.warning ? `\nCatalog warning: ${catalog.warning}\n` : '';
  return `${markdown}\n\nReport saved to: ${reportPath}\n${warning}`;
}

async function runDigest({ profile, days, limit, refresh, allowRisky, state, catalogUrl }) {
  const data = await audit({ profile, days, state });
  let recommendation = {
    items: [],
    whyNot: [],
    limit,
    fingerprint: { interests: state.interests || [], workAreas: state.workAreas || [], installedCategories: {} },
    stats: { candidates: 0, scored: 0, excluded: 0 },
  };
  let catalogWarning = '';
  try {
    const catalog = await loadCatalog({ url: catalogUrl, refresh });
    recommendation = recommend({
      catalog: catalog.plugins,
      previous: catalog.previous,
      packages: data.packages,
      state,
      days,
      limit,
      allowRisky,
    });
  } catch (error) {
    catalogWarning = error.message;
  }
  const markdown = buildDigestReport(data, recommendation) +
    (catalogWarning ? `\nCatalog warning: ${catalogWarning}\n` : '');
  const reportPath = writeReport('digest', markdown);
  const next = readState();
  next.lastSurvey = {
    at: Date.now(),
    profile: data.profile,
    windowDays: data.windowDays,
    summary: data.summary,
    packages: data.packages,
  };
  const now = Date.now();
  for (const item of recommendation.items) {
    const key = catalogKey(item);
    if (key) {
      next.lastRecommended[key] = now;
      next.seen[key] = now;
    }
  }
  writeState(next);
  return `${markdown}\n\nReport saved to: ${reportPath}\n`;
}

function updatePreferences({ interests, workAreas }) {
  const state = readState();
  if (Array.isArray(interests)) state.interests = interests.map(String).map((item) => item.trim()).filter(Boolean).slice(0, 12);
  if (Array.isArray(workAreas)) state.workAreas = workAreas.map(String).map((item) => item.trim()).filter(Boolean).slice(0, 12);
  writeState(state);
  return `Preferences saved.\n- interests: ${state.interests.join(', ') || 'none'}\n- work areas: ${state.workAreas.join(', ') || 'none'}\n`;
}

function recordIntent({ packageName, kind, note, project }) {
  if (!packageName) throw new Error('package is required for intent');
  if (!INTENTS.includes(kind)) throw new Error(`kind must be one of: ${INTENTS.join(', ')}`);
  const state = readState();
  state.intents[packageName] = {
    kind,
    note: note || '',
    project: project || '',
    at: Date.now(),
  };
  writeState(state);
  return `Recorded intent for ${packageName}: ${kind}${note ? ` — ${note}` : ''}\n`;
}

function recordFeedback({ packageName, feedback }) {
  if (!packageName) throw new Error('package is required for feedback');
  if (!FEEDBACK.includes(feedback)) throw new Error(`feedback must be one of: ${FEEDBACK.join(', ')}`);
  const state = readState();
  state.feedback[packageName] = { action: feedback, at: Date.now() };
  writeState(state);
  return `Recorded feedback for ${packageName}: ${feedback}\n`;
}

async function runPassport({ packageName, profile, days, state }) {
  if (!packageName) throw new Error('package is required for passport');
  const data = await audit({ profile, days, state });
  const plugin = data.packages.find((item) =>
    item.name === packageName || item.name.endsWith(`/${packageName}`));
  if (!plugin) throw new Error(`plugin not found in profile ${data.profile}: ${packageName}`);
  const text = buildPassport(plugin, {
    intent: state.intents[packageName] || state.intents[plugin.name],
    feedback: state.feedback[packageName] || state.feedback[plugin.name],
  });
  return `${text}\n`;
}

export function createGardenerTool() {
  return {
    name: 'plugin_gardener',
    description:
      'Audit installed DSH plugins and discover new ones with a local, evidence-based memory. ' +
      'survey: monthly hygiene (mainstay / keep / watch / disable / remove) from real tool-call evidence. ' +
      'discover: biweekly 5 picks (3 practical, 1 adjacent, 1 wildcard) from the community catalog. ' +
      'digest: the one-screen weekly summary. ' +
      'intent: record why a plugin was installed (trial / workflow / theme / dependency / curiosity / project / season). ' +
      'feedback: seen / not_interested / later / installed. ' +
      'passport: the one-plugin relationship card. setup: return schedule prompts; it never creates tasks itself. ' +
      'It never installs or uninstalls anything, and it does not read message bodies.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ACTIONS, description: 'What to do.' },
        profile: { type: 'string', description: 'DSH profile name; defaults to the active profile.' },
        package: { type: 'string', description: 'Plugin package name for intent / feedback / passport.' },
        kind: { type: 'string', enum: INTENTS, description: 'Why it was installed (intent action).' },
        note: { type: 'string', description: 'Optional note for intent.' },
        project: { type: 'string', description: 'Optional project label for project-bound plugins.' },
        feedback: { type: 'string', enum: FEEDBACK, description: 'Feedback action.' },
        days: { type: 'integer', minimum: 1, maximum: 365, description: 'Audit window; default 30 for survey, 14 for discover.' },
        limit: { type: 'integer', minimum: 1, maximum: 10, description: 'Number of discovery picks; default 5.' },
        refresh: { type: 'boolean', description: 'Refresh the catalog instead of using the 7-day cache.' },
        allowRisky: { type: 'boolean', description: 'Include plugins with credentials + network (default false).' },
        catalogUrl: { type: 'string', description: 'Override the catalog URL.' },
        interests: { type: 'array', items: { type: 'string' }, description: 'Interests for discovery (preferences action).' },
        workAreas: { type: 'array', items: { type: 'string' }, description: 'Work areas for discovery (preferences action).' },
      },
      required: ['action'],
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    async execute(args) {
      const action = args.action;
      const profile = args.profile;
      const state = readState();
      if (action === 'survey') {
        return runSurvey({ profile, days: positiveInt(args.days, 30, 1, 365), state });
      }
      if (action === 'discover') {
        return runDiscover({
          profile,
          days: positiveInt(args.days, 14, 1, 365),
          limit: positiveInt(args.limit, 5, 1, 10),
          refresh: Boolean(args.refresh),
          allowRisky: Boolean(args.allowRisky),
          state,
          catalogUrl: args.catalogUrl,
        });
      }
      if (action === 'digest') {
        return runDigest({
          profile,
          days: positiveInt(args.days, 30, 1, 365),
          limit: positiveInt(args.limit, 5, 1, 10),
          refresh: Boolean(args.refresh),
          allowRisky: Boolean(args.allowRisky),
          state,
          catalogUrl: args.catalogUrl,
        });
      }
      if (action === 'intent') {
        return recordIntent({
          packageName: args.package,
          kind: args.kind,
          note: args.note,
          project: args.project,
        });
      }
      if (action === 'feedback') {
        return recordFeedback({ packageName: args.package, feedback: args.feedback });
      }
      if (action === 'passport') {
        return runPassport({
          packageName: args.package,
          profile,
          days: positiveInt(args.days, 30, 1, 365),
          state,
        });
      }
      if (action === 'preferences') {
        return updatePreferences({ interests: args.interests, workAreas: args.workAreas });
      }
      if (action === 'setup') {
        return `${buildSetup({ profile })}\n`;
      }
      if (action === 'help') {
        return [
          'Plugin Gardener — relationship memory for your DSH plugins.',
          '',
          'survey    monthly hygiene: mainstay / keep / watch / disable / remove',
          'discover  biweekly 5 picks: 3 practical + 1 adjacent + 1 wildcard',
          'digest    one-screen weekly summary',
          'intent    record why: trial / workflow / theme / dependency / curiosity / project / season',
          'feedback  seen / not_interested / later / installed',
          'passport  one-plugin relationship card',
          'preferences  set interests / work areas (arrays)',
          'setup     schedule prompts and RRULEs; no task is created automatically',
          '',
          'Examples:',
          '  plugin_gardener action="survey" days=30',
          '  plugin_gardener action="discover" days=14 limit=5',
          '  plugin_gardener action="intent" package="dsh-media-desk" kind="workflow" note="image generation"',
          '  plugin_gardener action="passport" package="billion-context"',
          '',
        ].join('\n');
      }
      throw new Error(`unknown action: ${action}`);
    },
  };
}
