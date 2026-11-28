/** Small per-process cache that also shares in-flight requests. */
export function createTimedQueryCache<T>(ttlMs: number, maxEntries: number) {
  const entries = new Map<string, { expiresAt: number; value: Promise<T> }>();

  return (key: string, load: () => Promise<T>): Promise<T> => {
    const now = Date.now();
    const cached = entries.get(key);
    if (cached && cached.expiresAt > now) return cached.value;
    entries.delete(key);
    const value = load().catch((error: unknown) => {
      if (entries.get(key)?.value === value) entries.delete(key);
      throw error;
    });
    entries.set(key, { expiresAt: now + ttlMs, value });
    while (entries.size > maxEntries) entries.delete(entries.keys().next().value!);
    return value;
  };
}
