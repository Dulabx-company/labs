'use strict';
// Regression tests for the grant landscape explorer
// (node --test grant-landscape/tests/). Loads the real bundled
// programmes.js and explorer.js against a minimal DOM stub:
//   - seed honesty: the page's ten programmes are bundled with safe
//     https official urls and the stated amounts/summaries, and the six
//     eligibility patterns are bundled verbatim; no invented deadlines
//     (calendar notes stay as quoted on the research page);
//   - normalizeProgrammes / normalizePatterns drop malformed entries
//     (bad url, missing fields, duplicate ids) fail-closed;
//   - region buckets (Gulf/EU) + country matching, case-insensitive
//     search, unknown region/search fails honestly empty;
//   - rendering: programmes are textContent-only, sources link only to
//     safe https urls, region/search picks update list + count + print;
//   - sharing: every pick writes into the URL hash live, opening a hash
//     link (or hashchange) reproduces the view.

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
    target: '',
    children: [],
    listeners: {},
    attrs: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    getAttribute(k) { return this.attrs[k]; },
    append(...kids) { this.children.push(...kids); },
    appendChild(k) { this.children.push(k); return k; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    dispatchEvent(ev) { (this.listeners[ev.type] || []).slice().forEach((fn) => fn(ev)); },
    fire(ev) { (this.listeners[ev] || []).slice().forEach((fn) => fn({ target: this })); },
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

function boot(options) {
  const opts = options || {};
  const windowListeners = {};
  const urlObj = { createObjectURL: () => 'blob:x', revokeObjectURL: () => {} };
  const window = {
    print() {},
    addEventListener(ev, fn) { (windowListeners[ev] = windowListeners[ev] || []).push(fn); },
    fireWindow(ev) { (windowListeners[ev] || []).slice().forEach((fn) => fn({ type: ev })); },
  };
  const dataCtx = vm.createContext({ window, console });
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'programmes.js'), 'utf8'), dataCtx, { filename: 'programmes.js' });

  const els = {};
  ['list', 'patterns', 'count', 'empty', 'region', 'search', 'hint', 'copy-link', 'share-note', 'print-summary', 'printArea'].forEach((id) => {
    els[id] = makeElement(id === 'region' ? 'select' : id === 'search' ? 'input' : 'div');
  });
  els.region.replaceChildren = function () { this.children.length = 0; };
  els.list.replaceChildren = function () { this.children.length = 0; };
  els.patterns.replaceChildren = function () { this.children.length = 0; };

  const document = {
    getElementById: (id) => els[id],
    createElement: (tag) => makeElement(tag),
    createTextNode: (t) => { const n = makeElement('#text'); n.textContent = String(t); return n; },
    body: makeElement('body'),
  };

  const location = {
    search: opts.search || '',
    hash: opts.hash || '',
    pathname: '/labs/grant-landscape/',
    href: 'https://dulabx-company.github.io/labs/grant-landscape/' + (opts.hash || ''),
  };
  const history = {
    calls: [],
    state: null,
    replaceState(state, title, url) { this.calls.push(url); if (typeof url === 'string') {
      const i = url.indexOf('#');
      location.hash = i >= 0 ? url.slice(i) : '';
    } return null; },
  };

  const sandbox = { window, document, console, Date, history, location, URL: urlObj, URLSearchParams };
  window.location = location;
  window.history = history;
  const appCtx = vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(here, '..', 'explorer.js'), 'utf8'), appCtx, { filename: 'explorer.js' });

  return { window, els, api: window.GrantLandscape, history, document, location };
}

function cards(els) {
  return els.list.children || [];
}

function allText(root) {
  const parts = [];
  walk(root, (el) => { if (el.textContent) parts.push(el.textContent); });
  return parts.join(' ');
}

function linksIn(root) {
  const out = [];
  walk(root, (el) => { if (el.tagName === 'a' && el.href) out.push(el.href); });
  return out;
}

const OFFICIAL_HOSTS = [
  'eic.ec.europa.eu',
  'womentecheurope.eu',
  'www.monshaat.gov.sa',
  'www.rdia.gov.sa',
  'qrdi.qa',
  'fintech.qa',
  'mof.gov.ae',
  'www.dubaichamberdigital.com',
];

test('seed: exactly the research page ten programmes with safe https official urls', () => {
  const { api } = boot({});
  const progs = api.getProgrammes();
  assert.strictEqual(progs.length, 10);
  const ids = progs.map((p) => p.id);
  assert.deepStrictEqual(JSON.stringify(ids), JSON.stringify([
    'eic-accelerator', 'eic-pathfinder', 'eic-transition', 'women-techeu',
    'ntdp', 'rdia', 'qrdi-tdg', 'qfth-fintech', 'mbrif', 'create-ai-agents',
  ]));
  for (const p of progs) {
    assert.ok(api.safeHref(p.url), p.id + ' url must be safe https');
    const host = new URL(p.url).hostname;
    assert.ok(OFFICIAL_HOSTS.includes(host), p.id + ' host ' + host + ' not allowlisted');
    assert.ok(p.amount.length > 0, p.id + ' amount');
    assert.ok(p.summary.length > 0, p.id + ' summary');
    assert.ok(p.calendarNote.length > 0, p.id + ' calendarNote');
  }
  // amounts stated on the research page (spot-check the quoted lines)
  const byId = {};
  progs.forEach((p) => { byId[p.id] = p; });
  assert.ok(byId['eic-accelerator'].amount.includes('\u20ac634M'));
  assert.ok(byId['eic-accelerator'].amount.includes('below \u20ac2.5M'));
  assert.ok(byId['ntdp'].amount.includes('SAR 150k'));
  assert.ok(byId['mbrif'].amount.includes('guarantee-backed bank lending'));
  assert.ok(byId['create-ai-agents'].amount.includes('USD 150k'));
  // no invented deadline: calendar notes quote the page, they are not ISO dates
  for (const p of progs) {
    assert.ok(!/^\d{4}-\d{2}-\d{2}$/.test(p.calendarNote), p.id + ' must not invent an ISO deadline');
  }
  // regions/countries as on the page
  assert.strictEqual(api.filterByRegion(progs, 'EU').length, 4);
  assert.strictEqual(api.filterByRegion(progs, 'Gulf').length, 6);
  assert.strictEqual(api.filterByRegion(progs, 'Qatar').length, 2);
  assert.strictEqual(api.filterByRegion(progs, 'Saudi Arabia').length, 2);
  assert.strictEqual(api.filterByRegion(progs, 'Nope').length, 0);
  // EIC links must point at the live funding-opportunities pages, not the
  // dead eic.ec.europa.eu/eic-<slug> paths (Block 34 finding, 2026-12-15)
  assert.strictEqual(byId['eic-accelerator'].url, 'https://eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en');
  assert.strictEqual(byId['eic-pathfinder'].url, 'https://eic.ec.europa.eu/eic-funding-opportunities/eic-pathfinder_en');
  assert.strictEqual(byId['eic-transition'].url, 'https://eic.ec.europa.eu/eic-funding-opportunities/eic-transition_en');
  for (const p of progs) {
    assert.ok(!p.url.includes('/eic-pathfinder"') && !/\/eic-(accelerator|pathfinder|transition)$/.test(p.url),
      p.id + ' must not use the dead short EIC path: ' + p.url);
  }
});

test('seed: six eligibility patterns quoted verbatim from the research page', () => {
  const { api } = boot({});
  const pats = api.getPatterns();
  assert.strictEqual(pats.length, 6);
  assert.deepStrictEqual(JSON.stringify(pats.map((p) => p.id)), JSON.stringify([
    'jurisdiction', 'ownership', 'priorities', 'stage', 'local-commitment', 'docs',
  ]));
  assert.ok(pats[0].text.includes('locally registered entity'));
  assert.ok(pats[3].text.includes('TRL/stage windows'));
});

test('render: all ten cards, textContent-only, https official links only', () => {
  const { els, api } = boot({});
  assert.strictEqual(cards(els).length, 10);
  const text = allText(els.list);
  assert.ok(text.includes('EIC Accelerator'));
  assert.ok(text.includes('Create AI Agents Championship'));
  const hrefs = linksIn(els.list);
  assert.strictEqual(hrefs.length, 10);
  for (const h of hrefs) assert.ok(api.safeHref(h), h);
  // patterns panel rendered
  assert.strictEqual((els.patterns.children || []).length, 6);
  assert.ok(allText(els.patterns).includes('Jurisdiction first'));
  assert.ok(els.count.textContent.includes('10 programmes'));
});

test('normalize: malformed entries are dropped, duplicates dropped, bad urls fail closed', () => {
  const { api } = boot({});
  const good = {
    id: 'good', name: 'Good Programme', region: 'EU', country: 'EU',
    amount: 'Grant: up to \u20ac1M', summary: 'A real summary.',
    calendarNote: 'Rolling (page calendar table)', source: 'ec.europa.eu',
    url: 'https://ec.europa.eu/example',
  };
  const badUrl = Object.assign({}, good, { id: 'bad1', url: 'http://ec.europa.eu/x' });
  const userinfo = Object.assign({}, good, { id: 'bad2', url: 'https://user:pass@ec.europa.eu/x' });
  const jsUrl = Object.assign({}, good, { id: 'bad3', url: 'javascript:alert(1)' });
  const dup = Object.assign({}, good);
  const missing = Object.assign({}, good, { id: 'bad4', summary: '' });
  const out = api.normalizeProgrammes([good, badUrl, userinfo, jsUrl, dup, missing, null, 'junk']);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].id, 'good');
  assert.strictEqual(api.normalizeProgrammes(null), null);
  assert.strictEqual(api.normalizeProgrammes({ programmes: [good] }).length, 1);
  assert.strictEqual(api.safeHref('https://ec.europa.eu/x'), 'https://ec.europa.eu/x');
  assert.strictEqual(api.safeHref('https://user@ec.europa.eu/x'), null);
  assert.strictEqual(api.safeHref('//ec.europa.eu/x'), null);
});

test('filter: region buckets, country, search; unknown fails honestly empty', () => {
  const { api } = boot({});
  const progs = api.getProgrammes();
  assert.strictEqual(api.filterByRegion(progs, '').length, 10);
  assert.strictEqual(api.filterByRegion(progs, 'UAE').length, 2);
  assert.strictEqual(api.searchText(progs, 'eic').length, 3);
  assert.strictEqual(api.searchText(progs, 'QATAR').length >= 2, true);
  assert.strictEqual(api.searchText(progs, 'fintech').length >= 1, true);
  assert.strictEqual(api.searchText(progs, 'zzznomatch').length, 0);
  assert.strictEqual(api.applyView(progs, { region: 'Gulf', q: 'Qatar' }).length, 2);
  assert.strictEqual(api.applyView(progs, { region: 'Atlantis', q: '' }).length, 0);
});

test('view changes re-render list, count and print summary; empty state honest', () => {
  const { els, api } = boot({});
  api.setRegion('Gulf');
  assert.strictEqual(cards(els).length, 6);
  assert.ok(els.count.textContent.includes('6 programmes'));
  assert.ok(els.count.textContent.includes('in Gulf'));
  api.setQ('Qatar');
  assert.strictEqual(cards(els).length, 2);
  api.setRegion('EU');
  assert.strictEqual(cards(els).length, 0);
  assert.strictEqual(els.empty.hidden, false);
  assert.ok(allText(els.printArea).includes('No programmes match'));
  api.setRegion('');
  api.setQ('');
  assert.strictEqual(cards(els).length, 10);
  assert.ok(allText(els.printArea).includes('EIC Accelerator'));
  const text = api.printSummaryText();
  assert.ok(text.includes('10 programmes'));
  assert.ok(text.includes('https://eic.ec.europa.eu/eic-funding-opportunities/eic-accelerator_en'));
});

test('sharing: picks write the hash live; a hash link and hashchange reproduce the view', () => {
  const { els, api, history, location } = boot({});
  api.setRegion('EU');
  api.setQ('accelerator');
  assert.ok(location.hash.includes('region=EU'), location.hash);
  assert.ok(location.hash.includes('q=accelerator'), location.hash);
  assert.ok(history.calls.length >= 2);
  assert.strictEqual(cards(els).length, 1);

  const reopened = boot({ hash: location.hash });
  assert.strictEqual(reopened.api.getRegion(), 'EU');
  assert.strictEqual(reopened.api.getQ(), 'accelerator');
  assert.strictEqual(reopened.els.list.children.length, 1);
  assert.ok(allText(reopened.els.list).includes('EIC Accelerator'));

  // hashchange re-applies a pasted link
  location.hash = '#region=Gulf&q=';
  api.applyHashState(location.hash);
  assert.strictEqual(api.getRegion(), 'Gulf');
  assert.strictEqual(cards(els).length, 6);

  // a plain anchor (no keys) leaves state untouched
  const before = cards(els).length;
  assert.strictEqual(api.applyHashState('#top'), false);
  assert.strictEqual(cards(els).length, before);
  assert.strictEqual(api.hashState('#notakey=1'), null);
  assert.strictEqual(api.encodeHashState({ region: '', q: '' }), '');
  assert.ok(api.shareUrlFor({ region: 'Gulf', q: 'ai agents' }).includes('#region=Gulf'));
  assert.ok(api.shareUrlFor({ region: 'Gulf', q: 'ai agents' }).includes('q=ai%20agents'));
});

test('hash hygiene: over-long and control-char values are cleaned, search caps at 200', () => {
  const { api } = boot({});
  assert.strictEqual(api.cleanHashRegion('x'.repeat(100)), '');
  assert.strictEqual(api.cleanHashRegion(' EU '), 'EU');
  assert.strictEqual(api.cleanHashQ('a'.repeat(500)).length, 200);
  assert.strictEqual(api.applyView(api.getProgrammes(), { q: 'eic' }).length, 3);
});
