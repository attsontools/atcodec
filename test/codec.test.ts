import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  base32Decode,
  base32Encode,
  binaryDecode,
  binaryEncode,
  base64Decode,
  base64Encode,
  decodeJwt,
  hexDecode,
  hexEncode,
  htmlDecode,
  htmlEncode,
  jsonDecode,
  jsonEncode,
  md5,
  sha256,
  unicodeEscape,
  unicodeUnescape,
  urlDecode,
  urlEncode
} from '../src/codec.ts';

describe('shared codec core', () => {
  it('roundtrips text through every reversible codec', () => {
    const input = '你好 编码转换';
    assert.equal(base64Decode(base64Encode(input)), input);
    assert.equal(base64Decode(base64Encode(input, true), true), input);
    assert.equal(urlDecode(urlEncode(input)), input);
    assert.equal(unicodeUnescape(unicodeEscape(input)), input);
    assert.equal(hexDecode(hexEncode(input, ':')), input);
  });

  it('matches known hash vectors and decodes JWT', async () => {
    assert.equal(md5(''), 'd41d8cd98f00b204e9800998ecf8427e');
    assert.equal(await sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    const token = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signature';
    assert.match(decodeJwt(token).payload, /"sub": "123"/);
  });
});



it('supports RFC 4648 Base32, folded unpadded input and UTF-8', () => {
  const vectors = ['', 'MY======', 'MZXQ====', 'MZXW6===', 'MZXW6YQ=', 'MZXW6YTB', 'MZXW6YTBOI======'];
  for (const [length, encoded] of vectors.entries()) {
    const text = 'foobar'.slice(0, length);
    assert.equal(base32Encode(text), encoded);
    assert.equal(base32Decode(encoded), text);
  }
  assert.equal(base32Decode('mzx w6\n'), 'foo');
  const text = '\uFEFF测试 🔒';
  assert.equal(base32Decode(base32Encode(text)), text);
  for (const invalid of ['!', 'A', 'AAA', 'MY=', 'M=Y', 'MZ', '74======']) {
    assert.throws(() => base32Decode(invalid));
  }
});

it('converts UTF-8 bytes to binary and rejects malformed or non-text input', () => {
  assert.equal(binaryEncode('Aé'), '01000001 11000011 10101001');
  assert.equal(binaryDecode('0100000111000011\n10101001'), 'Aé');
  for (const text of ['', '中文 🔑', '\uFEFF']) assert.equal(binaryDecode(binaryEncode(text)), text);
  for (const invalid of ['1', '0000000z', '11111111']) assert.throws(() => binaryDecode(invalid));
});

it('escapes HTML once and parses only JSON string literals', () => {
  assert.equal(htmlEncode('<a title="x">&'), '&lt;a title=&quot;x&quot;&gt;&amp;');
  assert.equal(htmlDecode('&copy;&#65;&#x1f512;&amp;lt;'), '©A🔒&lt;');
  assert.equal(jsonEncode('a\n"'), '"a\\n\\""');
  for (const input of ['', '中文 🔑\n<&>\'"\\&lt;']) {
    assert.equal(htmlDecode(htmlEncode(input)), input);
    assert.equal(jsonDecode(jsonEncode(input)), input);
  }
  for (const value of ['null', '1', '{}', '[]', 'true', 'unquoted']) assert.throws(() => jsonDecode(value));
});
