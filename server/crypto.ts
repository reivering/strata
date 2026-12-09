/* Symmetric AES-256-GCM encryption for secrets stored at rest in SQLite. */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const PREFIX = 'enc:v1:';
const keyCache = new Map<string, Buffer>();

function loadKey(dataDir: string, envSecret?: string): Buffer {
  const secret = (envSecret ?? process.env.STRATA_SECRET_KEY ?? '').trim();
  const cacheKey = secret ? `env:${secret}` : `dir:${path.resolve(dataDir)}`;
  const cached = keyCache.get(cacheKey);
  if (cached) return cached;

  let key: Buffer;
  if (secret) {
    key = createHash('sha256').update(secret).digest();
  } else {
    const keyFile = path.join(dataDir, '.secret.key');
    try {
      const hex = fs.readFileSync(keyFile, 'utf8').trim();
      const parsed = Buffer.from(hex, 'hex');
      if (parsed.length === 32) {
        key = parsed;
      } else {
        throw new Error('Invalid key length');
      }
    } catch {
      key = randomBytes(32);
      try {
        fs.mkdirSync(dataDir, { recursive: true });
        fs.writeFileSync(keyFile, key.toString('hex') + '\n', { mode: 0o600 });
      } catch {
        /* ephemeral fallback if dataDir is read-only */
      }
    }
  }
  keyCache.set(cacheKey, key);
  return key;
}

/** Encrypt a secret string for SQLite storage. Already-encrypted or empty values pass through. */
export function encryptSecret(value: string, dataDir: string, envSecret?: string): string {
  if (!value || value.startsWith(PREFIX)) return value;
  const key = loadKey(dataDir, envSecret);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

/** Decrypt a stored secret string. Plaintext legacy values pass through untouched. */
export function decryptSecret(value: string, dataDir: string, envSecret?: string): string {
  if (!value || !value.startsWith(PREFIX)) return value;
  const parts = value.slice(PREFIX.length).split(':');
  if (parts.length !== 3) return value;
  try {
    const key = loadKey(dataDir, envSecret);
    const iv = Buffer.from(parts[0], 'base64');
    const tag = Buffer.from(parts[1], 'base64');
    const data = Buffer.from(parts[2], 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export const isEncryptedSecret = (value: string | null | undefined): boolean => !!value && value.startsWith(PREFIX);
