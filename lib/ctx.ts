// Shared service helpers used by every module (settings, logs, alerts, tasks, gate).

import { decision, type GateContext } from './compliance';
import type { Store } from './store';
import type { Alert, Channel, ComplianceDecision, Lead, Message, RunLog, Settings, Task } from './types';
import { uid } from './util';

export async function getSettings(s: Store): Promise<Settings> {
  return (await s.get<Settings>('meta', 'settings'))!;
}

export function moduleOn(settings: Settings, id: string) {
  return settings.modules.find((m) => m.id === id)?.enabled !== false;
}

export async function suppressedSet(s: Store): Promise<Set<string>> {
  const rows = await s.all<{ id: string }>('suppression');
  return new Set(rows.map((r) => r.id));
}

export async function suppress(s: Store, identifiers: string[], reason: string, leadId?: string) {
  const at = new Date().toISOString();
  for (const id of identifiers.filter(Boolean)) await s.put('suppression', { id, reason, leadId, at, channels: 'all' });
}

export async function callsLast24h(s: Store, leadId: string, at: Date): Promise<number> {
  const msgs = await s.all<Message>('messages');
  return msgs.filter((m) => m.leadId === leadId && m.channel === 'call' && m.direction === 'outbound' && m.status === 'sent' && at.getTime() - new Date(m.at).getTime() < 86400000).length;
}

export async function gate(s: Store, lead: Lead, channel: Channel, opts: { at?: Date; target?: string; inbound?: boolean; settings?: Settings; suppressed?: Set<string> } = {}): Promise<ComplianceDecision> {
  const at = opts.at ?? new Date();
  const ctx: GateContext = {
    lead,
    channel,
    target: opts.target,
    at,
    settings: opts.settings ?? (await getSettings(s)),
    suppressed: opts.suppressed ?? (await suppressedSet(s)),
    callsLast24h: channel === 'call' ? await callsLast24h(s, lead.id, at) : 0,
    inboundInitiated: opts.inbound,
  };
  const d = decision(ctx);
  await s.put('compliance', d);
  return d;
}

export async function addAlert(s: Store, a: Omit<Alert, 'id' | 'at' | 'read'>) {
  const alert: Alert = { id: uid('al'), at: new Date().toISOString(), read: false, ...a };
  await s.put('alerts', alert);
  return alert;
}

export async function addTask(s: Store, t: Omit<Task, 'id' | 'createdAt' | 'done'>) {
  const existing = (await s.all<Task>('tasks')).find((x) => x.leadId === t.leadId && x.type === t.type && !x.done);
  if (existing) return existing;
  const task: Task = { id: uid('tk'), createdAt: new Date().toISOString(), done: false, ...t };
  await s.put('tasks', task);
  return task;
}

export async function addMessage(s: Store, m: Omit<Message, 'id'>) {
  const msg: Message = { id: uid('msg'), ...m };
  await s.put('messages', msg);
  return msg;
}

export async function addSpend(s: Store, module: string, amount: number, note: string) {
  if (!amount) return;
  const month = new Date().toISOString().slice(0, 7);
  const id = `${month}:${module}`;
  const row = (await s.get<{ id: string; month: string; module: string; amount: number; events: number; note: string }>('spend', id)) ?? { id, month, module, amount: 0, events: 0, note };
  row.amount = Math.round((row.amount + amount) * 100) / 100;
  row.events += 1;
  await s.put('spend', row);
}

export class RunLogger {
  log: RunLog;
  constructor(module: string, trigger: string) {
    const t = new Date().toISOString();
    this.log = { id: uid('run'), module, trigger, startedAt: t, finishedAt: t, inCount: 0, outCount: 0, failures: 0, cost: 0, notes: [], ok: true };
  }
  note(n: string) {
    this.log.notes.push(n);
  }
  async finish(s: Store) {
    this.log.finishedAt = new Date().toISOString();
    this.log.ok = this.log.failures === 0;
    await s.put('runs', this.log);
    return this.log;
  }
}
