import { db } from '../lib/store';
import type { Lead } from '../lib/types';
(async () => {
  const t = Date.now();
  const s = await db();
  console.log(process.argv[2], 'ready in', Date.now() - t, 'ms; leads', (await s.all<Lead>('leads')).length);
})().catch((e) => console.log(process.argv[2], 'ERR', e.message));
