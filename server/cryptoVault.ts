import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { resolveWritableDataDir } from './runtimePaths.ts';

const DATA_DIR = resolveWritableDataDir();

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function loadOrCreateSecret(envVar: string | undefined, filename: string): Buffer {
  if (envVar && envVar.trim().length >= 16) {
    return crypto.createHash('sha256').update(envVar.trim()).digest();
  }
  ensureDataDir();
  const keyPath = path.join(DATA_DIR, filename);
  if (fs.existsSync(keyPath)) {
    const hex = fs.readFileSync(keyPath, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(hex)) {
      return Buffer.from(hex, 'hex');
    }
  }
  const fresh = crypto.randomBytes(32);
  fs.writeFileSync(keyPath, fresh.toString('hex'), { mode: 0o600 });
  return fresh;
}

const MASTER_AES_KEY = loadOrCreateSecret(process.env.ENCRYPTION_MASTER_KEY, '.vault.key');
const SESSION_HMAC_KEY = loadOrCreateSecret(process.env.SESSION_SECRET, '.session.key');

export function encryptPayload(data: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_AES_KEY, iv);
  const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('base64')}:${authTag.toString('base64')}:${ciphertext.toString('base64')}`;
}

export function decryptPayload<T>(encoded: string): T {
  const parts = encoded.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted payload format');
  }
  const [ivB64, tagB64, dataB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(dataB64, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', MASTER_AES_KEY, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8')) as T;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export interface SessionClaims {
  uid: number;
  email: string;
  role: 'user' | 'admin';
  exp: number;
  jti: string;
}

export function signSessionToken(claims: Omit<SessionClaims, 'exp' | 'jti'>, ttlMs = 1000 * 60 * 60 * 24): string {
  const fullClaims: SessionClaims = {
    ...claims,
    exp: Date.now() + ttlMs,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(fullClaims), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_HMAC_KEY).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifySessionToken(token: string): SessionClaims | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sigB64] = parts;
    const expectedSig = crypto.createHmac('sha256', SESSION_HMAC_KEY).update(payloadB64).digest('base64url');
    const actualBuf = Buffer.from(sigB64, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
      return null;
    }
    const claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionClaims;
    if (!claims || typeof claims.uid !== 'number' || typeof claims.exp !== 'number') return null;
    if (claims.exp < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

export function computeLedgerHash(input: {
  prevHash: string;
  txId: string;
  userId: number;
  type: string;
  amountMillimes: number;
  balanceAfterMillimes: number;
  createdAt: string;
  encryptedMeta: string;
}): string {
  const canonical = [
    input.prevHash,
    input.txId,
    String(input.userId),
    input.type,
    String(input.amountMillimes),
    String(input.balanceAfterMillimes),
    input.createdAt,
    input.encryptedMeta,
  ].join('|');
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function createProvablyFairProof(game: string, outcomeSummary: unknown): {
  serverSeedHash: string;
  proofSignature: string;
  nonce: string;
} {
  const serverSeed = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(8).toString('hex');
  const serverSeedHash = crypto.createHash('sha256').update(serverSeed).digest('hex');
  const proofSignature = crypto
    .createHmac('sha256', MASTER_AES_KEY)
    .update(`${game}:${nonce}:${serverSeedHash}:${JSON.stringify(outcomeSummary)}`)
    .digest('hex')
    .slice(0, 32);
  return { serverSeedHash, proofSignature, nonce };
}
