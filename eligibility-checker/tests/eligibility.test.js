'use strict';
// Regression tests for the eligibility-checker (node --test eligibility-checker/tests/).
// It loads the real bundled grants.js and eligibility.js against a minimal DOM
// stub, with a stubbed fetch so the live-feed path is exercised offline:
//   - the live GrantScout feed replaces the bundled copy when it loads
//     (non-GCC regions and past-dated entries dropped, "rolling" kept);
//   - if the fetch fails, the bundled GCC copy stays on screen;
//   - country/sector/stage controls and the match-reason output still work;
//   - only absolute https grant urls become links (javascript:/data:/
//     protocol-relative/scheme-less/quote-bearing urls render as text);
//   - grant text is assigned via textContent (no innerHTML).

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const here = __dirname;

function makeElement(tag) {
  const el = {
    tagName: tag,
    value: '',
    hidden: false,
    className: '',
    href: '',
    target: '',
    rel: '',
    children: [],
    listeners: {},
    appendChild(k) {
      this.children.push(k);
      return k;
    },
    append(...kids) {
      this.children.push(...kids);
    },
    addEventListener(ev, fn) {
      (this.listeners[ev] = this.listeners[ev] || []).push(fn);
    },
    fire(ev) {
      (this.listeners[ev] || []).slice().forEach((fn) => fn({ target: this }));
    },
    click() {
      this.fire('click');
    },
    remove() {},
  };
  // Assigning textContent='' clears children, like a real DOM element.
  Object.defineProperty(el, 'textContent', {
    get() { return this._ownText || (this.children || []).map((c) => c.textContent).join(''); },
    set(v) {
      this._ownText = v == null ? '' : String(v);
      if (v === '') this.children.length = 0;
    },
  });
  return el;
}

function walk(el, fn) {
  fn(el);
  (el.children || []).forEach((c) => walk(c, fn));
}

// Boot eligibility.js. fetchImpl: null = no fetch (bundled-only run),
// 'reject' = fetch fails, otherwise a (url) => Promise<response> stub.
function boot(fetchImpl) {
  const window = { console };
  const dataCtx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'grants.js'), 'utf8'), dataCtx, {
    filename: 'grants.js',
  });

  const els = {};
  ['country', 'sector', 'stage', 'check', 'results', 'count', 'list', 'status'].forEach((id) => {
    els[id] = makeElement(id === 'country' || id === 'stage' ? 'select' : 'div');
  });
  els.results.hidden = true;

  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    createTextNode: (t) => {
      const n = makeElement('#text');
      n.textContent = String(t);
      return n;
    },
    body: makeElement('body'),
  };

  const sandbox = { window, document, console, Date };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'eligibility.js'), 'utf8'), appCtx, {
    filename: 'eligibility.js',
  });

  return { window, els, api: window.EligibilityChecker };
}

function liveResponse(items) {
  return () => Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(items),
  });
}

const LIVE = [
  { id: 'live-eu-1', title: 'Live EU grant', funder: 'European Commission', region: 'EU', sectors: ['research'], deadline: '2099-01-15', url: 'https://ec.europa.eu/live-1', summary: 'EU research call' },
  { id: 'live-saudi-1', title: 'FinTech Lab — startup sandbox', funder: 'Capital Market Authority', region: 'Saudi Arabia', sectors: ['fintech', 'regulatory-sandbox'], deadline: 'rolling', url: 'https://cma.gov.sa/fintech', summary: 'A startup sandbox for fintech founders.' },
  { id: 'live-uae-1', title: 'UAE health grant', funder: 'UAE Funder', region: 'UAE', sectors: ['health'], deadline: '2099-02-01', url: 'https://example.org/uae-health', summary: 'Health research funding.' },
  { id: 'live-gcc-1', title: 'GCC-wide innovation grant', funder: 'Gulf Funder', region: 'GCC', sectors: ['innovation'], deadline: '2099-03-01', url: 'https://example.org/gcc', summary: 'Open to every GCC country.' },
  { id: 'live-past-1', title: 'Closed Saudi grant', funder: 'Old Funder', region: 'Saudi Arabia', sectors: ['fintech'], deadline: '2000-01-01', url: 'https://example.org/old', summary: 'Already closed.' },
  { id: 'live-evil-1', title: 'Evil grant', funder: 'Evil Funder', region: 'Qatar', sectors: ['fintech'], deadline: '2099-04-01', url: 'javascript:alert(1)', summary: 'Must not become a link.' },
];

function runCheck(els, { country = '', sector = '', stage = '' } = {}) {
  els.country.value = country;
  els.sector.value = sector;
  els.stage.value = stage;
  els.check.fire('click');
}

test('bundled fallback: the GCC copy renders before any live load', () => {
  const { els, api } = boot(null);
  assert.ok(api.getData().length > 0, 'bundled GCC grants should not be empty');
  assert.ok(api.getData().every((g) => api.GCC_REGIONS.includes(g.region)),
    'bundled data is GCC-only');
});

test('live feed replaces the bundled copy; non-GCC and past dropped, rolling kept', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  // Live GCC data is on screen, not the bundled arrays.
  // (Compared as a joined string: the array comes from the vm realm, so
  // deepStrictEqual would reject it on prototype identity alone.)
  assert.strictEqual(
    api.getData().map((g) => g.id).sort().join(','),
    'live-evil-1,live-gcc-1,live-saudi-1,live-uae-1');
  assert.match(els.status.textContent, /live GrantScout data \(4 GCC programmes\)/);

  // No filters: all 4 live GCC programmes match.
  runCheck(els);
  assert.match(els.count.textContent, /^4 matching programmes\.$/);
  assert.strictEqual(els.list.children.length, 4);

  // Country filter: Saudi Arabia plus the GCC-wide wildcard.
  runCheck(els, { country: 'Saudi Arabia' });
  assert.match(els.count.textContent, /^2 matching programmes\.$/);

  // Sector filter is case-insensitive and matches sectors, not the EU grant.
  runCheck(els, { sector: 'FINTECH' });
  assert.match(els.count.textContent, /^2 matching programmes\.$/);

  // Stage filter adds the match-reason text without dropping anything.
  runCheck(els, { stage: 'startup' });
  const texts = [];
  walk(els.list, (el) => texts.push(el.textContent || ''));
  assert.ok(texts.some((t) => t.includes('Startup-focused')),
    'the stage hint still renders as a match reason');
});

test('a javascript: grant url renders as plain text, never a link', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  runCheck(booted.els);
  const nodes = [];
  walk(booted.els.list, (el) => nodes.push(el));
  const links = nodes.filter((el) => el.tagName === 'a');
  assert.ok(links.length >= 3, 'valid https grants still render as links');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')),
    'no rendered link may leave https');
  assert.ok(!links.some((a) => a.textContent === 'Evil grant'),
    'the javascript: grant title must be plain text, not a link');
  const allText = nodes.map((el) => el.textContent || '').join(' ');
  assert.ok(allText.includes('Evil grant'), 'the javascript: grant title still shows as text');
});

test('safeHref allows only absolute https urls', () => {
  const { api } = boot(null);
  assert.strictEqual(api.safeHref('https://example.org/a?b=1'), 'https://example.org/a?b=1');
  assert.strictEqual(api.safeHref('  https://example.org/x  '), 'https://example.org/x');
  assert.strictEqual(api.safeHref('http://example.org/x'), null);
  assert.strictEqual(api.safeHref('javascript:alert(1)'), null);
  assert.strictEqual(api.safeHref('data:text/html;base64,x'), null);
  assert.strictEqual(api.safeHref('//evil.example/x'), null);
  assert.strictEqual(api.safeHref('evil.example/x'), null);
  assert.strictEqual(api.safeHref('/relative/path'), null);
  assert.strictEqual(api.safeHref('https://x.org/" onclick="alert(1)'), null);
  assert.strictEqual(api.safeHref('https://trusted.example@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://user:pass@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://'), null);
  assert.strictEqual(api.safeHref('https:///path'), null);
  assert.strictEqual(api.safeHref('   '), null);
  assert.strictEqual(api.safeHref(''), null);
  assert.strictEqual(api.safeHref(null), null);
});

test('fetch failure keeps the bundled GCC copy on screen', async () => {
  const booted = boot('reject');
  await booted.api.ready;
  const { els, api } = booted;
  assert.ok(api.getData().length > 0, 'bundled grants file should not be empty');
  assert.match(els.status.textContent, /showing the bundled copy/);
  runCheck(els);
  assert.match(els.count.textContent, /matching programme/);
  assert.strictEqual(els.list.children.length, api.getData().length);
});

test('a live payload with no usable GCC grants keeps the bundled copy', async () => {
  const booted = boot(liveResponse([
    { id: 'only-eu', title: 'EU only', funder: 'EC', region: 'EU', sectors: [], deadline: 'rolling', url: 'https://ec.europa.eu/x', summary: '' },
  ]));
  await booted.api.ready;
  assert.ok(booted.api.getData().length > 0, 'bundled copy stays when live has no GCC grants');
  assert.match(booted.els.status.textContent, /showing the bundled copy/);
});
