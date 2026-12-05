import os from 'node:os';
import path from 'node:path';

/** DSH home, matching the Host's own resolution. */
export function dshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

/** Plugin-owned local state. Never uploaded. */
export function gardenerDir() {
  return path.join(dshHome(), 'plugin-gardener');
}

export function cacheDir() {
  return path.join(gardenerDir(), 'cache');
}

export function reportsDir() {
  return path.join(gardenerDir(), 'reports');
}

export function stateFile() {
  return path.join(gardenerDir(), 'state.json');
}

/**
 * Resolve the profile directory for an explicit profile name, or fall back to
 * the profile that launched the Host.
 */
export function resolveProfileDir(profile) {
  const name = profile || process.env.DSH_PROFILE || 'desktop';
  if (!profile && process.env.DSH_PROFILE_DIR) return process.env.DSH_PROFILE_DIR;
  return path.join(dshHome(), 'profiles', name);
}
