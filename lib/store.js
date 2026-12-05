import fs from 'node:fs';
import path from 'node:path';
import { cacheDir, gardenerDir, reportsDir, stateFile } from './paths.js';

const DAY = 24 * 60 * 60 * 1000;

export const DEFAULT_STATE = Object.freeze({
  version: 1,
  createdAt: null,
  updatedAt: null,
  interests: ['docs', 'workflow', 'memory', 'ui'],
  workAreas: [],
  intents: {},
  feedback: {},
  seen: {},
  lastRecommended: {},
  catalog: null,
  lastSurvey: null,
  lastDiscover: null,
});

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalize(raw) {
  const state = { ...clone(DEFAULT_STATE), ...(raw && typeof raw === 'object' ? raw : {}) };
  state.version = 1;
  if (!Array.isArray(state.interests)) state.interests = [...DEFAULT_STATE.interests];
  if (!Array.isArray(state.workAreas)) state.workAreas = [];
  for (const key of ['intents', 'feedback', 'seen', 'lastRecommended']) {
    if (!state[key] || typeof state[key] !== 'object' || Array.isArray(state[key])) state[key] = {};
  }
  if (!state.createdAt) state.createdAt = Date.now();
  return state;
}

export function ensureDirs() {
  for (const dir of [gardenerDir(), cacheDir(), reportsDir()]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function readState() {
  try {
    return normalize(JSON.parse(fs.readFileSync(stateFile(), 'utf8')));
  } catch {
    return normalize(null);
  }
}

export function writeState(state) {
  ensureDirs();
  const next = normalize(state);
  next.updatedAt = Date.now();
  const target = stateFile();
  const temp = `${target}.tmp-${process.pid}`;
  fs.writeFileSync(temp, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  fs.renameSync(temp, target);
  return next;
}

export function updateState(mutator) {
  const state = readState();
  const result = mutator(state);
  if (result && typeof result.then === 'function') {
    throw new TypeError('updateState() mutator must be synchronous');
  }
  return writeState(state);
}

function localDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type) => parts.find((part) => part.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function writeReport(kind, markdown) {
  ensureDirs();
  const stamp = localDate();
  const safeKind = String(kind || 'report').replace(/[^a-z0-9-]/gi, '-');
  const dated = path.join(reportsDir(), `${stamp}-${safeKind}.md`);
  fs.writeFileSync(dated, markdown, 'utf8');
  fs.writeFileSync(path.join(reportsDir(), `latest-${safeKind}.md`), markdown, 'utf8');
  fs.writeFileSync(path.join(reportsDir(), 'latest.md'), markdown, 'utf8');
  return dated;
}

export function daysAgo(timestamp) {
  if (!timestamp) return null;
  return Math.max(0, Math.floor((Date.now() - timestamp) / DAY));
}

export function formatAge(timestamp) {
  const days = daysAgo(timestamp);
  if (days === null) return 'never';
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  return `${days}d ago`;
}
