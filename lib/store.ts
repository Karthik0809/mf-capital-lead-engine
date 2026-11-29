// Storage abstraction: a document store keyed by (collection, id).
// - PostgresStore when DATABASE_URL is set (one JSONB table, durable).
// - MemoryStore otherwise (seeded deterministically on boot; good for demos / serverless previews).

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
  | 'outcomes';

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
  kind = 'memory' as const;
  private data = new Map<string, Map<string, unknown>>();
  private c(col: string) {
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
    return doc;
  }
  async putMany<T extends { id: string }>(col: Collection, docs: T[]) {
    for (const d of docs) this.c(col).set(d.id, structuredClone(d));
  }
  async del(col: Collection, id: string) {
    this.c(col).delete(id);
  }
  async clear() {
    this.data.clear();
  }
}

class PostgresStore implements Store {
  kind = 'postgres' as const;
  private pool: import('pg').Pool;
  private ready: Promise<void>;
  constructor(url: string) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require('pg') as typeof import('pg');
    this.pool = new Pool({ connectionString: url, max: 3, ssl: url.includes('localhost') ? undefined : { rejectUnauthorized: false } });
    this.ready = this.pool
      .query(
        `create table if not exists docs (col text not null, id text not null, data jsonb not null, updated_at timestamptz default now(), primary key (col, id))`
      )
      .then(() => undefined);
  }
  async all<T>(col: Collection) {
    await this.ready;
    const r = await this.pool.query('select data from docs where col=$1', [col]);
    return r.rows.map((x) => x.data) as T[];
  }
  async get<T>(col: Collection, id: string) {
    await this.ready;
    const r = await this.pool.query('select data from docs where col=$1 and id=$2', [col, id]);
    return r.rows[0]?.data as T | undefined;
  }
  async put<T extends { id: string }>(col: Collection, doc: T) {
    await this.ready;
    await this.pool.query(
      'insert into docs(col,id,data) values($1,$2,$3) on conflict (col,id) do update set data=excluded.data, updated_at=now()',
      [col, doc.id, JSON.stringify(doc)]
    );
    return doc;
  }
  async putMany<T extends { id: string }>(col: Collection, docs: T[]) {
    for (let i = 0; i < docs.length; i += 200) {
      const chunk = docs.slice(i, i + 200);
      if (!chunk.length) continue;
      await this.ready;
      const vals: unknown[] = [];
      const ph = chunk.map((d, j) => {
        vals.push(col, d.id, JSON.stringify(d));
        return `($${j * 3 + 1},$${j * 3 + 2},$${j * 3 + 3})`;
      });
      await this.pool.query(
        `insert into docs(col,id,data) values ${ph.join(',')} on conflict (col,id) do update set data=excluded.data, updated_at=now()`,
        vals
      );
    }
  }
  async del(col: Collection, id: string) {
    await this.ready;
    await this.pool.query('delete from docs where col=$1 and id=$2', [col, id]);
  }
  async clear() {
    await this.ready;
    await this.pool.query('delete from docs');
  }
}

const g = globalThis as unknown as { __store?: Store; __seed?: Promise<void> };

export function rawStore(): Store {
  if (!g.__store) g.__store = process.env.DATABASE_URL ? new PostgresStore(process.env.DATABASE_URL) : new MemoryStore();
  return g.__store;
}

/** Returns the store, seeding it (and running the first morning pipeline) on first use. */
export async function db(): Promise<Store> {
  const s = rawStore();
  if (!g.__seed) {
    g.__seed = (async () => {
      const meta = await s.get<{ id: string; seededAt: string }>('meta', 'seed');
      if (!meta) {
        const { seedAll } = await import('./seed');
        await seedAll(s);
      }
    })().catch((e) => {
      g.__seed = undefined;
      throw e;
    });
  }
  await g.__seed;
  return s;
}

export async function resetStore() {
  const s = rawStore();
  await s.clear();
  g.__seed = undefined;
  return db();
}

/** Serialize mutating jobs inside one instance (pipeline runs, conversations). */
let chain: Promise<unknown> = Promise.resolve();
export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => undefined);
  return run;
}
