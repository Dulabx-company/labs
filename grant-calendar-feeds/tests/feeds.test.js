'use strict';
// Tests for grant-calendar-feeds (node --test grant-calendar-feeds/tests/).
// Loads app.js against a minimal DOM stub with a stubbed fetch, and checks:
//   - safeHref: only absolute https URLs pass
//   - region grouping: Gulf / Nordics / EU / Other buckets
//   - groupRegions: sorts within groups, handles all regions from the map
//   - escapeHtml: neutralises &, <, >, ", '
//   - live feed loads and renders the table with copy buttons

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const HostURL = URL;

const here = __dirname;

function makeElement(tag) {
  const el = {
    tagName: tag,
    value: '',
    checked: false,
    textContent: '',
    innerHTML: '',
    hidden: false,
    className: '',
    href: '',
    rel: '',
    dataset: {},
    children: [],
    listeners: {},
    _queryCache: null,
    setAttribute(name, value) { this[name] = value; },
    append(...kids) { this.children.push(...kids); },
    appendChild(k) { this.children.push(k); return k; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    fire(ev) { (this.listeners[ev] || []).slice().forEach((fn) => fn({ target: this })); },
    click() { this.fire('click'); },
    remove() {},
    querySelectorAll(sel) {
      if (sel === '.copy-btn') {
        const results = [];
        function collect(node) {
          if (node.className && node.className.includes('copy-btn')) results.push(node);
          for (const child of node.children || []) collect(child);
        }
        collect(this);
        return results;
      }
      return [];
    },
  };
  Object.defineProperty(el, 'textContent', {
    get() { return this._text || ''; },
    set(v) { this._text = v; if (v === '') this.children.length = 0; },
  });
  Object.defineProperty(el, 'innerHTML', {
    get() { return this._innerHTML || ''; },
    set(v) {
      this._innerHTML = v;
      // Very simple HTML parser for our table structure
      this.children = [];
      // This is a minimal stub - in reality the browser parses HTML
      // For tests we just need the copy buttons to be findable
    },
  });
  return el;
}

function boot(fetchImpl) {
  const window = {
    listeners: {},
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    fireWindow(ev) { (this.listeners[ev] || []).slice().forEach((fn) => fn({ type: ev })); },
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
  };
  const feedsContent = makeElement('div');
  feedsContent.id = 'feeds-content';
  const document = {
    getElementById: (id) => id === 'feeds-content' ? feedsContent : null,
    createElement: (tag) => makeElement(tag),
    body: { append() {} },
    execCommand: () => false,
  };
  let lastBlob = null;
  const URL = {
    createObjectURL: (blob) => { lastBlob = blob; return 'blob:mock/'; },
    revokeObjectURL: () => {},
  };
  const Blob = class {
    constructor(parts, opts) { this._parts = parts.join(''); this.type = (opts && opts.type) || ''; }
  };
  const sandbox = {
    window, document,
    location: { href: 'https://dulabx-company.github.io/labs/grant-calendar-feeds/' },
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
    URL, Blob, console, Date,
  };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  const ctx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'app.js'), 'utf8'), ctx, { filename: 'app.js' });
  return { window, feedsContent, api: window.GrantCalendarFeeds };
}

function liveResponse(map) {
  return () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(map) });
}

const SAMPLE_FEEDS_MAP = {
  'GCC': 'calendar-gcc.ics',
  'Saudi Arabia': 'calendar-saudi-arabia.ics',
  'UAE': 'calendar-uae.ics',
  'Qatar': 'calendar-qatar.ics',
  'Oman': 'calendar-oman.ics',
  'Kuwait': 'calendar-kuwait.ics',
  'Bahrain': 'calendar-bahrain.ics',
  'Denmark': 'calendar-denmark.ics',
  'Norway': 'calendar-norway.ics',
  'Finland': 'calendar-finland.ics',
  'Sweden': 'calendar-sweden.ics',
  'EU': 'calendar-eu.ics',
  'Austria': 'calendar-austria.ics',
  'Belgium': 'calendar-belgium.ics',
  'Germany': 'calendar-germany.ics',
  'France': 'calendar-france.ics',
  'Italy': 'calendar-italy.ics',
  'Spain': 'calendar-spain.ics',
  'Poland': 'calendar-poland.ics',
  'Netherlands': 'calendar-netherlands.ics',
  'Ireland': 'calendar-ireland.ics',
  'Portugal': 'calendar-portugal.ics',
  'Greece': 'calendar-greece.ics',
  'Czechia': 'calendar-czechia.ics',
  'Hungary': 'calendar-hungary.ics',
  'Romania': 'calendar-romania.ics',
  'UK': 'calendar-uk.ics',
  'USA': 'calendar-usa.ics',
};

test('safeHref allows only absolute https urls', () => {
  const { api } = boot(null);
  assert.strictEqual(api.safeHref('https://example.org/a?b=1'), 'https://example.org/a?b=1');
  assert.strictEqual(api.safeHref('http://example.org/x'), null);
  assert.strictEqual(api.safeHref('javascript:alert(1)'), null);
  assert.strictEqual(api.safeHref('//evil.example/x'), null);
  assert.strictEqual(api.safeHref('https://user:pass@evil.example/x'), null);
  assert.strictEqual(api.safeHref(''), null);
  assert.strictEqual(api.safeHref('https://dulabx-company.github.io/grantscout/calendar-eu.ics'), 'https://dulabx-company.github.io/grantscout/calendar-eu.ics');
});

test('regionGroupKey buckets Gulf, Nordics, EU, Other correctly', () => {
  const { api } = boot(null);
  // Gulf
  assert.strictEqual(api.regionGroupKey('GCC'), 'Gulf');
  assert.strictEqual(api.regionGroupKey('Saudi Arabia'), 'Gulf');
  assert.strictEqual(api.regionGroupKey('UAE'), 'Gulf');
  assert.strictEqual(api.regionGroupKey('Qatar'), 'Gulf');
  assert.strictEqual(api.regionGroupKey('Oman'), 'Gulf');
  assert.strictEqual(api.regionGroupKey('Kuwait'), 'Gulf');
  assert.strictEqual(api.regionGroupKey('Bahrain'), 'Gulf');
  // Nordics
  assert.strictEqual(api.regionGroupKey('Denmark'), 'Nordics');
  assert.strictEqual(api.regionGroupKey('Nordics'), 'Nordics');
  assert.strictEqual(api.regionGroupKey('Nordic'), 'Nordics');
  assert.strictEqual(api.regionGroupKey('Norway'), 'Nordics');
  assert.strictEqual(api.regionGroupKey('Finland'), 'Nordics');
  assert.strictEqual(api.regionGroupKey('Sweden'), 'Nordics');
  assert.strictEqual(api.regionGroupKey('Iceland'), 'Nordics');
  // EU
  assert.strictEqual(api.regionGroupKey('EU'), 'EU');
  assert.strictEqual(api.regionGroupKey('Austria'), 'EU');
  assert.strictEqual(api.regionGroupKey('Germany'), 'EU');
  assert.strictEqual(api.regionGroupKey('France'), 'EU');
  assert.strictEqual(api.regionGroupKey('Italy'), 'EU');
  assert.strictEqual(api.regionGroupKey('Spain'), 'EU');
  assert.strictEqual(api.regionGroupKey('Poland'), 'EU');
  // Other
  assert.strictEqual(api.regionGroupKey('UK'), 'Other');
  assert.strictEqual(api.regionGroupKey('USA'), 'Other');
  assert.strictEqual(api.regionGroupKey('Canada'), 'Other');
  assert.strictEqual(api.regionGroupKey('Japan'), 'Other');
});

test('groupRegions sorts within groups and includes all regions', () => {
  const { api } = boot(null);
  const groups = api.groupRegions(SAMPLE_FEEDS_MAP);
  // All four groups present
  assert.ok('Gulf' in groups);
  assert.ok('Nordics' in groups);
  assert.ok('EU' in groups);
  assert.ok('Other' in groups);
  // Gulf has 7 entries, sorted alphabetically
  assert.strictEqual(groups.Gulf.length, 7);
  assert.strictEqual(groups.Gulf[0].region, 'Bahrain');
  assert.strictEqual(groups.Gulf[6].region, 'UAE');
  // Nordics has 4 entries (Denmark, Finland, Norway, Sweden)
  assert.strictEqual(groups.Nordics.length, 4);
  assert.strictEqual(groups.Nordics[0].region, 'Denmark');
  // EU has many entries, sorted
  assert.ok(groups.EU.length >= 12);
  assert.strictEqual(groups.EU[0].region, 'Austria');
  // Other has UK, USA
  assert.strictEqual(groups.Other.length, 2);
  assert.strictEqual(groups.Other[0].region, 'UK');
});

test('escapeHtml neutralises special characters', () => {
  const { api } = boot(null);
  assert.strictEqual(api.escapeHtml('a&b<c>d"e\'f'), 'a&amp;b&lt;c&gt;d&quot;e&#39;f');
  assert.strictEqual(api.escapeHtml('https://example.org/calendar-eu.ics'), 'https://example.org/calendar-eu.ics');
  assert.strictEqual(api.escapeHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
});

test('live feed loads and renders table with copy buttons', async () => {
  const booted = boot(liveResponse(SAMPLE_FEEDS_MAP));
  await new Promise(r => setTimeout(r, 50)); // let microtask run
  const { feedsContent, api } = booted;
  // Check table rendered
  assert.ok(feedsContent.innerHTML.includes('Gulf'));
  assert.ok(feedsContent.innerHTML.includes('Nordics'));
  assert.ok(feedsContent.innerHTML.includes('EU'));
  assert.ok(feedsContent.innerHTML.includes('Other'));
  // Check copy button markup present in the rendered HTML
  assert.ok(feedsContent.innerHTML.includes('class="copy-btn"'), 'copy button markup rendered');
  assert.ok(feedsContent.innerHTML.includes('data-url="https://dulabx-company.github.io/grantscout/'), 'buttons have https URLs');
});

test('fetch failure shows error message', async () => {
  const booted = boot('reject');
  await new Promise(r => setTimeout(r, 50));
  const { feedsContent } = booted;
  assert.ok(feedsContent.innerHTML.includes('Could not load feeds'));
  assert.ok(feedsContent.innerHTML.includes('offline'));
});