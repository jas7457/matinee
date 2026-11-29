/**
 * A small in-memory cache: entries expire after `ttlMs`, the least recently used go first once `max` is reached, and a load that is
 * already running is shared (two callers asking for the same key run one query). A load that fails is never cached. Per server instance:
 * it saves repeated work on a warm instance and costs nothing when cold. Used for the counts smart lists show (`smart-list-data.ts`).
 */
export class TtlCache<T> {
  private entries = new Map<string, { value: T; at: number }>();
  private loading = new Map<string, Promise<T>>();
  constructor(
    private max: number,
    private ttlMs: number,
    private clock: () => number = Date.now,
  ) {}

  get(key: string): T | undefined {
    const e = this.entries.get(key);
    if (!e) return undefined;
    if (this.clock() - e.at >= this.ttlMs) {
      this.entries.delete(key);
      return undefined;
    }
    // Most recently used goes last.
    this.entries.delete(key);
    this.entries.set(key, e);
    return e.value;
  }

  set(key: string, value: T) {
    this.entries.delete(key);
    this.entries.set(key, { value, at: this.clock() });
    while (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value as string);
  }

  /** The cached value, or the result of `load()` (stored on success; concurrent callers share one load). */
  async getOrLoad(key: string, load: () => Promise<T>): Promise<T> {
    const hit = this.get(key);
    if (hit !== undefined) return hit;
    const running = this.loading.get(key);
    if (running) return running;
    const p = load()
      .then((v) => {
        this.set(key, v);
        return v;
      })
      .finally(() => this.loading.delete(key));
    this.loading.set(key, p);
    return p;
  }

  get size() {
    return this.entries.size;
  }
  clear() {
    this.entries.clear();
  }
}
