/**
 * This origin's localStorage, inside Owlbear's iframes: partitioned under Owlbear's site, shared
 * by the extension's own pages (background, popovers, modal), never readable by Owlbear or by
 * other extensions. A private window or blocked storage gives a session that lasts one page.
 */
const memory = new Map<string, string>();

function store(): Storage | null {
  try {
    const s = globalThis.localStorage;
    if (!s) return null;
    const k = '__aotm_probe';
    s.setItem(k, '1');
    s.removeItem(k);
    return s;
  } catch {
    return null;
  }
}

export function getItem(key: string): string | null {
  const s = store();
  if (s) {
    try { return s.getItem(key); } catch { /* fall through */ }
  }
  return memory.has(key) ? memory.get(key)! : null;
}

export function setItem(key: string, value: string | null): void {
  const s = store();
  if (value === null) {
    memory.delete(key);
    try { s?.removeItem(key); } catch { /* gone */ }
    return;
  }
  memory.set(key, value);
  try { s?.setItem(key, value); } catch { /* memory only */ }
}

export function getJson<T>(key: string): T | null {
  const v = getItem(key);
  if (!v) return null;
  try { return JSON.parse(v) as T; } catch { return null; }
}

export function setJson(key: string, value: unknown): void {
  setItem(key, value === null || value === undefined ? null : JSON.stringify(value));
}
