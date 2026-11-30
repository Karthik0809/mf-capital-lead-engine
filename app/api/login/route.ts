import { NextRequest, NextResponse } from 'next/server';
import { AUTH_COOKIE, gateEnabled, makeToken } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!gateEnabled()) return NextResponse.json({ ok: true });
  const { password } = (await req.json().catch(() => ({}))) as { password?: string };
  const res = await fetch(`${process.env.SUPABASE_URL!.replace(/\/$/, '')}/rest/v1/rpc/store_check_password`, {
    method: 'POST',
    headers: { apikey: process.env.SUPABASE_KEY!, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_secret: process.env.STORE_SECRET, p_password: String(password ?? '').trim() }),
    cache: 'no-store',
  });
  const ok = res.ok && (await res.json()) === true;
  if (!ok) {
    await new Promise((r) => setTimeout(r, 800)); // slow down guessing
    return NextResponse.json({ error: 'Wrong password' }, { status: 401 });
  }
  const out = NextResponse.json({ ok: true });
  out.cookies.set(AUTH_COOKIE, await makeToken(process.env.STORE_SECRET!), { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 14 * 86400 });
  return out;
}

export async function DELETE() {
  const out = NextResponse.json({ ok: true });
  out.cookies.set(AUTH_COOKIE, '', { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 0 });
  return out;
}
