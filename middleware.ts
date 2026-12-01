import { NextResponse, type NextRequest } from 'next/server';
import { AUTH_COOKIE, gateEnabled, verifyToken } from './lib/auth';

export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:mp4|jpg)$).*)'] };

export async function middleware(req: NextRequest) {
  if (!gateEnabled()) return NextResponse.next();
  const { pathname, search } = req.nextUrl;
  if (pathname === '/login' || pathname === '/api/login') return NextResponse.next();
  // Vercel's daily scheduler runs the morning pipeline.
  if (pathname === '/api/cron/morning' && (req.headers.get('user-agent') ?? '').startsWith('vercel-cron/')) return NextResponse.next();
  if (await verifyToken(req.cookies.get(AUTH_COOKIE)?.value, process.env.STORE_SECRET!)) return NextResponse.next();
  if (pathname.startsWith('/api/')) return NextResponse.json({ error: 'Sign in required' }, { status: 401 });
  const url = req.nextUrl.clone();
  url.pathname = '/login';
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}
