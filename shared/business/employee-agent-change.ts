/** Getter-free JSON validation is also used before hashing. Opaque capabilities are
 * NEVER traversed with these helpers; the original owner's registry resolves them. */
export function employeeAgentChangeObject(v: unknown, keys?: readonly string[]): v is Record<string, unknown> {
  try {
    if (!v || typeof v !== 'object' || Array.isArray(v) || ![Object.prototype, null].includes(Object.getPrototypeOf(v))) return false;
    const own = Reflect.ownKeys(v);
    return own.every(k => typeof k === 'string' && Object.hasOwn(Object.getOwnPropertyDescriptor(v, k)!, 'value'))
      && (!keys || own.length === keys.length && own.every(k => keys.includes(k as string)));
  } catch { return false; }
}
export function employeeAgentChangeArray(v: unknown, max = 512): v is readonly unknown[] {
  try { return Array.isArray(v) && Object.getPrototypeOf(v) === Array.prototype && v.length <= max
    && Reflect.ownKeys(v).length === v.length + 1 && Array.from({ length: v.length }, (_, i) => i)
      .every(i => Object.hasOwn(Object.getOwnPropertyDescriptor(v, String(i)) ?? {}, 'value')); } catch { return false; }
}
/** Relative portable path. Private native persona/memory and credentials are never
 * work assets, even when an administrator includes their names in approvedPaths. */
export function employeeAgentChangePath(v: unknown): v is string {
  if (typeof v !== 'string' || !v || v.length > 512 || v.normalize('NFC') !== v || /[\\\x00-\x1f\x7f:*?<>|"]/.test(v)) return false;
  const parts = v.split('/');
  return parts.every(p => !!p && p !== '.' && p !== '..' && !/[. ]$/.test(p)
    && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)
    && !/^(?:SOUL(?:\.[^/]*)?|memory(?:\.[^/]*)?|memories(?:\.[^/]*)?|profile(?:\.[^/]*)?|private(?:\.[^/]*)?|secrets?(?:\.[^/]*)?|credentials?(?:\.[^/]*)?|\.agentlas|\.git|\.env.*)$/i.test(p))
    && !/\.(?:sqlite(?:-wal|-shm)?|db|pem|key|p12|pfx|log)$/i.test(v);
}
/** Canonical JSON only, with no getters, symbols, sparse arrays, undefined, cycles or
 * non-finite numbers. Digesting metadata never resolves an opaque capability. */
export function employeeAgentChangeCanonical(v: unknown): string {
  if (v === null || typeof v === 'boolean' || typeof v === 'string' || typeof v === 'number' && Number.isFinite(v)) return JSON.stringify(v);
  if (employeeAgentChangeArray(v, 4096)) return '[' + v.map(employeeAgentChangeCanonical).join(',') + ']';
  if (employeeAgentChangeObject(v)) return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + employeeAgentChangeCanonical(v[k])).join(',') + '}';
  throw new TypeError('employee_agent_change_invalid_metadata');
}
