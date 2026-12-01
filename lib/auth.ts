// Demo password gate. A successful login sets an HMAC-signed cookie ("<expiry>.<sig>")
// keyed by the server-only STORE_SECRET. Works in both the Edge (middleware) and Node runtimes.

export const AUTH_COOKIE = 'bp_session';
const enc = new TextEncoder();

async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function makeToken(secret: string, days = 14): Promise<string> {
  const exp = String(Date.now() + days * 86400000);
  return `${exp}.${await hmac(secret, `session:${exp}`)}`;
}

export async function verifyToken(token: string | undefined, secret: string): Promise<boolean> {
  if (!token) return false;
  const [exp, sig] = token.split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const expected = await hmac(secret, `session:${exp}`);
  if (expected.length !== sig.length) return false;
  let diff = 0;
  for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
  return diff === 0;
}

/** The gate is on whenever the app runs with database credentials (i.e. the shared deployment). */
export function gateEnabled() {
  // Opt-in: set DEMO_PASSWORD_GATE=on (with the database configured) to require the demo password.
  return process.env.DEMO_PASSWORD_GATE === 'on' && !!(process.env.STORE_SECRET && process.env.SUPABASE_URL && process.env.SUPABASE_KEY);
}
