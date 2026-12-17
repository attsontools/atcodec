import assert from 'node:assert/strict';
import { createDecipheriv, pbkdf2Sync } from 'node:crypto';
import { it } from 'node:test';

import { decryptText, encryptText } from '../src/crypto.ts';

it('encrypts randomized v1 messages readable by independent AES-256-GCM implementations', async () => {
  const text = '\uFEFF你好 🔒\n';
  const password = ' 口令 ';
  const message = await encryptText(text, password);
  assert.match(message, /^atcodec:v1:/);
  assert.notEqual(await encryptText(text, password), message);
  const bytes = Buffer.from(message.split(':')[2], 'base64');
  const key = pbkdf2Sync(password, bytes.subarray(0, 16), 600_000, 32, 'sha256');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(16, 28));
  decipher.setAuthTag(bytes.subarray(-16));
  assert.equal(Buffer.concat([decipher.update(bytes.subarray(28, -16)), decipher.final()]).toString(), text);
  assert.equal(await decryptText(message, password), text);
  assert.equal(await decryptText(await encryptText('', password), password), '');
});

it('rejects empty passwords, unsupported envelopes, wrong passwords and tampering', async () => {
  const message = await encryptText('你好', 'pass');
  await assert.rejects(encryptText('text', ''), /口令/);
  await assert.rejects(decryptText(message, ''), /口令/);
  for (const invalid of ['random', 'atcodec:v1:???', 'atcodec:v1:AAAA', message.replace('v1', 'v2')]) {
    await assert.rejects(decryptText(invalid, 'pass'), /格式/);
  }
  await assert.rejects(decryptText(message, 'wrong'), /口令错误或密文已损坏/);
  const bytes = Buffer.from(message.split(':')[2], 'base64');
  bytes[28] ^= 1;
  await assert.rejects(decryptText('atcodec:v1:' + bytes.toString('base64'), 'pass'), /口令错误或密文已损坏/);
});

it('reads pre-selector v1 messages and automatically detects all v2 algorithms', async () => {
  const legacy = 'atcodec:v1:1jXP9amLUFBbr7Wb4W4iXZHx35Gn2+H0lZrS7bLhdHI/an545C7+xd37xyUr4Ff/2YE8zFliH0YpTMSvLQ==';
  assert.equal(await decryptText(legacy, 'test'), '旧版密文 🔒');
  const text = '新密文 🔑\n';
  for (const name of ['ChaCha20-Poly1305', 'XChaCha20-Poly1305', 'XSalsa20-Poly1305', 'AES-256-GCM-SIV'] as const) {
    const message = await encryptText(text, '口令', name);
    assert.ok(message.startsWith('atcodec:v2:' + name + ':'));
    assert.equal(await decryptText(message, '口令'), text);
    assert.notEqual(await encryptText(text, '口令', name), message);
  }
});

it('reads independent v2 vectors and rejects algorithm substitution and damaged messages', async () => {
  // cryptography and PyNaCl, salt and nonce both counting from byte zero.
  const vectors = [
    'atcodec:v2:ChaCha20-Poly1305:AAECAwQFBgcICQoLDA0ODwABAgMEBQYHCAkKC6uWGf55bpfhO+F4sBnKe7cCMGbVlrU5PZ66JE1ibA==',
    'atcodec:v2:XChaCha20-Poly1305:AAECAwQFBgcICQoLDA0ODwABAgMEBQYHCAkKCwwNDg8QERITFBUWF2b06v8bzEHNUCEPpdfqT+09m1CEd8GQ/T+ewlNLgQ==',
    'atcodec:v2:XSalsa20-Poly1305:AAECAwQFBgcICQoLDA0ODwABAgMEBQYHCAkKCwwNDg8QERITFBUWF1Ny0rvzi60khvGmlOw6Z3N4ImKBVjhJPCqOWsvP1w==',
    'atcodec:v2:AES-256-GCM-SIV:AAECAwQFBgcICQoLDA0ODwABAgMEBQYHCAkKC7cap+M1OtZ0exVz+6XzA/yEL1e6hcT1odU/aDvahg=='
  ];
  for (const vector of vectors) {
    assert.equal(await decryptText(vector, 'test'), '互操作 🔒');
    const damaged = vector.replace(':AAEC', ':BAEC');
    await assert.rejects(decryptText(damaged, 'test'), /密文已损坏/);
  }
  await assert.rejects(decryptText(vectors[0].replace('ChaCha20-Poly1305', 'AES-256-GCM-SIV'), 'test'), /密文已损坏/);
  await assert.rejects(decryptText(vectors[1].replace('XChaCha20', 'Fake'), 'test'), /格式/);
  await assert.rejects(decryptText(vectors[2], 'wrong'), /口令错误/);
});
