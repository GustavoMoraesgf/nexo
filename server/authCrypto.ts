import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AuthCryptoAdapter } from '../src/shared/backend/auth.ts';

function resolveOrCreateVaultKey(dataDir: string): Buffer {
  const envKey = process.env.AUTH_ENCRYPTION_KEY?.trim();
  if (envKey) {
    return crypto.createHash('sha256').update(envKey, 'utf8').digest();
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const keyFile = path.join(dataDir, '.nexo-auth.key');
  if (fs.existsSync(keyFile)) {
    const raw = fs.readFileSync(keyFile, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
  }

  const generated = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, generated.toString('hex'), { mode: 0o600, encoding: 'utf8' });
  try {
    fs.chmodSync(keyFile, 0o600);
  } catch {
    // Ignore chmod errors on non-POSIX filesystems
  }
  return generated;
}

export function createNodeAuthCrypto(dataDir: string): AuthCryptoAdapter {
  const vaultKey = resolveOrCreateVaultKey(dataDir);

  return {
    async hashPassword(password: string): Promise<string> {
      const salt = crypto.randomBytes(16).toString('hex');
      const derived = crypto.scryptSync(password, salt, 64).toString('hex');
      return `scrypt$${salt}$${derived}`;
    },

    async verifyPassword(password: string, storedHash: string): Promise<boolean> {
      const parts = storedHash.split('$');
      if (parts.length !== 3) return false;
      const [scheme, salt, hashHex] = parts;
      if (!salt || !hashHex) return false;

      if (scheme === 'scrypt') {
        const expected = Buffer.from(hashHex, 'hex');
        const actual = crypto.scryptSync(password, salt, expected.length);
        return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
      }

      if (scheme === 'pbkdf2') {
        const expected = Buffer.from(hashHex, 'hex');
        const actual = crypto.pbkdf2Sync(password, salt, 120_000, expected.length, 'sha256');
        return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
      }

      return false;
    },

    randomTokenHex(byteLength = 32): string {
      return crypto.randomBytes(byteLength).toString('hex');
    },

    async encryptSecret(plaintext: string): Promise<string | null> {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', vaultKey, iv);
      const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
    },

    async decryptSecret(ciphertext: string): Promise<string | null> {
      try {
        const parts = ciphertext.split(':');
        if (parts.length !== 4 || parts[0] !== 'v1') return null;
        const iv = Buffer.from(parts[1], 'hex');
        const tag = Buffer.from(parts[2], 'hex');
        const data = Buffer.from(parts[3], 'hex');
        const decipher = crypto.createDecipheriv('aes-256-gcm', vaultKey, iv);
        decipher.setAuthTag(tag);
        const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
        return decrypted.toString('utf8');
      } catch {
        return null;
      }
    },
  };
}
