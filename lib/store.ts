// Storage abstraction: a document store keyed by (collection, id).
//
// - SyncedStore (when SUPABASE_URL, SUPABASE_KEY and STORE_SECRET are set): an in-memory
//   working copy backed by Postgres on Supabase. Cold start loads everything in one call;
//   each request checks a version counter and reloads only if another server instance
//   wrote since; each mutating request flushes just the changed documents in bulk.
//   The table itself is not reachable through the API: reads/writes go through
//   SECURITY DEFINER functions that require STORE_SECRET (see supabase/schema.sql).
// - MemoryStore otherwise: seeded deterministically on boot (identical on every instance).

export type Collection =
  | 'leads'
  | 'raw'
  | 'registry'
  | 'runs'
  | 'messages'
  | 'compliance'
  | 'suppression'
  | 'tasks'
  | 'alerts'
  | 'underwriting'
  | 'buyers'
  | 'deals'
  | 'markets'
  | 'meta'
  | 'spend'
  | 'outcomes'
  | 'farm'
  | 'ads'
  | 'activity';

export interface Store {
  kind: 'memory' | 'postgres';
  all<T>(col: Collection): Promise<T[]>;
  get<T>(col: Collection, id: string): Promise<T | undefined>;
  put<T extends { id: string }>(col: Collection, doc: T): Promise<T>;
  putMany<T extends { id: string }>(col: Collection, docs: T[]): Promise<void>;
  del(col: Collection, id: string): Promise<void>;
  clear(): Promise<void>;
}

class MemoryStore implements Store {
  kind: Store['kind'] = 'memory';
  protected data = new Map<string, Map<string, unknown>>();
  protected c(col: string) {
    let m = this.data.get(col);
    if (!m) this.data.set(col, (m = new Map()));
    return m;
  }
  async all<T>(col: Collection) {
    return [...this.c(col).values()].map((v) => structuredClone(v)) as T[];
  }
  async get<T>(col: Collection, id: string) {
    const v = this.c(col).get(id);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }
  async put<T extends { id: string }>(col: Collection, doc: T) {
    this.c(col).set(doc.id, structuredClone(doc));
    this.touch(col, doc.id);
    return doc;
  }
  async putMany<T extends { id: string }>(col: Collection, docs: T[]) {
    for (const d of docs) {
      this.c(col).set(d.id, structuredClone(d));
      this.touch(col, d.id);
    }
  }
  async del(col: Collection, id: string) {
    this.c(col).delete(id);
    this.touch(col, id);
  }
  async clear() {
    this.data.clear();
  }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  protected touch(_col: string, _id: string) {}
}

type Row = [string, string, unknown];

class SyncedStore extends MemoryStore {
  kind: Store['kind'] = 'postgres';
  private dirty = new Set<string>(); // "col\u0000id"
  private version = -1;
  constructor(private url: string, private key: string, private secret: string) {
    super();
  }
  protected touch(col: string, id: string) {
    this.dirty.add(`${col}\u0000${id}`);
  }
  private async rpc<T>(fn: string, body: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${this.url}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: this.key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_secret: this.secret, ...body }),
      cache: 'no-store',
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`Store ${fn} failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
    return (await res.json()) as T;
  }
  /** Load the full working set from the database. Returns the number of documents. */
  async load(): Promise<number> {
    const r = await this.rpc<{ version: number; rows: Row[] }>('store_load', {});
    this.data.clear();
    for (const [col, id, doc] of r.rows) this.c(col).set(id, doc);
    this.dirty.clear();
    this.version = Number(r.version);
    return r.rows.length;
  }
  /** Atomically claim the right to seed an empty database (only one instance wins). */
  async claimSeed(): Promise<boolean> {
    return (await this.rpc<boolean>('store_claim_seed', {})) === true;
  }
  /** True if another instance has written since our last load/flush. */
  async changedElsewhere(): Promise<boolean> {
    return Number(await this.rpc<number>('store_version', {})) !== this.version;
  }
  /** Reload if another instance has written since we last loaded or flushed. */
  async sync() {
    if (this.dirty.size) return; // never drop local unflushed writes
    const v = Number(await this.rpc<number>('store_version', {}));
    if (v !== this.version) await this.load();
  }
  /** Write changed documents in bulk (chunked by payload size). */
  async flush() {
    if (!this.dirty.size) return;
    const keys = [...this.dirty];
    this.dirty.clear();
    const rows: Row[] = [];
    const deletes: [string, string][] = [];
    for (const k of keys) {
      const [col, id] = k.split('\u0000');
      const doc = this.c(col).get(id);
      if (doc === undefined) deletes.push([col, id]);
      else rows.push([col, id, doc]);
    }
    try {
      let chunk: Row[] = [];
      let size = 0;
      const send = async (dels: [string, string][] = []) => {
        this.version = Number(await this.rpc<number>('store_write', { p_rows: chunk, p_deletes: dels }));
        chunk = [];
        size = 0;
      };
      for (const r of rows) {
        const len = JSON.stringify(r[2]).length;
        if (size + len > 900_000 && chunk.length) await send();
        chunk.push(r);
        size += len;
      }
      await send(deletes);
    } catch (e) {
      for (const k of keys) this.dirty.add(k); // retry on the next flush
      throw e;
    }
  }
  async clear() {
    this.version = Number(await this.rpc<number>('store_clear', {}));
    this.data.clear();
    this.dirty.clear();
  }
}

const g = globalThis as unknown as { __store?: Store; __seed?: Promise<void> };

function remoteConfig() {
  const { SUPABASE_URL, SUPABASE_KEY, STORE_SECRET } = process.env;
  return SUPABASE_URL && SUPABASE_KEY && STORE_SECRET ? { url: SUPABASE_URL.replace(/\/$/, ''), key: SUPABASE_KEY, secret: STORE_SECRET } : null;
}

export function rawStore(): Store {
  if (!g.__store) {
    const rc = remoteConfig();
    g.__store = rc ? new SyncedStore(rc.url, rc.key, rc.secret) : new MemoryStore();
  }
  return g.__store;
}

/** Returns the store: on first use loads it (or seeds an empty database); afterwards syncs cheaply. */
export async function db(): Promise<Store> {
  const s = rawStore();
  if (!g.__seed) {
    g.__seed = (async () => {
      if (s instanceof SyncedStore) {
        const n = await s.load();
        if (n > 0 && (await s.get('meta', 'seed'))) return;
        // Several instances may cold-start on an empty database at once: one seeds, the rest wait for it.
        if (!(await s.claimSeed())) {
          for (let i = 0; i < 40; i++) {
            await new Promise((r) => setTimeout(r, 1500));
            if ((await s.load()) > 0 && (await s.get('meta', 'seed'))) return;
          }
          throw new Error('Another server instance is still preparing the demo data. Refresh in a moment.');
        }
      }
      const { seedAll } = await import('./seed');
      await seedAll(s);
      if (s instanceof SyncedStore) {
        // Two instances can cold-start on an empty database at once. If another one finished
        // seeding while we were, adopt its data instead of writing a duplicate set.
        if (await s.changedElsewhere()) {
          await s.load();
          if (await s.get('meta', 'seed')) return;
        }
        await s.flush();
      }
    })().catch((e) => {
      g.__seed = undefined;
      throw e;
    });
    await g.__seed;
    return s;
  }
  await g.__seed;
  if (s instanceof SyncedStore) await exclusive(() => s.sync());
  return s;
}

/** Persist this request's changes (no-op for the in-memory store). */
export async function flushStore() {
  const s = rawStore();
  if (s instanceof SyncedStore) await exclusive(() => s.flush());
}

export async function resetStore() {
  const s = rawStore();
  await s.clear();
  g.__seed = undefined;
  return db();
}

/** Serialize mutating jobs inside one instance (pipeline runs, conversations, sync/flush). */
let chain: Promise<unknown> = Promise.resolve();
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}
