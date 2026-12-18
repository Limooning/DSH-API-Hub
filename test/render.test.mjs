// The client bundle is plain ESM evaluated inside the host page: a typo there
// does not fail any server test, it blanks the whole settings page. This test
// mounts the exported components against a stub React, so a broken render shows
// up in `npm test` instead of in the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const bundle = fileURLToPath(new URL('../lib/client.js', import.meta.url));

function loadPanel(documentOverride) {
  const h = (type, props, ...children) => ({
    type,
    props: { ...(props ?? {}), children: children.length === 1 ? children[0] : children },
  });
  const React = {
    createElement: h,
    Fragment: Symbol('Fragment'),
    useState: (init) => (typeof init === 'function' ? [init(), () => {}] : [init, () => {}]),
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
    useRef: (init) => ({ current: init }),
    memo: (fn) => fn,
    __esModule: true,
  };

  let captured = null;
  const sandbox = {
    window: {
      __ModuleLoader__: { load: (entry) => { captured = entry; } },
      addEventListener() {},
      removeEventListener() {},
      setTimeout,
      clearTimeout,
    },
    document: {
      getElementById: () => null,
      createElement: () => ({ id: '', textContent: '' }),
      head: { appendChild() {} },
    },
    console,
    setTimeout,
    clearTimeout,
    fetch: async () => ({
      ok: true,
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({}),
    }),
    location: { origin: 'http://127.0.0.1:1', pathname: '/', href: 'http://127.0.0.1:1/' },
    URL,
    URLSearchParams,
    Headers,
    Request,
    Response,
    AbortController,
    TextEncoder,
    TextDecoder,
    structuredClone,
    queueMicrotask,
  };
  if (documentOverride) sandbox.document = documentOverride;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  vm.runInNewContext(readFileSync(bundle, 'utf8'), sandbox, { filename: 'client.js' });
  assert.ok(captured, 'the bundle never called __ModuleLoader__.load');
  const mod = captured.factory((name) => {
    if (name === 'react') return React;
    throw new Error('unexpected require: ' + name);
  });
  // The panel's own test hooks sit on the module, not inside __components: hand
  // them to the tests that need the pure helpers too.
  return { apply: mod.apply, ...(mod.__components ?? {}), __visionBatchIds: mod.__visionBatchIds, __baseCandidates: mod.__baseCandidates };
}

test('client styles follow plugin activation and disposal', () => {
  const nodes = new Map();
  const document = {
    getElementById: (id) => nodes.get(id),
    createElement: () => {
      const node = { id: '', textContent: '', remove() { if (nodes.get(node.id) === node) nodes.delete(node.id); } };
      return node;
    },
    head: { appendChild(node) { nodes.set(node.id, node); } },
  };
  const panel = loadPanel(document);
  assert.equal(nodes.size, 0);
  const cleanup = [];
  const ctx = { effect(run) { cleanup.push(run()); }, slots: { inject(name, run) { run(); }, register() {} } };
  panel.apply(ctx);
  assert.equal(nodes.size, 1);
  assert.ok(nodes.get('api-hub-ui-style').textContent.length > 0);
  panel.apply(ctx);
  assert.equal(nodes.size, 1);
  cleanup[0]();
  assert.equal(nodes.size, 1);
  cleanup[1]();
  assert.equal(nodes.size, 0);
});

const PROVIDER = {
  id: 'demo',
  name: 'Demo',
  enabled: true,
  isDefault: true,
  kind: 'llm',
  kinds: ['llm'],
  types: ['text'],
  kindSource: 'auto',
  baseURL: 'https://api.example.com/v1',
  tag: '文本',
  keyMasked: 'sk-ab…cd12',
  keyPresent: true,
  defaultModel: 'demo-1',
  selectedModels: ['demo-1'],
  selectedCount: 1,
  cachedCount: 1,
  builtin: false,
  keySource: { type: 'file' },
  vision: null,
  usedBy: { llm: true },
};

const DRAG = {
  draggingId: null,
  overId: null,
  side: null,
  onStart() {},
  onOver() {},
  onEnd() {},
  onDrop() {},
};

test('every exported component renders without throwing', () => {
  const C = loadPanel();
  const cases = {
    ApiHubPanel: () => C.ApiHubPanel({ base: 'http://127.0.0.1:1', onNotice: () => {} }),
    ApiHubSettingsPage: () => C.ApiHubSettingsPage({ base: 'http://127.0.0.1:1' }),
    ProviderCard: () => C.ProviderCard({ provider: PROVIDER, balances: {}, drag: DRAG, edge: null }),
    'ProviderCard without a drag handle': () => C.ProviderCard({ provider: PROVIDER, balances: {} }),
    'ProviderCard while disabled': () => C.ProviderCard({ provider: { ...PROVIDER, enabled: false }, balances: {} }),
    Switch: () => C.Switch({ on: true, onChange() {} }),
    SkillRow: () => C.SkillRow({ skill: { id: 'demo', name: 'Demo', enabled: true, tags: ['x'], scope: 'global' } }),
    'SkillRow with a renameable tag': () => C.SkillRow({ skill: { id: 'demo', name: 'Demo', enabled: true, tags: ['x'], scope: 'global' }, onTagRename: async () => '' }),
    TagChip: () => C.TagChip({ tag: '生图', label: '生图 3', style: {}, onFilter() {}, onRename: async () => '' }),
    'TagChip without actions': () => C.TagChip({ tag: '生图', label: '生图', style: {} }),
    ImportModelsDialog: () => C.ImportModelsDialog({ base: 'http://127.0.0.1:1', onClose() {}, onNotice() {}, onImported() {} }),
    ProviderEditorDialog: () => C.ProviderEditorDialog({ base: 'http://127.0.0.1:1', onClose() {}, onSaved() {}, onNotice() {} }),
    'ProviderEditorDialog editing a provider that never answered': () => C.ProviderEditorDialog({
      provider: { ...PROVIDER, baseURL: 'https://image.aijws.com/v1', proxy: 'http://127.0.0.1:7890', defaultModel: null, selectedModels: null, cachedModels: [] },
      base: 'http://127.0.0.1:1', onClose() {}, onSaved() {}, onNotice() {},
    }),
    EmptyState: () => C.EmptyState({ title: '空', hint: '还没有东西' }),
  };
  for (const [label, render] of Object.entries(cases)) {
    assert.doesNotThrow(render, label + ' threw while rendering');
  }
  assert.ok(C.ApiHubPanel, 'ApiHubPanel is exported');
});

// 没有余额接口的接口卡片不该摆一个永远点不动的「查余额」:按钮禁用,原因写在
// 悬停里。有余额的接口拿到结果后,数字和口径一起出现在徽章上。
// 视觉 这个标签凭什么出现:实测、手动标记,还是只有模型名。悬停里要说清楚,
// 而且列的是全部被认定能读图的模型,不是默认那一个。
test('the 视觉 chip names the models that proved they read pictures', () => {
  const C = loadPanel();
  const walk = (node, into = []) => {
    if (Array.isArray(node)) { node.forEach((child) => walk(child, into)); return into; }
    if (!node || typeof node !== 'object') return into;
    into.push(node);
    walk(node.props && node.props.children, into);
    return into;
  };
  const chip = (vision) => walk(C.ProviderCard({
    provider: { ...PROVIDER, tag: '文本 · 视觉', types: ['llm', 'vision'], vision },
    balances: {},
  })).find((node) => node.type === 'span' && node.props.children === '视觉');

  const proven = chip({ tested: true, ok: true, model: 'gpt-6.2-astra', models: { 'gpt-6.2-astra': { ok: true, source: 'probe', probe: 2 } } });
  assert.ok(proven, '卡片上还有「视觉」这一个标签');
  assert.match(String(proven.props.title), /gpt-6\.2-astra/, '悬停里点名实测过的模型');

  const guessed = chip(null);
  assert.match(String(guessed.props.title), /按模型名推断/, '没实测时说明只是推断');
  assert.match(String(guessed.props.style.border), /dashed/, '只有模型名时标签画虚线');
  assert.match(String(proven.props.style.border), /solid/, '实测过的标签是实线');
});

test('one click only spends requests on models that still have no verdict', () => {
  const C = loadPanel();
  const models = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }, { id: 'e' }];
  const picked = new Set(['a', 'b', 'c', 'd']);
  const vision = {
    a: { ok: true, source: 'probe', probe: 2 },
    b: { ok: false, source: 'probe', probe: 2 },
    c: { ok: true, source: 'manual' },
    d: { ok: false, source: 'manual' },
  };
  assert.deepEqual(C.__visionBatchIds(models, picked, vision), ['b'],
    '实测失败的才重测，手动标记的不碰，没勾的不测');
  assert.deepEqual(C.__visionBatchIds(models, picked, {}), ['a', 'b', 'c', 'd'],
    '一次都没测过的都要测');
});

test('the balance button follows what the endpoint declares', () => {
  const C = loadPanel();
  const walk = (node, into = []) => {
    if (Array.isArray(node)) { node.forEach((child) => walk(child, into)); return into; }
    if (!node || typeof node !== 'object') return into;
    into.push(node);
    walk(node.props && node.props.children, into);
    return into;
  };
  const button = (provider, balances) => walk(C.ProviderCard({ provider, balances }))
    .find((node) => node.type === 'button' && node.props.children === '查余额');

  const off = button({ ...PROVIDER, balance: false }, {});
  assert.ok(off, '卡片上还有「查余额」按钮');
  assert.equal(off.props.disabled, true, '没有余额接口时禁用');
  assert.match(String(off.props.title), /没有余额查询接口/);

  const on = button({ ...PROVIDER, balance: true }, {});
  assert.equal(on.props.disabled, false, '有余额接口时能点');

  const filled = walk(C.ProviderCard({
    provider: { ...PROVIDER, balance: true },
    balances: { demo: { ok: true, amount: 31.74, currency: 'USD', label: '剩余额度', total: 90.61, used: 58.87 } },
  })).find((node) => node.type === 'span' && node.props.children === '$31.74');
  assert.ok(filled, '徽章显示减出来的余额');
  assert.match(String(filled.props.title), /总额度/);
  assert.match(String(filled.props.title), /已用/);
});

test('the card keeps secrets and addresses off the panel; the editor prefills the full key', () => {
  const C = loadPanel();
  const walk = (node, into = []) => {
    if (Array.isArray(node)) { node.forEach((child) => walk(child, into)); return into; }
    if (!node || typeof node !== 'object') return into;
    into.push(node);
    walk(node.props && node.props.children, into);
    return into;
  };
  const fullKey = 'sk-demo-full-key-1234567890';
  const card = C.ProviderCard({ provider: { ...PROVIDER, key: fullKey, keyMasked: 'sk-ab…cd12' }, balances: {} });
  const nodes = walk(card);
  assert.equal(nodes.some((n) => n.type === 'span' && n.props && n.props.children === fullKey), false, 'card hides the full key');
  assert.equal(nodes.some((n) => n.type === 'span' && n.props && n.props.children === PROVIDER.keyMasked), false, 'card hides the masked key too');
  assert.equal(nodes.some((n) => n.type === 'span' && n.props && n.props.children === PROVIDER.baseURL), false, 'card hides the base URL');
  assert.equal(nodes.some((n) => n.type === 'button' && n.props && n.props.children === '模型'), false, 'the old 模型 button is gone');
  const editor = C.ProviderEditorDialog({ provider: { ...PROVIDER, key: fullKey }, base: 'http://127.0.0.1:1', onClose() {}, onSaved() {}, onNotice() {} });
  const inputs = walk(editor).filter((n) => n.type === 'input');
  assert.ok(inputs.some((i) => i.props && i.props.value === fullKey && i.props.type === 'text'), 'editor input is text and prefilled with the full key');
  assert.ok(inputs.some((i) => i.props && i.props.value === PROVIDER.baseURL), 'editor input is prefilled with the base URL');
});

test('the editor carries the model tools: type chip per row, batch probe, keep verdicts', () => {
  const C = loadPanel();
  const walk = (node, into = []) => {
    if (Array.isArray(node)) { node.forEach((child) => walk(child, into)); return into; }
    if (!node || typeof node !== 'object') return into;
    into.push(node);
    walk(node.props && node.props.children, into);
    walk(node.props && node.props.footer, into);
    return into;
  };
  const provider = {
    ...PROVIDER,
    cachedModels: [
      { id: 'gpt-6.2-astra', type: 'llm', types: ['llm'], contextWindow: 128000 },
      { id: 'gpt-image-2', type: 'image', types: ['image'] },
    ],
    selectedModels: ['gpt-6.2-astra', 'gpt-image-2'],
    vision: { tested: true, ok: true, model: 'gpt-6.2-astra', models: { 'gpt-6.2-astra': { ok: true, source: 'probe', probe: 2 } } },
  };
  const nodes = walk(C.ProviderEditorDialog({ provider, base: 'http://127.0.0.1:1', onClose() {}, onSaved() {}, onNotice() {} }));
  const buttons = nodes.filter((n) => n.type === 'button').map((n) => String(n.props.children));
  assert.ok(buttons.some((t) => /一键测识图/.test(t)), 'batch probe button is in the editor');
  assert.ok(buttons.includes('重新检索'), 'refresh button is in the editor');
  assert.ok(buttons.includes('全选') && buttons.includes('取消全选'), 'select all / clear remain');
  assert.ok(nodes.some((n) => n.type === 'span' && n.props && n.props.style && n.props.style.cursor === 'pointer' && /视觉/.test(String(n.props.children))), 'row chip shows the vision verdict');
});

test('the editor prefills the balance URL from the saved config', () => {
  const C = loadPanel();
  const walk = (node, into = []) => {
    if (Array.isArray(node)) { node.forEach((child) => walk(child, into)); return into; }
    if (!node || typeof node !== 'object') return into;
    into.push(node);
    walk(node.props && node.props.children, into);
    return into;
  };
  const editor = C.ProviderEditorDialog({
    provider: { ...PROVIDER, balance: true, balanceConfig: { url: 'https://api.example.com/v1/usage', method: 'GET' } },
    base: 'http://127.0.0.1:1', onClose() {}, onSaved() {}, onNotice() {},
  });
  const inputs = walk(editor).filter((n) => n.type === 'input');
  assert.ok(inputs.some((i) => i.props && i.props.value === 'https://api.example.com/v1/usage'), 'editor shows the saved balance URL');
  assert.ok(inputs.some((i) => i.props && i.props.placeholder && String(i.props.placeholder).includes('/usage')), 'editor offers a relative balance path');
});