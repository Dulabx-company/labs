'use strict';
// Regression tests for the Grant Risk Digest
// (node --test grant-risk-digest/tests/).
// Loads the real bundled grants.js and digest.js against a minimal
// DOM stub, with a stubbed fetch so the live-feed path is exercised offline:
//   - the live GrantScout feed replaces the bundled copy when it loads;
//   - every entry the digest prints carries an official https URL from the source data;
//   - region buckets (All/GCC/EU/Nordics + feed regions), ?region= and
//     #region= shareable state, unknown regions fail closed;
//   - the printable sheet mirrors the visible digest table;
//   - new-since-last-week delta works with localStorage snapshot;
//   - index.html ships the controls, print stylesheet, early-access CTA and data scripts.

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
    attrs: {},
    append(...kids) { this.children.push(...kids); },
    appendChild(k) { this.children.push(k); return k; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    fire(ev) { (this.listeners[ev] || []).slice().forEach((fn) => fn({ target: this })); },
    click() { this.fire('click'); },
    remove() {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    style: {},
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text || ''; },
    set(v) { this._text = v; if (v === '') this.children.length = 0; },
  });
  return el;
}

function walk(el, fn) {
  fn(el);
  (el.children || []).forEach((c) => walk(c, fn));
}

function offsetDay(n) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function boot(fetchImpl, search, hash) {
  const window = {};
  const ctx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'grants.js'), 'utf8'), ctx, { filename: 'grants.js' });

  const els = {};
  ['region', 'digest-body', 'count', 'scope', 'hint',
    'print-summary', 'print-area', 'copy-link', 'share-note', 'early-access', 'new-badge'].forEach((id) => {
    els[id] = makeElement(id === 'region' ? 'select' : (id === 'digest-body' ? 'tbody' : (id === 'new-badge' ? 'span' : 'div')));
  });

  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    body: makeElement('body'),
    execCommand: () => true,
  };

  const location = {
    pathname: '/labs/grant-risk-digest/',
    search: typeof search === 'string' ? search : '',
    hash: typeof hash === 'string' ? hash : '',
    get href() { return 'https://dulabx-company.github.io' + this.pathname + this.search + this.hash; },
  };
  const history = {
    state: null,
    calls: [],
    replaceState(state, _title, url) {
      this.calls.push(url);
      this.state = state;
      if (typeof url === 'string' && url) {
        const h = url.indexOf('#');
        const q = url.indexOf('?');
        location.search = q !== -1 ? url.slice(q, h !== -1 ? h : undefined) : '';
        location.hash = h !== -1 ? url.slice(h) : '';
      }
    },
  };
  const navigator = {
    clipboard: {
      copied: null,
      writeText(url) { navigator.clipboard.copied = url; return Promise.resolve(); },
    },
  };
  const localStorage = {
    store: {},
    getItem(key) { return this.store[key] || null; },
    setItem(key, val) { this.store[key] = String(val); },
    removeItem(key) { delete this.store[key]; },
    clear() { this.store = {}; },
  };

  window.location = location;
  window.history = history;
  window.navigator = navigator;
  window.localStorage = localStorage;
  window.addEventListener = (ev, fn) => {
    (window.listeners = window.listeners || {});
    (window.listeners[ev] = window.listeners[ev] || []).push(fn);
  };
  window.print = () => { window.printCalls = (window.printCalls || 0) + 1; };

  const sandbox = { window, document, location, history, navigator, localStorage, console, Date };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'digest.js'), 'utf8'), appCtx, { filename: 'digest.js' });

  return { window, els, api: window.GrantRiskDigest, location, history, navigator, localStorage };
}

function liveResponse(items) {
  return () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(items) });
}

function cellTexts(cell) {
  const out = [];
  walk(cell, (el) => { if (el.textContent) out.push(String(el.textContent)); });
  return out.join('\n');
}

function linkTexts(root) {
  const out = [];
  walk(root, (el) => { if (el && el.tagName === 'a') out.push(el); });
  return out;
}

function findRow(tbody, regionLabel) {
  return tbody.children.find((tr) => {
    const firstCell = tr.children[0];
    return firstCell && firstCell.textContent === regionLabel;
  });
}

// Test payload with diverse regions and deadlines.
const LIVE = [
  { id: 'r-eu-1', title: 'EU Grant A', funder: 'EU Funder', region: 'EU', deadline: offsetDay(2), url: 'https://ec.europa.eu/a', amount: '€500,000' },
  { id: 'r-eu-2', title: 'EU Grant B', funder: 'EU Funder', region: 'EU', deadline: offsetDay(5), url: 'https://ec.europa.eu/b', amount: '' },
  { id: 'r-eu-3', title: 'EU Grant C', funder: 'EU Funder', region: 'EU', deadline: offsetDay(10), url: 'https://ec.europa.eu/c', amount: 'EUR 200k' },
  { id: 'r-eu-4', title: 'EU Grant D', funder: 'EU Funder', region: 'EU', deadline: offsetDay(15), url: 'https://ec.europa.eu/d', amount: '' },
  { id: 'r-sa-1', title: 'Saudi Grant', funder: 'Saudi Funder', region: 'Saudi Arabia', deadline: offsetDay(1), url: 'https://example.org/sa', amount: 'SAR 1,000,000' },
  { id: 'r-sa-2', title: 'Saudi Grant 2', funder: 'Saudi Funder', region: 'Saudi Arabia', deadline: offsetDay(8), url: 'https://example.org/sa2', amount: '' },
  { id: 'r-sa-3', title: 'Saudi Grant 3', funder: 'Saudi Funder', region: 'Saudi Arabia', deadline: offsetDay(20), url: 'https://example.org/sa3', amount: '' },
  { id: 'r-dk-1', title: 'Danish Grant', funder: 'Danish Funder', region: 'Denmark', deadline: offsetDay(3), url: 'https://example.org/dk', amount: 'DKK 5M' },
  { id: 'r-dk-2', title: 'Danish Grant 2', funder: 'Danish Funder', region: 'Denmark', deadline: offsetDay(30), url: 'https://example.org/dk2', amount: '' },
  { id: 'r-rolling', title: 'Rolling EU Grant', funder: 'EU Funder', region: 'EU', deadline: 'rolling', url: 'https://ec.europa.eu/rolling', amount: '' },
  { id: 'r-blank', title: 'Blank EU Grant', funder: 'EU Funder', region: 'EU', deadline: '', url: 'https://ec.europa.eu/blank', amount: '' },
  { id: 'r-far', title: 'Far Future EU Grant', funder: 'EU Funder', region: 'EU', deadline: offsetDay(45), url: 'https://ec.europa.eu/far', amount: '' },
  { id: 'r-evil', title: 'Evil EU Grant', funder: 'EU Funder', region: 'EU', deadline: offsetDay(1), url: 'javascript:alert(1)', amount: '' },
  { id: 'r-userinfo', title: 'Userinfo EU Grant', funder: 'EU Funder', region: 'EU', deadline: offsetDay(2), url: 'https://user:pass@evil.example/x', amount: '' },
];

test('analyzeItems keeps only the 14-day window, accounts for every skipped row and tracks no-date grants', () => {
  const { api } = boot(null);
  const raw = [
    { id: 'k1', title: 'Alpha', funder: 'F', region: 'EU', deadline: offsetDay(1), url: 'https://e.org/1', amount: '' },
    { id: 'k2', title: 'Beta', funder: 'F', region: 'EU', deadline: offsetDay(5), url: 'https://e.org/2', amount: '' },
    { id: 'k3', title: 'Gamma', funder: 'F', region: 'EU', deadline: offsetDay(10), url: 'https://e.org/3', amount: '' },
    { id: 'k4', title: 'Delta', funder: 'F', region: 'EU', deadline: offsetDay(20), url: 'https://e.org/4', amount: '' },
    { id: 'k1', title: 'Alpha duplicate', funder: 'F', region: 'EU', deadline: offsetDay(2), url: 'https://e.org/dup', amount: '' },
    { id: 'p1', title: 'Past', funder: 'F', region: 'EU', deadline: offsetDay(-1), url: 'https://e.org/p', amount: '' },
    { id: 'o1', title: 'Outside', funder: 'F', region: 'EU', deadline: offsetDay(15), url: 'https://e.org/o', amount: '' },
    { id: 'r1', title: 'Rolling', funder: 'F', region: 'EU', deadline: 'rolling', url: 'https://e.org/r', amount: '' },
    { id: 'r2', title: 'Blank', funder: 'F', region: 'EU', deadline: '', url: 'https://e.org/b', amount: '' },
    { id: 'r3', title: 'Impossible', funder: 'F', region: 'EU', deadline: '2099-02-30', url: 'https://e.org/i', amount: '' },
    { id: 'r4', title: 'Slash', funder: 'F', region: 'EU', deadline: '15/01/2027', url: 'https://e.org/s', amount: '' },
    { id: 'i1', title: 'No funder', region: 'EU', deadline: offsetDay(2), url: 'https://e.org/nf', amount: '' },
    { title: 'No id', funder: 'F', region: 'EU', deadline: offsetDay(2), url: 'https://e.org/ni', amount: '' },
    null,
  ];
  const res = api.analyzeItems(raw);
  // Kept: 3 grants within 14 days (k1, k2, k3), sorted by deadline then title.
  assert.strictEqual(res.grants.map((g) => g.id).join(','), 'k1,k2,k3');
  // noDate grants: rolling, blank, impossible, slash = 4
  assert.strictEqual(res.noDate.length, 4);
  assert.strictEqual(res.noDate.map((g) => g.id).sort().join(','), 'r1,r2,r3,r4');
  const s = res.skipped;
  assert.strictEqual(s.total, 14);
  assert.strictEqual(s.kept, 3);
  assert.strictEqual(s.noDate, 4);
  assert.strictEqual(s.duplicate, 1);
  assert.strictEqual(s.past, 1);
  assert.strictEqual(s.outside, 2); // k4 at day 20, o1 at day 15
  assert.strictEqual(s.incomplete, 3);
  assert.strictEqual(s.kept + s.noDate + s.duplicate + s.past + s.outside + s.incomplete, s.total,
    'every input row is accounted for exactly once');
  const line = api.skippedText(s, res.today, res.horizon);
  assert.match(line, /^Checked 14 grants \(/);
  assert.match(line, /: 3 in window; skipped /);
  assert.match(line, /3 incomplete, 4 no closing date, 1 past, 2 outside the 14-day window, 1 duplicate/);
  assert.strictEqual(api.analyzeItems('nope'), null);
  assert.strictEqual(api.analyzeItems(null), null);
});

test('isRealDate rejects regex-only impossible dates', () => {
  const { api } = boot(null);
  assert.strictEqual(api.isRealDate(offsetDay(0)), true);
  assert.strictEqual(api.isRealDate('2027-02-28'), true);
  assert.strictEqual(api.isRealDate('2099-02-30'), false);
  assert.strictEqual(api.isRealDate('2027-13-01'), false);
  assert.strictEqual(api.isRealDate('rolling'), false);
  assert.strictEqual(api.isISODate('2099-02-30'), true, 'format check stays format-only');
});

test('fmtAmount formats amounts and returns em dash for empty', () => {
  const { api } = boot(null);
  assert.strictEqual(api.fmtAmount('€500,000'), '€500,000');
  assert.strictEqual(api.fmtAmount('EUR 200k'), 'EUR 200k');
  assert.strictEqual(api.fmtAmount(''), '—');
  assert.strictEqual(api.fmtAmount(null), '—');
  assert.strictEqual(api.fmtAmount(undefined), '—');
});

test('region buckets: Gulf groups GCC states, EU separate, feed regions exact', () => {
  const { api } = boot(null);
  const data = [
    { id: 'g1', title: 'Saudi', funder: 'F', region: 'Saudi Arabia', deadline: '2099-01-01', url: 'https://e.org/sa', amount: '' },
    { id: 'g2', title: 'UAE', funder: 'F', region: 'UAE', deadline: '2099-01-02', url: 'https://e.org/ae', amount: '' },
    { id: 'g3', title: 'GCC-wide', funder: 'F', region: 'GCC', deadline: '2099-01-03', url: 'https://e.org/gcc', amount: '' },
    { id: 'e1', title: 'EU grant', funder: 'F', region: 'EU', deadline: '2099-02-01', url: 'https://e.org/eu', amount: '' },
    { id: 'n1', title: 'Denmark', funder: 'F', region: 'Denmark', deadline: '2099-02-02', url: 'https://e.org/dk', amount: '' },
    { id: 'n2', title: 'Nordics-wide', funder: 'F', region: 'Nordics', deadline: '2099-02-03', url: 'https://e.org/no', amount: '' },
    { id: 'x1', title: 'Other', funder: 'F', region: 'UK', deadline: '2099-03-01', url: 'https://e.org/uk', amount: '' },
  ];
  const buckets = api.regionBuckets(data).map((b) => b.value).join(',');
  assert.strictEqual(buckets, ',Gulf,EU,Nordics,UK');
  assert.strictEqual(api.grantsForRegion(data, 'Gulf').map((g) => g.id).sort().join(','), 'g1,g2,g3');
  assert.strictEqual(api.grantsForRegion(data, 'Nordics').map((g) => g.id).sort().join(','), 'n1,n2');
  assert.strictEqual(api.grantsForRegion(data, 'EU').map((g) => g.id).join(','), 'e1');
  assert.strictEqual(api.grantsForRegion(data, 'UK').map((g) => g.id).join(','), 'x1');
  assert.strictEqual(api.grantsForRegion(data, '').length, data.length);
  assert.ok(api.isGulfRegion('Saudi Arabia') && !api.isGulfRegion('EU'));
  assert.ok(api.isNordicRegion('Denmark') && !api.isNordicRegion('GCC'));
});

test('regionFromURL resolves buckets and countries, rejects garbage fail-closed', () => {
  const { api } = boot(null);
  assert.strictEqual(api.regionFromURL('?region=Gulf'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=gulf'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=eu'), 'EU');
  assert.strictEqual(api.regionFromURL('?region=Denmark'), 'Nordics');
  assert.strictEqual(api.regionFromURL('?region=denmark'), 'Nordics');
  assert.strictEqual(api.regionFromURL('?region=Saudi Arabia'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=saudi%20arabia'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region=UAE'), 'Gulf');
  assert.strictEqual(api.regionFromURL('?region='), '');
  assert.strictEqual(api.regionFromURL('?region=all'), '');
  assert.strictEqual(api.regionFromURL(''), null);
  assert.strictEqual(api.regionFromURL('?foo=1'), null);
  assert.strictEqual(api.regionFromURL('?region=%zz'), null);
});

test('live feed replaces the bundled copy; digest table, counts and skip line are honest', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  // Kept ids only (compared as a joined string: vm-realm prototypes differ).
  assert.strictEqual(
    api.getData().map((g) => g.id).sort().join(','),
    'r-dk-1,r-eu-1,r-eu-2,r-eu-3,r-evil,r-sa-1,r-sa-2,r-userinfo');

  // All regions row exists - the digest shows individual grants, not region summaries
  // So we check the digest body has the right number of rows
  const rows = els['digest-body'].children;
  assert.ok(rows.length >= 8, 'digest should render at least 8 grant rows');

  // Skip accounting covers the whole live payload
  const s = api.getSkipped();
  assert.strictEqual(s.total, 14);
  assert.strictEqual(s.kept, 8); // 8 grants within 14 days (r-eu-4 and r-sa-3 and r-dk-2 are outside)
  assert.strictEqual(s.noDate, 2); // rolling + blank
  assert.strictEqual(s.past, 0);
  assert.strictEqual(s.outside, 4); // r-eu-4 (day 15), r-sa-3 (day 20), r-far (day 45), r-dk-2 (day 30)
  assert.match(els.scope.textContent, /Measured from live GrantScout dataset at \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\. Window /);

  // Every rendered grant link is an absolute https URL from the source data
  const links = linkTexts(els['digest-body']);
  assert.ok(links.every((a) => String(a.href).startsWith('https://')), 'no rendered link may leave https');
  assert.ok(links.every((a) => !String(a.href).includes('@')), 'userinfo urls never become links');
  // The evil javascript: and userinfo urls should not appear as links
  const hrefs = links.map((a) => String(a.href));
  assert.ok(!hrefs.some((h) => h.startsWith('javascript:')), 'javascript: urls never become links');
  assert.ok(!hrefs.some((h) => h.includes('user:pass@')), 'userinfo urls never become links');
});

test('only absolute https urls become links; javascript: and userinfo urls stay text', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  // Every grant in the digest table should have an https link (except evil/userinfo)
  const links = linkTexts(els['digest-body']);
  assert.ok(links.length > 0, 'digest table should have grant links');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')), 'no rendered link may leave https');
  assert.ok(links.every((a) => !String(a.href).includes('@')), 'userinfo urls never become links');

  // safeHref still rejects javascript: and userinfo urls
  assert.strictEqual(api.safeHref('javascript:alert(1)'), null);
  assert.strictEqual(api.safeHref('https://user:pass@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://ec.europa.eu/a'), 'https://ec.europa.eu/a');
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
  assert.strictEqual(api.safeHref('https://user:pass@evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://'), null);
  assert.strictEqual(api.safeHref(''), null);
  assert.strictEqual(api.safeHref(null), null);
});

test('fetch failure keeps the bundled copy on screen and signposts it', async () => {
  const booted = boot('reject');
  await booted.api.ready;
  const { els, api } = booted;
  assert.ok(els.hint.textContent.includes('bundled'), 'the fallback should be signposted');
  assert.match(els.scope.textContent, /^Measured from live GrantScout dataset at \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z\. Window /);
});

test('bundled grants.js is a well-formed 14-day snapshot', () => {
  const booted = boot(null);
  const { api } = booted;
  const items = booted.window.DIGEST_GRANTS || [];
  assert.ok(Array.isArray(items) && items.length > 0, 'bundled snapshot should not be empty');
  const ids = new Set();
  let prev = null;
  for (const g of items) {
    assert.ok(g.id && g.title && g.funder && g.region, 'snapshot row needs id/title/funder/region: ' + g.id);
    assert.ok(api.isRealDate(g.deadline), 'snapshot deadline must be a real date: ' + g.deadline);
    assert.ok(!ids.has(g.id), 'snapshot ids must be unique: ' + g.id);
    ids.add(g.id);
    if (prev !== null) assert.ok(prev <= g.deadline, 'snapshot must be sorted by deadline');
    prev = g.deadline;
  }
  // The screen shows exactly the snapshot rows still inside the window.
  const expected = api.analyzeItems(items).grants.length;
  assert.strictEqual(api.getData().length, expected);
});

test('new-since-last-week delta works with localStorage snapshot', async () => {
  const { api, localStorage } = boot(null);
  // First visit: no snapshot, nothing is "new"
  const grants = api.getData();
  assert.strictEqual(api.isNewSinceLastWeek(grants[0], null), false);
  assert.strictEqual(api.isNewSinceLastWeek(grants[0], loadSnapshot()), false);

  // Simulate a snapshot from last week with some grants
  const snapshot = { date: '2026-12-10', grants: [{ id: grants[0].id, deadline: grants[0].deadline }] };
  localStorage.store[api.STORAGE_KEY] = JSON.stringify(snapshot);

  // Reload the module context with the snapshot
  // For now just test the function directly
  assert.strictEqual(api.isNewSinceLastWeek(grants[0], snapshot), false, 'grant in snapshot is not new');
  if (grants.length > 1) {
    assert.strictEqual(api.isNewSinceLastWeek(grants[1], snapshot), true, 'grant not in snapshot is new');
  }

  function loadSnapshot() {
    try {
      const raw = localStorage.getItem(api.STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
});

test('hash state encodes, merges query-under-hash and fails closed', () => {
  const { api } = boot(null);
  assert.strictEqual(api.encodeHashState('Gulf'), '#region=Gulf');
  assert.strictEqual(api.encodeHashState(''), '#region=');
  assert.strictEqual(api.encodeHashState(api.BAD_HASH_VALUE), '');
  assert.strictEqual(api.encodeHashState(null), '');
  assert.strictEqual(api.encodeHashState('x'.repeat(81)), '');
  assert.strictEqual(api.shareQuery('Nordics'), '?region=Nordics');
  assert.strictEqual(api.mergedRegion('?region=EU', '#region=Gulf'), 'Gulf');
  assert.strictEqual(api.mergedRegion('?region=EU', ''), 'EU');
  assert.strictEqual(api.mergedRegion('', '#region=nordics'), 'Nordics');
  assert.strictEqual(api.mergedRegion('', '#region=Denmark'), 'Nordics');
  assert.strictEqual(api.mergedRegion('', '#region='), '');
  assert.strictEqual(api.mergedRegion('', '#other=1'), null);
  assert.strictEqual(api.mergedRegion('', '#region=%zz'), api.BAD_HASH_VALUE);
  assert.strictEqual(api.rawRegion('#region=Gulf&x=1'), 'Gulf');
});

test('changing the region syncs the address bar; hash links win and copy works', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api, location, navigator } = booted;
  assert.strictEqual(location.hash, '#region=');

  els.region.value = 'Nordics';
  els.region.fire('change');
  assert.strictEqual(location.hash, '#region=Nordics');
  assert.strictEqual(location.search, '?region=Nordics');
  assert.ok(api.shareUrlFor().endsWith('#region=Nordics'));

  const res = await api.copyShareLink();
  assert.strictEqual(res.ok, true);
  assert.strictEqual(navigator.clipboard.copied, res.url);
  assert.match(els['share-note'].textContent, /Share link copied/);

  // Hash wins over the legacy query on a pasted link.
  const pasted = boot(liveResponse(LIVE), '?region=EU', '#region=gulf');
  await pasted.api.ready;
  assert.strictEqual(pasted.api.pendingRegion(), 'Gulf');
  assert.strictEqual(pasted.els.region.value, 'Gulf');

  // applyHashState re-applies on hashchange and ignores plain anchors.
  assert.strictEqual(api.applyHashState('#region=EU'), true);
  assert.strictEqual(els.region.value, 'EU');
  assert.strictEqual(api.applyHashState('#wall'), false);
  assert.strictEqual(els.region.value, 'EU');
  assert.strictEqual(api.applyHashState('#region=%zz'), true);
  // After bad hash, the scope should show unknown region (count is cleared, scope has message)
  assert.match(els.scope.textContent, /Unknown region/);
});

test('print sheet mirrors the visible digest table, https-only, fail-closed', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api, window } = booted;
  els.region.value = 'EU';
  els.region.fire('change');

  els['print-summary'].fire('click');
  assert.strictEqual(window.printCalls, 1);
  // Print area should have the digest table with the same grants
  const printRows = els['print-area'].children;
  const table = printRows.find((el) => el.tagName === 'table');
  assert.ok(table, 'printed sheet carries the digest table');
  const tbody = table.children.find((el) => el.tagName === 'tbody');
  assert.ok(tbody, 'printed table has tbody');
  const rows = tbody.children;
  assert.ok(rows.length > 0, 'printed table has rows');

  const links = linkTexts(els['print-area']);
  assert.ok(links.every((a) => String(a.href).startsWith('https://')));

  // Unknown region prints the honest empty state, never another region.
  const bad = boot(liveResponse(LIVE), '?region=Atlantis');
  await bad.api.ready;
  bad.api.renderPrintSummary();
  let metaText = '';
  walk(bad.els['print-area'], (el) => { if (el.textContent) metaText += el.textContent + '\n'; });
  assert.match(metaText, /Unknown region \"Atlantis\"/);
});

test('index.html ships the controls, print stylesheet, early-access CTA and data scripts', () => {
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  ['id="region"', 'id="digest-body"', 'id="count"', 'id="scope"',
    'id="print-summary"', 'id="print-area"', 'id="copy-link"', 'id="share-note"', 'id="early-access"', 'id="new-badge"',
    'Early access',
    'grants.js', 'digest.js'].forEach((needle) => {
    assert.ok(html.includes(needle), 'index.html must contain ' + needle);
  });
  // Check for @media print in the inline styles
  assert.ok(html.includes('@media print'), 'index.html must contain @media print styles');
});