import { db } from '../lib/store';
import type { Lead } from '../lib/types';
(async () => {
  const s = await db();
  const l = (await s.all<Lead>('leads')).filter((x) => x.firstTouch.channel === 'meta_ads').map((x) => `${x.id}:${x.status}`).sort();
  console.log(l.join(' '));
})();
