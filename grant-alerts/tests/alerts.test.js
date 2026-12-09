'use strict';
// Regression tests for the grant-alerts digest (node --test grant-alerts/tests/).
// It loads the real bundled grants.js and alerts.js against a minimal DOM
// stub, with a stubbed fetch so the live-feed path is exercised offline:
//   - the live GrantScout feed replaces the bundled snapshot when it loads;
//   - only deadlines in [today, today+30] are listed (edges inclusive),
//     past and "rolling" entries are dropped;
//   - only absolute https grant urls become links, and urls with embedded
//     credentials (userinfo) never become links;
//   - the "closing soon" badge appears only for grants due within 7 days.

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
    textContent: '',
    hidden: false,
    className: '',
    href: '',
    rel: '',
    children: [],
    listeners: {},
    append(...kids) {
      this.children.push(...kids);
    },
    appendChild(k) {
      this.children.push(k);
      return k;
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
    get() { return this._text || ''; },
    set(v) {
      this._text = v;
      if (v === '') this.children.length = 0;
    },
  });
  return el;
}

function walk(el, fn) {
  fn(el);
  (el.children || []).forEach((c) => walk(c, fn));
}

// Boot alerts.js. fetchImpl: null = no fetch (bundled-only run),
// 'reject' = fetch fails, otherwise a (url) => Promise<response> stub.
function boot(fetchImpl) {
  const window = {};
  const dataCtx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'grants.js'), 'utf8'), dataCtx, { filename: 'grants.js' });

  const els = {};
  ['rows', 'count', 'empty', 'hint', 'scope'].forEach((id) => {
    els[id] = makeElement('div');
  });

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
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'alerts.js'), 'utf8'), appCtx, { filename: 'alerts.js' });

  return { window, els, api: window.GrantAlerts };
}

function liveResponse(items) {
  return () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(items) });
}

function shift(days) {
  const d = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function renderTree(els) {
  const out = [];
  walk(els.rows, (el) => out.push(el));
  return out;
}

const LIVE = [
  { id: 'in-0', title: 'Due today grant', funder: 'EU Funder', region: 'EU', deadline: shift(0), url: 'https://ec.europa.eu/today' },
  { id: 'in-7', title: 'Due in a week grant', funder: 'EU Funder', region: 'EU', deadline: shift(7), url: 'https://ec.europa.eu/week' },
  { id: 'in-30', title: 'Due at the edge grant', funder: 'EU Funder', region: 'EU', deadline: shift(30), url: 'https://ec.europa.eu/edge' },
  { id: 'out-31', title: 'Just outside the window', funder: 'EU Funder', region: 'EU', deadline: shift(31), url: 'https://ec.europa.eu/outside' },
  { id: 'past-1', title: 'Closed yesterday', funder: 'Old Funder', region: 'EU', deadline: shift(-1), url: 'https://ec.europa.eu/old' },
  { id: 'rolling-1', title: 'Rolling grant', funder: 'EU Funder', region: 'EU', deadline: 'rolling', url: 'https://ec.europa.eu/rolling' },
  { id: 'evil-1', title: 'Evil grant', funder: 'Evil Funder', region: 'EU', deadline: shift(3), url: 'javascript:alert(1)' },
  { id: 'userinfo-1', title: 'Credentialed grant', funder: 'EU Funder', region: 'EU', deadline: shift(5), url: 'https://user:pass@evil.example/x' },
];

test('live feed replaces the bundled snapshot; window edges inclusive, past and rolling dropped', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  // Compared as a joined string: the array comes from the vm realm, so
  // deepStrictEqual would reject it on prototype identity alone.
  assert.strictEqual(
    api.getData().map((g) => g.id).join(','),
    'in-0,evil-1,userinfo-1,in-7,in-30');
  assert.match(els.count.textContent, /^5 grants closing in the next 30 days$/);
  assert.match(els.scope.textContent, /^Grants closing between \d{4}-\d{2}-\d{2} and \d{4}-\d{2}-\d{2}, soonest first\.$/);

  // Sorted soonest first.
  const deadlines = api.getData().map((g) => g.deadline);
  assert.deepStrictEqual(deadlines, deadlines.slice().sort());
});

test('user-info and javascript: grant urls render as plain text, never links; https still links', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const nodes = renderTree(booted.els);
  const links = nodes.filter((el) => el.tagName === 'a');
  assert.ok(links.length >= 3, 'valid https grants still render as links');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')), 'no rendered link may leave https');
  assert.ok(!links.some((a) => String(a.href).includes('evil.example')), 'a userinfo url must not become a link');
  const rowTexts = nodes.filter((el) => el.tagName === 'td').map((el) => el.textContent);
  assert.ok(rowTexts.includes('Evil grant'), 'the javascript: grant title still shows as text');
  assert.ok(rowTexts.includes('Credentialed grant'), 'the userinfo grant title still shows as text');
});

test('"closing soon" badge marks only grants due within 7 days', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const badges = renderTree(booted.els)
    .filter((el) => el.tagName === 'span' && el.className === 'badge')
    .map((el) => el.textContent);
  // in-0, evil-1 (+3) and userinfo-1 (+5) are inside 7 days; in-7 is exactly 7.
  assert.strictEqual(badges.length, 4);
  assert.ok(badges.every((b) => b === 'closing soon'));
});

test('safeHref allows only absolute https urls without embedded credentials', () => {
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
  assert.strictEqual(api.safeHref('https://***@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://user:pass@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://'), null);
  assert.strictEqual(api.safeHref('https:///path'), null);
  assert.strictEqual(api.safeHref('   '), null);
  assert.strictEqual(api.safeHref(''), null);
  assert.strictEqual(api.safeHref(null), null);
});

test('digestItems drops malformed entries and keeps the window honest', () => {
  const { api } = boot(null);
  const items = api.digestItems([
    null,
    'not-an-object',
    { id: 'no-title', funder: 'F', region: 'EU', deadline: shift(1), url: 'https://example.org/x' },
    { id: 'bad-date', title: 'T', funder: 'F', region: 'EU', deadline: '09/12/2026', url: 'https://example.org/x' },
    { id: 'ok', title: 'OK grant', funder: 'F', region: 'EU', deadline: shift(1), url: 'https://example.org/ok' },
  ]);
  assert.strictEqual(items.length, 1);
  assert.strictEqual(items[0].id, 'ok');
  assert.strictEqual(api.digestItems(null), null);
  assert.strictEqual(api.digestItems({}), null);
  assert.strictEqual(api.daysUntil(shift(1)), 1);
  assert.strictEqual(api.daysUntil(shift(0)), 0);
});

test('fetch failure keeps the bundled closing-soon snapshot on screen', async () => {
  const booted = boot('reject');
  await booted.api.ready;
  const { els, window } = booted;
  const bundled = window.ALERT_GRANTS || [];
  assert.ok(bundled.length > 0, 'bundled grants file should not be empty');
  const today = new Date().toISOString().slice(0, 10);
  const inWindow = bundled.filter((g) => g.deadline >= today).length;
  assert.ok(inWindow > 0, 'the bundled snapshot should carry grants still in the window');
  assert.match(els.count.textContent, new RegExp('^' + inWindow + ' grant'));
  assert.ok(els.hint.textContent.includes('bundled'), 'the fallback should be signposted to the reader');
});
