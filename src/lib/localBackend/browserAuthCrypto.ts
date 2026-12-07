import type { AuthCryptoAdapter } from '../../shared/backend/auth';
import { sha256Hex } from '../../shared/backend/sha256';
import { idbStore } from './idbStore';

const VAULT_HANDLE_KEY = 'nexo_local_vault_key';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function getRandomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(buf);
    return buf;
  }
  for (let i = 0; i < length; i++) {
    buf[i] = Math.floor(Math.random() * 256);
  }
  return buf;
}

function constantTimeHexEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function fallbackIteratedHash(password: string, saltHex: string): string {
  let acc = `${saltHex}:${password}`;
  for (let i = 0; i < 4000; i++) {
    acc = sha256Hex(`${acc}:${saltHex}:${i}`);
  }
  return acc;
}

export function createBrowserAuthCrypto(useIndexedDb = true): AuthCryptoAdapter {
  let volatileVaultBytes: Uint8Array | null = null;

  const getSubtle = () =>
    typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle ? globalThis.crypto.subtle : null;

  const getOrCreateVaultAesKey = async (): Promise<CryptoKey | null> => {
    const subtle = getSubtle();
    if (!subtle) return null;

    let rawHex: string | null = null;
    if (useIndexedDb) {
      rawHex = await idbStore.getHandle<string>(VAULT_HANDLE_KEY);
      if (!rawHex || !/^[0-9a-f]{64}$/i.test(rawHex)) {
        rawHex = bytesToHex(getRandomBytes(32));
        await idbStore.putHandle(VAULT_HANDLE_KEY, rawHex);
      }
    } else {
      if (!volatileVaultBytes) {
        volatileVaultBytes = getRandomBytes(32);
      }
      rawHex = bytesToHex(volatileVaultBytes);
    }

    return subtle.importKey('raw', toArrayBuffer(hexToBytes(rawHex)), { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  };

  return {
    async hashPassword(password: string): Promise<string> {
      const saltHex = bytesToHex(getRandomBytes(16));
      const subtle = getSubtle();
      if (subtle) {
        const keyMaterial = await subtle.importKey(
          'raw',
          toArrayBuffer(textEncoder.encode(password)),
          { name: 'PBKDF2' },
          false,
          ['deriveBits']
        );
        const derivedBits = await subtle.deriveBits(
          {
            name: 'PBKDF2',
            salt: toArrayBuffer(hexToBytes(saltHex)),
            iterations: 120_000,
            hash: 'SHA-256',
          },
          keyMaterial,
          256
        );
        return `pbkdf2$${saltHex}$${bytesToHex(new Uint8Array(derivedBits))}`;
      }
      return `sha256kdf$${saltHex}$${fallbackIteratedHash(password, saltHex)}`;
    },

    async verifyPassword(password: string, storedHash: string): Promise<boolean> {
      const parts = storedHash.split('$');
      if (parts.length !== 3) return false;
      const [scheme, saltHex, expectedHex] = parts;
      if (!saltHex || !expectedHex) return false;

      if (scheme === 'pbkdf2') {
        const subtle = getSubtle();
        if (!subtle) return false;
        const keyMaterial = await subtle.importKey(
          'raw',
          toArrayBuffer(textEncoder.encode(password)),
          { name: 'PBKDF2' },
          false,
          ['deriveBits']
        );
        const derivedBits = await subtle.deriveBits(
          {
            name: 'PBKDF2',
            salt: toArrayBuffer(hexToBytes(saltHex)),
            iterations: 120_000,
            hash: 'SHA-256',
          },
          keyMaterial,
          Math.floor(expectedHex.length / 2) * 8
        );
        const actualHex = bytesToHex(new Uint8Array(derivedBits));
        return constantTimeHexEquals(actualHex, expectedHex);
      }

      if (scheme === 'sha256kdf') {
        const actualHex = fallbackIteratedHash(password, saltHex);
        return constantTimeHexEquals(actualHex, expectedHex);
      }

      return false;
    },

    randomTokenHex(byteLength = 32): string {
      return bytesToHex(getRandomBytes(byteLength));
    },

    async encryptSecret(plaintext: string): Promise<string | null> {
      try {
        const subtle = getSubtle();
        const key = await getOrCreateVaultAesKey();
        if (!subtle || !key) return null;
        const iv = getRandomBytes(12);
        const cipherBuf = await subtle.encrypt(
          { name: 'AES-GCM', iv: toArrayBuffer(iv) },
          key,
          toArrayBuffer(textEncoder.encode(plaintext))
        );
        return `w1:${bytesToHex(iv)}:${bytesToHex(new Uint8Array(cipherBuf))}`;
      } catch {
        return null;
      }
    },

    async decryptSecret(ciphertext: string): Promise<string | null> {
      try {
        const parts = ciphertext.split(':');
        if (parts.length !== 3 || parts[0] !== 'w1') return null;
        const subtle = getSubtle();
        const key = await getOrCreateVaultAesKey();
        if (!subtle || !key) return null;
        const iv = hexToBytes(parts[1]);
        const data = hexToBytes(parts[2]);
        const plainBuf = await subtle.decrypt(
          { name: 'AES-GCM', iv: toArrayBuffer(iv) },
          key,
          toArrayBuffer(data)
        );
        return textDecoder.decode(plainBuf);
      } catch {
        return null;
      }
    },
  };
}
