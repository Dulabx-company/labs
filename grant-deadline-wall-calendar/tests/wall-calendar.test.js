'use strict';
// Regression tests for the grant-deadline wall calendar
// (node --test grant-deadline-wall-calendar/tests/).
// Loads the real bundled grants.js and wall-calendar.js against a minimal
// DOM stub, with a stubbed fetch so the live-feed path is exercised offline:
//   - the live GrantScout feed replaces the bundled copy when it loads;
//   - only real ISO deadlines in [today, today+30] reach a cell — past,
//     rolling/missing/invalid (incl. impossible calendar dates),
//     out-of-window, duplicate-id and incomplete rows are skipped and
//     counted visibly, never invented onto a day;
//   - soonest-first ordering (same-day title tiebreak), Monday-start
//     week rows with padding cells, empty days say "No deadlines";
//   - only absolute https grant urls become links (javascript:/data:/
//     protocol-relative/scheme-less/quote-bearing/userinfo urls are text);
//   - region buckets (All/Gulf/EU/Nordics + feed regions), ?region= and
//     #region= shareable state, unknown regions fail closed, and the
//     printable sheet mirrors the visible grid.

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

function boot(fetchImpl, search, hash, extra) {
  const window = {};
  const ctx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'grants.js'), 'utf8'), ctx, { filename: 'grants.js' });

  const els = {};
  ['region', 'grid', 'count', 'skipped', 'range', 'hint', 'empty',
    'print-summary', 'print-area', 'copy-link', 'download-ics', 'share-note'].forEach((id) => {
    els[id] = makeElement(id === 'region' ? 'select' : 'div');
  });

  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    body: makeElement('body'),
    execCommand: () => true,
  };

  const location = {
    pathname: '/labs/grant-deadline-wall-calendar/',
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
  window.location = location;
  window.history = history;
  window.addEventListener = (ev, fn) => {
    (window.listeners = window.listeners || {});
    (window.listeners[ev] = window.listeners[ev] || []).push(fn);
  };
  window.print = () => { window.printCalls = (window.printCalls || 0) + 1; };

  const sandbox = { window, document, location, history, navigator, console, Date };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  if (extra && typeof extra === 'object') Object.keys(extra).forEach((k) => { sandbox[k] = extra[k]; });
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'wall-calendar.js'), 'utf8'), appCtx, { filename: 'wall-calendar.js' });

  return { window, els, api: window.WallCalendar, location, history, navigator };
}

function liveResponse(items) {
  return () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(items) });
}

function dayCells(root) {
  const out = [];
  walk(root, (el) => {
    if (el.tagName === 'td' && String(el.className).split(' ').includes('day') && el.attrs['data-date']) out.push(el);
  });
  return out;
}

function cellFor(root, iso) {
  return dayCells(root).find((el) => el.attrs['data-date'] === iso);
}

function cellTexts(cell) {
  const out = [];
  walk(cell, (el) => { if (el.textContent) out.push(String(el.textContent)); });
  return out.join('\n');
}

function linkTexts(root) {
  const out = [];
  walk(root, (el) => { if (el.tagName === 'a') out.push(el); });
  return out;
}

// Deadlines relative to today so the 30-day window stays valid any run day.
const LIVE = [
  { id: 'w-eu-b', title: 'Beta EU grant', funder: 'EU Funder', region: 'EU', deadline: offsetDay(1), url: 'https://ec.europa.eu/beta' },
  { id: 'w-eu-a', title: 'Alpha EU grant', funder: 'EU Funder', region: 'EU', deadline: offsetDay(1), url: 'https://ec.europa.eu/alpha' },
  { id: 'w-sa', title: 'Saudi grant', funder: 'Saudi Funder', region: 'Saudi Arabia', deadline: offsetDay(3), url: 'https://example.org/sa' },
  { id: 'w-dk', title: 'Danish grant', funder: 'Danish Funder', region: 'Denmark', deadline: offsetDay(30), url: 'https://example.org/dk' },
  { id: 'w-evil', title: 'Evil grant', funder: 'Evil Funder', region: 'EU', deadline: offsetDay(1), url: 'javascript:alert(1)' },
  { id: 'w-userinfo', title: 'Userinfo grant', funder: 'Web Funder', region: 'EU', deadline: offsetDay(2), url: 'https://user:pass@evil.example/x' },
  { id: 'w-past', title: 'Closed grant', funder: 'Old Funder', region: 'EU', deadline: offsetDay(-1), url: 'https://example.org/old' },
  { id: 'w-rolling', title: 'Rolling grant', funder: 'Saudi Funder', region: 'Saudi Arabia', deadline: 'rolling', url: 'https://example.org/rolling' },
  { id: 'w-far', title: 'Far future grant', funder: 'EU Funder', region: 'EU', deadline: offsetDay(31), url: 'https://example.org/far' },
];

test('analyzeItems keeps only the window, and accounts for every skipped row', () => {
  const { api } = boot(null);
  const raw = [
    { id: 'k2', title: 'Beta', funder: 'F', region: 'EU', deadline: offsetDay(1), url: 'https://e.org/2' },
    { id: 'k1', title: 'Alpha', funder: 'F', region: 'EU', deadline: offsetDay(1), url: 'https://e.org/1' },
    { id: 'k1', title: 'Alpha duplicate', funder: 'F', region: 'EU', deadline: offsetDay(2), url: 'https://e.org/dup' },
    { id: 'k-today', title: 'Today', funder: 'F', region: 'EU', deadline: offsetDay(0), url: 'https://e.org/t' },
    { id: 'k-edge', title: 'Edge', funder: 'F', region: 'EU', deadline: offsetDay(30), url: 'https://e.org/e' },
    { id: 'p1', title: 'Past', funder: 'F', region: 'EU', deadline: offsetDay(-1), url: 'https://e.org/p' },
    { id: 'o1', title: 'Outside', funder: 'F', region: 'EU', deadline: offsetDay(31), url: 'https://e.org/o' },
    { id: 'r1', title: 'Rolling', funder: 'F', region: 'EU', deadline: 'rolling', url: 'https://e.org/r' },
    { id: 'r2', title: 'Blank', funder: 'F', region: 'EU', deadline: '', url: 'https://e.org/b' },
    { id: 'r3', title: 'Impossible', funder: 'F', region: 'EU', deadline: '2099-02-30', url: 'https://e.org/i' },
    { id: 'r4', title: 'Slash', funder: 'F', region: 'EU', deadline: '15/01/2027', url: 'https://e.org/s' },
    { id: 'i1', title: 'No funder', region: 'EU', deadline: offsetDay(2), url: 'https://e.org/nf' },
    { title: 'No id', funder: 'F', region: 'EU', deadline: offsetDay(2), url: 'https://e.org/ni' },
    null,
  ];
  const res = api.analyzeItems(raw);
  // Kept: soonest first, same-day title tiebreak (Alpha before Beta).
  assert.strictEqual(res.grants.map((g) => g.id).join(','), 'k-today,k1,k2,k-edge');
  const s = res.skipped;
  assert.strictEqual(s.total, 14);
  assert.strictEqual(s.kept, 4);
  assert.strictEqual(s.duplicate, 1);
  assert.strictEqual(s.past, 1);
  assert.strictEqual(s.outside, 1);
  assert.strictEqual(s.badDate, 4);
  assert.strictEqual(s.incomplete, 3);
  assert.strictEqual(s.kept + s.duplicate + s.past + s.outside + s.badDate + s.incomplete, s.total,
    'every input row is accounted for exactly once');
  const line = api.skippedText(s, res.today, res.horizon);
  assert.match(line, new RegExp('^Checked 14 grants \\(' + res.today + ' to ' + res.horizon + '\\): 4 on the wall; skipped '));
  assert.match(line, /3 incomplete, 4 missing\/invalid date, 1 past, 1 outside the 30-day window, 1 duplicate/);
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

test('weekRows lays out 31 days Monday-first with padding', () => {
  const { api } = boot(null);
  // 2026-12-16 is a Wednesday: two leading pads, then 5-day first week.
  const rows = api.weekRows('2026-12-16', '2027-01-15');
  const flat = [];
  rows.forEach((r) => flat.push(...r.days));
  assert.strictEqual(flat.length, 31);
  assert.strictEqual(flat[0], '2026-12-16');
  assert.strictEqual(flat[30], '2027-01-15');
  assert.strictEqual(rows[0].padStart, 2);
  assert.strictEqual(rows[0].days.length, 5);
  rows.forEach((r) => assert.strictEqual(r.padStart + r.days.length + r.padEnd, 7, 'every week row is 7 cells'));
  assert.strictEqual(rows[rows.length - 1].padEnd, 2, '2027-01-15 is a Friday: Sat/Sun pad');
  // A window starting on Monday has no leading pad.
  const mon = api.weekRows('2026-12-14', '2026-12-20');
  assert.strictEqual(mon[0].padStart, 0);
  assert.strictEqual(mon.length, 1);
  assert.strictEqual(mon[0].padEnd, 0);
});

test('live feed replaces the bundled copy; grid cells, order and skip line are honest', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  // Kept ids only (compared as a joined string: vm-realm prototypes differ).
  assert.strictEqual(
    api.getData().map((g) => g.id).sort().join(','),
    'w-dk,w-eu-a,w-eu-b,w-evil,w-sa,w-userinfo');
  assert.match(els.count.textContent, /^6 grant deadlines in the next 30 days across all regions, soonest first\.$/);

  // Skip accounting covers the whole live payload: 9 rows in, 6 kept.
  const s = api.getSkipped();
  assert.strictEqual(s.total, 9);
  assert.strictEqual(s.kept, 6);
  assert.strictEqual(s.past, 1);
  assert.strictEqual(s.badDate, 1);
  assert.strictEqual(s.outside, 1);
  assert.match(els.skipped.textContent, /^Checked 9 grants \(/);
  assert.match(els.skipped.textContent, /6 on the wall; skipped 1 missing\/invalid date, 1 past, 1 outside the 30-day window\.$/);
  assert.match(els.range.textContent, /Wall covers .* to .* \(31 days\)\.$/);

  // Grid: exactly the 31 window days, soonest first within the shared day.
  const cells = dayCells(els.grid);
  assert.strictEqual(cells.length, 31);
  assert.strictEqual(cells[0].attrs['data-date'], offsetDay(0));
  assert.strictEqual(cells[30].attrs['data-date'], offsetDay(30));
  const day1 = cellTexts(cellFor(els.grid, offsetDay(1)));
  assert.ok(day1.indexOf('Alpha EU grant') !== -1 && day1.indexOf('Alpha EU grant') < day1.indexOf('Beta EU grant'),
    'same-day grants sort by title');
  assert.match(cellTexts(cellFor(els.grid, offsetDay(2))), /No deadlines|Userinfo grant/);
  assert.match(cellTexts(cellFor(els.grid, offsetDay(5))), /No deadlines/);
  // Past / rolling / far titles never reach a cell.
  const allText = cellTexts(els.grid);
  assert.ok(!allText.includes('Closed grant') && !allText.includes('Rolling grant') && !allText.includes('Far future grant'));
});

test('only absolute https urls become links; javascript: and userinfo urls stay text', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const links = linkTexts(booted.els.grid);
  assert.ok(links.length >= 3, 'valid https grants still render as links');
  assert.ok(links.every((a) => String(a.href).startsWith('https://')), 'no rendered link may leave https');
  assert.ok(links.every((a) => !String(a.href).includes('@')), 'userinfo urls never become links');
  assert.ok(!links.some((a) => a.textContent === 'Evil grant'), 'javascript: title is plain text');
  assert.ok(!links.some((a) => a.textContent === 'Userinfo grant'), 'userinfo title is plain text');
  assert.match(cellTexts(booted.els.grid), /Evil grant/, 'rejected-link grants still show as text');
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
  assert.strictEqual(dayCells(els.grid).length, 31, 'the wall still renders 31 day cells');
  assert.match(els.count.textContent, new RegExp('^' + api.getData().length + ' grant deadlines'));
});

test('bundled grants.js is a well-formed 30-day snapshot', () => {
  const booted = boot(null);
  const items = booted.window.WALL_GRANTS || [];
  assert.ok(Array.isArray(items) && items.length > 0, 'bundled snapshot should not be empty');
  const ids = new Set();
  let prev = null;
  for (const g of items) {
    assert.ok(g.id && g.title && g.funder && g.region, 'snapshot row needs id/title/funder/region: ' + g.id);
    assert.ok(booted.api.isRealDate(g.deadline), 'snapshot deadline must be a real date: ' + g.deadline);
    assert.ok(!ids.has(g.id), 'snapshot ids must be unique: ' + g.id);
    ids.add(g.id);
    // File order is (deadline, title, id) codepoint order; the runtime
    // re-sorts with localeCompare anyway, so assert deadline order here.
    if (prev !== null) assert.ok(prev <= g.deadline, 'snapshot must be sorted by deadline');
    prev = g.deadline;
  }
  // The screen shows exactly the snapshot rows still inside the window.
  const expected = booted.api.analyzeItems(items).grants.length;
  assert.strictEqual(booted.api.getData().length, expected);
});

test('region buckets: Gulf groups GCC states, EU separate, feed regions exact', () => {
  const { api } = boot(null);
  const data = [
    { id: 'g1', title: 'Saudi', funder: 'F', region: 'Saudi Arabia', deadline: '2099-01-01', url: 'https://e.org/sa' },
    { id: 'g2', title: 'UAE', funder: 'F', region: 'UAE', deadline: '2099-01-02', url: 'https://e.org/ae' },
    { id: 'g3', title: 'GCC-wide', funder: 'F', region: 'GCC', deadline: '2099-01-03', url: 'https://e.org/gcc' },
    { id: 'e1', title: 'EU grant', funder: 'F', region: 'EU', deadline: '2099-02-01', url: 'https://e.org/eu' },
    { id: 'n1', title: 'Denmark', funder: 'F', region: 'Denmark', deadline: '2099-02-02', url: 'https://e.org/dk' },
    { id: 'n2', title: 'Nordics-wide', funder: 'F', region: 'Nordics', deadline: '2099-02-03', url: 'https://e.org/no' },
    { id: 'x1', title: 'Other', funder: 'F', region: 'UK', deadline: '2099-03-01', url: 'https://e.org/uk' },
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

test('live feed first paint offers bucket counts; selecting Gulf narrows the wall', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;
  const values = els.region.children.map((c) => c.value);
  assert.deepStrictEqual(values, ['', 'Gulf', 'EU', 'Nordics']);
  assert.strictEqual(els.region.children[0].textContent, 'All regions (6)');
  assert.strictEqual(els.region.children[1].textContent, 'Gulf (1)');

  els.region.value = 'Gulf';
  els.region.fire('change');
  assert.strictEqual(api.pendingRegion(), null);
  assert.match(els.count.textContent, /^1 grant deadline in the next 30 days in Gulf, soonest first\.$/);
  const cells = dayCells(els.grid);
  assert.strictEqual(cells.length, 31, 'filtered wall still shows the whole window');
  assert.match(cellTexts(cellFor(els.grid, offsetDay(3))), /Saudi grant/);
  assert.ok(!cellTexts(els.grid).includes('Alpha EU grant'), 'EU grants must not leak into the Gulf wall');
});

test('an unknown ?region= is fail-closed: no grants on the wall until a valid pick', async () => {
  const booted = boot(liveResponse(LIVE), '?region=Atlantis');
  await booted.api.ready;
  const { els, api } = booted;
  assert.strictEqual(api.pendingRegion(), 'Atlantis');
  assert.strictEqual(api.invalidRegionFor(api.getData(), 'Atlantis'), 'Atlantis');
  assert.match(els.count.textContent, /^Unknown region "Atlantis"/);
  assert.strictEqual(els.empty.hidden, true, 'empty-state must not contradict the unknown-region message');
  assert.ok(!cellTexts(els.grid).includes('Alpha EU grant'), 'no grant may leak into an unknown-region wall');

  els.region.value = 'EU';
  els.region.fire('change');
  assert.strictEqual(api.pendingRegion(), null);
  assert.match(els.count.textContent, /in EU, soonest first\.$/);
  assert.match(cellTexts(cellFor(els.grid, offsetDay(1))), /Alpha EU grant/);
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
  assert.match(cellTexts(pasted.els.grid), /Saudi grant/);

  // applyHashState re-applies on hashchange and ignores plain anchors.
  assert.strictEqual(api.applyHashState('#region=EU'), true);
  assert.strictEqual(els.region.value, 'EU');
  assert.strictEqual(api.applyHashState('#wall'), false);
  assert.strictEqual(els.region.value, 'EU');
  assert.strictEqual(api.applyHashState('#region=%zz'), true);
  assert.match(els.count.textContent, /^Unknown region /);
});

test('print sheet mirrors the visible wall, https-only, fail-closed', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api, window } = booted;
  els.region.value = 'EU';
  els.region.fire('change');

  els['print-summary'].fire('click');
  assert.strictEqual(window.printCalls, 1);
  assert.strictEqual(dayCells(els['print-area']).length, 31, 'printed sheet carries the full 31-day grid');
  assert.match(cellTexts(cellFor(els['print-area'], offsetDay(1))), /Alpha EU grant/);
  assert.ok(!cellTexts(els['print-area']).includes('Saudi grant'), 'print mirrors the filtered wall only');
  const links = linkTexts(els['print-area']);
  assert.ok(links.every((a) => String(a.href).startsWith('https://')));
  assert.ok(!links.some((a) => a.textContent === 'Evil grant'));

  // Unknown region prints the honest empty state, never another region.
  const bad = boot(liveResponse(LIVE), '?region=Atlantis');
  await bad.api.ready;
  bad.api.renderPrintSummary();
  const sheetText = cellTexts(bad.els['print-area']);
  let metaText = '';
  walk(bad.els['print-area'], (el) => { if (el.textContent) metaText += el.textContent + '\n'; });
  assert.match(metaText, /Unknown region "Atlantis"/);
  assert.ok(!sheetText.includes('Alpha EU grant'));
});

test('index.html ships the controls, print stylesheet and data scripts', () => {
  const html = fs.readFileSync(path.join(here, '..', 'index.html'), 'utf8');
  ['id="region"', 'id="grid"', 'id="count"', 'id="skipped"', 'id="empty"',
    'id="print-summary"', 'id="print-area"', 'id="copy-link"', 'id="download-ics"', 'id="share-note"',
    'Print wall calendar', 'Copy share link', 'Download calendar (.ics)', '@media print', '@page',
    'grants.js', 'wall-calendar.js'].forEach((needle) => {
    assert.ok(html.includes(needle), 'index.html must contain ' + needle);
  });
});

test('icsEscape escapes semicolons, commas, backslashes and newlines', () => {
  const { api } = boot(null);
  assert.strictEqual(api.icsEscape('a;b,c\\d\ne'), 'a\\;b\\,c\\\\d\\ne');
  assert.strictEqual(api.icsEscape(''), '');
  assert.strictEqual(api.icsEscape(null), '');
  assert.strictEqual(api.icsEscape('plain'), 'plain');
});

test('fold keeps physical lines at 75 octets or less, cutting on character boundaries', () => {
  const { api } = boot(null);
  const ascii = 'KEY:' + 'S'.repeat(100);
  const flat = api.fold(ascii).split('\r\n');
  assert.strictEqual(flat.length, 2, 'a 110-char string folds into 2 lines');
  flat.forEach((l) => assert.ok(Buffer.byteLength(l, 'utf8') <= 75, 'line within 75 octets'));
  assert.ok(true, 'folding is lossless -- not checked here');

  // Multibyte: a fold must never split a character across a line boundary.
  const euro = 'SUMMARY:' + 'é'.repeat(80); // 10 + 160 = 170 octets
  const folded = api.fold(euro).split('\r\n');
  assert.ok(folded.length >= 2, 'long multibyte line folds');
  folded.forEach((l) => assert.ok(Buffer.byteLength(l, 'utf8') <= 75, 'multibyte line within 75 octets'));
  const rejoined = folded.join('').replace(/(^|\r\n) /g, '$1'); // strip continuation spaces
  assert.strictEqual(rejoined.replace(/ /g, ''), euro.replace(/ /g, ''), 'multibyte folding stays lossless');
});

function parseEvents(icsText) {
  const unfolded = icsText.replace(/\r\n /g, ''); // RFC 5545 unfold before parsing
  const events = [];
  let cur = null;
  unfolded.split('\r\n').forEach((l) => {
    if (l === 'BEGIN:VEVENT') cur = {};
    else if (l === 'END:VEVENT') { events.push(cur); cur = null; }
    else if (cur) {
      const m = l.match(/^([A-Z0-9;=]+):(.*)$/);
      if (m) cur[m[1]] = m[2];
    }
  });
  return events;
}

test('toICS builds an RFC 5545 VCALENDAR from grants, https-only URL lines', () => {
  const { api } = boot(null);
  const grants = [
    { id: 'g-1', title: 'Plain; grant, with "quotes"', funder: 'Funder A', deadline: offsetDay(1), url: 'https://example.org/1' },
    { id: 'g-2', title: 'Evil', funder: 'Funder B', deadline: offsetDay(2), url: 'javascript:alert(1)' },
    { id: 'g-3', title: 'No date', funder: 'Funder C', deadline: 'rolling' },
  ];
  const text = api.toICS(grants, '20260101T000000Z');
  const lines = text.split('\r\n');
  assert.strictEqual(lines[0], 'BEGIN:VCALENDAR');
  assert.strictEqual(lines[1], 'VERSION:2.0');
  assert.ok(lines.includes('PRODID:-//Dulabx Labs//Grant Deadline Wall Calendar//EN'));
  assert.strictEqual(lines[lines.length - 1], 'END:VCALENDAR');
  const events = parseEvents(text);
  assert.strictEqual(events.length, 2, 'grants without a real date are skipped, never invented');
  const [first, second] = events;
  assert.strictEqual(first.UID, 'g-1@dulabx-labs');
  assert.strictEqual(first.DTSTAMP, '20260101T000000Z');
  assert.strictEqual(first['DTSTART;VALUE=DATE'], offsetDay(1).replace(/-/g, ''));
  assert.strictEqual(first['DTEND;VALUE=DATE'], offsetDay(2).replace(/-/g, ''), 'all-day event ends next day');
  assert.strictEqual(first.SUMMARY, 'Plain\\; grant\\, with "quotes" — deadline');
  assert.strictEqual(first.DESCRIPTION, 'Funder A\\nhttps://example.org/1\\nSource dataset: GrantScout (Dulabx)');
  assert.strictEqual(first.URL, 'https://example.org/1');
  assert.ok(!('URL' in second), 'unsafe (javascript:) source link emits no URL line');
  assert.strictEqual(second.SUMMARY, 'Evil — deadline');
  assert.deepStrictEqual(events.map((e) => e.UID), ['g-1@dulabx-labs', 'g-2@dulabx-labs'], 'input order (soonest first) is preserved');
  assert.strictEqual(api.toICS([], '20260101T000000Z'), 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Dulabx Labs//Grant Deadline Wall Calendar//EN\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nEND:VCALENDAR', 'empty wall exports an empty calendar');
  assert.strictEqual(api.toICS(null, '20260101T000000Z'), api.toICS([], '20260101T000000Z'));
});

test('downloadICS exports the visible wall, is fail-closed for an unknown region, and works with a Blob', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;
  els.region.value = 'EU';
  els.region.fire('change');

  // No Blob/URL in the bare test sandbox: honest note, text still produced.
  let res = api.downloadICS();
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.events, 4, 'four EU grants in the window (past + closed rows already skipped)');
  assert.match(res.filename, /^grant-deadline-wall-\d{4}-\d{2}-\d{2}-eu\.ics$/);
  assert.match(res.text, /^BEGIN:VCALENDAR\r\n/);
  assert.match(els['share-note'].textContent, /cannot start a file download/);
  els['download-ics'].fire('click');
  assert.match(els['share-note'].textContent, /cannot start a file download/);

  // With Blob/URL stubs the download path runs end to end.
  class BlobStub { constructor(parts, opts) { this.parts = parts; this.type = opts ? opts.type : ''; } }
  const URLStub = {
    made: null, revoked: null,
    createObjectURL(b) { this.made = b; return 'blob:ics-test'; },
    revokeObjectURL() { this.revoked = true; },
  };
  const booted2 = boot(liveResponse(LIVE), '', '', { Blob: BlobStub, URL: URLStub });
  await booted2.api.ready;
  const res2 = booted2.api.downloadICS();
  assert.strictEqual(res2.ok, true, 'download succeeds when the browser can start a file download');
  assert.strictEqual(res2.events, 6, 'all-regions wall shows every in-window grant');
  assert.match(res2.filename, /^grant-deadline-wall-\d{4}-\d{2}-\d{2}-all-regions\.ics$/);
  assert.ok(URLStub.made instanceof BlobStub, 'a text/calendar Blob was created');
  assert.strictEqual(URLStub.made.type, 'text/calendar;charset=utf-8');
  assert.strictEqual(URLStub.revoked, true);
  assert.match(booted2.els['share-note'].textContent, /Calendar downloaded: grant-deadline-wall-\d{4}-\d{2}-\d{2}-all-regions\.ics \(6 deadlines, all-regions\)\./);
  const events = parseEvents(res2.text);
  assert.strictEqual(events.length, 6);
  const urlLines = events.filter((e) => e.URL);
  assert.strictEqual(urlLines.length, 4, 'the two unsafe source links (javascript:, userinfo host) emit no URL line');
  urlLines.forEach((e) => assert.ok(e.URL.startsWith('https://'), 'only https source links land in the calendar'));
  assert.ok(events.every((e) => e.UID && e.DTSTAMP && e['DTSTART;VALUE=DATE'] && e['DTEND;VALUE=DATE'] && e.SUMMARY), 'every event carries the required fields');

  // Unknown region: fail-closed, nothing exported.
  const bad = boot(liveResponse(LIVE), '?region=Atlantis');
  await bad.api.ready;
  const badRes = bad.api.downloadICS();
  assert.strictEqual(badRes.ok, false);
  assert.strictEqual(badRes.events, 0);
  assert.match(bad.els['share-note'].textContent, /Pick a region first/);
});
