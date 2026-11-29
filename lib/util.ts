// Deterministic helpers: seeded PRNG so county feeds, skip-trace hits and DNC lookups
// are reproducible across cold starts (the in-memory store is rebuilt identically).

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rng(seed: string | number) {
  let a = typeof seed === 'number' ? seed >>> 0 : hashStr(seed);
  const next = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    pick: <T,>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)],
    chance: (p: number) => next() < p,
  };
}

/** Stable pseudo-random fraction in [0,1) for a key — used for "vendor lookups". */
export function frac(key: string): number {
  return rng(key).next();
}

let counter = 0;
export function uid(prefix: string): string {
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
}

export const nowIso = () => new Date().toISOString();
export const daysAgo = (d: number, from = Date.now()) => new Date(from - d * 86400000).toISOString();
export const daysFromNow = (d: number, from = Date.now()) => new Date(from + d * 86400000).toISOString();
export const daysBetween = (a: string | number, b: string | number) =>
  (new Date(b).getTime() - new Date(a).getTime()) / 86400000;

export function median(nums: number[]): number {
  if (!nums.length) return NaN;
  const s = [...nums].sort((x, y) => x - y);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function weightedMedian(values: number[], weights: number[]): number {
  const pairs = values.map((v, i) => [v, weights[i]] as const).sort((a, b) => a[0] - b[0]);
  const total = pairs.reduce((s, p) => s + p[1], 0);
  let acc = 0;
  for (const [v, w] of pairs) {
    acc += w;
    if (acc >= total / 2) return v;
  }
  return pairs[pairs.length - 1]?.[0] ?? NaN;
}

export const round = (n: number, to = 1) => Math.round(n / to) * to;
export const money = (n: number | undefined | null) =>
  n == null || Number.isNaN(n) ? '—' : '$' + Math.round(n).toLocaleString('en-US');
export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
