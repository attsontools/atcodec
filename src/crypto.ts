import { gcmsiv } from '@noble/ciphers/aes.js';
import { chacha20poly1305, xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { xsalsa20poly1305 } from '@noble/ciphers/salsa.js';

const suites = [
  { name: 'AES-256-GCM', cipher: null },
  { name: 'ChaCha20-Poly1305', cipher: chacha20poly1305 },
  { name: 'XChaCha20-Poly1305', cipher: xchacha20poly1305 },
  { name: 'XSalsa20-Poly1305', cipher: xsalsa20poly1305 },
  { name: 'AES-256-GCM-SIV', cipher: gcmsiv }
] as const;

type Suite = typeof suites[number];
export type Algorithm = Suite['name'];
export const algorithms = suites.map(suite => suite.name);

const saltSize = 16;
const tagSize = 16;
const encoder = new TextEncoder();

function header(suite: Suite) {
  return suite.cipher ? `atcodec:v2:${suite.name}:` : 'atcodec:v1:';
}

function checkPassword(password: string) {
  if (!password) throw new Error('请输入口令');
  if (!globalThis.crypto?.subtle) throw new Error('当前环境不支持 Web Crypto 加解密');
}

async function transform(
  suite: Suite, operation: 'encrypt' | 'decrypt', password: string,
  salt: Uint8Array<ArrayBuffer>, nonce: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>
) {
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey', 'deriveBits']);
  const params = { name: 'PBKDF2', hash: 'SHA-256', iterations: 600_000, salt };
  if (!suite.cipher) {
    // Preserve the v1 derivation and non-extractable Web Crypto key.
    const key = await crypto.subtle.deriveKey(params, material, { name: 'AES-GCM', length: 256 }, false, [operation]);
    return new Uint8Array(await crypto.subtle[operation]({ name: 'AES-GCM', iv: nonce }, key, data));
  }

  // Bind the version and algorithm to the derived key, including for secretbox.
  const domain = encoder.encode(header(suite));
  const scopedSalt = new Uint8Array(domain.length + salt.length);
  scopedSalt.set(domain);
  scopedSalt.set(salt, domain.length);
  const key = new Uint8Array(await crypto.subtle.deriveBits({ ...params, salt: scopedSalt }, material, 256));
  try {
    return suite.cipher(key, nonce)[operation](data);
  } finally {
    key.fill(0);
  }
}

export async function encryptText(text: string, password: string, algorithm: Algorithm = 'AES-256-GCM'): Promise<string> {
  checkPassword(password);
  const suite = suites.find(item => item.name === algorithm);
  if (!suite) throw new Error('不支持的加密算法');
  const salt = crypto.getRandomValues(new Uint8Array(saltSize));
  const nonce = crypto.getRandomValues(new Uint8Array(suite.cipher?.nonceLength ?? 12));
  const sealed = await transform(suite, 'encrypt', password, salt, nonce, encoder.encode(text));

  let binary = String.fromCharCode(...salt, ...nonce);
  for (const byte of sealed) binary += String.fromCharCode(byte);
  return header(suite) + btoa(binary);
}

export async function decryptText(message: string, password: string): Promise<string> {
  checkPassword(password);
  const value = message.trim();
  const suite = suites.find(item => value.startsWith(header(item)));
  const invalid = new Error('密文格式错误或算法不受支持，请粘贴完整的 atcodec 密文');
  if (!suite) throw invalid;
  const payload = value.slice(header(suite).length);
  let binary: string;
  try {
    binary = atob(payload);
  } catch {
    throw invalid;
  }
  const offset = saltSize + (suite.cipher?.nonceLength ?? 12);
  if (binary.length < offset + tagSize || btoa(binary) !== payload) throw invalid;
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  const salt = bytes.subarray(0, saltSize);
  const nonce = bytes.subarray(saltSize, offset);
  try {
    const plain = await transform(suite, 'decrypt', password, salt, nonce, bytes.subarray(offset));
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(plain);
  } catch {
    throw new Error('口令错误或密文已损坏');
  }
}
