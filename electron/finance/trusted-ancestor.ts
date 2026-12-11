import os from 'node:os';
import path from 'node:path';
import { userDataPath } from '../runtime-paths';

/**
 * The folders the app's data lives under — the person's home, ~/.agentlas, the app's data folder — and every folder above them. A link among
 * those is the person's or the system's own arrangement (macOS /tmp -> /private/tmp, a home moved to another volume) and is followed; only
 * the app's own folders below them must be real folders, never links. Without this, one linked folder above the data folder stopped Finance
 * from starting at all (finance_plugin_path_invalid / finance_analyst_path_invalid).
 */
export function trustedDataAncestor(directory: string): boolean {
  const roots: string[] = [];
  try { roots.push(os.homedir(), path.join(os.homedir(), '.agentlas')); } catch { /* no home */ }
  try { roots.push(userDataPath()); } catch { /* no app data folder (daemon) */ }
  const resolved = path.resolve(directory);
  const prefix = resolved.endsWith(path.sep) ? resolved : resolved + path.sep;
  return roots.some((root) => { const r = path.resolve(root); return r === resolved || r.startsWith(prefix); });
}
