import { BUCKET_LABEL, BUCKET_ORDER, evidence, formatAge } from './audit.js';

function oneLine(value) {
  return String(value || '').replace(/\s+/g, ' ').replace(/\|/g, '/').trim();
}

function dateLabel(iso = new Date().toISOString()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(iso));
}

function summaryLine(auditData) {
  const total = auditData.packages.length;
  const enabled = auditData.packages.filter((plugin) => plugin.enabled).length;
  const mainstay = auditData.summary.mainstay || 0;
  const keep = (auditData.summary.keep || 0) + (auditData.summary['keep-infra'] || 0) +
    (auditData.summary['keep-experience'] || 0) + (auditData.summary['keep-project'] || 0);
  const watch = auditData.summary['watch-new'] || 0;
  const disable = auditData.summary.disable || 0;
  const remove = auditData.summary.remove || 0;
  return `${total} installed / ${enabled} enabled · mainstay ${mainstay} · keep ${keep} · watch ${watch} · disable ${disable} · remove ${remove}`;
}

function pluginLine(plugin) {
  const risk = plugin.risks?.length ? ` · risk: ${plugin.risks.join('; ')}` : '';
  const intent = plugin.intent?.kind ? ` · intent: ${plugin.intent.kind}` : '';
  return `- **${plugin.name}** \`${plugin.version || '?'}\` — ${plugin.evidence || evidence(plugin)} · ${plugin.sizeMB}MB${intent}${risk}`;
}

export function buildDiff(previous, current) {
  if (!previous?.packages?.length) return ['- first audit: this is the baseline.'];
  const before = new Map(previous.packages.map((plugin) => [plugin.name, plugin]));
  const after = new Map(current.packages.map((plugin) => [plugin.name, plugin]));
  const lines = [];
  for (const [name, plugin] of after) {
    const old = before.get(name);
    if (!old) lines.push(`- added: ${name} (${BUCKET_LABEL[plugin.bucket] || plugin.bucket})`);
    else if (old.bucket !== plugin.bucket) lines.push(`- ${name}: ${BUCKET_LABEL[old.bucket] || old.bucket} → ${BUCKET_LABEL[plugin.bucket] || plugin.bucket}`);
  }
  for (const name of before.keys()) {
    if (!after.has(name)) lines.push(`- removed: ${name}`);
  }
  return lines.length ? lines : ['- no bucket changes since the last audit.'];
}

export function buildSurveyReport(auditData, { date, previous } = {}) {
  const lines = [];
  lines.push('# 插件园丁 · 月度体检');
  lines.push('');
  lines.push(`> ${date || dateLabel(auditData.generatedAt)} · profile \`${auditData.profile}\` · window ${auditData.windowDays} days`);
  lines.push('');
  lines.push('## 一句话');
  lines.push('');
  lines.push(summaryLine(auditData));
  lines.push('');
  lines.push('## 分桶');
  lines.push('');
  lines.push('| 桶 | 数量 | 插件 |');
  lines.push('| --- | ---: | --- |');
  for (const bucket of BUCKET_ORDER) {
    const plugins = auditData.packages.filter((plugin) => plugin.bucket === bucket);
    if (!plugins.length) continue;
    lines.push(`| ${BUCKET_LABEL[bucket]} | ${plugins.length} | ${plugins.map((plugin) => plugin.name).join('<br>')} |`);
  }
  lines.push('');

  const detailed = auditData.packages.filter((plugin) =>
    ['mainstay', 'disable', 'remove', 'disabled-used', 'watch-new'].includes(plugin.bucket));
  if (detailed.length) {
    lines.push('## 需要你决定的');
    lines.push('');
    for (const bucket of ['mainstay', 'disabled-used', 'watch-new', 'disable', 'remove']) {
      const plugins = detailed.filter((plugin) => plugin.bucket === bucket);
      if (!plugins.length) continue;
      lines.push(`### ${BUCKET_LABEL[bucket]}`);
      lines.push('');
      for (const plugin of plugins) {
        lines.push(pluginLine(plugin));
        lines.push(`  - why: ${plugin.reason}`);
        if (plugin.callsWindow === 0 && plugin.bucket === 'disable') {
          lines.push('  - action: disable first, keep it for 30 days, then decide whether to uninstall.');
        }
        if (plugin.bucket === 'remove') {
          lines.push('  - action: safe to uninstall only after checking nothing else depends on it.');
        }
      }
      lines.push('');
    }
  }

  const kept = auditData.packages.filter((plugin) =>
    ['keep', 'keep-infra', 'keep-experience', 'keep-project'].includes(plugin.bucket));
  if (kept.length) {
    lines.push('## 保留');
    lines.push('');
    for (const plugin of kept) {
      lines.push(pluginLine(plugin));
      lines.push(`  - why: ${plugin.reason}`);
      if (!plugin.enabled && plugin.bucket === 'keep-experience') {
        lines.push('  - action: leave it disabled; remove only if you no longer want this look or experience.');
      }
    }
    lines.push('');
  }

  if (auditData.unknownTools?.length) {
    lines.push('## 未归属工具');
    lines.push('');
    for (const item of auditData.unknownTools) {
      lines.push(`- \`${item.name}\`${item.hint ? ` — ${item.hint}` : ' — no installed package matched'}`);
    }
    lines.push('');
  }

  lines.push('## 与上次相比');
  lines.push('');
  lines.push(...buildDiff(previous, auditData));
  lines.push('');
  lines.push('## 边界');
  lines.push('');
  lines.push('- Tool calls prove use, not non-use. Themes, UI panels, seasonal and project plugins can be quiet and still valuable.');
  lines.push('- This report never uninstalls anything. Disable first, keep for 30 days, then remove.');
  lines.push('- Zero calls plus a recent install is "watch", not "remove".');
  lines.push('');
  return lines.join('\n');
}

function discoverItem(item, index) {
  const lines = [];
  lines.push(`### ${index + 1}. ${item.name} · ${item.slot}`);
  lines.push('');
  lines.push(`- category: ${item.category} · score ${item.score} · ${item.downloads} downloads/30d · ${item.stars} stars`);
  lines.push(`- why this: ${item.why}`);
  if (item.risk) lines.push(`- risk: ${item.risk}`);
  lines.push(`- install: \`${item.install}\``);
  if (item.url) lines.push(`- repo: ${item.url}`);
  lines.push('');
  return lines;
}

export function buildDiscoverReport(recommendation, { date } = {}) {
  const lines = [];
  lines.push('# 插件园丁 · 双周发现');
  lines.push('');
  lines.push(`> ${date || dateLabel(recommendation.generatedAt)} · window ${recommendation.windowDays} days · ${recommendation.stats.candidates} candidates`);
  lines.push('');
  lines.push('## 你的工作指纹');
  lines.push('');
  lines.push(`- interests: ${recommendation.fingerprint.interests.join(', ') || 'not set'}`);
  lines.push(`- work areas: ${recommendation.fingerprint.workAreas.join(', ') || 'not set — tell the gardener and it will remember'}`);
  lines.push(`- installed categories: ${Object.entries(recommendation.fingerprint.installedCategories).map(([key, value]) => `${key} ${value}`).join(', ') || 'none'}`);
  lines.push('');
  lines.push('## 这周的 5 个');
  lines.push('');
  if (!recommendation.items.length) {
    lines.push('No candidate passed the filters this cycle. That is a valid result; the catalog may be between waves.');
  } else {
    recommendation.items.forEach((item, index) => lines.push(...discoverItem(item, index)));
    if (recommendation.limit && recommendation.items.length < recommendation.limit) {
      lines.push(`Only ${recommendation.items.length} passed the quality bar this cycle. I did not fill the quota with weak picks.`);
      lines.push('');
    }
  }
  if (recommendation.whyNot?.length) {
    lines.push('## 为什么没推这些');
    lines.push('');
    for (const item of recommendation.whyNot) {
      lines.push(`- ${item.name} (${item.category}): ${item.reason}`);
    }
    lines.push('');
  }
  lines.push('## 下一步');
  lines.push('');
  lines.push('- Before installing, record why: trial / workflow / theme / dependency / curiosity / project / season.');
  lines.push('- Prefer one in, one out. A new trial should have a 30-day check-in.');
  lines.push('- Install is always a human action; this plugin never installs on its own.');
  lines.push('');
  return lines.join('\n');
}

export function buildDigestReport(auditData, recommendation, { date } = {}) {
  const actions = auditData.packages.filter((plugin) => ['disable', 'remove'].includes(plugin.bucket));
  const lines = [];
  lines.push('# 插件园丁 · 本周摘要');
  lines.push('');
  lines.push(`> ${date || dateLabel(auditData.generatedAt)} · profile \`${auditData.profile}\``);
  lines.push('');
  lines.push(`- 体检：${summaryLine(auditData)}`);
  lines.push(`- 发现：${recommendation.items.length ? recommendation.items.map((item) => item.name).join('、') : '本轮没有通过筛选的新插件'}`);
  lines.push(`- 动作：${actions.length ? actions.map((plugin) => `${plugin.name}（${BUCKET_LABEL[plugin.bucket]}）`).join('、') : '没有必须处理的动作'}`);
  lines.push(`- 风险：${auditData.packages.filter((plugin) => plugin.risks.length).length} 个插件有权限提示；只在你要动它时看。`);
  lines.push('- 完整报告：`~/.dsh/plugin-gardener/reports/latest.md`');
  lines.push('');
  lines.push('不自动卸载；先停用 30 天，再决定删不删。');
  lines.push('');
  return lines.join('\n');
}

export function buildPassport(plugin, { intent, feedback } = {}) {
  const lines = [];
  lines.push(`# 插件档案 · ${plugin.name}`);
  lines.push('');
  lines.push(`- version: ${plugin.version || '?'}`);
  lines.push(`- category: ${plugin.category || 'unknown'}`);
  lines.push(`- bucket: ${BUCKET_LABEL[plugin.bucket] || plugin.bucket}`);
  lines.push(`- enabled: ${plugin.enabled ? 'yes' : 'no'}`);
  lines.push(`- installed: ${plugin.installedDays} days ago`);
  lines.push(`- size: ${plugin.sizeMB} MB`);
  lines.push(`- evidence: ${plugin.evidence}`);
  lines.push(`- last used: ${formatAge(plugin.lastUsed)}`);
  lines.push(`- intent: ${intent?.kind || plugin.intent?.kind || 'not recorded'}${intent?.note ? ` — ${intent.note}` : ''}`);
  lines.push(`- risk: ${plugin.risks.length ? plugin.risks.join('; ') : 'none declared'}`);
  lines.push(`- feedback: ${feedback?.action || 'none'}`);
  lines.push('');
  lines.push('## 角色');
  lines.push('');
  lines.push(plugin.reason);
  lines.push('');
  lines.push('## 决定');
  lines.push('');
  if (plugin.bucket === 'mainstay') lines.push('Protect it. Do not recommend removal.');
  else if (plugin.bucket === 'disable') lines.push('Disable first, keep for 30 days, then remove if still unused.');
  else if (plugin.bucket === 'remove') lines.push('Candidate for uninstall after a dependency check.');
  else lines.push('Keep for now; revisit next month.');
  lines.push('');
  return lines.join('\n');
}

export function buildSetup({ profile = 'desktop' } = {}) {
  const discoverPrompt = `Call plugin_gardener with action "discover" and days 14 for profile ${profile}. Read the returned report, then give me 5 bullets: the 3 practical picks, 1 adjacent pick, 1 wildcard, and the one you would skip. Do not install anything.`;
  const surveyPrompt = `Call plugin_gardener with action "survey" and days 30 for profile ${profile}. Read the returned report, then give me 5 bullets: mainstay, keep, watch, disable, remove. Do not uninstall anything; disable first and wait 30 days.`;
  return [
    '# 插件园丁 · 定时任务',
    '',
    '创建两个任务，不要把安装和卸载自动化。',
    '',
    '## 双周发现（每周一 09:00）',
    '',
    '```text',
    discoverPrompt,
    '```',
    '',
    'RRULE:',
    '```text',
    'DTSTART;TZID=Asia/Shanghai:20261207T090000',
    'RRULE:FREQ=WEEKLY;BYDAY=MO;BYHOUR=9;BYMINUTE=0',
    '```',
    '',
    '## 月度体检（每月 1 日 09:00）',
    '',
    '```text',
    surveyPrompt,
    '```',
    '',
    'RRULE:',
    '```text',
    'DTSTART;TZID=Asia/Shanghai:20270101T090000',
    'RRULE:FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0',
    '```',
    '',
    'Target: `new_once` so the same gardener session is reused.',
    '',
  ].join('\n');
}
