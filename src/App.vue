<script setup lang="ts">
import { NConfigProvider, NSelect, selectDark } from 'naive-ui';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import {
  base32Decode,
  base32Encode,
  base64Decode,
  base64Encode,
  binaryDecode,
  binaryEncode,
  decodeJwt,
  hexDecode,
  hexEncode,
  htmlDecode,
  htmlEncode,
  jsonDecode,
  jsonEncode,
  md5,
  sha1,
  sha256,
  sha512,
  unicodeEscape,
  unicodeUnescape,
  urlDecode,
  urlEncode
} from './codec';
import { algorithms, decryptText, encryptText, type Algorithm } from './crypto';
import type { CodecHost, ThemeName } from './host/types';

const props = defineProps<{ host: CodecHost }>();

const urlSafe = ref(false);
const componentMode = ref(true);
const separatorOptions = [
  { label: '无', value: '' },
  { label: '空格', value: ' ' },
  { label: '冒号', value: ':' },
  { label: '短横线', value: '-' }
];
const algorithmOptions = algorithms.map(value => ({ label: value, value }));
const separator = ref('');
const algorithm = ref<Algorithm>('AES-256-GCM');
const password = ref('');
const busy = ref(false);
let revision = 0;

const tabs = [
  { id: 'base64', label: 'Base64', detail: 'UTF-8 与 URL Safe',
    encode: (text: string) => base64Encode(text, urlSafe.value),
    decode: (text: string) => base64Decode(text, urlSafe.value) },
  { id: 'base32', label: 'Base32', detail: 'UTF-8 · RFC 4648', encode: base32Encode, decode: base32Decode },
  { id: 'url', label: 'URL', detail: 'URI 与 Component',
    encode: (text: string) => urlEncode(text, componentMode.value),
    decode: (text: string) => urlDecode(text, componentMode.value) },
  { id: 'unicode', label: 'Unicode', detail: '转义与还原', encode: unicodeEscape, decode: unicodeUnescape },
  { id: 'hex', label: 'Hex', detail: '字节十六进制',
    encode: (text: string) => hexEncode(text, separator.value), decode: hexDecode },
  { id: 'binary', label: '二进制', detail: 'UTF-8 · 每字节 8 位', encode: binaryEncode, decode: binaryDecode },
  { id: 'html', label: 'HTML 实体', detail: '特殊字符转义', encode: htmlEncode, decode: htmlDecode },
  { id: 'json', label: 'JSON 字符串', detail: '带双引号的字符串', encode: jsonEncode, decode: jsonDecode },
  { id: 'crypto', label: '加解密', detail: 'AES / ChaCha20 / XSalsa20',
    encode: (text: string) => encryptText(text, password.value, algorithm.value),
    decode: (text: string) => decryptText(text, password.value) },
  { id: 'hash', label: 'Hash', detail: 'MD5 / SHA' },
  { id: 'jwt', label: 'JWT', detail: 'Header / Payload' }
] as const;

const active = ref<typeof tabs[number]['id']>('base64');
const isCrypto = computed(() => active.value === 'crypto');
const theme = ref<ThemeName>('dark');
const selectTheme = computed(() => ({
  common: {
    primaryColor: theme.value === 'dark' ? '#34d399' : '#047857',
    primaryColorHover: 'var(--accent)',
    borderRadius: 'var(--radius)',
    borderColor: 'var(--line)',
    inputColor: 'var(--surface)',
    popoverColor: 'var(--surface)',
    textColor2: 'var(--text)',
    hoverColor: 'var(--accent-soft)',
    fontSizeMedium: '13px'
  }
}));
const connecting = ref(true);
const connectionError = ref('');
const input = ref('');
const output = ref('');
const error = ref('');
const hashes = ref<Array<{ name: string; value: string }>>([]);
const jwt = ref<{ header: string; payload: string; signature: string } | null>(null);
const actionState = ref('');
let hashRevision = 0;

const current = computed(() => tabs.find((tab) => tab.id === active.value)!);
const canReverse = computed(() => 'encode' in current.value);

onMounted(async () => {
  try {
    theme.value = await props.host.initialize((value) => {
      theme.value = value;
      applyTheme();
    });
    applyTheme();
  } catch (reason) {
    connectionError.value = String(reason);
  } finally {
    connecting.value = false;
  }
});

onBeforeUnmount(() => props.host.dispose());

watch(active, () => {
  revision++;
  busy.value = false;
  password.value = '';
  actionState.value = '';
  input.value = '';
  output.value = '';
  error.value = '';
  hashes.value = [];
  jwt.value = null;
});

watch(input, () => {
  if (active.value === 'hash') void computeHashes();
  if (active.value === 'jwt') decodeToken();
});

function applyTheme() {
  document.documentElement.dataset.theme = theme.value;
}

async function toggleTheme() {
  theme.value = await props.host.toggleTheme();
  applyTheme();
}

async function convert(reverse: boolean) {
  const tool = current.value;
  if (busy.value || !('encode' in tool)) return;
  const request = ++revision;
  busy.value = true;
  error.value = '';
  try {
    const value = await (reverse ? tool.decode(output.value) : tool.encode(input.value));
    if (request !== revision) return;
    if (reverse) input.value = value;
    else output.value = value;
  } catch (reason) {
    if (request === revision) error.value = reason instanceof Error ? reason.message : String(reason);
  } finally {
    if (request === revision) busy.value = false;
  }
}

async function computeHashes() {
  const revision = ++hashRevision;
  const values = await Promise.all([sha1(input.value), sha256(input.value), sha512(input.value)]);
  if (revision !== hashRevision) return;
  hashes.value = [
    { name: 'MD5', value: md5(input.value) },
    { name: 'SHA-1', value: values[0] },
    { name: 'SHA-256', value: values[1] },
    { name: 'SHA-512', value: values[2] }
  ];
}

function decodeToken() {
  error.value = '';
  if (!input.value.trim()) {
    jwt.value = null;
    return;
  }
  try {
    jwt.value = decodeJwt(input.value);
  } catch (reason) {
    jwt.value = null;
    error.value = String(reason);
  }
}

async function copy(value: string) {
  if (!value) return;
  try {
    await props.host.copy(value);
    actionState.value = '已复制';
  } catch {
    actionState.value = '复制失败';
  }
  setTimeout(() => (actionState.value = ''), 1200);
}

async function exportValue(value: string, name: string) {
  if (!value) return;
  try {
    const saved = await props.host.saveText(name, value);
    if (saved) {
      actionState.value = '已导出';
      await props.host.notify('文件已保存', 'success');
    }
  } catch (reason) {
    error.value = String(reason);
  }
  setTimeout(() => (actionState.value = ''), 1200);
}
</script>

<template>
  <main class="app" :class="{ 'is-plugin': host.mode === 'plugin' }">
    <header v-if="host.mode === 'standalone'" class="topbar">
      <div class="brand">
        <span class="brand-mark">编</span>
        <div><strong>编码转换</strong><span>编解码、加密与摘要</span></div>
      </div>
      <div class="top-actions">
        <span class="host-badge">独立应用</span>
        <button class="icon-button" type="button" title="切换主题" @click="toggleTheme">
          {{ theme === 'dark' ? 'Light' : 'Dark' }}
        </button>
      </div>
    </header>

    <div v-if="connecting" class="center-state">正在连接宿主</div>
    <div v-else-if="connectionError" class="center-state error-state">
      <strong>无法启动编码转换</strong><span>{{ connectionError }}</span>
    </div>

    <div v-else class="workspace">
      <nav class="tabs" aria-label="编码转换">
        <button v-for="tab in tabs" :key="tab.id" type="button" :class="{ active: active === tab.id }" @click="active = tab.id">
          <strong>{{ tab.label }}</strong><span>{{ tab.detail }}</span>
        </button>
      </nav>

      <section class="content">
        <header class="section-head">
          <div><h1>{{ current.label }}</h1><p>{{ current.detail }}</p></div>
          <span v-if="actionState" class="action-state">{{ actionState }}</span>
        </header>

        <div v-if="active === 'base64' || active === 'url'" class="options">
          <label v-if="active === 'base64'"><input v-model="urlSafe" type="checkbox" /> URL Safe</label>
          <label v-else><input v-model="componentMode" type="checkbox" /> Component 模式</label>
        </div>

        <NConfigProvider v-if="active === 'hex' || isCrypto" abstract preflight-style-disabled
          :theme="theme === 'dark' ? { Select: selectDark } : null" :theme-overrides="selectTheme">
          <div v-if="active === 'hex'" class="options">
            <label>分隔符
              <NSelect v-model:value="separator" class="separator-select" aria-label="分隔符" :options="separatorOptions" />
            </label>
          </div>
          <div v-else class="options password-options">
            <label>加密算法
              <NSelect v-model:value="algorithm" class="algorithm-select" aria-label="加密算法"
                :options="algorithmOptions" :disabled="busy" @update:value="error = ''" />
            </label>
            <label>口令
              <input v-model="password" type="password" autocomplete="off" :disabled="busy"
                placeholder="请输入加解密口令" @input="error = ''" />
            </label>
            <span class="password-hint">本地处理 · 解密自动识别算法 · 切换工具清空口令</span>
          </div>
        </NConfigProvider>

        <template v-if="canReverse">
          <div class="converter" :aria-busy="busy">
            <article class="panel">
              <header>
                <strong>原文</strong>
                <button v-if="isCrypto" type="button" :disabled="busy || !input" @click="copy(input)">复制原文</button>
              </header>
              <textarea v-model="input" aria-label="原文" :readonly="busy" spellcheck="false"
                placeholder="输入要处理的文本" @input="error = ''" />
            </article>
            <div class="convert-actions">
              <button class="primary" type="button" :disabled="busy" @click="convert(false)">{{ isCrypto ? '加密' : '转换' }}</button>
              <button type="button" :disabled="busy" @click="convert(true)">{{ isCrypto ? '解密' : '还原' }}</button>
              <span v-if="busy" role="status">处理中…</span>
            </div>
            <article class="panel">
              <header>
                <strong>{{ isCrypto ? '密文' : '结果' }}</strong>
                <span>
                  <button type="button" :disabled="busy || !output" @click="copy(output)">复制</button>
                  <button type="button" :disabled="busy || !output" @click="exportValue(output, `${active}.txt`)">导出</button>
                </span>
              </header>
              <textarea v-model="output" :aria-label="isCrypto ? '密文' : '结果'" :readonly="busy" spellcheck="false"
                :placeholder="isCrypto ? '加密结果，或粘贴完整的 atcodec 密文进行解密' : '转换结果，或粘贴待还原的文本'"
                @input="error = ''" />
            </article>
          </div>
        </template>

        <template v-else-if="active === 'hash'">
          <article class="panel input-panel"><header><strong>输入</strong></header><textarea v-model="input" spellcheck="false" placeholder="输入文本，摘要会实时计算" /></article>
          <div class="result-list">
            <article v-for="item in hashes" :key="item.name" class="panel result-row"><header><strong>{{ item.name }}</strong><span><button type="button" @click="copy(item.value)">复制</button><button type="button" @click="exportValue(item.value, `${item.name.toLowerCase()}.txt`)">导出</button></span></header><code>{{ item.value }}</code></article>
          </div>
        </template>

        <template v-else>
          <article class="panel input-panel"><header><strong>JWT</strong></header><textarea v-model="input" spellcheck="false" placeholder="粘贴 xxxxx.yyyyy.zzzzz" /></article>
          <div v-if="jwt" class="jwt-grid">
            <article v-for="item in [{ name: 'Header', value: jwt.header }, { name: 'Payload', value: jwt.payload }, { name: 'Signature', value: jwt.signature }]" :key="item.name" class="panel"><header><strong>{{ item.name }}</strong><button type="button" @click="copy(item.value)">复制</button></header><pre>{{ item.value }}</pre></article>
          </div>
        </template>

        <p v-if="error" class="error-message" role="alert">{{ error }}</p>
      </section>
    </div>
  </main>
</template>

