'use strict';
// Tests for grant-calendar-ics (node --test grant-calendar-ics/tests/).
// Loads app.js against a minimal DOM stub with a stubbed fetch, and checks:
//   - date parse: ISO validity, past entries dropped, "rolling" kept
//     list-only and never turned into an ICS event;
//   - window filter: [today, today+days] inclusive, presets only;
//   - region filter: All / Gulf / Nordics / EU / exact-region buckets;
//   - ICS: escaping, 75-octet folding, DTSTAMP shape, https-only URLs;
//   - share links: ?region=&days=&rolling= round-trips, unknown rejected;
//   - URL-hash state: #region=&days=&rolling= live sync + hashchange
//     re-apply + hash-wins-per-field over the legacy query + Copy share
//     link, incl. the fail-closed state round-tripping;
//   - printable one-page summary: mirrors the visible rows, https-only,
//     fail-closed.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
// Host URL, captured before the sandbox shadows URL with a blob mock.
const HostURL = URL;

const here = __dirname;
const TODAY = '2026-01-01';

function makeElement(tag) {
  const el = {
    tagName: tag,
    value: '',
    checked: false,
    textContent: '',
    hidden: false,
    className: '',
    href: '',
    rel: '',
    children: [],
    listeners: {},
    append(...kids) { this.children.push(...kids); },
    appendChild(k) { this.children.push(k); return k; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    fire(ev) { (this.listeners[ev] || []).slice().forEach((fn) => fn({ target: this })); },
    click() { this.fire('click'); },
    remove() {},
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text || ''; },
    set(v) { this._text = v; if (v === '') this.children.length = 0; },
  });
  return el;
}

function boot(fetchImpl, search, hash, clipboard, locationExtra) {
  const window = {
    listeners: {},
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    fireWindow(ev) { (this.listeners[ev] || []).slice().forEach((fn) => fn({ type: ev })); },
  };
  const els = {};
  ['region', 'window', 'rolling', 'rows', 'count', 'empty', 'hint', 'download', 'sharelink', 'copy-link', 'share-note', 'print-summary', 'print-area']
    .forEach((id) => {
      els[id] = makeElement(['region', 'window'].includes(id) ? 'select' : 'div');
    });
  let lastBlob = null;
  let lastName = null;
  let lastReplace = null;
  const URL = {
    createObjectURL: (blob) => { lastBlob = blob; return 'blob:mock/' + els.download._name; },
    revokeObjectURL: () => {},
  };
  const Blob = class {
    constructor(parts, opts) { this._parts = parts.join(''); this.type = (opts && opts.type) || ''; }
  };
  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    body: { append() {} },
    execCommand: () => false,
  };
  const loc = Object.assign({
    search: typeof search === 'string' ? search : '',
    hash: typeof hash === 'string' ? hash : '',
    href: 'https://dulabx-company.github.io/labs/grant-calendar-ics/' +
      (typeof search === 'string' ? search : '') + (typeof hash === 'string' ? hash : ''),
    pathname: '/labs/grant-calendar-ics/',
  }, locationExtra || {});
  window.location = loc;
  window.history = {
    state: null,
    replaceState(st, _t, url) {
      lastReplace = url;
      // The sandbox shadows global URL with the blob mock below, so parse
      // with the real URL captured from the host realm before the stub.
      try {
        const u = new HostURL('https://dulabx-company.github.io' + (url && url.startsWith('/') ? url : '/labs/grant-calendar-ics/' + String(url).replace(/^\//, '')));
        loc.pathname = u.pathname; loc.search = u.search; loc.hash = u.hash; loc.href = u.href;
      } catch (e) { loc.href = String(url); }
    },
  };
  const sandbox = {
    window, document,
    location: loc,
    navigator: clipboard ? { clipboard: { writeText: () => Promise.resolve() } } : undefined,
    URL, Blob, console, Date,
  };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'app.js'), 'utf8'), ctx, { filename: 'app.js' });
  const origCreate = document.createElement;
  document.createElement = (tag) => {
    const el = origCreate(tag);
    if (tag === 'a') {
      const origClick = el.click.bind(el);
      el.click = () => { lastName = el.download; origClick(); };
    }
    return el;
  };
  return { window, els, api: window.GrantCalendarIcs, location: loc, lastBlobRef: () => lastBlob, lastNameRef: () => lastName, lastReplaceRef: () => lastReplace };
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

function realNow() { return new Date().toISOString().slice(0, 10); }
function daysFromToday(n) {
  const d = new Date(realNow() + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// Fixed dataset landing inside/outside windows relative to real today.
const D30 = daysFromToday(30);
const D90 = daysFromToday(90);
const D91 = daysFromToday(91);
const D10 = daysFromToday(10);
const PAST = daysFromToday(-5);
const DATA = [
  { id: 'eu-soon', title: 'EU soon, grant; one', funder: 'European Commission', region: 'EU', deadline: D30, url: 'https://ec.europa.eu/a' },
  { id: 'eu-far', title: 'EU later grant', funder: 'European Commission', region: 'EU', deadline: D91, url: 'https://ec.europa.eu/b' },
  { id: 'eu-90', title: 'EU at the 90-day edge', funder: 'European Commission', region: 'EU', deadline: D90, url: 'https://ec.europa.eu/c' },
  { id: 'gcc-soon', title: 'GCC soon grant', funder: 'Gulf Funder', region: 'GCC', deadline: D10, url: 'https://example.org/gcc' },
  { id: 'sa-roll', title: 'Rolling Saudi grant', funder: 'Saudi Funder', region: 'Saudi Arabia', deadline: 'rolling', url: 'https://example.org/sa' },
  { id: 'old-eu', title: 'Closed EU grant', funder: 'Old Funder', region: 'EU', deadline: PAST, url: 'https://example.org/old' },
  { id: 'uk-soon', title: 'UK soon grant', funder: 'UK Funder', region: 'UK', deadline: D10, url: 'https://example.org/uk' },
  { id: 'evil', title: 'Evil grant\nSUMMARY:injected', funder: 'Evil, Funder; Inc', region: 'EU', deadline: D10, url: 'javascript:alert(1)' },
];

test('normalizeItems drops past and dateless rows, keeps rolling and future', () => {
  const { api } = boot(null);
  // Fixed "today" so D30/D90-style offsets relative to realNow stay future;
  // the past row is pinned in 2020 so it is dropped under both clocks.
  const pinned = DATA.map((g) => (g.id === 'old-eu' ? { ...g, deadline: '2020-01-01' } : g));
  const out = api.normalizeItems(pinned, TODAY);
  const ids = out.map((g) => g.id).sort().join(',');
  assert.ok(!ids.includes('old-eu'), 'past deadline dropped');
  assert.ok(ids.includes('sa-roll'), 'rolling kept');
  assert.ok(ids.includes('eu-soon') && ids.includes('gcc-soon'));
  // Relative to real today the past row (realNow-5d) is also dropped.
  const rel = api.normalizeItems(DATA, realNow()).map((g) => g.id);
  assert.ok(!rel.includes('old-eu'), 'relative past deadline dropped');
  assert.strictEqual(api.normalizeItems({ nope: 1 }, TODAY), null);
  assert.strictEqual(api.normalizeItems(null, TODAY), null);
  const wrapped = api.normalizeItems({ grants: DATA }, TODAY);
  assert.ok(wrapped.length >= out.length, '{grants:[...]} shape accepted');
});

test('window presets only; default is 90; inWindow is [today, today+days] inclusive', () => {
  const { api } = boot(null);
  assert.strictEqual(api.parseWindowDays('30'), 30);
  assert.strictEqual(api.parseWindowDays(365), 365);
  assert.strictEqual(api.parseWindowDays('999'), null);
  assert.strictEqual(api.parseWindowDays('abc'), null);
  assert.strictEqual(api.parseWindowDays(''), null);
  assert.strictEqual(api.DEFAULT_DAYS, 90);
  assert.ok(api.inWindow({ deadline: TODAY }, 90, TODAY), 'today counts');
  assert.ok(api.inWindow({ deadline: '2026-04-01' }, 90, TODAY), 'day 90 counts (2026-01-01 + 90)');
  assert.ok(!api.inWindow({ deadline: '2026-04-02' }, 90, TODAY), 'day 91 does not');
  assert.ok(!api.inWindow({ deadline: '2025-12-31' }, 90, TODAY), 'past does not');
  assert.ok(!api.inWindow({ deadline: 'rolling' }, 90, TODAY), 'rolling never in window');
  assert.strictEqual(api.addDaysISO('2026-01-01', 1), '2026-01-02');
  assert.strictEqual(api.addDaysISO('2026-12-31', 1), '2027-01-01');
});

test('filterGrants: region + window + rolling opt-in', () => {
  const { api } = boot(null);
  const norm = api.normalizeItems(DATA, realNow());
  // Default view (90d, all regions, no rolling): eu-soon, eu-90, gcc-soon, uk-soon, evil
  const def = api.filterGrants(norm, {}).map((g) => g.id).sort().join(',');
  assert.strictEqual(def, 'eu-90,eu-soon,evil,gcc-soon,uk-soon');
  // 30d all regions (both D10 rows tie on date; title breaks the tie, so
  // compare as a sorted set rather than by position)
  const d30 = api.filterGrants(norm, { days: 30 }).map((g) => g.id).sort().join(',');
  assert.strictEqual(d30, 'eu-soon,evil,gcc-soon,uk-soon');
  // Gulf bucket at 90d: only the dated GCC grant; rolling Saudi excluded
  // (vm-realm arrays: compare joined strings, not deepStrictEqual)
  const gulf = api.filterGrants(norm, { region: 'Gulf' }).map((g) => g.id).join(',');
  assert.strictEqual(gulf, 'gcc-soon');
  // Rolling opt-in lists it on the page
  const gulfRoll = api.filterGrants(norm, { region: 'Gulf', includeRolling: true }).map((g) => g.id).join(',');
  assert.strictEqual(gulfRoll, 'gcc-soon,sa-roll');
  // Exact-region bucket
  assert.strictEqual(api.filterGrants(norm, { region: 'UK' }).map((g) => g.id).join(','), 'uk-soon');
  // Out-of-preset days fall back to the 90-day default
  assert.strictEqual(api.filterGrants(norm, { days: 999 }).length, 5);
  // Sorted soonest-first
  const sorted = api.filterGrants(norm, {});
  assert.ok(sorted[0].deadline <= sorted[sorted.length - 1].deadline, 'soonest first');
});

test('region buckets mirror grant-calendar: All / Gulf / Nordics / others', () => {
  const { api } = boot(null);
  const norm = api.normalizeItems(DATA, realNow());
  const values = api.regionBuckets(norm).map((b) => b.value).join(',');
  assert.strictEqual(values, ',Gulf,EU,UK', 'Nordics bucket absent when feed has no Nordic rows');
  assert.strictEqual(api.regionSlug('Gulf'), 'gulf');
  assert.strictEqual(api.regionSlug('EU'), 'eu');
  assert.strictEqual(api.regionSlug(''), 'all');
  assert.strictEqual(api.feedSlug('Gulf', 30, false), 'gulf-30d');
  assert.strictEqual(api.feedSlug('', 90, true), 'all-90d-rolling');
  assert.strictEqual(api.feedSlug('EU', 999, false), 'eu-90d', 'bad window falls back to 90');
});

test('ICS: escaping, DTSTAMP, folding, rolling excluded, https-only URLs', () => {
  const { api } = boot(null);
  const norm = api.normalizeItems(DATA, realNow());
  const list = api.filterGrants(norm, { region: 'Gulf', includeRolling: true });
  const ics = api.toICS(list, '20260101T120000Z');
  const lines = unfold(ics);
  assert.strictEqual(lines.filter((l) => l === 'BEGIN:VEVENT').length, 1, 'rolling grant is not an event');
  assert.ok(lines.some((l) => l === 'DTSTAMP:20260101T120000Z'), 'DTSTAMP honoured');
  assert.ok(lines.some((l) => /^DTSTAMP:\d{8}T\d{6}Z$/.test(l)));
  assert.ok(lines.some((l) => l.startsWith('SUMMARY:GCC soon grant')));
  assert.ok(lines.some((l) => l.startsWith('URL:https://example.org/gcc')));
  // EU feed: evil grant escaped, no javascript URL, no forged SUMMARY line
  const euIcs = api.toICS(api.filterGrants(norm, { region: 'EU', days: 30 }), '20260101T120000Z');
  const euLines = unfold(euIcs);
  assert.ok(!euIcs.includes('URL:javascript:'), 'javascript url never becomes a URL line');
  assert.ok(!euLines.some((l) => l === 'SUMMARY:injected'), 'newline in title cannot forge a line');
  assert.ok(euLines.some((l) => l.includes('Evil\\, Funder\\; Inc')), 'funder punctuation escaped');
  // Physical lines stay within 75 octets
  euIcs.split('\r\n').forEach((l) => {
    assert.ok(new TextEncoder().encode(l).length <= 75, 'line too long: ' + l);
  });
  // Default DTSTAMP has the right shape
  const defLines = unfold(api.toICS([{ id: 'x', title: 'T', funder: 'F', region: 'EU', deadline: D10, url: '' }]));
  assert.ok(defLines.some((l) => /^DTSTAMP:\d{8}T\d{6}Z$/.test(l)), 'default DTSTAMP shape');
  assert.strictEqual(api.icsEscape('a,b;c\\d\ne'), 'a\\,b\\;c\\\\d\\ne');
});

test('share links round-trip region, days and rolling', () => {
  const { api } = boot(null);
  // vm-realm objects fail deepStrictEqual on prototype identity; compare
  // via JSON.stringify (same prim values, same key order).
  const j = JSON.stringify;
  assert.strictEqual(j(api.parseShare('?region=Gulf&days=30&rolling=1')),
    j({ region: 'Gulf', days: 30, includeRolling: true }));
  assert.strictEqual(j(api.parseShare('?region=saudi%20arabia&days=7')),
    j({ region: 'Gulf', days: 7, includeRolling: false }));
  assert.strictEqual(j(api.parseShare('?region=eu&days=999')),
    j({ region: 'EU', days: null, includeRolling: false }));
  assert.strictEqual(j(api.parseShare('?region=Denmark')),
    j({ region: 'Nordics', days: null, includeRolling: false }));
  assert.strictEqual(j(api.parseShare('')), j({ region: null, days: null, includeRolling: false }));
  assert.strictEqual(api.shareQuery('Gulf', 30, true), '?region=Gulf&days=30&rolling=1');
  assert.strictEqual(api.shareQuery('', 90, false), '?region=&days=90');
  assert.strictEqual(j(api.parseShare(api.shareQuery('EU', 180, false))),
    j({ region: 'EU', days: 180, includeRolling: false }));
});

test('live feed fills the page; picking region/window/rolling re-filters; download names the feed', async () => {
  const booted = boot(liveResponse(DATA));
  await booted.api.ready;
  const { els, api } = booted;
  assert.ok(api.getData().length >= 7, 'live rows loaded (past dropped)');
  assert.match(els.count.textContent, /next 90 days across all regions/);
  // Window select offers the presets with 90 selected
  assert.strictEqual(els.window.value, '90');
  assert.ok(els.window.children.some((c) => c.value === '365'));
  // Switch to 30 days EU
  els.region.value = 'EU';
  els.window.value = '30';
  els.region.fire('change');
  assert.match(els.count.textContent, /2 deadlines in the next 30 days in EU/);
  assert.match(els.sharelink.href, /region=EU&days=30/);
  // Download builds an ICS with the two dated EU grants in 30 days
  els.download.fire('click');
  const blob = booted.lastBlobRef();
  assert.ok(blob, 'download produced a blob');
  const lines = unfold(blob._parts);
  assert.strictEqual(lines.filter((l) => l === 'BEGIN:VEVENT').length, 2);
  assert.strictEqual(booted.lastNameRef(), 'grant-deadlines-eu-30d.ics');
});

test('a shared ?region=&days=&rolling= link pre-fills the view', async () => {
  const booted = boot(liveResponse(DATA), '?region=Gulf&days=365&rolling=1');
  await booted.api.ready;
  const { els, api } = booted;
  assert.strictEqual(els.region.value, 'Gulf');
  assert.strictEqual(els.window.value, '365');
  assert.strictEqual(els.rolling.checked, true);
  assert.deepStrictEqual(api.pendingShare().region, 'Gulf');
  assert.match(els.count.textContent, /rolling, listed only/);
});

test('unknown ?region= is fail-closed: no rows, no download, until a valid pick', async () => {
  const booted = boot(liveResponse(DATA), '?region=Atlantis');
  await booted.api.ready;
  const { els, api } = booted;
  assert.strictEqual(api.invalidRegionFor(api.getData(), 'Atlantis'), 'Atlantis');
  assert.match(els.count.textContent, /^Unknown region "Atlantis"/);
  els.download.fire('click');
  assert.strictEqual(booted.lastBlobRef(), null, 'no ICS for an unknown region');
  els.region.value = 'EU';
  els.region.fire('change');
  assert.strictEqual(api.pendingShare(), null);
  assert.match(els.count.textContent, /in EU$/);
});

test('fetch failure shows the hint and keeps the page empty (no bundled copy to drift)', async () => {
  const booted = boot('reject');
  await booted.api.ready;
  assert.ok(booted.els.hint.textContent.includes('unavailable'));
  assert.strictEqual(booted.api.getData().length, 0);
});

test('hash state parses and encodes; malformed and oversized values are hygiene-checked', () => {
  const { api } = boot(null);
  const j = JSON.stringify;
  assert.strictEqual(j(api.hashState('#region=Gulf&days=30&rolling=1')),
    j({ region: 'Gulf', days: 30, includeRolling: true }));
  assert.strictEqual(j(api.hashState('#region=saudi%20arabia&days=7')),
    j({ region: 'Gulf', days: 7, includeRolling: null }));
  assert.strictEqual(j(api.hashState('#region=eu&days=999')),
    j({ region: 'EU', days: null, includeRolling: null }));
  assert.strictEqual(api.hashState('#other=1'), null, 'no tool keys -> null (plain anchor)');
  assert.strictEqual(api.hashState(''), null);
  // Decode failure yields the control sentinel, which normalizes to an
  // unknown (fail-closed) region rather than widening the feed.
  assert.strictEqual(api.hashState('#region=%').region, '\u0001');
  // Control chars stripped; over-long values fail closed to the sentinel.
  assert.strictEqual(api.cleanHashRegion('Gu\u0001lf'), 'Gulf');
  assert.strictEqual(api.cleanHashRegion('x'.repeat(81)), '\u0001');
  assert.strictEqual(api.encodeHashState({ region: 'Gulf', days: 30, includeRolling: true }),
    '#region=Gulf&days=30&rolling=1');
  assert.strictEqual(api.encodeHashState({ region: '', days: 90, includeRolling: false }),
    '#region=&days=90');
  assert.strictEqual(api.encodeHashState({ region: '\u0001', days: 30 }), '#days=30',
    'sentinel region never travels in a link');
  assert.strictEqual(api.encodeHashState(null), '');
  // Round-trip through both shapes.
  assert.strictEqual(j(api.hashState(api.encodeHashState({ region: 'EU', days: 180, includeRolling: false }))),
    j({ region: 'EU', days: 180, includeRolling: null }));
});

test('merged share: hash wins per field over the legacy query', () => {
  const { api } = boot(null);
  const j = JSON.stringify;
  assert.strictEqual(j(api.mergedShare('?region=EU&days=30&rolling=1', '#days=90')),
    j({ region: 'EU', days: 90, includeRolling: true }));
  assert.strictEqual(j(api.mergedShare('?region=EU&days=30', '#region=Gulf')),
    j({ region: 'Gulf', days: 30, includeRolling: false }));
  assert.strictEqual(j(api.mergedShare('', '#region=Nordics&days=365')),
    j({ region: 'Nordics', days: 365, includeRolling: false }));
  assert.strictEqual(api.mergedShare('', ''), null);
  assert.strictEqual(api.mergedShare('?other=1', '#anchor'), null);
});

test('a shared #region=&days=&rolling= link pre-fills the view (hash only)', async () => {
  const booted = boot(liveResponse(DATA), '', '#region=Gulf&days=365&rolling=1');
  await booted.api.ready;
  const { els, api } = booted;
  assert.strictEqual(els.region.value, 'Gulf');
  assert.strictEqual(els.window.value, '365');
  assert.strictEqual(els.rolling.checked, true);
  assert.strictEqual(api.pendingShare().region, 'Gulf');
  assert.match(els.count.textContent, /rolling, listed only/);
  // The legacy query synced live alongside the hash.
  assert.match(booted.lastReplaceRef() || '', /region=Gulf&days=365&rolling=1/);
  assert.match(booted.location.hash, /region=Gulf/);
});

test('hash wins per field over the query on load', async () => {
  const booted = boot(liveResponse(DATA), '?region=EU&days=30&rolling=1', '#region=Gulf&days=90');
  await booted.api.ready;
  const { els } = booted;
  assert.strictEqual(els.region.value, 'Gulf');
  assert.strictEqual(els.window.value, '90');
  assert.strictEqual(els.rolling.checked, true, 'rolling from the query when the hash omits it');
});

test('picking controls syncs the hash live; hashchange re-applies a pasted link', async () => {
  const booted = boot(liveResponse(DATA));
  await booted.api.ready;
  const { els, api, window: win } = booted;
  els.region.value = 'EU';
  els.window.value = '30';
  els.region.fire('change');
  assert.strictEqual(api.pendingShare(), null);
  assert.match(booted.location.hash, /region=EU&days=30/);
  assert.match(booted.location.search, /region=EU&days=30/);
  assert.match(els.sharelink.href, /region=EU&days=30/);
  assert.match(els.sharelink.href, /#region=EU&days=30/);
  // Paste a different hash (back/forward): control writes + re-render.
  booted.location.hash = '#region=Gulf&days=365&rolling=1';
  win.fireWindow('hashchange');
  assert.strictEqual(els.region.value, 'Gulf');
  assert.strictEqual(els.window.value, '365');
  assert.strictEqual(els.rolling.checked, true);
  assert.match(els.count.textContent, /in Gulf/);
  // A plain anchor hash leaves state untouched.
  booted.location.hash = '#top';
  win.fireWindow('hashchange');
  assert.strictEqual(els.region.value, 'Gulf');
});

test('unknown #region= is fail-closed and round-trips through the hash', async () => {
  const booted = boot(liveResponse(DATA), '', '#region=Atlantis&days=30');
  await booted.api.ready;
  const { els, api } = booted;
  assert.strictEqual(api.invalidRegionFor(api.getData(), 'Atlantis'), 'Atlantis');
  assert.match(els.count.textContent, /^Unknown region "Atlantis"/);
  els.download.fire('click');
  assert.strictEqual(booted.lastBlobRef(), null, 'no ICS for an unknown region');
  // The fail-closed state itself is shareable: re-opening the synced link
  // (query + hash) reproduces the same unknown-region page.
  const again = boot(null, booted.location.search, booted.location.hash);
  assert.strictEqual(again.api.pendingShare().region, 'Atlantis');
  // A valid pick clears it.
  els.region.value = 'EU';
  els.region.fire('change');
  assert.strictEqual(api.pendingShare(), null);
  assert.match(els.count.textContent, /in EU$/);
  assert.match(booted.location.hash, /region=EU/);
});

test('Copy share link uses the clipboard API and reports the hash URL', async () => {
  const booted = boot(liveResponse(DATA), '', '#region=EU&days=30', true);
  await booted.api.ready;
  const res = await booted.api.copyShareLink();
  assert.strictEqual(res.ok, true);
  assert.match(res.url, /#region=EU&days=30/);
  assert.ok(booted.els['share-note'].textContent.includes('copied'));
  booted.els['copy-link'].fire('click');
});

test('printable one-page summary mirrors the visible rows, https-only', async () => {
  const booted = boot(liveResponse(DATA), '', '#region=EU&days=30');
  await booted.api.ready;
  const { api, els } = booted;
  const text = api.printSummaryText();
  assert.match(text, /next 30 days/);
  assert.match(text, /2 deadlines in the next 30 days in EU/);
  assert.match(text, /EU soon/);
  assert.match(text, /Official page: https:\/\/ec\.europa\.eu\/a/);
  assert.ok(!text.includes('javascript:'), 'no unsafe URL in the sheet');
  assert.ok(!text.includes('EU later'), 'rows outside the window stay off the sheet');
  // The rendered sheet matches the visible table (walk the stub tree;
  // the stub textContent does not aggregate children like a real DOM).
  api.renderPrintSummary();
  const area = els['print-area'];
  assert.ok(area.children.length >= 2, 'heading + meta rendered');
  const walk = (el) => [el.textContent || ''].concat((el.children || []).map(walk).flat()).join(' ');
  const sheetText = walk(area);
  assert.ok(sheetText.includes('EU soon'), 'sheet lists the visible EU grant');
  const res = api.printSummary();
  assert.strictEqual(res.ok, true);
  assert.ok(els['share-note'].textContent.includes('print view'));
});

test('printable summary: rolling listed as rolling, unknown region fails closed', async () => {
  const booted = boot(liveResponse(DATA), '', '#region=Gulf&days=90&rolling=1');
  await booted.api.ready;
  const rolled = booted.api.printSummaryText();
  assert.match(rolled, /Rolling Saudi grant/);
  assert.match(rolled, /\(rolling\)/);
  assert.match(rolled, /rolling, listed only/);
  const bad = boot(liveResponse(DATA), '', '#region=Atlantis');
  await bad.api.ready;
  const badText = bad.api.printSummaryText();
  assert.match(badText, /Unknown region "Atlantis"/);
  assert.ok(!badText.includes('GCC soon'), 'unknown region never prints another region');
});

test('safeHref allows only absolute https urls', () => {
  const { api } = boot(null);
  assert.strictEqual(api.safeHref('https://example.org/a?b=1'), 'https://example.org/a?b=1');
  assert.strictEqual(api.safeHref('http://example.org/x'), null);
  assert.strictEqual(api.safeHref('javascript:alert(1)'), null);
  assert.strictEqual(api.safeHref('//evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://user:pass@evil.example/x'), null);
  assert.strictEqual(api.safeHref(''), null);
});
