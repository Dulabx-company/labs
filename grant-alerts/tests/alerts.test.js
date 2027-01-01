'use strict';
// Regression tests for the grant-alerts digest (node --test grant-alerts/tests/).
// It loads the real bundled grants.js and alerts.js against a minimal DOM
// stub, with a stubbed fetch so the live-feed path is exercised offline:
//   - the live GrantScout feed replaces the bundled snapshot when it loads;
//   - only deadlines in [today, today+30] are listed (edges inclusive),
//     past and "rolling" entries are dropped;
//   - only absolute https grant urls become links, and urls with embedded
//     credentials (userinfo) never become links;
//   - the "closing soon" badge appears only for grants due within 7 days;
//   - the per-region ICS builder: region (Gulf/EU/Nordics plus any region in
//     the live dataset) + window 7-365 days generated client-side from the
//     already-loaded dataset (no extra fetch), clamped, fail-closed on
//     unknown regions;
//   - the browser-local email subscription validates, stores to
//     localStorage (with the selected region), shows a confirmation, and
//     removes cleanly — nothing is ever sent anywhere (fetch stays the
//     grant feed only);
//   - beta: region buckets match the grant-calendar (Gulf/EU/Nordics),
//     unknown/empty regions fail closed (empty digest, no calendar link),
//     and each row/region deep-links to the calendar's ?region= view.
//   - the per-region watchlist: the localStorage FIRST_VISIT_KEY baseline +
//     WATCH_KEY visible-set list the selected region's grants new since the
//     last live visit, .ics export reuses the digest/builder pipeline, and
//     the states stay honest (waiting on the live feed, zero-new, fail-
//     closed on unknown region or unavailable feed);
//   - the published per-region Atom + ICS alert feeds (scripts/build_feeds.js
//     reusing the page's own pipeline): well-formed snapshots in feeds/ with
//     a subscriber calendar name, at least one live call, https-only entry
//     links, 75-octet ICS folding, the 30-day window edges, empty-bucket
//     fail-closed removal of stale feeds, and the index.html link block
//     matching the feeds on disk.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const feedsGen = require('../scripts/build_feeds.js');

const here = __dirname;

// Browser-local watchlist storage keys (mirror alerts.js): the visible-set
// of the last recorded live visit. The first-visit key is asserted via
// api.FIRST_VISIT_KEY where needed.
const WATCH_KEY = 'grant-alerts-watch';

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
    dispatchEvent(ev) {
      (this.listeners[ev.type] || []).slice().forEach((fn) => fn(ev));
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

function makeStorage(seed) {
  const data = { ...(seed || {}) };
  return {
    getItem(k) {
      return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null;
    },
    setItem(k, v) {
      data[k] = String(v);
    },
    removeItem(k) {
      delete data[k];
    },
    _dump() {
      return data;
    },
  };
}

// Boot alerts.js. fetchImpl: null = no fetch (bundled-only run),
// 'reject' = fetch fails, otherwise a (url) => Promise<response> stub.
// opts.storage: omit = undefined localStorage; null = throwing storage;
// otherwise a seed object for a working localStorage stub.
function boot(fetchImpl, opts) {
  opts = opts || {};
  const window = {};
  if (opts.search !== undefined) window.location = { search: opts.search, pathname: '/labs/grant-alerts/' };
  else window.location = { search: '', pathname: '/labs/grant-alerts/' };
  if (opts.hash !== undefined) window.location.hash = opts.hash;
  else window.location.hash = '';
  window.location.href = 'https://dulabx-company.github.io/labs/grant-alerts/' +
    (window.location.search || '') + (window.location.hash || '');
  window.listeners = {};
  window.addEventListener = function (ev, fn) {
    (window.listeners[ev] = window.listeners[ev] || []).push(fn);
  };
  window.fireEvent = function (ev) {
    (window.listeners[ev] || []).slice().forEach((fn) => fn({ type: ev }));
  };
  window.printed = 0;
  window.print = function () { window.printed += 1; };
  window.history = { replaced: [], replaceState(s, t, u) {
    this.replaced.push(u);
    const parts = String(u).split('#');
    window.location.hash = parts.length > 1 ? '#' + parts.slice(1).join('#') : '';
    const beforeHash = parts[0];
    window.location.search = beforeHash.includes('?') ? beforeHash.slice(beforeHash.indexOf('?')) : '';
    window.location.href = 'https://dulabx-company.github.io/labs/grant-alerts/' +
      window.location.search + window.location.hash;
  } };
  const dataCtx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'grants.js'), 'utf8'), dataCtx, { filename: 'grants.js' });

  const els = {};
  ['rows', 'count', 'empty', 'hint', 'scope', 'region', 'calendar-link',
   'ics-download', 'ics-hint',
   'ics-builder-region', 'ics-builder-window', 'ics-builder-download', 'ics-builder-hint',
   'watchlist-rows', 'watchlist-count', 'watchlist-empty', 'watchlist-hint',
   'watchlist-download', 'watchlist-note',
   'subscribe-form', 'subscribe-email', 'subscribe-status', 'subscribe-remove',
   'copy-link', 'share-note', 'print-summary', 'print-area']
    .forEach((id) => {
      els[id] = makeElement(id.split('-').pop());
    });
  // A <select> in a real DOM clears its options on textContent='' and
  // replaceChildren() with no args; model both so option rebuilds are honest.
  const regionEl = els.region;
  Object.defineProperty(regionEl, 'textContent', {
    get() { return this._text || ''; },
    set(v) { this._text = v; if (v === '') this.children.length = 0; },
  });
  regionEl.replaceChildren = function (...kids) { this.children.length = 0; this.append(...kids); };
  const builderRegionEl = els['ics-builder-region'];
  builderRegionEl.replaceChildren = function (...kids) { this.children.length = 0; this.append(...kids); };
  els['subscribe-remove'].hidden = true;
  // Download stubs: capture the Blob + anchor name the .ics download builds.
  let lastBlob = null;
  let lastName = '';
  const documentBody = makeElement('body');
  documentBody.appendChild = function (kid) { this.children.push(kid); return kid; };

  const createElement = (tag) => {
    const el = makeElement(tag);
    if (tag === 'a') {
      const origClick = el.click.bind(el);
      el.click = () => { lastName = el.download; origClick(); };
    }
    return el;
  };
  const document = {
    getElementById: (id) => els[id],
    createElement,
    createTextNode: (t) => {
      const n = makeElement('#text');
      n.textContent = String(t);
      return n;
    },
    body: documentBody,
  };

  const sandbox = { window, document, console, Date, URLSearchParams, Promise };
  if (opts.clipboard === true) {
    sandbox.navigator = { clipboard: { written: [], writeText(t) { this.written.push(t); return Promise.resolve(); } } };
  }
  sandbox.Blob = class { constructor(parts, opts) { this._parts = parts; this.options = opts; } };
  sandbox.URL = {
    createObjectURL(blob) { lastBlob = blob; return 'blob:grant-alerts'; },
    revokeObjectURL() {},
  };
  sandbox.__getLastBlob = () => lastBlob;
  sandbox.__getLastName = () => lastName;
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  if (Object.prototype.hasOwnProperty.call(opts, 'storage')) {
    if (opts.storage === null) {
      sandbox.localStorage = Object.create(null, {
        getItem: { get() { throw new Error('storage blocked'); } },
        setItem: { get() { throw new Error('storage blocked'); } },
      });
    } else {
      sandbox.localStorage = makeStorage(opts.storage);
    }
  }
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'alerts.js'), 'utf8'), appCtx, { filename: 'alerts.js' });

  return { window, els, api: window.GrantAlerts, storage: sandbox.localStorage,
    lastBlobRef: sandbox.__getLastBlob, lastNameRef: sandbox.__getLastName };
}

function liveResponse(items) {
  return () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(items) });
}

function unfold(ics) {
  return ics.split('\r\n').reduce((lines, line) => {
    if (line.charAt(0) === ' ') lines[lines.length - 1] += line.slice(1);
    else lines.push(line);
    return lines;
  }, []);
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
  { id: 'gcc-2', title: 'GCC grant due soon', funder: 'GCC Funder', region: 'GCC', deadline: shift(2), url: 'https://example.org/gcc' },
  { id: 'gcc-9', title: 'GCC grant due later', funder: 'GCC Funder', region: 'GCC', deadline: shift(9), url: 'https://example.org/gcc-later' },
  { id: 'kw-4', title: 'Kuwait grant', funder: 'Kuwait Funder', region: 'Kuwait', deadline: shift(4), url: 'https://example.org/kw' },
  { id: 'sa-6', title: 'Saudi grant', funder: 'Saudi Funder', region: 'Saudi Arabia', deadline: shift(6), url: 'https://example.org/sa' },
  { id: 'dk-8', title: 'Danish grant', funder: 'Nordic Funder', region: 'Denmark', deadline: shift(8), url: 'https://example.org/dk' },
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
    'in-0,gcc-2,evil-1,kw-4,userinfo-1,sa-6,in-7,dk-8,gcc-9,in-30');
  assert.match(els.count.textContent, /^10 grants closing in the next 30 days$/);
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
  // in-0, gcc-2 (+2), evil-1 (+3), kw-4 (+4), userinfo-1 (+5), sa-6 (+6), in-7 are inside 7 days.
  assert.strictEqual(badges.length, 7);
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

test('digestItems dedupes by grant id and a passed deadline drops off', async () => {
  const { api } = boot(liveResponse([
    { id: 'dup', title: 'First copy', funder: 'F', region: 'EU', deadline: shift(2), url: 'https://example.org/first' },
    { id: 'dup', title: 'Second copy', funder: 'F', region: 'EU', deadline: shift(2), url: 'https://example.org/second' },
    { id: 'dup-later', title: 'Dup pair later', funder: 'F', region: 'EU', deadline: shift(4), url: 'https://example.org/a' },
    { id: 'dup-later', title: 'Dup pair later again', funder: 'F', region: 'EU', deadline: shift(4), url: 'https://example.org/b' },
    { id: 'just-passed', title: 'Closed yesterday', funder: 'F', region: 'EU', deadline: shift(-1), url: 'https://example.org/old' },
    { id: 'still-live', title: 'Still live', funder: 'F', region: 'GCC', deadline: shift(1), url: 'https://example.org/live' },
  ]));
  await api.ready;
  const ids = api.getData().map((g) => g.id);
  assert.strictEqual(ids.join(','), 'still-live,dup,dup-later',
    'each id appears once, soonest first; the passed deadline is gone');
  const dupEntry = api.getData().find((g) => g.id === 'dup');
  assert.strictEqual(dupEntry.title, 'First copy', 'the first occurrence wins');
  assert.strictEqual(dupEntry.url, 'https://example.org/first');
  assert.ok(!ids.includes('just-passed'), 'a grant whose deadline passed drops off');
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

test('live feed with a zero 30-day window shows the honest empty state, no bundled fallback', async () => {
  // The feed is well-formed and reachable, but nothing dated closes within
  // the window (only a 45-day grant, past and rolling entries): the live
  // zero wins over the stale bundled snapshot.
  const far = [
    { id: 'far-45', title: 'Closes in 45 days', funder: 'F', region: 'EU', deadline: shift(45), url: 'https://example.org/far' },
    { id: 'past-1', title: 'Closed yesterday', funder: 'F', region: 'EU', deadline: shift(-1), url: 'https://example.org/past' },
    { id: 'rolling-1', title: 'Rolling', funder: 'F', region: 'EU', deadline: 'rolling' },
  ];
  const booted = boot(liveResponse(far));
  await booted.api.ready;
  const { els, api } = booted;
  assert.strictEqual(api.getData().length, 0, 'the live zero window wins over the bundled snapshot');
  assert.match(els.hint.textContent, /The live feed is reachable, but no grants close in the next 30 days/);
  assert.ok(!els.hint.textContent.includes('unavailable'), 'a reachable feed must not be signposted as unavailable');
  assert.strictEqual(els.empty.hidden, false, 'the honest empty state is shown');
  assert.match(els.count.textContent, /^0 grants/);
  // The wider-window builder still runs on the live full list, so a 60-day
  // window finds the grant the 30-day digest does not.
  api.setBuilderRegion('');
  api.setBuilderWindow(60);
  api.syncBuilderOptions();
  assert.match(els['ics-builder-hint'].textContent, /^1 grant deadline closing in the next 60 days/);
});

test('live feed with an unusable shape keeps the bundled snapshot', async () => {
  const booted = boot(() => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ hello: 'world' }) }));
  await booted.api.ready;
  const bundled = booted.window.ALERT_GRANTS || [];
  assert.ok(bundled.length > 0, 'bundled grants file should not be empty');
  assert.ok(booted.api.getData().length > 0, 'the bundled in-window grants stay on screen');
  assert.ok(booted.els.hint.textContent.includes('unavailable'), 'an unusable feed is signposted as unavailable');
  assert.ok(booted.els.hint.textContent.includes('bundled'), 'the fallback should be signposted to the reader');
});

test('bundled closing-soon snapshot is current: sorted, deduped, in-window, well-formed', () => {
  // Regenerate with: python3 grant-alerts/scripts/build_grants.py <grants.json> <snapshot-date>
  // This guard fails loudly (instead of a stale fallback silently showing an
  // empty digest) when the committed snapshot drifts out of its window.
  const booted = boot(null);
  const bundled = booted.window.ALERT_GRANTS || [];
  assert.ok(bundled.length > 0, 'bundled grants file should not be empty');
  const today = new Date().toISOString().slice(0, 10);
  const horizon = new Date(Date.parse(today + 'T00:00:00Z') + 30 * 86400000).toISOString().slice(0, 10);
  const ids = new Set();
  let prev = '';
  for (const g of bundled) {
    assert.ok(g.id && g.title && g.funder && g.region, 'bundled grant needs id/title/funder/region: ' + JSON.stringify(g));
    assert.match(g.deadline, /^\d{4}-\d{2}-\d{2}$/, 'deadline must be ISO date: ' + g.deadline);
    assert.ok(g.deadline >= today && g.deadline <= horizon,
      'bundled deadline ' + g.deadline + ' is outside [' + today + ', ' + horizon + '] — regenerate grant-alerts/grants.js');
    assert.ok(!ids.has(g.id), 'duplicate bundled id: ' + g.id);
    ids.add(g.id);
    const key = g.deadline + '|' + g.title;
    assert.ok(key >= prev, 'bundled snapshot must be sorted by (deadline, title); saw ' + key + ' after ' + prev);
    prev = key;
  }
});

test('subscription stores a valid email locally, confirms honestly, and removes cleanly', async () => {
  const fetched = [];
  const booted = boot((url) => {
    fetched.push(url);
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(LIVE) });
  }, { storage: {} });
  const { els, api, storage } = booted;
  await api.ready;

  assert.strictEqual(api.SUBSCRIBE_KEY, 'grant-alerts-email');
  assert.strictEqual(api.storedEmail(), '');
  assert.strictEqual(els['subscribe-remove'].hidden, true);
  assert.strictEqual(els['subscribe-status'].textContent, '');

  els['subscribe-email'].value = '  founder@example.org  ';
  els['subscribe-form'].dispatchEvent({ type: 'submit', preventDefault() {} });

  assert.strictEqual(storage._dump()[api.SUBSCRIBE_KEY], 'founder@example.org');
  assert.strictEqual(api.storedEmail(), 'founder@example.org');
  assert.match(els['subscribe-status'].textContent, /founder@example\.org/);
  assert.match(els['subscribe-status'].textContent, /no email is sent/i);
  assert.strictEqual(els['subscribe-remove'].hidden, false);
  // Nothing went anywhere: the only fetch on this page is the grant feed.
  assert.deepStrictEqual(fetched, [api.FEED_URL]);

  els['subscribe-remove'].dispatchEvent({ type: 'click' });
  assert.strictEqual(storage._dump()[api.SUBSCRIBE_KEY], undefined);
  assert.strictEqual(api.storedEmail(), '');
  assert.strictEqual(els['subscribe-email'].value, '');
  assert.strictEqual(els['subscribe-remove'].hidden, true);
  assert.match(els['subscribe-status'].textContent, /removed/i);
});

test('subscription rejects malformed emails and stores nothing', () => {
  const { els, api, storage } = boot(null, { storage: {} });
  ['not-an-email', 'a@b', 'a b@c.d', '@example.org', '', '   '].forEach((bad) => {
    els['subscribe-email'].value = bad;
    const result = api.handleSubscribeSubmit({ preventDefault() {} });
    assert.strictEqual(result.ok, false, 'should reject: ' + JSON.stringify(bad));
    assert.strictEqual(storage._dump()[api.SUBSCRIBE_KEY], undefined);
    assert.match(els['subscribe-status'].textContent, /valid email/i);
  });
  assert.strictEqual(api.isEmailLike('a@b.co'), true);
  assert.strictEqual(api.isEmailLike('a@b'), false);
  assert.strictEqual(api.isEmailLike(null), false);
});

test('subscription rehydrates from storage and survives absent or blocked storage', () => {
  const seeded = boot(null, { storage: { 'grant-alerts-email': 'saved@example.org' } });
  assert.match(
    seeded.els['subscribe-status'].textContent,
    /saved@example\.org/,
    'a returning visitor sees their saved address');
  assert.strictEqual(seeded.els['subscribe-remove'].hidden, false);
  assert.strictEqual(seeded.els['subscribe-email'].value, 'saved@example.org');

  const absent = boot(null);
  absent.els['subscribe-email'].value = 'a@b.co';
  assert.strictEqual(absent.api.handleSubscribeSubmit({ preventDefault() {} }).ok, false);
  assert.match(absent.els['subscribe-status'].textContent, /nothing was sent/i);

  const blocked = boot(null, { storage: null });
  blocked.els['subscribe-email'].value = 'a@b.co';
  assert.strictEqual(blocked.api.handleSubscribeSubmit({ preventDefault() {} }).ok, false);
  assert.match(blocked.els['subscribe-status'].textContent, /nothing was sent/i);
});

test('region selector lists calendar buckets, All regions first, and filters the digest', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  // Options: '' = All regions, then Gulf/EU/Nordics present in the digest
  // (Kuwait + Saudi Arabia fold into Gulf; Denmark folds into Nordics).
  const optionValues = els.region.children.map((o) => o.value).join(',');
  assert.strictEqual(optionValues, ',Gulf,EU,Nordics');
  assert.strictEqual(els.region.children[0].textContent, 'All regions');
  assert.strictEqual(els.region.value, '');
  assert.strictEqual(api.getRegion(), '');

  api.setRegion('Gulf');
  assert.strictEqual(api.visibleItems().map((g) => g.id).join(','), 'gcc-2,kw-4,sa-6,gcc-9');
  assert.strictEqual(api.getData().length, 10, 'filtering must not mutate the full digest');
  assert.match(els.count.textContent, /^4 grants closing in the next 30 days in Gulf$/);
  assert.strictEqual(els.region.value, 'Gulf');

  // The rendered rows are only the Gulf grants (linked titles sit in the <a>).
  const allTexts = renderTree(els).map((el) => el.textContent);
  assert.ok(allTexts.includes('GCC grant due soon'));
  assert.ok(!allTexts.includes('Due today grant'));

  api.setRegion('Nordics');
  assert.strictEqual(api.visibleItems().map((g) => g.id).join(','), 'dk-8');

  // Back to all regions.
  api.setRegion('');
  assert.strictEqual(api.visibleItems().length, 10);
  assert.match(els.count.textContent, /^10 grants closing in the next 30 days$/);
});

test('?region= param is honoured case-insensitively; unknown region fails closed (empty)', async () => {
  const gulf = boot(liveResponse(LIVE), { search: '?region=Gulf' });
  await gulf.api.ready;
  assert.strictEqual(gulf.api.getRegion(), 'Gulf');
  assert.strictEqual(gulf.api.visibleItems().map((g) => g.id).join(','), 'gcc-2,kw-4,sa-6,gcc-9');
  assert.strictEqual(gulf.els.region.value, 'Gulf');

  const lower = boot(liveResponse(LIVE), { search: '?region=kuwait' });
  await lower.api.ready;
  // Kuwait is a Gulf country: the param resolves to the Gulf bucket.
  assert.strictEqual(lower.api.getRegion(), 'Gulf');
  assert.strictEqual(lower.api.visibleItems().map((g) => g.id).join(','), 'gcc-2,kw-4,sa-6,gcc-9');
  assert.strictEqual(lower.els.region.value, 'Gulf');
  assert.match(lower.els.count.textContent, /in Gulf$/);
  assert.strictEqual(lower.els['calendar-link'].hidden, false);
  assert.strictEqual(lower.els['calendar-link'].href, lower.api.CALENDAR_BASE + '?region=Gulf');

  const unknown = boot(liveResponse(LIVE), { search: '?region=Atlantis' });
  await unknown.api.ready;
  assert.strictEqual(unknown.api.getRegion(), null, 'unknown region must fail closed, never fall back to all');
  assert.strictEqual(unknown.api.visibleItems().length, 0);
  assert.strictEqual(unknown.els.region.value, '');
  assert.match(unknown.els.count.textContent, /Unknown region "Atlantis"/);
  assert.strictEqual(unknown.els.empty.hidden, false);
  assert.strictEqual(unknown.els['calendar-link'].hidden, true);
  assert.strictEqual(unknown.api.regionFromUrl(), 'Atlantis');
});

test('resolveRegionParam and filterByRegion unit behaviour (beta buckets)', () => {
  const { api } = boot(null);
  const regions = ['EU', 'GCC', 'Saudi Arabia', 'Denmark'];
  assert.strictEqual(api.resolveRegionParam('', regions), '');
  assert.strictEqual(api.resolveRegionParam(null, regions), '');
  assert.strictEqual(api.resolveRegionParam('eu', regions), 'EU');
  assert.strictEqual(api.resolveRegionParam('  gulf ', regions), 'Gulf');
  assert.strictEqual(api.resolveRegionParam('nordics', regions), 'Nordics');
  // Per-country values resolve to their canonical bucket (case-insensitive).
  assert.strictEqual(api.resolveRegionParam('Denmark', regions), 'Nordics');
  assert.strictEqual(api.resolveRegionParam('denmark', regions), 'Nordics');
  assert.strictEqual(api.resolveRegionParam('Saudi Arabia', regions), 'Gulf');
  assert.strictEqual(api.resolveRegionParam('saudi arabia', regions), 'Gulf');
  assert.strictEqual(api.resolveRegionParam('UAE', regions), 'Gulf');
  assert.strictEqual(api.resolveRegionParam('Kuwait', regions), 'Gulf');
  assert.strictEqual(api.resolveRegionParam('Norway', regions), 'Nordics');
  assert.strictEqual(api.resolveRegionParam('GCC', regions), 'Gulf');
  assert.strictEqual(api.resolveRegionParam('Atlantis', regions), null);
  assert.strictEqual(api.resolveRegionParam('Nordics', ['EU', 'GCC']), null, 'empty bucket fails closed');

  const items = [
    { region: 'EU' }, { region: 'GCC' }, { region: 'EU' }, { region: 'Kuwait' }, { region: 'Denmark' },
  ];
  assert.strictEqual(api.filterByRegion(items, '').length, 5);
  assert.strictEqual(api.filterByRegion(items, 'EU').length, 2);
  assert.strictEqual(api.filterByRegion(items, 'Gulf').length, 2);
  assert.strictEqual(api.filterByRegion(items, 'Nordics').length, 1);
  assert.strictEqual(api.filterByRegion(items, 'Kuwait').length, 1);
  assert.strictEqual(api.filterByRegion(items, null).length, 0);
  assert.strictEqual(api.filterByRegion(items, 'Atlantis').length, 0);
  assert.strictEqual(api.distinctRegions(items).join(','), 'Denmark,EU,GCC,Kuwait');
  assert.strictEqual(api.regionBuckets(items).map((b) => b.value).join(','), ',Gulf,EU,Nordics');
});

test('changing the selector updates the URL (shareable) and re-renders', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, window } = booted;

  els.region.value = 'Gulf';
  els.region.dispatchEvent({ type: 'change' });
  assert.ok(window.history.replaced.some((u) => u.includes('?region=Gulf')), 'URL should carry the region');
  assert.match(els.count.textContent, /in Gulf$/);

  els.region.value = '';
  els.region.dispatchEvent({ type: 'change' });
  assert.ok(!window.location.search.includes('region='), 'clearing the region drops the param');
  assert.match(els.count.textContent, /^10 grants/);
});

test('calendar deep link tracks the selected region and hides when fail-closed', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  assert.strictEqual(api.calendarHref(''), api.CALENDAR_BASE);
  assert.strictEqual(api.calendarHref('Gulf'), api.CALENDAR_BASE + '?region=Gulf');
  assert.strictEqual(api.calendarHref(null), null);
  assert.strictEqual(els['calendar-link'].hidden, false);
  assert.strictEqual(els['calendar-link'].href, api.CALENDAR_BASE);

  api.setRegion('Gulf');
  assert.strictEqual(els['calendar-link'].href, api.CALENDAR_BASE + '?region=Gulf');
  assert.strictEqual(els['calendar-link'].hidden, false);
  assert.match(els['calendar-link'].textContent, /Gulf/);

  api.setRegion('Atlantis');
  assert.strictEqual(els['calendar-link'].hidden, true, 'no calendar link for an invalid region');
});

test('static region calendar links in index.html match the calendar buckets', () => {
  // The card ask: per-region (Gulf/EU/Nordics) deep links to the Grant
  // Deadline Calendar, visible without touching the selector. Pin the
  // literal hrefs in index.html to the CALENDAR_BASE the JS uses and to
  // the ?region= values grant-calendar/calendar.js accepts, so a rename
  // on either side fails this test loudly instead of 404-ing silently.
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  const cal = fs.readFileSync(path.join(here, '..', '..', 'grant-calendar', 'calendar.js'), 'utf8');
  const block = /id="region-calendar-links"([\s\S]*?)<\/p>/.exec(html);
  assert.ok(block, 'index.html must carry a #region-calendar-links block');
  const hrefs = [...block[1].matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepStrictEqual(hrefs, [
    'https://dulabx-company.github.io/labs/grant-calendar/?region=Gulf',
    'https://dulabx-company.github.io/labs/grant-calendar/?region=EU',
    'https://dulabx-company.github.io/labs/grant-calendar/?region=Nordics',
    'https://dulabx-company.github.io/labs/grant-calendar/?region=closing-soon',
  ]);
  // Every linked region must be a bucket the calendar itself offers
  // (REGION_BUCKETS) or canonicalises (EU falls through as a feed region).
  ['Gulf', 'EU', 'Nordics', 'closing-soon'].forEach((r) => {
    assert.ok(hrefs.some((h) => h.endsWith('?region=' + r)), 'missing calendar link for ' + r);
    assert.ok(cal.includes("'" + r + "'"), 'calendar.js no longer knows region ' + r);
  });
  // And the links must hang off the same base the JS deep link uses.
  const { api } = boot(null);
  assert.ok(hrefs.every((h) => h.startsWith(api.CALENDAR_BASE + '?region=')));
  assert.strictEqual(api.calendarHref('Gulf'), hrefs[0]);
  assert.strictEqual(api.calendarHref('EU'), hrefs[1]);
  assert.strictEqual(api.calendarHref('Nordics'), hrefs[2]);
});

test('subscription stores the selected region with the email and removes both', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  await booted.api.ready;
  const { els, api, storage } = booted;
  api.setRegion('Gulf');

  els['subscribe-email'].value = 'founder@example.org';
  els['subscribe-form'].dispatchEvent({ type: 'submit', preventDefault() {} });

  assert.strictEqual(storage._dump()[api.SUBSCRIBE_REGION_KEY], 'Gulf');
  assert.strictEqual(api.storedRegion(), 'Gulf');
  assert.match(els['subscribe-status'].textContent, /for Gulf/);

  els['subscribe-remove'].dispatchEvent({ type: 'click' });
  assert.strictEqual(storage._dump()[api.SUBSCRIBE_REGION_KEY], undefined);
  assert.strictEqual(api.storedRegion(), '');
});

test('ICS export: per-region .ics from the digest, folded, escaped, https-only', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  // Slugs mirror grant-calendar-ics feed names for the 30-day window.
  assert.strictEqual(api.regionSlug('Gulf'), 'gulf');
  assert.strictEqual(api.regionSlug('Nordics'), 'nordics');
  assert.strictEqual(api.regionSlug('EU'), 'eu');
  assert.strictEqual(api.regionSlug(''), 'all');
  assert.strictEqual(api.feedSlug('Gulf'), 'gulf-30d');
  assert.strictEqual(api.feedSlug(''), 'all-30d');

  // Unit writer: rolling/dated-less never become events; DTSTAMP honoured.
  const unit = api.toICS([
    { id: 'roll-1', title: 'Rolling grant', funder: 'F', region: 'EU', deadline: 'rolling', url: 'https://example.org/r' },
    { id: 'ok-1', title: 'Dated grant', funder: 'F, Inc; Ltd', region: 'EU', deadline: shift(5), url: 'https://example.org/ok' },
  ], '20260101T120000Z');
  const unitLines = unfold(unit);
  assert.strictEqual(unitLines.filter((l) => l === 'BEGIN:VEVENT').length, 1, 'rolling grant is not an event');
  assert.ok(unitLines.some((l) => l === 'DTSTAMP:20260101T120000Z'));
  assert.ok(unitLines.some((l) => l.startsWith('SUMMARY:Dated grant')));
  assert.ok(unitLines.some((l) => l.includes('F\\, Inc\\; Ltd')), 'funder punctuation escaped');
  assert.strictEqual(api.icsEscape('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');

  // All-regions download: every digest grant is an event, 75-octet lines.
  assert.strictEqual(els['ics-download'].hidden, false);
  assert.match(els['ics-hint'].textContent, /10 grant deadlines closing in the next 30 days/);
  assert.match(els['ics-hint'].textContent, /grant-alerts-all-30d\.ics/);
  els['ics-download'].fire('click');
  const blob = booted.lastBlobRef();
  assert.ok(blob, 'download produced a blob');
  assert.strictEqual(blob.options.type, 'text/calendar;charset=utf-8');
  assert.strictEqual(booted.lastNameRef(), 'grant-alerts-all-30d.ics');
  const allIcs = blob._parts.join('');
  const allLines = unfold(allIcs);
  assert.strictEqual(allLines.filter((l) => l === 'BEGIN:VEVENT').length, 10);
  assert.ok(allLines.some((l) => l === 'BEGIN:VCALENDAR'));
  assert.ok(allLines.some((l) => l === 'END:VCALENDAR'));
  assert.ok(allLines.some((l) => /^DTSTAMP:\d{8}T\d{6}Z$/.test(l)));
  assert.ok(!allIcs.includes('URL:javascript:'), 'javascript url never becomes a URL line');
  assert.ok(!allIcs.includes('evil.example'), 'userinfo url never becomes a URL line');
  allIcs.split('\r\n').forEach((l) => {
    assert.ok(new TextEncoder().encode(l).length <= 75, 'line too long: ' + l);
  });

  // Per-region download: Gulf holds only its 4 grants, named for the region.
  api.setRegion('Gulf');
  assert.match(els['ics-download'].textContent, /Gulf/);
  assert.match(els['ics-hint'].textContent, /4 grant deadlines.*in Gulf/);
  assert.match(els['ics-hint'].textContent, /grant-alerts-gulf-30d\.ics/);
  els['ics-download'].fire('click');
  assert.strictEqual(booted.lastNameRef(), 'grant-alerts-gulf-30d.ics');
  const gulfLines = unfold(booted.lastBlobRef()._parts.join(''));
  assert.strictEqual(gulfLines.filter((l) => l === 'BEGIN:VEVENT').length, 4);
  assert.ok(gulfLines.some((l) => l.startsWith('SUMMARY:GCC grant due soon')));
  assert.ok(!gulfLines.some((l) => l.startsWith('SUMMARY:Due today grant')), 'EU grant stays out of the Gulf file');

  // Unknown region fails closed: no download, button hidden, honest hint.
  api.setRegion('Atlantis');
  assert.strictEqual(els['ics-download'].hidden, true);
  assert.match(els['ics-hint'].textContent, /valid region/i);
  assert.strictEqual(api.downloadICS(), false, 'unknown region downloads nothing');
});

test('index.html carries the ICS download row for grant-alerts', () => {
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  assert.match(html, /id="ics-download"/);
  assert.match(html, /id="ics-hint"/);
  assert.match(html, /grant-calendar-ics/);
  assert.match(html, /Download all regions calendar \(\.ics\)/);
});

// --- Per-region ICS builder (region + window) -------------------------------

// A dataset with grants at wider windows than the 30-day digest: the digest
// must still hold only the next 30 days, while the builder sees the full
// dated list. APAC is a region outside the Gulf/EU/Nordics buckets.
const BUILDER_FEED = [
  ...LIVE,
  { id: 'eu-90', title: 'EU grant in 90 days', funder: 'EU Funder', region: 'EU', deadline: shift(90), url: 'https://ec.europa.eu/90' },
  { id: 'gcc-200', title: 'GCC grant in 200 days', funder: 'GCC Funder', region: 'GCC', deadline: shift(200), url: 'https://example.org/gcc-200' },
  { id: 'apac-45', title: 'APAC grant', funder: 'APAC Funder', region: 'APAC', deadline: shift(45), url: 'https://example.org/apac' },
  { id: 'eu-400', title: 'EU grant beyond a year', funder: 'EU Funder', region: 'EU', deadline: shift(400), url: 'https://ec.europa.eu/400' },
];

test('ICS builder: options list Gulf/EU/Nordics plus any live region; hint counts the chosen window', async () => {
  const booted = boot(liveResponse(BUILDER_FEED));
  await booted.api.ready;
  const { els, api } = booted;

  // The digest is still the 30-day window only...
  assert.strictEqual(api.getData().length, 10);
  // ...but the builder's full dataset reaches past it.
  assert.ok(api.getFullData().some((g) => g.id === 'eu-90'));
  assert.ok(api.getFullData().some((g) => g.id === 'eu-400'));

  // Region options: all regions, then Gulf/EU/Nordics, then APAC (live-only).
  assert.strictEqual(
    els['ics-builder-region'].children.map((o) => o.value).join(','),
    ',Gulf,EU,Nordics,APAC');
  assert.strictEqual(api.getBuilderWindow(), 30);
  assert.strictEqual(els['ics-builder-download'].hidden, false);
  assert.match(els['ics-builder-hint'].textContent, /10 grant deadlines closing in the next 30 days/);

  // Widening the window to 90 days pulls in eu-90 (+90), apac-45 (+45) and
  // the +31 grant the 30-day digest excludes; the +200 and +400 grants stay
  // outside every 90-day file.
  api.setBuilderWindow(90);
  api.syncBuilderOptions();
  assert.match(els['ics-builder-hint'].textContent, /13 grant deadlines closing in the next 90 days/);
  assert.match(els['ics-builder-download'].textContent, /90 days/);

  // Region narrows within the window; the digest selector is untouched.
  api.setBuilderRegion('EU');
  api.syncBuilderOptions();
  assert.match(els['ics-builder-hint'].textContent, /in EU/);
  assert.strictEqual(api.getRegion(), '', 'builder region must not move the digest selector');
});

test('ICS builder: generates per-region .ics inside the window from the loaded dataset, no extra fetch', async () => {
  const fetched = [];
  const booted = boot((url) => {
    fetched.push(url);
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(BUILDER_FEED) });
  });
  await booted.api.ready;
  const { els, api } = booted;

  // Gulf + 365 days: the +200 GCC grant joins, but past/rolling never do.
  api.setBuilderRegion('Gulf');
  api.setBuilderWindow(365);
  api.syncBuilderOptions();
  assert.match(els['ics-builder-hint'].textContent, /5 grant deadlines closing in the next 365 days in Gulf/);
  assert.match(els['ics-builder-download'].textContent, /Gulf calendar \(365 days/);

  els['ics-builder-download'].fire('click');
  assert.strictEqual(fetched.length, 1, 'generating the file must not fetch again');
  const blob = booted.lastBlobRef();
  assert.ok(blob, 'builder produced a blob');
  assert.strictEqual(blob.options.type, 'text/calendar;charset=utf-8');
  assert.strictEqual(booted.lastNameRef(), 'grant-alerts-builder-gulf-365d.ics');
  const lines = unfold(blob._parts.join(''));
  const summaries = lines.filter((l) => l.startsWith('SUMMARY:')).map((l) => l.slice(8));
  assert.strictEqual(summaries.length, 5);
  assert.ok(summaries.some((s) => s.startsWith('GCC grant due later')));
  assert.ok(summaries.some((s) => s.startsWith('GCC grant in 200 days')));
  assert.ok(!summaries.some((s) => s.startsWith('Due today grant')), 'EU grant stays out of the Gulf file');
  assert.ok(!summaries.some((s) => s.startsWith('EU grant in 90 days')), '+90 EU grant stays out of the Gulf file');

  // APAC (a feed-only region) + 90 days: exactly its one grant.
  api.setBuilderRegion('APAC');
  api.setBuilderWindow(90);
  api.syncBuilderOptions();
  els['ics-builder-download'].fire('click');
  assert.strictEqual(booted.lastNameRef(), 'grant-alerts-builder-apac-90d.ics');
  const apacLines = unfold(booted.lastBlobRef()._parts.join(''));
  assert.strictEqual(apacLines.filter((l) => l === 'BEGIN:VEVENT').length, 1);
  assert.ok(apacLines.some((l) => l.startsWith('SUMMARY:APAC grant')));

  // A +400 grant is unreachable even at the 365-day maximum.
  api.setBuilderRegion('');
  api.setBuilderWindow(365);
  api.syncBuilderOptions();
  els['ics-builder-download'].fire('click');
  const allLines = unfold(booted.lastBlobRef()._parts.join(''));
  assert.ok(!allLines.some((l) => l.startsWith('SUMMARY:EU grant beyond a year')));
  assert.strictEqual(fetched.length, 1, 'still exactly one fetch: the initial feed load');
});

test('ICS builder: window clamps to 7-365 and buildICS fails closed on unknown regions', async () => {
  const booted = boot(liveResponse(BUILDER_FEED));
  await booted.api.ready;
  const { api, els } = booted;

  // Clamping: below 7 -> 7, above 365 -> 365, garbage -> default 30.
  assert.strictEqual(api.clampWindowDays(1), 7);
  assert.strictEqual(api.clampWindowDays(0), 7);
  assert.strictEqual(api.clampWindowDays(-50), 7);
  assert.strictEqual(api.clampWindowDays(366), 365);
  assert.strictEqual(api.clampWindowDays(99999), 365);
  assert.strictEqual(api.clampWindowDays('abc'), 30);
  assert.strictEqual(api.clampWindowDays(''), 7, 'empty input parses as 0, then clamps to the 7-day minimum');
  assert.strictEqual(api.clampWindowDays(90.6), 91);
  assert.strictEqual(api.ICS_WINDOW_MIN, 7);
  assert.strictEqual(api.ICS_WINDOW_MAX, 365);
  assert.strictEqual(api.feedSlug('Gulf', 365), 'gulf-365d');
  assert.strictEqual(api.feedSlug('', 1), 'all-7d');

  // windowItems edges are inclusive on both ends.
  const items = [
    { id: 'a', deadline: shift(0) },
    { id: 'b', deadline: shift(7) },
    { id: 'c', deadline: shift(8) },
    { id: 'd', deadline: shift(-1) },
  ];
  assert.strictEqual(api.windowItems(items, 7).map((g) => g.id).join(','), 'a,b');
  assert.strictEqual(api.windowItems(items, 9999).map((g) => g.id).join(','), 'a,b,c');

  // Unknown region: buildICS returns null, the download hides, nothing fires.
  assert.strictEqual(api.buildICS(api.getFullData(), 'Atlantis', 30), null);
  assert.strictEqual(api.buildICS(api.getFullData(), 'Nordics', 30).region, 'Nordics');
  // A per-country value resolves to its bucket, like the digest selector.
  assert.strictEqual(api.buildICS(api.getFullData(), 'kuwait', 365).region, 'Gulf');
  api.setBuilderRegion('Atlantis');
  api.syncBuilderOptions();
  assert.strictEqual(els['ics-builder-download'].hidden, true);
  assert.match(els['ics-builder-hint'].textContent, /valid region/i);
  assert.strictEqual(api.downloadBuilderICS(), false, 'unknown region downloads nothing');

  // The window input clamps the same way, visibly.
  api.setBuilderRegion('');
  els['ics-builder-window'].value = '2';
  els['ics-builder-window'].dispatchEvent({ type: 'change' });
  assert.strictEqual(api.getBuilderWindow(), 7);
  assert.strictEqual(els['ics-builder-window'].value, '7');
  els['ics-builder-region'].value = 'Gulf';
  els['ics-builder-region'].dispatchEvent({ type: 'change' });
  assert.strictEqual(api.getBuilderRegion(), 'Gulf');
  assert.match(els['ics-builder-download'].textContent, /Gulf calendar \(7 days/);
});

test('index.html carries the per-region ICS builder controls', () => {
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  assert.match(html, /id="ics-builder-region"/);
  assert.match(html, /id="ics-builder-window"/);
  assert.match(html, /id="ics-builder-download"/);
  assert.match(html, /id="ics-builder-hint"/);
  assert.match(html, /min="7" max="365"/);
  assert.match(html, /Build your own calendar file/);
});

test('hash state carries the region live; hash wins over legacy ?region=', async () => {
  const booted = boot(liveResponse(LIVE), { search: '?region=EU', hash: '#region=Gulf' });
  await booted.api.ready;
  const { els, api, window } = booted;

  // Hash wins per field over the legacy query param at load.
  assert.strictEqual(api.getRegion(), 'Gulf');
  assert.match(els.count.textContent, /in Gulf$/);

  // Changing the selector syncs BOTH shapes live (hash + legacy query).
  els.region.value = 'EU';
  els.region.dispatchEvent({ type: 'change' });
  assert.ok(window.history.replaced.some((u) => u.includes('#region=EU')), 'hash should carry the region live');
  assert.ok(window.history.replaced.some((u) => u.includes('?region=EU')), 'legacy query should keep syncing');
  assert.match(window.location.hash, /region=EU/);

  // Clearing drops both shapes.
  els.region.value = '';
  els.region.dispatchEvent({ type: 'change' });
  assert.ok(!window.location.search.includes('region='), 'clearing drops the query param');
  assert.strictEqual(window.location.hash, '', 'clearing drops the hash');
  assert.match(els.count.textContent, /^10 grants/);

  // Pure helpers: encode/decode round-trip, unknowns/malformed stay safe.
  assert.strictEqual(api.encodeHashState({ region: 'Gulf' }), '#region=Gulf');
  assert.strictEqual(api.encodeHashState({ region: '' }), '');
  assert.strictEqual(JSON.stringify(api.hashState('#region=Nordics')), JSON.stringify({ region: 'Nordics' }));
  assert.strictEqual(api.hashState('#subscribe'), null, 'plain anchors leave state untouched');
  assert.strictEqual(api.hashState(''), null);
  assert.strictEqual(api.cleanHashRegion('  Gulf\x01  '), 'Gulf');
  assert.strictEqual(api.cleanHashRegion('x'.repeat(81)), '', 'overlong values are dropped, never travelling');
});

test('a pasted hash (hashchange) re-applies the region; a plain anchor does not', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api, window } = booted;

  window.location.hash = '#region=Gulf';
  window.fireEvent('hashchange');
  assert.strictEqual(api.getRegion(), 'Gulf');
  assert.match(els.count.textContent, /in Gulf$/);

  // Back/forward or a pasted link to All regions clears the filter.
  window.location.hash = '#region=';
  window.fireEvent('hashchange');
  assert.match(els.count.textContent, /^10 grants/);

  // A host-page anchor (no region key) leaves the current state untouched.
  api.setRegion('EU');
  window.location.hash = '#subscribe';
  window.fireEvent('hashchange');
  assert.strictEqual(api.getRegion(), 'EU');

  // The exported applier reports whether it applied anything.
  assert.strictEqual(api.applyHashState('#region=Nordics'), true);
  assert.strictEqual(api.getRegion(), 'Nordics');
  assert.strictEqual(api.applyHashState('#subscribe'), false);
  assert.strictEqual(api.getRegion(), 'Nordics');
});

test('an unknown region in the hash fails closed, and the fail-closed state is shareable', async () => {
  const booted = boot(liveResponse(LIVE), { hash: '#region=Atlantis' });
  await booted.api.ready;
  const { els, api, window } = booted;

  assert.strictEqual(api.getRegion(), null);
  assert.match(els.count.textContent, /Unknown region "Atlantis"/);
  assert.strictEqual(els['calendar-link'].hidden, true, 'no calendar link for an unknown region');

  // The share link carries the pending region, so the state round-trips.
  assert.match(api.shareUrlFor(), /#region=Atlantis$/);
  assert.strictEqual(api.currentHashState().region, 'Atlantis');

  // Picking a valid region recovers; both URL shapes drop 'Atlantis'.
  els.region.value = 'EU';
  els.region.dispatchEvent({ type: 'change' });
  assert.ok(window.history.replaced.some((u) => u.includes('#region=EU')));
  assert.ok(!window.history.replaced.some((u) => u.includes('Atlantis') && u.includes('#region=EU')));
  assert.strictEqual(api.getRegion(), 'EU');
});

test('copy share link writes the live hash URL to the clipboard; prompt fallback stays honest', async () => {
  const booted = boot(liveResponse(LIVE), { clipboard: true });
  await booted.api.ready;
  const { els, api } = booted;

  api.setRegion('Gulf');
  const res = await api.copyShareLink();
  assert.strictEqual(res.ok, true);
  assert.match(res.url, /#region=Gulf$/);
  assert.match(els['share-note'].textContent, /Share link copied/);

  // The wired button triggers the same copy.
  els['copy-link'].click();
  await Promise.resolve();
  await Promise.resolve();
  assert.match(els['share-note'].textContent, /Share link copied/);

  // Without a clipboard, the reader still gets a way to share (prompt path
  // or the honest status message) — never a silent failure.
  const bare = boot(liveResponse(LIVE));
  await bare.api.ready;
  bare.api.setRegion('EU');
  const res2 = await bare.api.copyShareLink();
  assert.strictEqual(res2.ok, false);
  assert.match(res2.url, /#region=EU$/);
  assert.match(bare.els['share-note'].textContent, /prompt|Share link copied/);
});

test('printable one-page summary mirrors the visible digest, https-only, fail-closed', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api, window } = booted;

  api.setRegion('Gulf');
  const text = api.printSummaryText();
  assert.match(text, /^Grant Alerts — closing in the next 30 days/);
  assert.match(text, /in Gulf, soonest first\./);
  assert.match(text, /GCC grant due soon/);
  assert.match(text, /Official page: https:\/\/example\.org\/gcc/);
  assert.doesNotMatch(text, /Due today grant/, 'another region\'s grants never print');

  // The sheet renders the same rows from the same data, textContent only.
  const res = api.printSummary();
  assert.strictEqual(res.ok, true);
  assert.strictEqual(window.printed, 1, 'printSummary opens the print view');
  const areaNodes = [];
  walk(els['print-area'], (el) => areaNodes.push(el));
  const areaText = areaNodes.map((el) => el.textContent || '').join(' ');
  assert.match(areaText, /Grant Alerts/);
  assert.match(areaText, /GCC grant due soon/);
  assert.doesNotMatch(areaText, /Due today grant/);
  const areaLinks = areaNodes.filter((el) => el.tagName === 'a');
  assert.ok(areaLinks.length >= 1 && areaLinks.every((a) => String(a.href).startsWith('https://')));
  assert.ok(!areaLinks.some((a) => String(a.href).includes('javascript:')));

  // The wired print button prints too.
  els['print-summary'].click();
  assert.strictEqual(window.printed, 2);

  // Fail-closed: an unknown region prints the honest empty state only.
  api.setRegion('Atlantis');
  const badText = api.printSummaryText();
  assert.match(badText, /Unknown region "Atlantis"/);
  assert.doesNotMatch(badText, /GCC grant/);
  api.renderPrintSummary();
  const badNodes = [];
  walk(els['print-area'], (el) => badNodes.push(el));
  assert.match(badNodes.map((el) => el.textContent || '').join(' '), /Unknown region "Atlantis"/);
  assert.ok(!badNodes.some((el) => el.tagName === 'a'), 'no links in the fail-closed printout');

  // Bucket filtering in the printout: Nordics carries the Danish grant only.
  const nordicBoot = boot(liveResponse(LIVE), { hash: '#region=Nordics' });
  await nordicBoot.api.ready;
  const nordicText = nordicBoot.api.printSummaryText();
  assert.match(nordicText, /in Nordics, soonest first\./);
  assert.match(nordicText, /Danish grant/);
  assert.doesNotMatch(nordicText, /GCC grant/);
  assert.doesNotMatch(nordicText, /Due today grant/);
});

test('index.html carries the share row and the printable sheet (parity with grant-proposal-outline)', () => {
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  assert.match(html, /id="copy-link"/);
  assert.match(html, /id="print-summary"/);
  assert.match(html, /id="share-note"/);
  assert.match(html, /id="print-area"/);
  assert.match(html, /Copy share link/);
  assert.match(html, /Print one-page summary/);
  assert.match(html, /@media print/);
  assert.match(html, /#print-area/);
});

test('index.html footer carries https early-access + per-project feedback CTA', () => {
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  const footer = html.match(/<footer>([\s\S]*?)<\/footer>/);
  assert.ok(footer, 'footer present');
  const links = [...footer[1].matchAll(/<a\s+[^>]*href="([^"]+)"/g)]
    .map((m) => m[1].replace(/&amp;/g, '&'));
  assert.ok(links.includes('https://dulabx-company.github.io/early-access/'),
    'early-access CTA link present');
  const fb = links.find((u) => u.startsWith(
    'https://github.com/Dulabx-company/dulabx-company.github.io/issues/new'));
  assert.ok(fb, 'GitHub feedback issue link present');
  assert.ok(fb.includes('title=' + encodeURIComponent('Feedback: Grant Alerts')),
    'feedback link titled for Grant Alerts: ' + fb);
  assert.ok(fb.includes('labels=feedback'), 'feedback link labelled');
  links.forEach((u) => assert.ok(u.startsWith('https://'), 'footer link https-only: ' + u));
  assert.match(footer[1], /Request early access/);
  assert.match(footer[1], /leave feedback on GitHub/);
  // Static HTML only: the CTA must not depend on (or alter) core logic.
  assert.ok(!/alerts\.js|grants\.js/.test(footer[1]),
    'footer CTA is plain markup, no script hooks');
});

// --- per-region watchlist (new since the last live visit) -------------------
// localStorage holds the first-visit date (FIRST_VISIT_KEY) and the visible
// grant set of the last live visit (WATCH_KEY). The watchlist lists the
// selected region's grants new since that visit and exports them to .ics
// through the same pipeline as the digest and the builder.

test('watchlist: first visit (nothing recorded) treats every visible grant as new and records the visit', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  await booted.api.ready;
  const { els, api } = booted;

  assert.strictEqual(api.isLiveFeedOk(), true);
  assert.strictEqual(els['watchlist-rows'].children.length, 10, 'nothing recorded yet: every visible grant is new');
  assert.match(els['watchlist-count'].textContent, /^10 new grants since your last visit\.$/);
  assert.strictEqual(els['watchlist-empty'].hidden, true);
  assert.strictEqual(els['watchlist-download'].hidden, false);
  assert.match(els['watchlist-hint'].textContent, /grant-alerts-watchlist-all\.ics/);

  // The live visit recorded the visible set (ids + region set) and the
  // first-visit baseline, browser-local only.
  const recorded = JSON.parse(booted.storage._dump()[api.WATCH_KEY]);
  assert.strictEqual(
    JSON.stringify(recorded.ids.slice().sort()),
    JSON.stringify(api.getData().map((g) => g.id).sort()),
  );
  assert.strictEqual(JSON.stringify(recorded.regions.slice().sort()),
    JSON.stringify(api.distinctRegions(api.getData()).slice().sort()));
  assert.match(booted.storage._dump()[api.FIRST_VISIT_KEY], /^\d{4}-\d{2}-\d{2}$/);

  // The ICS export reuses the digest/builder pipeline: all 10 events,
  // 75-octet folding, https-only URLs, per-scope file name.
  els['watchlist-download'].fire('click');
  assert.strictEqual(booted.lastNameRef(), 'grant-alerts-watchlist-all.ics');
  const lines = unfold(booted.lastBlobRef()._parts.join(''));
  assert.strictEqual(lines.filter((l) => l === 'BEGIN:VEVENT').length, 10);
  assert.ok(lines.some((l) => l.startsWith('BEGIN:VCALENDAR')) && lines.some((l) => l.startsWith('END:VCALENDAR')));
  assert.ok(lines.some((l) => l.startsWith('PRODID:-//Dulabx Labs//Grant Alerts//EN')));
  assert.ok(lines.some((l) => l.startsWith('URL:https://ec.europa.eu/')));
  assert.ok(!lines.some((l) => l.includes('evil.example')));
  assert.ok(!lines.some((l) => l.startsWith('URL:javascript:')));
});

test('watchlist: lists only grants new since the recorded visit, for the selected region', async () => {
  // A previous visit saw everything except gcc-2; selecting Gulf leaves
  // exactly one new grant.
  const seen = { at: shift(-2), regions: ['GCC', 'Kuwait', 'Saudi Arabia'], ids: ['kw-4', 'sa-6', 'gcc-9', 'in-0'] };
  const booted = boot(liveResponse(LIVE), { storage: { [WATCH_KEY]: JSON.stringify(seen) } });
  await booted.api.ready;
  const { els, api } = booted;

  api.setRegion('Gulf');
  assert.strictEqual(els['watchlist-rows'].children.length, 1);
  // Spread into a native array: getWatchlistItems runs inside the vm realm,
  // so its array carries a cross-realm Array.prototype and deepStrictEqual
  // would reject it even when the ids are identical.
  assert.deepStrictEqual([...api.getWatchlistItems().map((g) => g.id)], ['gcc-2']);
  assert.match(els['watchlist-count'].textContent, /^1 new grant since your last visit in Gulf\.$/);
  assert.match(els['watchlist-hint'].textContent, /grant-alerts-watchlist-gulf\.ics/);

  els['watchlist-download'].fire('click');
  assert.strictEqual(booted.lastNameRef(), 'grant-alerts-watchlist-gulf.ics');
  const lines = unfold(booted.lastBlobRef()._parts.join(''));
  assert.strictEqual(lines.filter((l) => l === 'BEGIN:VEVENT').length, 1);
  assert.ok(lines.some((l) => l.startsWith('SUMMARY:GCC grant due soon')));

  // This visit's record replaces the stale one (the full live set).
  const recorded = JSON.parse(booted.storage._dump()[WATCH_KEY]);
  assert.ok(recorded.ids.includes('gcc-2'), 'the newly-seen grant is recorded for the next visit');
  assert.strictEqual(recorded.at, shift(0), 'the visit is stamped with today');
});

test('watchlist: zero new grants shows the honest empty state, not a fake one', async () => {
  // Previous visit saw every grant in the live feed: zero new.
  const seen = {
    at: shift(-1),
    regions: ['Denmark', 'EU', 'GCC', 'Kuwait', 'Saudi Arabia'],
    ids: LIVE.map((g) => g.id),
  };
  const booted = boot(liveResponse(LIVE), { storage: { [WATCH_KEY]: JSON.stringify(seen) } });
  await booted.api.ready;
  const { els } = booted;

  assert.strictEqual(els['watchlist-rows'].children.length, 0);
  assert.match(els['watchlist-count'].textContent, /^0 new grants since your last visit\.$/);
  assert.strictEqual(els['watchlist-empty'].hidden, false);
  assert.match(els['watchlist-empty'].textContent, /No new grants since your last visit/);
  assert.ok(!/unavailable/i.test(els['watchlist-empty'].textContent),
    'a reachable live feed with zero new grants is not "unavailable"');
  assert.strictEqual(els['watchlist-download'].hidden, true, 'no download when there is nothing new');
  assert.match(els['watchlist-hint'].textContent, /Nothing new to add to a calendar yet/);
});

test('watchlist: unavailable live feed shows the waiting state and disables the export', async () => {
  const booted = boot('reject', { storage: {} });
  await booted.api.ready;
  const { els, api } = booted;

  assert.strictEqual(api.isLiveFeedOk(), false);
  assert.match(els['watchlist-count'].textContent, /waiting for the live feed/i);
  assert.match(els['watchlist-empty'].textContent, /unavailable/i);
  assert.strictEqual(els['watchlist-download'].hidden, true);
  assert.strictEqual(api.downloadWatchlistICS(), false, 'no download while the live feed is unavailable');
  assert.strictEqual(JSON.stringify(api.getWatchlistItems()), JSON.stringify(api.getData()),
    'items are computable; only the live flag gates the UI and the export');
  // The digest itself still shows the bundled snapshot (no #104 regression).
  assert.match(els.hint.textContent, /bundled snapshot/);
});

test('watchlist fails closed on an unknown region (no rows, no download)', async () => {
  const booted = boot(liveResponse(LIVE), { storage: {} });
  await booted.api.ready;
  const { els, api } = booted;

  api.setRegion('Atlantis');
  assert.strictEqual(api.getWatchlistItems(), null, 'unknown region fails closed');
  assert.strictEqual(els['watchlist-download'].hidden, true);
  assert.strictEqual(api.downloadWatchlistICS(), false, 'export is fail-closed on unknown region');
  assert.match(els['watchlist-count'].textContent, /Unknown region "Atlantis"/);
});

test('watchlist pure helpers: comparison, guards, and the write-once first-visit baseline', async () => {
  const booted = boot(null, { storage: {} });
  const { api } = booted;
  const items = [{ id: 'a', region: 'EU' }, { id: 'b', region: 'GCC' }];
  assert.strictEqual(api.watchlistItems(items, '', null).length, 2, 'no recorded visit: everything is new');
  // Spread into a native array: watchlistItems runs inside the vm realm,
  // so its array carries a cross-realm Array.prototype and deepStrictEqual
  // would reject it even when the ids are identical.
  assert.deepStrictEqual([...api.watchlistItems(items, 'Gulf', { ids: { a: true }, regions: [], at: '' }).map((g) => g.id)], ['b']);
  assert.strictEqual(api.watchlistItems(items, 'EU', { ids: { a: true }, regions: [], at: '' }).length, 0, 'a seen EU grant is not new');
  assert.strictEqual(api.watchlistItems(items, 'Atlantis', null).length, 0, 'unknown region stays empty');
  assert.strictEqual(api.watchlistFileName(''), 'grant-alerts-watchlist-all.ics');
  assert.strictEqual(api.watchlistFileName('Gulf'), 'grant-alerts-watchlist-gulf.ics');

  // A malformed stored state reads back as "nothing recorded", never crashes.
  const bad = boot(null, { storage: { [WATCH_KEY]: '{not json' } });
  assert.strictEqual(bad.api.readWatchState(), null);
  const not = boot(null, { storage: { [WATCH_KEY]: '{"ids":"oops","regions":7}' } });
  const state = not.api.readWatchState();
  // readWatchState returns an object from the vm realm; compare properties
  // individually to avoid cross-realm deepStrictEqual prototype issues.
  assert.strictEqual(state.at, '');
  assert.deepStrictEqual([...state.regions], []);
  assert.strictEqual(JSON.stringify(state.ids), JSON.stringify({}));

  // The first-visit date is write-once; without any storage it degrades to
  // today without persisting.
  const d = api.firstVisitDate();
  assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
  assert.strictEqual(booted.storage._dump()[api.FIRST_VISIT_KEY], d, 'the baseline date is persisted');
  assert.strictEqual(api.firstVisitDate(), d, 'first visit is write-once');
  const bare = boot(null);
  assert.match(bare.api.firstVisitDate(), /^\d{4}-\d{2}-\d{2}$/);
  assert.strictEqual(bare.api.readWatchState(), null, 'no storage: nothing recorded, no crash');
});

test('index.html carries the watchlist section, its table and the .ics download control', () => {
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  assert.match(html, /id="watchlist-rows"/, 'watchlist table body');
  assert.match(html, /id="watchlist-count"/, 'watchlist status line');
  assert.match(html, /id="watchlist-empty"/, 'watchlist empty state');
  assert.match(html, /id="watchlist-hint"/, 'watchlist file hint');
  assert.match(html, /id="watchlist-download"/, 'watchlist download control');
  assert.match(html, /id="watchlist-note"/, 'watchlist provenance note');
  assert.match(html, /Download watchlist \(\.ics\)/, 'the .ics download button');
  assert.match(html, /new since your last visit/i, 'the "new since your last visit" copy');
});

// --- published per-region Atom + ICS alert feeds --------------------------
// The feeds/ snapshots are regenerated at ship time with
// node grant-alerts/scripts/build_feeds.js — the script reuses the page's
// own alerts.js pipeline, so these tests pin the published files to it.
const feedsDir = path.join(here, '..', 'feeds');

function unfoldIcs(ics) {
  return ics.split('\r\n').reduce((lines, line) => {
    if (line.charAt(0) === ' ') lines[lines.length - 1] += line.slice(1);
    else lines.push(line);
    return lines;
  }, []);
}

test('published feeds are well-formed Atom + ICS snapshots, one pair per region', () => {
  feedsGen.FEEDS.forEach((f) => {
    const atomPath = path.join(feedsDir, f.slug + '.atom');
    const icsPath = path.join(feedsDir, f.slug + '.ics');
    assert.ok(fs.existsSync(atomPath), f.slug + '.atom must be published');
    assert.ok(fs.existsSync(icsPath), f.slug + '.ics must be published');
    const atom = fs.readFileSync(atomPath, 'utf8');
    assert.ok(atom.startsWith('<?xml version="1.0" encoding="utf-8"?>\n<feed '),
      f.slug + '.atom opens as an Atom 1.0 feed');
    assert.ok(atom.trimEnd().endsWith('</feed>'), f.slug + '.atom closes the feed element');
    assert.match(atom, new RegExp('<id>urn:dulabx-labs:grant-alerts:' + f.slug + '</id>'),
      f.slug + '.atom carries its stable feed id');
    assert.match(atom, /Source dataset: GrantScout/,
      f.slug + '.atom carries dataset provenance');
    const entries = atom.split('<entry>').slice(1);
    assert.ok(entries.length >= 1, f.slug + '.atom lists at least one live call');
    entries.forEach((e) => {
      const m = e.match(/<link rel="alternate" href="([^"]+)"/);
      if (m) assert.ok(m[1].startsWith('https://'), f.slug + ' entry link https-only: ' + m[1]);
      assert.match(e, /<id>urn:dulabx-labs:grant-alerts:/, f.slug + ' entry has a stable id');
      assert.match(e, /<updated>\d{4}-\d{2}-\d{2}T00:00:00Z<\/updated>/,
        f.slug + ' entry carries its deadline');
    });
    const ics = fs.readFileSync(icsPath, 'utf8');
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'), f.slug + '.ics opens with BEGIN:VCALENDAR');
    assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'), f.slug + '.ics closes with END:VCALENDAR');
    const unfolded = unfoldIcs(ics);
    assert.ok(unfolded.includes('METHOD:PUBLISH'), f.slug + '.ics is a publish method');
    assert.ok(unfolded.some((l) => l === 'X-WR-CALNAME:Dulabx Grant Alerts — ' + f.label),
      f.slug + '.ics advertises its subscriber calendar name');
    assert.ok(unfolded.some((l) => l.startsWith('UID:')), f.slug + '.ics carries events');
    // RFC 5545 physical lines stay within 75 octets (checked in bytes).
    Buffer.from(ics, 'utf8').toString('binary').split('\r\n').forEach((l) => {
      assert.ok(l.length <= 75, f.slug + '.ics physical line exceeds 75 octets: ' + l);
    });
  });
});

test('the feed links in index.html match the feeds on disk', () => {
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  const at = html.indexOf(feedsGen.BEGIN_MARK);
  const stop = html.indexOf(feedsGen.END_MARK);
  assert.ok(at !== -1 && stop > at, 'index.html carries the feed link markers');
  const block = html.slice(at, stop + feedsGen.END_MARK.length);
  const linked = [...block.matchAll(/href="(feeds\/[a-z-]+\.(?:atom|ics))"/g)].map((m) => m[1]);
  assert.ok(linked.length > 0, 'the page advertises at least one feed');
  const onDisk = fs.readdirSync(feedsDir);
  linked.forEach((l) => assert.ok(onDisk.includes(l.split('/').pop()),
    'linked feed exists on disk: ' + l));
  onDisk.forEach((f) => assert.ok(linked.includes('feeds/' + f),
    f + ' is advertised (no dead feed on disk)'));
});

test('buildFeeds keeps only [base, base+30] per bucket, soonest first, empty buckets count 0', () => {
  const api = feedsGen.loadApi();
  const raw = [
    { id: 'g-late', title: 'Gulf late', funder: 'F', region: 'UAE', deadline: '2026-01-30', url: 'https://example.org/g2' },
    { id: 'g-early', title: 'Gulf early', funder: 'F', region: 'Saudi Arabia', deadline: '2026-01-02', url: 'https://example.org/g1' },
    { id: 'g-out', title: 'Gulf outside window', funder: 'F', region: 'UAE', deadline: '2026-02-01', url: 'https://example.org/g3' },
    { id: 'e-in', title: 'EU call', funder: 'F', region: 'EU', deadline: '2026-01-15', url: 'https://example.org/e' },
    { id: 'n-past', title: 'Nordic past', funder: 'F', region: 'Denmark', deadline: '2025-01-01', url: 'https://example.org/p' },
    { id: 'n-roll', title: 'Nordic rolling', funder: 'F', region: 'Finland', deadline: 'rolling', url: 'https://example.org/r' },
  ];
  // Window 2026-01-01 .. 2026-01-31 (addDays(base, WINDOW_DAYS=30)).
  const built = feedsGen.buildFeeds(api, raw, '2026-01-01');
  const by = {};
  built.forEach((b) => { by[b.slug] = b; });
  // Spread into a native array: grantsForRegion runs inside the vm realm, so
  // its arrays carry a cross-realm Array.prototype and deepStrictEqual would
  // reject them even when the ids are identical.
  assert.deepStrictEqual([...by.gulf.grants.map((g) => g.id)], ['g-early', 'g-late'],
    'Gulf: in-window only, soonest first (g-out after the horizon dropped)');
  assert.deepStrictEqual([...by.eu.grants.map((g) => g.id)], ['e-in']);
  assert.strictEqual(by.nordics.count, 0, 'empty bucket counts 0 (past + rolling dropped)');
});

test('writeFeeds removes stale feeds for empty buckets and rewrites the link block', () => {
  const api = feedsGen.loadApi();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ga-feeds-'));
  const outDir = path.join(tmp, 'feeds');
  const idx = path.join(tmp, 'index.html');
  fs.mkdirSync(outDir);
  fs.writeFileSync(path.join(outDir, 'nordics.ics'), 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n');
  fs.writeFileSync(idx, '<html>\n' + feedsGen.BEGIN_MARK + '\n  <p>No feed published yet.</p>\n' +
    feedsGen.END_MARK + '\n</html>\n');
  const raw = [{ id: 'e1', title: 'EU call', funder: 'F', region: 'EU',
    deadline: '2026-01-15', url: 'https://example.org/e' }];
  const feeds = feedsGen.writeFeeds(api, raw, '2026-01-01', '2026-01-31', outDir, idx);
  assert.strictEqual(feeds.find((x) => x.slug === 'eu').count, 1);
  assert.ok(fs.existsSync(path.join(outDir, 'eu.atom')), 'populated bucket published');
  assert.ok(fs.existsSync(path.join(outDir, 'eu.ics')), 'populated bucket published');
  assert.ok(!fs.existsSync(path.join(outDir, 'nordics.ics')),
    'stale feed of an empty bucket is removed');
  const html = fs.readFileSync(idx, 'utf8');
  assert.match(html, /href="feeds\/eu\.atom"/, 'link block advertises the EU feed');
  assert.ok(!html.includes('feeds/nordics.ics'), 'link block drops the removed feed');
  assert.ok(html.indexOf(feedsGen.BEGIN_MARK) < html.indexOf(feedsGen.END_MARK));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('writeFeeds with no grants in any bucket publishes nothing and fails closed', () => {
  const api = feedsGen.loadApi();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ga-feeds-'));
  const outDir = path.join(tmp, 'feeds');
  const idx = path.join(tmp, 'index.html');
  fs.mkdirSync(outDir);
  fs.writeFileSync(path.join(outDir, 'gulf.atom'), '<feed xmlns="http://www.w3.org/2005/Atom"></feed>\n');
  fs.writeFileSync(idx, feedsGen.BEGIN_MARK + '\n' + feedsGen.END_MARK + '\n');
  const raw = [
    { id: 'past', title: 'Past', funder: 'F', region: 'EU', deadline: '2025-01-01', url: 'https://example.org/p' },
    { id: 'roll', title: 'Rolling', funder: 'F', region: 'Gulf', deadline: 'rolling', url: 'https://example.org/r' },
  ];
  const feeds = feedsGen.writeFeeds(api, raw, '2026-01-01', '2026-01-31', outDir, idx);
  assert.ok(feeds.every((x) => x.count === 0), 'nothing in the window');
  assert.ok(!fs.existsSync(path.join(outDir, 'gulf.atom')), 'stale feed removed');
  assert.ok(fs.readdirSync(outDir).length === 0, 'no feed file for an empty bucket');
  const html = fs.readFileSync(idx, 'utf8');
  assert.match(html, /No region has grants closing in the window yet/,
    'the page says so instead of pointing at dead feeds');
  assert.ok(!/href="feeds\//.test(html));
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('writeFeeds throws when index.html lost the feed link markers', () => {
  const api = feedsGen.loadApi();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ga-feeds-'));
  const idx = path.join(tmp, 'index.html');
  fs.writeFileSync(idx, '<html><body>no markers here</body></html>\n');
  const raw = [{ id: 'e1', title: 'EU call', funder: 'F', region: 'EU',
    deadline: '2026-01-15', url: 'https://example.org/e' }];
  assert.throws(
    () => feedsGen.writeFeeds(api, raw, '2026-01-01', '2026-01-31', path.join(tmp, 'feeds'), idx),
    /markers/);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('atomFor keeps the entry when the url is not https but never publishes the url', () => {
  const api = feedsGen.loadApi();
  const f = feedsGen.FEEDS[0];
  const grants = [
    { id: 'ok', title: 'Good', funder: 'F', region: 'Saudi Arabia', deadline: '2026-01-05', url: 'https://example.org/g' },
    { id: 'http', title: 'Plain http', funder: 'F', region: 'Saudi Arabia', deadline: '2026-01-06', url: 'http://insecure.example.org/g' },
    { id: 'creds', title: 'Embedded credentials', funder: 'F', region: 'Saudi Arabia', deadline: '2026-01-07', url: 'https://user:pass@example.org/g' },
  ];
  const atom = feedsGen.atomFor(api, f, grants, '2026-01-01T00:00:00Z');
  assert.strictEqual(atom.split('<entry>').length - 1, 3, 'every grant keeps an entry');
  assert.match(atom, /href="https:\/\/example\.org\/g"/, 'https funder link published');
  assert.ok(!atom.includes('insecure.example.org'), 'plain-http url never published');
  assert.ok(!atom.includes('user:pass@example.org'), 'userinfo url never published');
  const ics = feedsGen.icsFor(api, f, grants);
  const unfolded = unfoldIcs(ics);
  assert.strictEqual(unfolded.filter((l) => l.startsWith('UID:')).length, 3,
    'ICS keeps every event; only the url lines fail closed');
  assert.ok(!unfolded.some((l) => l.startsWith('URL:') && l.includes('insecure.example.org')));
});
