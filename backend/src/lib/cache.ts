// Small in-memory cache with a time limit, per server instance. Used for lists that are read
// far more often than they change (active needs, content product lists). Writes clear the
// matching keys, so the instance that made a change never serves stale data; other Vercel
// instances catch up within the TTL.

type Entry = { value: unknown; expires: number };
const store = new Map<string, Entry>();
const MAX_KEYS = 500;

/** Returns the cached value for `key`, or loads, stores and returns it. A failed load is not cached. */
export async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const value = await load();
  if (store.size >= MAX_KEYS) store.delete(store.keys().next().value as string); // oldest first
  store.set(key, { value, expires: Date.now() + ttlMs });
  return value;
}

/** Drops every key that starts with `prefix`. */
export function invalidate(prefix: string) {
  for (const k of store.keys()) if (k.startsWith(prefix)) store.delete(k);
}
