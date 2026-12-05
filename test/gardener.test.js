import assert from 'node:assert/strict';
import test from 'node:test';
import { classify, parsePatch } from '../lib/audit.js';
import { dedupePlugins, normalizePlugin } from '../lib/catalog.js';
import { buildDiff } from '../lib/report.js';
import { recommend } from '../lib/recommend.js';

function plugin(overrides = {}) {
  return {
    name: 'dsh-example',
    npm: 'dsh-example',
    url: 'https://github.com/example/dsh-example',
    category: 'docs',
    descriptionEn: 'A documentation helper.',
    descriptionZh: '',
    version: '1.0.0',
    stars: 100,
    downloads: 10000,
    capabilities: [],
    redLines: [],
    added: new Date().toISOString().slice(0, 10),
    ...overrides,
  };
}

test('normalizePlugin keeps the useful fields and coerces numbers', () => {
  const row = normalizePlugin({
    name: 'owner/repo',
    url: 'https://github.com/owner/repo',
    npm: 'repo-dsh',
    category: 'docs',
    description: { en: 'Docs.', zh: '文档。' },
    stars: '12',
    downloads: '34',
    capabilities: ['network', 3],
    capabilityRedLines: ['reads credentials'],
  });
  assert.equal(row.npm, 'repo-dsh');
  assert.equal(row.descriptionEn, 'Docs.');
  assert.equal(row.descriptionZh, '文档。');
  assert.equal(row.stars, 12);
  assert.deepEqual(row.capabilities, ['network']);
  assert.deepEqual(row.redLines, ['reads credentials']);
});

test('dedupePlugins collapses sub-packages of one repository', () => {
  const merged = dedupePlugins([
    plugin({ name: 'suite#core', npm: 'suite-core', url: 'https://github.com/acme/suite/tree/main/core', downloads: 500 }),
    plugin({ name: 'suite#ui', npm: 'suite-ui', url: 'https://github.com/acme/suite/tree/main/ui', downloads: 900 }),
    plugin({ name: 'other', npm: 'other', url: 'https://github.com/acme/other' }),
  ]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((item) => item.url.includes('/suite')).npm, 'suite-ui');
});

test('classify protects mainstay, infrastructure and UI plugins', () => {
  const base = {
    enabled: true,
    callsWindow: 0,
    calls90: 0,
    sessionsWindow: new Set(),
    lastUsed: 0,
    installedDays: 100,
    isInfra: false,
    isInteractive: false,
    intent: null,
  };
  assert.equal(classify({ ...base, callsWindow: 5, sessionsWindow: new Set(['a', 'b', 'c']) }), 'mainstay');
  assert.equal(classify({ ...base, isInfra: true }), 'keep-infra');
  assert.equal(classify({ ...base, isInteractive: true }), 'keep-experience');
  assert.equal(classify({ ...base, enabled: false, calls90: 2 }), 'disabled-used');
  assert.equal(classify({ ...base, enabled: false, isInteractive: true }), 'keep-experience');
  assert.equal(classify({ ...base, isSelf: true }), 'keep-infra');
  assert.equal(classify({ ...base, installedDays: 3 }), 'watch-new');
  assert.equal(classify({ ...base, installedDays: 100 }), 'disable');
});

test('parsePatch reads disabled rows without a YAML dependency', () => {
  const entries = parsePatch(new URL('./fixtures/patch.yml', import.meta.url).pathname);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].name, 'dsh-alpha');
  assert.equal(entries[1].disabled, true);
});

test('buildDiff reports bucket changes and additions', () => {
  const lines = buildDiff(
    { packages: [{ name: 'dsh-alpha', bucket: 'keep' }] },
    { packages: [{ name: 'dsh-alpha', bucket: 'mainstay' }, { name: 'dsh-beta', bucket: 'watch-new' }] },
  );
  assert.ok(lines.some((line) => line.includes('dsh-alpha') && line.includes('主力')));
  assert.ok(lines.some((line) => line.includes('added: dsh-beta')));
});

test('recommend excludes installed and risky plugins and returns unique slots', () => {
  const catalog = [
    plugin({ name: 'docs-a', npm: 'docs-a', category: 'docs', downloads: 20000, stars: 200 }),
    plugin({ name: 'workflow-a', npm: 'workflow-a', category: 'workflow', downloads: 18000, stars: 150 }),
    plugin({ name: 'memory-a', npm: 'memory-a', category: 'memory', downloads: 16000, stars: 120 }),
    plugin({ name: 'ui-a', npm: 'ui-a', category: 'ui', downloads: 14000, stars: 90 }),
    plugin({ name: 'fun-a', npm: 'fun-a', category: 'fun', downloads: 12000, stars: 80 }),
    plugin({ name: 'installed', npm: 'installed-pkg', category: 'tools', downloads: 50000, stars: 500 }),
    plugin({
      name: 'risky',
      npm: 'risky',
      category: 'agi',
      downloads: 30000,
      stars: 300,
      capabilities: ['credentials', 'network'],
    }),
  ];
  const result = recommend({
    catalog,
    packages: [{ name: 'installed-pkg', npm: 'installed-pkg', category: 'tools', tools: [], callsWindow: 0 }],
    state: { interests: ['docs', 'workflow'], workAreas: [] },
    limit: 5,
  });
  assert.ok(result.items.length <= 5);
  assert.equal(new Set(result.items.map((item) => item.key)).size, result.items.length);
  assert.ok(!result.items.some((item) => item.name === 'installed'));
  assert.ok(!result.items.some((item) => item.name === 'risky'));
  assert.ok(result.items.some((item) => item.slot === 'practical'));
  assert.ok(result.whyNot.some((item) => item.reason.includes('high-risk')));
});
