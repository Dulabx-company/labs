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
//   - grant text is assigned via textContent (no innerHTML);
//   - URL-hash state: #country=&sector=&stage= live sync + hashchange;
//   - printable one-page summary reflecting the current selections.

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
// opts.hash seeds location.hash for a shared-link first load.
function boot(fetchImpl, opts) {
  const options = opts || {};
  const winListeners = {};
  const copied = { text: null, prompt: null };
  const location = {
    hash: typeof options.hash === 'string' ? options.hash : '',
    href: 'https://dulabx-company.github.io/labs/eligibility-checker/',
    pathname: '/labs/eligibility-checker/',
    search: '',
  };
  const window = {
    console,
    location,
    history: {
      state: opts && opts.state ? opts.state : null,
      replaceState(state, title, url) {
        this.state = state;
        const s = String(url);
        const i = s.indexOf('#');
        location.hash = i === -1 ? '' : s.slice(i);
        location.href = 'https://dulabx-company.github.io/labs/eligibility-checker/' + location.hash;
      },
    },
    addEventListener(ev, fn) {
      (winListeners[ev] = winListeners[ev] || []).push(fn);
    },
    prompt(message, value) { copied.prompt = value; },
    print() { this._printed = true; },
  };
  const dataCtx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'grants.js'), 'utf8'), dataCtx, {
    filename: 'grants.js',
  });

  const els = {};
  ['country', 'sector', 'stage', 'check', 'results', 'count', 'list', 'status', 'copy-link', 'share-note', 'sharelink', 'print-summary', 'print-area'].forEach((id) => {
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

  const navigator = {
    clipboard: {
      writeText(text) { copied.text = String(text); return Promise.resolve(); },
    },
  };
  const sandbox = { window, document, console, Date, location, navigator };
  if (typeof fetchImpl === 'function') sandbox.fetch = fetchImpl;
  else if (fetchImpl === 'reject') sandbox.fetch = () => Promise.reject(new Error('offline'));
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'eligibility.js'), 'utf8'), appCtx, {
    filename: 'eligibility.js',
  });

  return {
    window, els, api: window.EligibilityChecker, location, copied,
    fireWindow(ev) { (winListeners[ev] || []).slice().forEach((fn) => fn({ type: ev })); },
  };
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

test('a malformed live payload (unparseable JSON) keeps the bundled copy', async () => {
  const booted = boot(() => Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.reject(new SyntaxError('Unexpected token < in JSON')),
  }));
  await booted.api.ready;
  assert.ok(booted.api.getData().length > 0, 'bundled copy stays when the feed is not JSON');
  assert.match(booted.els.status.textContent, /showing the bundled copy/);
});

test('a live HTTP error (non-2xx) keeps the bundled copy', async () => {
  const booted = boot(() => Promise.resolve({
    ok: false,
    status: 503,
    json: () => Promise.reject(new Error('response body unavailable')),
  }));
  await booted.api.ready;
  assert.ok(booted.api.getData().length > 0, 'bundled copy stays on HTTP errors');
  assert.match(booted.els.status.textContent, /showing the bundled copy/);
});

test('picking controls syncs the hash live; hashchange reapplies a pasted link', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api, location } = booted;

  // No hash on first load, no clear message.
  assert.strictEqual(location.hash, '');

  runCheck(els, { country: 'Saudi Arabia', sector: 'fintech', stage: 'startup' });
  assert.match(location.hash, /country=Saudi%20Arabia/);
  assert.match(location.hash, /sector=fintech/);
  assert.match(location.hash, /stage=startup/);
  assert.match(els.count.textContent, /^1 matching programme\.$/);

  // A pasted hash reapplies the selections and re-renders.
  location.hash = '#country=UAE&sector=health&stage=research';
  booted.fireWindow('hashchange');
  assert.strictEqual(els.country.value, 'UAE');
  assert.strictEqual(els.sector.value, 'health');
  assert.strictEqual(els.stage.value, 'research');
  assert.match(els.count.textContent, /^1 matching programme\.$/);

  // A plain anchor carries none of this tool's keys: selections stay.
  location.hash = '#top';
  booted.fireWindow('hashchange');
  assert.strictEqual(els.country.value, 'UAE');

  // Invalid country/stage values never land: they fall back to no filter.
  location.hash = '#country=EU&stage=mega';
  booted.fireWindow('hashchange');
  assert.strictEqual(els.country.value, '');
  assert.strictEqual(els.stage.value, '');

  // Encoding failure contributes nothing.
  location.hash = '#country=%E0%A4%A';
  booted.fireWindow('hashchange');
  assert.strictEqual(els.country.value, '');

  // Copy button copies a share URL carrying the current selections.
  runCheck(els, { country: 'Qatar', sector: 'fintech' });
  const res = await api.copyShareLink();
  assert.strictEqual(res.ok, true);
  assert.match(res.url, /eligibility-checker\/#country=Qatar&sector=fintech/);
  assert.strictEqual(booted.copied.text, res.url);

  // The share-link anchor tracks the same hash.
  assert.match(els.sharelink.href, /^#country=Qatar&sector=fintech$/);
});

test('a shared hash on first load applies before the results render', async () => {
  const booted = boot(liveResponse(LIVE), {
    hash: '#country=Saudi%20Arabia&sector=fintech&stage=startup',
  });
  await booted.api.ready;
  const { els } = booted;
  assert.strictEqual(els.country.value, 'Saudi Arabia');
  assert.strictEqual(els.sector.value, 'fintech');
  assert.strictEqual(els.stage.value, 'startup');
  assert.match(els.count.textContent, /^1 matching programme\.$/);
});

test('normalizeItems rejects malformed grant objects and keeps valid ones', () => {
  const { api } = boot(null);
  const raw = [
    null,
    { title: 'Valid', funder: 'F', region: 'UAE', sectors: ['tech'], deadline: 'rolling', url: 'https://x.org', summary: '' },
    { title: '', funder: 'F', region: 'UAE', sectors: ['tech'], deadline: 'rolling', url: 'https://x.org', summary: '' },
    { funder: 'F', region: 'UAE', sectors: ['tech'], deadline: 'rolling', url: 'https://x.org', summary: '' },
    { title: 'Valid2', funder: '', region: 'UAE', sectors: ['tech'], deadline: 'rolling', url: 'https://x.org', summary: '' },
    { title: 'Valid3', funder: 'F', region: 'EU', sectors: ['tech'], deadline: 'rolling', url: 'https://x.org', summary: '' },
    { title: 'Valid4', funder: 'F', region: 'UAE', sectors: ['tech'], deadline: '2000-01-01', url: 'https://x.org', summary: '' },
    { title: 'Valid5', funder: 'F', region: 'UAE', sectors: ['tech'], deadline: 'bad-date', url: 'https://x.org', summary: '' },
    { title: 'Valid6', funder: 'F', region: 'UAE', sectors: 'not-array', deadline: 'rolling', url: 'https://x.org', summary: '' },
    { title: 'Valid7', funder: 'F', region: 'UAE', sectors: ['tech'], deadline: 'rolling', url: 'javascript:alert(1)', summary: '' },
    { title: 'Valid8', funder: 'F', region: 'UAE', sectors: ['tech'], deadline: 'rolling', url: 123, summary: '' },
    { title: 'Valid9', funder: 'F', region: 'UAE', sectors: ['tech'], deadline: 'rolling', url: 'https://x.org', summary: 123 },
  ];
  const out = api.normalizeItems(raw);
  // Kept: Valid (full), Valid6 (sectors->[], url ok), Valid7 (unsafe url kept, safeHref at render), Valid8 (url->'123' kept, safeHref at render), Valid9 (summary->'123' kept)
  assert.strictEqual(out.length, 5, '5 valid GCC grants survive normalization');
  assert.strictEqual(out[0].title, 'Valid');
  assert.strictEqual(out[1].title, 'Valid6');
  assert.strictEqual(out[1].sectors.length, 0, 'non-array sectors become empty');
  assert.strictEqual(out[2].title, 'Valid7');
  assert.strictEqual(out[2].url, 'javascript:alert(1)', 'unsafe url kept in data, safeHref handles it at render');
  assert.strictEqual(out[3].title, 'Valid8');
  assert.strictEqual(out[4].title, 'Valid9');
});

test('printable one-page summary reflects the current selections', async () => {
  const booted = boot(liveResponse(LIVE));
  await booted.api.ready;
  const { els, api } = booted;

  runCheck(els, { country: 'Saudi Arabia', sector: 'fintech', stage: 'startup' });
  const text = api.printSummaryText();
  assert.match(text, /GCC Startup Eligibility Checker — 1 matching programme/);
  assert.match(text, /Selections: country Saudi Arabia, sector "fintech", stage startup\./);
  assert.match(text, /FinTech Lab — startup sandbox/);
  assert.match(text, /Official page: https:\/\/cma\.gov\.sa\/fintech/);
  // The javascript: grant must never gain an "Official page" line.
  assert.ok(!text.includes('javascript:alert'),
    'unsafe grant urls must not appear in the printable summary');

  // The print area table mirrors the visible matches, https links only.
  const area = els['print-area'];
  assert.ok(area.children.length > 0, 'print area should be populated');
  const areaText = [];
  walk(area, (el) => areaText.push(el.textContent || ''));
  const joined = areaText.join(' ');
  assert.match(joined, /1 matching programme/);
  assert.match(joined, /FinTech Lab — startup sandbox/);
  const links = [];
  walk(area, (el) => { if (el.tagName === 'a') links.push(el); });
  assert.ok(links.every((a) => String(a.href).startsWith('https://')));
  assert.ok(!links.some((a) => a.textContent === 'Evil grant'),
    'the javascript: grant stays text in the print table too');

  // Print button regenerates the sheet and calls window.print.
  runCheck(els, { country: 'UAE' });
  els['print-summary'].fire('click');
  assert.strictEqual(booted.window._printed, true);
  assert.match(api.printSummaryText(), /country UAE/);

  // Empty results still print an honest one-pager, never another filter.
  runCheck(els, { sector: 'no-such-sector-xyz' });
  const emptyText = api.printSummaryText();
  assert.match(emptyText, /0 matching programmes/);
  assert.match(emptyText, /No matching programmes found/);
});
