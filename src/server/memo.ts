// Tiny per-instance cache for data that's identical for every visitor and fine to be a minute old
// (menus, homepage rails). Keeps Date objects intact, unlike JSON-based caches. Never use it for
// anything personal, prices at checkout, or stock checks.
const store = new Map<string, { at: number; value: Promise<unknown> }>();

export function memo<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  if (process.env.NODE_ENV === "test") return fn(); // tests change the database directly
  const hit = store.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as Promise<T>;
  const value = fn().catch((err) => {
    store.delete(key); // don't keep failures
    throw err;
  });
  store.set(key, { at: Date.now(), value });
  if (store.size > 500) store.delete(store.keys().next().value!);
  return value;
}

/** Called after admin changes so the instance that saved shows them at once (others refresh within a minute). */
export function clearMemo(prefix = "") {
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}
