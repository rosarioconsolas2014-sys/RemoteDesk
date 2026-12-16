import crypto from 'node:crypto';

const SESSION_SIGNING_KEY =
  process.env.REMOTEDESK_SESSION_SECRET && process.env.REMOTEDESK_SESSION_SECRET.length >= 16
    ? Buffer.from(process.env.REMOTEDESK_SESSION_SECRET, 'utf8')
    : crypto.randomBytes(32);

export interface HashedSecret {
  hash: string;
  salt: string;
}

export function hashSecret(plain: string): HashedSecret {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifySecret(plain: string, storedHash: string, storedSalt: string): boolean {
  if (!plain || !storedHash || !storedSalt) return false;
  try {
    const derived = crypto.scryptSync(plain, storedSalt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function signAdminToken(payload: { role: 'admin'; iat: number; exp: number }): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAdminToken(token: string | undefined): { role: 'admin'; iat: number; exp: number } | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(encoded).digest();
    const providedSig = Buffer.from(sig, 'base64url');
    if (expectedSig.length !== providedSig.length || !crypto.timingSafeEqual(expectedSig, providedSig)) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (parsed?.role !== 'admin' || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const failedAttempts = new Map<string, { count: number; lockedUntil: number }>();

export function checkRateLimit(key: string): { allowed: boolean; retryAfterSec: number } {
  const entry = failedAttempts.get(key);
  if (!entry) return { allowed: true, retryAfterSec: 0 };
  const now = Date.now();
  if (entry.lockedUntil > now) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  }
  if (entry.lockedUntil > 0 && entry.lockedUntil <= now) {
    failedAttempts.delete(key);
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedAttempt(key: string): { locked: boolean; attempts: number } {
  const current = failedAttempts.get(key) || { count: 0, lockedUntil: 0 };
  const nextCount = current.count + 1;
  const locked = nextCount >= 5;
  failedAttempts.set(key, {
    count: nextCount,
    lockedUntil: locked ? Date.now() + 5 * 60 * 1000 : 0,
  });
  return { locked, attempts: nextCount };
}

export function clearFailedAttempts(key: string): void {
  failedAttempts.delete(key);
}
