// Integration tests over the seeded in-memory store (no network credentials needed).
import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { makeToken, verifyToken } from '../lib/auth';
import { logCall } from '../lib/calls';
import { addTask } from '../lib/ctx';
import { localTime } from '../lib/geo';
import { sendDueTouches } from '../lib/pipeline/followups';
import { db, type Store } from '../lib/store';
import type { Lead, Message, Task } from '../lib/types';

let s: Store;
before(async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.STORE_SECRET;
  delete process.env.ANTHROPIC_API_KEY;
  s = await db();
});

/** Next weekday at 11:00 in the given time zone (a legal calling time). */
function weekday11(tz: string) {
  let t = Date.now();
  for (let i = 0; i < 24 * 8; i++, t += 3600000) {
    const lt = localTime(new Date(t), tz);
    if (lt.hour === 11 && !['Sat', 'Sun'].includes(lt.weekday)) return new Date(t - lt.minute * 60000);
  }
  throw new Error('no slot');
}

describe('follow-up sequence', () => {
  it('the seed backfill sent follow-ups that came due, re-checked by the gate', async () => {
    const msgs = await s.all<Message>('messages');
    assert.ok(msgs.some((m) => m.status === 'sent' && m.meta?.scheduledFor), 'expected at least one due follow-up to be sent');
  });
  it('cancels due touches for a lead that opted out', async () => {
    const lead = (await s.all<Lead>('leads')).find((l) => l.status === 'in_outreach' && l.contact)!;
    await s.put('messages', { id: 'due-test', leadId: lead.id, direction: 'outbound', channel: 'email', body: 'x', at: new Date(Date.now() - 60000).toISOString(), status: 'scheduled', author: 'sequence' } satisfies Message);
    await s.put('leads', { ...lead, status: 'do_not_contact' });
    await sendDueTouches(s, new Date());
    const m = (await s.get<Message>('messages', 'due-test'))!;
    assert.equal(m.status, 'blocked');
    await s.put('leads', lead);
  });
});

describe('VA call queue', () => {
  async function callableTask(): Promise<{ task: Task; lead: Lead; at: Date }> {
    const tasks = (await s.all<Task>('tasks')).filter((t) => t.type === 'va_call' && !t.done);
    for (const task of tasks) {
      const lead = (await s.get<Lead>('leads', task.leadId))!;
      if (lead.state !== 'FL' || !lead.contact) continue;
      return { task, lead, at: weekday11(lead.contact.timezone) };
    }
    throw new Error('no callable task');
  }

  it('no answer logs the attempt and queues a retry', async () => {
    const { task, lead, at } = await callableTask();
    const r = await logCall(s, task.id, 'no_answer', '', at);
    assert.equal(r.ok, true);
    const open = (await s.all<Task>('tasks')).filter((t) => t.leadId === lead.id && t.type === 'va_call' && !t.done);
    assert.equal(open.length, 1);
    assert.match(open[0].title, /attempt 2 of 3/);
  });

  it('a 4th call to the same Florida lead within 24 hours is blocked', async () => {
    const { lead, at } = await callableTask();
    for (let i = 0; i < 3; i++) {
      const t = await addTask(s, { leadId: lead.id, type: 'va_call', title: 't', due: at.toISOString(), priority: 1 });
      const r = await logCall(s, t.id, 'call_back_later', '', new Date(at.getTime() + i * 60000));
      assert.equal(r.ok, true, `call ${i + 1} should be allowed`);
    }
    const t4 = (await s.all<Task>('tasks')).find((t) => t.leadId === lead.id && t.type === 'va_call' && !t.done)!;
    const r4 = await logCall(s, t4.id, 'no_answer', '', new Date(at.getTime() + 5 * 60000));
    assert.equal(r4.ok, false);
    assert.ok(r4.ok === false && r4.blockedBy.some((b) => b.startsWith('Call frequency')));
  });

  it('wrong number suppresses the person in every channel', async () => {
    const { task, lead, at } = await callableTask();
    await s.put('messages', { id: 'due-after-wrong', leadId: lead.id, direction: 'outbound', channel: 'email', body: 'x', at: new Date(at.getTime() + 86400000).toISOString(), status: 'scheduled', author: 'sequence' } satisfies Message);
    const r = await logCall(s, task.id, 'wrong_number', '', at);
    assert.equal(r.ok, true);
    assert.equal((await s.get<Lead>('leads', lead.id))!.status, 'do_not_contact');
    assert.equal((await s.get<Message>('messages', 'due-after-wrong'))!.status, 'blocked');
  });
});

describe('demo login token', () => {
  it('accepts a fresh token and rejects tampering or the wrong key', async () => {
    const t = await makeToken('secret-a');
    assert.equal(await verifyToken(t, 'secret-a'), true);
    assert.equal(await verifyToken(t, 'secret-b'), false);
    const [exp, sig] = t.split('.');
    assert.equal(await verifyToken(`${Number(exp) + 1}.${sig}`, 'secret-a'), false);
    assert.equal(await verifyToken(undefined, 'secret-a'), false);
  });
});
