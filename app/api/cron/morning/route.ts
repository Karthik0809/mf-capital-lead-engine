import { NextResponse } from 'next/server';
import { runMorning } from '@/lib/pipeline/run';
import { db, exclusive, flushStore } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

// Called by Vercel Cron every day at 11:00 UTC (6:00 AM ET): the plan's morning schedule.
export async function GET() {
  const s = await db();
  const r = await exclusive(() => runMorning(s, { includeLive: true, trigger: 'schedule 6:00 AM ET (cron)' }));
  await flushStore();
  return NextResponse.json({ ok: true, newRaw: r.newRaw, logs: r.logs.map((l) => ({ module: l.module, in: l.inCount, out: l.outCount, notes: l.notes })) });
}
